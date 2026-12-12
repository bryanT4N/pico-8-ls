import { Range } from 'vscode-languageserver/node';
import { Analysis, Reference } from './parser/analysis/model';
import { placeOf } from './parser/analysis/queries';
import { CallExpression, Comment_, Expression, Identifier, isComment, StringCallExpression, TableCallExpression,
  TableConstructorExpression } from './parser/expressions';
import ResolvedFile, { fileURLToPath, hasP8Extension } from './parser/file-resolver';
import { P8SCII_TEXT } from './parser/p8scii';
import { readingOrder } from './parser/parser';
import { Chunk, IncludeStatement } from './parser/statements';
import { ASTNode, Bounds, boundsContain, CodeLocation } from './parser/types';
import { compareStrings } from './parser/util';
import { ASTVisitor } from './parser/visitor';
import { rangeOf } from './ranges';

// What other extensions learn of a cart's code: the calls of the nine API functions that take a sprite, a map cell, a
// sound or a music pattern, of pal, which sets a palette, and of palt, which sets the transparent colours, as f(...),
// f"..." and f{...}. Version 1 of the interface, in PICO-8-LS 0.8.2, gives the nine; version 2, in 0.8.3, adds pal;
// version 3, in 0.8.4, adds palt, and each version gives the calls of the earlier ones as they give them. An argument
// that is a literal number, with one minus and any parentheses, has the value PICO-8 reads from it (m2 q2). A string or
// a table has none: a value is a literal number's, as in apiVersion 1, though PICO-8 reads a string as the number it
// holds, or else 0 (m2 q5). The nine read a table as 0 (m2 q5), while pal takes a table's items as the colours it sets
// (m5 §2), so only the arguments of pal carry the items of a table, or of the table split makes of a string literal
// with a separator of one character, each item read as tonum reads it (m5 §5). palt makes a colour transparent where
// its second argument is anything but false or nil (m6-palt), so only the arguments of palt carry a truth, that of the
// literal true, false or nil (m6 Call 1). A call is certain when its name is sure to reach PICO-8's function: nothing
// in the code assigns the name, and for sfx, music and map, which are globals, the call is under no local _ENV and the
// code does not refer to its global _ENV. The other six are locals of the cart's main function, which _ENV does not
// reach (m2 q1), and pal, like spr, is not looked up through _ENV (m5 §4). palt is likewise not looked up through
// _ENV: under local _ENV={}, palt(14,true) runs and makes colour 14 transparent, measured on PICO-8 0.2.7
// headless (m6). split is a global as those three are (m5 §4), and an argument is read as a call of
// PICO-8's split only where the name split is certain by their rule.

export type CallName = 'sfx' | 'music' | 'spr' | 'sspr' | 'fget' | 'fset' | 'mget' | 'mset' | 'map' | 'pal' | 'palt';
// An item of a table constructor given to pal, in the order written. positional: an item without a key, whose key is
// its place among such items, from 1. Otherwise key is the value of a [k] whose k is a literal number, as an argument's
// value, and is absent for name = v and any other key. range and value: those of the item's value, as an argument's.
export interface TableItem { positional: boolean; key?: number; range: Range; value?: number }
// An item of the string given to split, in order, whose key is its place, from 1. value: the number pal gets from it,
// absent where PICO-8's reading of it is not known. range: the item's text in the string, or the whole string where the
// string's text is not its value, as with an escape.
export interface SplitItem { range: Range; value?: number }
// separator: the one character between the items.
export interface Split { separator: string; items: SplitItem[] }
// Only the arguments of palt have truth: true for the literal true, false for the literal false or nil, which palt reads
// alike. Only the arguments of pal have table, split and spreads, and at most one of value, table and split. table: the
// argument is a table constructor. split: it is a call of PICO-8's split on a string literal. spreads: it is the last
// argument and a call or ... outside parentheses, other than such a split, whose values Lua passes on, so that the
// arguments after it may be present.
export interface Arg { range: Range; value?: number; truth?: boolean; table?: TableItem[]; split?: Split; spreads?: true }
// range: the call, or its part in file for a call that runs from one file into another. args: the arguments as written,
// in order, each without its outer parentheses. An argument whose text is not all in file, or holds an #include line,
// has no value, truth, table or split, and its range is in the file it starts in.
export interface Call { name: CallName; file: string; range: Range; certain: boolean; args: Arg[] }
// syntax-error: the calls given are among those that end before it, and some of these can be missing, as the calls of the
// statement it is in. missing-include: the file's calls are not given. not-read: the cart has no code to give.
export type Incomplete =
  | { kind: 'syntax-error'; file: string; range: Range; message: string }
  | { kind: 'missing-include'; file: string; range: Range; name: string }
  | { kind: 'not-read'; message: string };
// version: the editor's version of an open file, null for one read from the disk. carts: the .p8 files that include it,
// [ the cart ] for the cart.
export interface CodeFile { uri: string; version: number | null; carts: string[] }
// files: the cart, then each file pasted in, once, in reading order. calls: in reading order.
export interface CartCode { complete: boolean; incomplete: Incomplete[]; files: CodeFile[]; calls: Call[] }
// One parse, before the versions and carts of its files.
export interface CartRead { files: string[]; calls: Call[]; incomplete: Incomplete[] }

const NAMES: readonly string[] = [ 'sfx', 'music', 'spr', 'sspr', 'fget', 'fset', 'mget', 'mset', 'map', 'pal', 'palt' ];
// The calls whose name is a global of the cart, which _ENV reaches. pal, like spr, is not one (m5 §4); palt is likewise
// not one, measured on PICO-8 0.2.7 headless (m6).
const GLOBALS: readonly string[] = [ 'sfx', 'music', 'map' ];

// PICO-8 reads a number into 32 bits, 16 of them for the fraction: it cuts the fraction's bits past those and wraps the
// integer part (m2 q2).
export function pico8Number(value: number): number {
  return (Math.trunc(value * 65536) | 0) / 65536;
}

// A minus negates the 32 bits of the number after it and wraps, in the code (m2 q2) and in a text tonum reads (m5 §5),
// so that -32769 is 32767 and -0 is 0.
function negated(value: number): number {
  return (-(value * 65536) | 0) / 65536;
}

type Found = { name: CallName, node: CallExpression | StringCallExpression | TableCallExpression, base: Identifier, args: Expression[] };
// What reading an argument needs. file: the call's file. reach: 'local' where the name is a local's there, else whether
// it surely names PICO-8's function; global: the name is a global of the cart, which _ENV reaches.
type Place = { file: ResolvedFile, notPasted: IncludeStatement[], reach: (base: Identifier, global: boolean) => boolean | 'local' };

class CallFinder extends ASTVisitor<void> {
  readonly found: Found[] = [];

  createDefaultScope(): void {
    return;
  }

  override visitCallExpression(node: CallExpression): void {
    this.take(node);
  }

  override visitStringCallExpression(node: StringCallExpression): void {
    this.take(node);
  }

  override visitTableCallExpression(node: TableCallExpression): void {
    this.take(node);
  }

  private take(node: Found['node']): void {
    if (node.base.type === 'Identifier' && NAMES.includes(node.base.name)) {
      this.found.push({ name: node.base.name as CallName, node, base: node.base, args: argumentsOf(node) });
    }
  }
}

// The arguments of a call in any of its forms, without the comments that the type of f(...)'s arguments allows.
function argumentsOf(node: Found['node']): Expression[] {
  return node.type === 'StringCallExpression' ? [ node.argument ] : node.type === 'TableCallExpression' ? [ node.arguments ]
    : node.arguments.filter((arg: Expression | Comment_): arg is Expression => !isComment(arg));
}

export function collectCalls(chunk: Chunk, analysis: Analysis): CartRead {
  const order = readingOrder(chunk.includes ?? []);
  const notPasted = chunk.notPasted ?? [];
  const references = new Map<Bounds, Reference>();
  for (const list of analysis.referencesByFile.values()) {
    for (const reference of list) {
      references.set(reference.loc, reference);
    }
  }
  // Code that refers to its global _ENV can set any global through it (warningsOf).
  const globalEnv = (analysis.globals.get('_ENV')?.references.length ?? 0) > 0;
  const reach = (base: Identifier, global: boolean): boolean | 'local' => {
    // Without a reference, nothing shows that the name reaches PICO-8's function.
    const reference = references.get(base.loc!);
    if (reference && reference.symbol.kind !== 'global') {
      return 'local';
    }
    return reference !== undefined && !reference.symbol.references.some(({ write }) => write)
      && !(global && (reference.underLocalEnv || globalEnv));
  };

  const finder = new CallFinder();
  finder.visit(chunk);
  const stop = chunk.stopsReadingAt;
  const calls: Call[] = [];
  // A file pasted in twice is read twice, and a call that ends in it is the same text in each reading: one call, at its
  // first reading. A pal or palt call that runs out of the file goes on in the text after each of its #include lines,
  // where its last arguments can differ, as p can be passed in one reading and not in the other, so each reading is a
  // call of its own; palt is read as pal is (m6 design 2.3). The nine calls are listed once all the same, as apiVersion 1
  // lists them.
  const merged = new Map<string, Call>();
  // The places of the readings whose name is a local's there.
  const locals = new Set<string>();
  for (const { name, node, base, args } of finder.found.sort((a, b) => order(a.node.loc!.start, b.node.loc!.start))) {
    if (stop && order(endOf(node, order), stop) > 0) {
      continue;
    }
    const place = placeOf(node.loc!);
    const reached = reach(base, GLOBALS.includes(name));
    if (reached === 'local') {
      locals.add(place);
      continue;
    }
    const at: Place = { file: node.loc!.start.filename, notPasted, reach };
    const argsRead = args.map((arg, k) => name === 'pal' ? palArg(arg, k === args.length - 1, at)
      : name === 'palt' ? paltArg(arg, at) : argOf(arg, at));
    const call: Call = { name, file: at.file.fileURL, range: rangeOf(node.loc!), certain: reached, args: argsRead };
    if ((name === 'pal' || name === 'palt') && node.elsewhere) {
      calls.push(call);
      continue;
    }
    const first = merged.get(place);
    if (first) {
      first.certain &&= reached;
      // Where split is a local or under a local _ENV in one reading, it is not sure to be PICO-8's function.
      first.args = first.args.map((arg, k) => arg.split && !argsRead[k].split ? argsRead[k] : arg);
      continue;
    }
    merged.set(place, call);
    calls.push(call);
  }
  for (const [ place, call ] of merged) {
    if (locals.has(place)) {
      call.certain = false;
    }
  }

  const unread = new Set(notPasted);
  const files = [ chunk.block.loc!.start.filename.fileURL ];
  for (const { stmt, resolvedFile } of chunk.includes ?? []) {
    if (!unread.has(stmt) && !files.includes(resolvedFile.fileURL)) {
      files.push(resolvedFile.fileURL);
    }
  }

  const problems: { at: CodeLocation, problem: Incomplete }[] = notPasted.map(({ loc, filename }) => ({ at: loc!.start,
    problem: { kind: 'missing-include', file: loc!.start.filename.fileURL, range: rangeOf(loc!), name: filename } }));
  if (chunk.stopsReading) {
    const { bounds, message } = chunk.stopsReading;
    problems.push({ at: bounds.start, problem: { kind: 'syntax-error', file: bounds.start.filename.fileURL, range: rangeOf(bounds), message } });
  }
  problems.sort((a, b) => order(a.at, b.at));

  return { files, calls, incomplete: problems.map(({ problem }) => problem) };
}

// Every file of the cart has the cart among its carts, also where the includers that cartsOf goes by leave it out, as
// for a cart outside the workspace folders, which no scan lists.
export function cartCodeOf(cart: string, read: CartRead, versionOf: (uri: string) => number | null, cartsOf: (uri: string) => string[]): CartCode {
  return {
    complete: read.incomplete.length === 0,
    incomplete: read.incomplete,
    files: read.files.map(uri => ({ uri, version: versionOf(uri), carts: uri === cart ? [ cart ] : byPath([ ...cartsOf(uri), cart ]) })),
    calls: read.calls,
  };
}

export function notRead(message: string): CartCode {
  return { complete: false, incomplete: [{ kind: 'not-read', message }], files: [], calls: [] };
}

// The .p8 files that include the file: those whose #include lines name it or name a file that includes it, and so on
// up, through .p8 files too. PICO-8 reports an #include in an included file as an error and does not follow it, but the
// cart that such a line leads to is still the one the file is written for.
export function includingCarts(file: string, includers: (uri: string) => string[]): string[] {
  const found = new Set<string>();
  for (const queue = [ ...includers(file) ]; queue.length > 0;) {
    const uri = queue.pop()!;
    if (uri !== file && !found.has(uri)) {
      found.add(uri);
      queue.push(...includers(uri));
    }
  }
  return byPath([ ...found ].filter(hasP8Extension));
}

function byPath(uris: string[]): string[] {
  return [ ...new Set(uris) ].sort((a, b) => compareStrings(fileURLToPath(a), fileURLToPath(b)));
}

// Where PICO-8 has read a node to its end. A node that runs from one file into another has the end of its loc in the file
// it starts in, and its other parts in elsewhere.
function endOf(node: ASTNode, order: (a: CodeLocation, b: CodeLocation) => number): CodeLocation {
  let end = node.loc!.end;
  for (const part of node.elsewhere ?? []) {
    if (order(part.end, end) > 0) {
      end = part.end;
    }
  }
  return end;
}

function argOf(arg: Expression, at: Place): Arg {
  // An argument that starts in another file than the call has its range there, not in the call's file.
  const value = arg.loc!.start.filename === at.file ? valueOf(arg, at.notPasted) : undefined;
  return value === undefined ? { range: rangeOf(arg.loc!) } : { range: rangeOf(arg.loc!), value };
}

// pal also takes a table of colours (m5 §2), and the table split makes of a string (m5 §4). Lua passes on every value
// of a last argument that is a call or ..., so arguments after it may be present; parentheses keep only the first, and
// PICO-8's split gives only one.
function palArg(arg: Expression, last: boolean, at: Place): Arg {
  const plain = argOf(arg, at);
  if (arg.type === 'TableConstructorExpression' && inOneFile(arg, at)) {
    return { ...plain, table: tableItems(arg, at) };
  }
  const split = splitOf(arg, at);
  if (split) {
    return { ...plain, split };
  }
  const spreads = last && !arg.parens && (arg.type === 'CallExpression' || arg.type === 'StringCallExpression'
    || arg.type === 'TableCallExpression' || arg.type === 'VarargLiteral');
  return spreads ? { ...plain, spreads: true } : plain;
}

// palt makes a colour transparent where its second argument is anything but false or nil (m6-palt). A literal is one
// token, which holds no #include line, so it needs only to start in the call's file, as argOf asks of a value.
function paltArg(arg: Expression, at: Place): Arg {
  const plain = argOf(arg, at);
  if (arg.loc!.start.filename !== at.file) {
    return plain;
  }
  return arg.type === 'BooleanLiteral' ? { ...plain, truth: arg.value } : arg.type === 'NilLiteral' ? { ...plain, truth: false } : plain;
}

// Whether all of the node's text is in the call's file, with no #include line in it. The reader replaces the whole range
// of a table or split argument, which would otherwise leave text in another file or take the line in.
function inOneFile(node: ASTNode, at: Place): boolean {
  return node.loc!.start.filename === at.file && inItsFile(node, at.notPasted);
}

// Whether all of the node's text is in the file it starts in, with no #include line in it. elsewhere marks a node that
// runs into another file or holds the line of a file pasted in, and notPasted holds the lines of the files that are not.
function inItsFile(node: ASTNode, notPasted: IncludeStatement[]): boolean {
  return !node.elsewhere && !notPasted.some(({ loc }) => boundsContain(node.loc!, loc!));
}

// The items as written. pal's own reading of keys and values, such as a key taken & 15 (m5 §2), is the reader's to apply.
function tableItems(table: TableConstructorExpression, at: Place): TableItem[] {
  let places = 0;
  const items: TableItem[] = [];
  for (const field of table.fields) {
    if (field.type === 'Whitespace') {
      continue;
    }
    const key = field.type === 'TableValue' ? ++places : field.type === 'TableKey' ? valueOf(field.key, at.notPasted) : undefined;
    const value = valueOf(field.value, at.notPasted);
    items.push({ positional: field.type === 'TableValue', ...(key === undefined ? {} : { key }), range: rangeOf(field.value.loc!),
      ...(value === undefined ? {} : { value }) });
  }
  return items;
}

// The forms of PICO-8's split that are read: split"s", split(s), split(s, sep) and split(s, sep, convert), where s is a
// string literal, sep one of one character, which separates whatever it is, a digit too, and convert true or false. A
// character is the text of one byte, which the lexer holds as two UTF-16 units for some glyphs (P8SCII_TEXT).
// With false split keeps the items strings, which pal reads as it reads the numbers split makes of them (m5 §5). With
// a number as sep split cuts the string into groups of that many characters (m5 §5); a palette is unlikely to be
// written so, and that form is not read.
// The lexer keeps a string's value and not where each character of it is written, so an item's range is its text only
// where the string is on one line and written as its value; an escape, a \z or the line break Lua skips after [[ makes
// each item's range the whole string.
function splitOf(arg: Expression, at: Place): Split | undefined {
  if (arg.type !== 'StringCallExpression' && arg.type !== 'CallExpression') {
    return undefined;
  }
  const given = argumentsOf(arg);
  const [ string, separator, convert ] = given;
  if (arg.base.type !== 'Identifier' || arg.base.name !== 'split' || at.reach(arg.base, true) !== true || !inOneFile(arg, at)
    || given.length === 0 || given.length > 3 || string.type !== 'StringLiteral'
    || (separator && (separator.type !== 'StringLiteral' || !P8SCII_TEXT.includes(separator.value)))
    || (convert && convert.type !== 'BooleanLiteral')) {
    return undefined;
  }
  const { raw, value, loc } = string;
  // A quote, or a long bracket such as [[ or [==[, which the closing one matches in length.
  const delimiter = raw.startsWith('[') ? raw.indexOf('[', 1) + 1 : 1;
  const inPlace = loc!.start.line === loc!.end.line && raw.slice(delimiter, raw.length - delimiter) === value;
  const { line, character } = rangeOf(loc!).start;
  const position = (offset: number) => ({ line, character: character + delimiter + offset });
  const separatorValue = separator ? separator.value : ',';
  return {
    separator: separatorValue,
    items: splitItems(value, separatorValue).map(item => ({
      range: inPlace ? { start: position(item.start), end: position(item.end) } : rangeOf(loc!),
      ...(item.value === undefined ? {} : { value: item.value }),
    })),
  };
}

// The texts between the separators, the last included, with their offsets in the text and the number pal gets from
// each: the number tonum reads from it, or 0 where tonum reads none (m5 §5). Every item counts, so a list that ends
// with a separator and a line break sets one colour more, to 0. tonum skips spaces, tabs, line feeds and carriage
// returns around the number, which is one + or - or none, then decimal digits with an optional point and an optional
// exponent, or 0x or 0X and hexadecimal digits with an optional point, or 0b or 0B and binary digits with an optional
// point, with a digit at least. The number is read into 16.16 and negated as a literal of the code is, and it wraps
// whatever its size and however it is written; an exponent scales the exact decimal. Anything else is 0: an empty item,
// one of blanks, a blank inside, two signs, a letter. Two kinds of item have no value, so that a reader does not show a
// colour PICO-8 may not set. One holds a character whose reading is not measured: one below U+0020 other than a tab, a
// line feed and a carriage return, or one above U+007E. The other is a number of more digits or a greater size than a
// double holds without loss, with 16 bits for its fraction: a decimal with more than 15 digits, a hexadecimal number
// with more than 13, a binary one with more than 52, or any number whose size is 2^36 or more, such as 1e400, which
// PICO-8 reads as 0.
function splitItems(text: string, separator: string): { start: number, end: number, value?: number }[] {
  let start = 0;
  return text.split(separator).map(part => {
    const item = { start, end: start + part.length };
    start = item.end + separator.length;
    const value = itemValue(part);
    return value === undefined ? item : { ...item, value };
  });
}

// The point stands in a group with the digits after it, so that a run of digits matches in one way only, and an item
// that is no number is rejected in time proportional to its length.
const NUMBER = /^([+-]?)(?:0[xX]([0-9a-fA-F]*(?:\.[0-9a-fA-F]*)?)|0[bB]([01]*(?:\.[01]*)?)|([0-9]*(?:\.[0-9]*)?)([eE][+-]?[0-9]+)?)$/;
const UNMEASURED = /[^ -~\t\n\r]/;
// The most digits of a mantissa that a double holds without loss, by base.
const MOST_DIGITS = new Map([[ 10, 15 ], [ 16, 13 ], [ 2, 52 ]]);

// An item's value by the rule of splitItems.
function itemValue(item: string): number | undefined {
  if (UNMEASURED.test(item)) {
    return undefined;
  }
  // With no other character left, trim takes off exactly the blanks that tonum skips.
  const number = NUMBER.exec(item.trim());
  if (!number) {
    return 0;
  }
  const [ , sign, hex, binary, decimal, exponent ] = number;
  const [ digits, base ]: [ string, number ] = hex !== undefined ? [ hex, 16 ] : binary !== undefined ? [ binary, 2 ] : [ decimal, 10 ];
  const count = digits.replace('.', '').length;
  if (count === 0) {
    return 0;
  }
  const size = base === 10 ? parseFloat(decimal + (exponent ?? '')) : digitsValue(digits, base);
  if (count > MOST_DIGITS.get(base)! || size >= 2 ** 36) {
    return undefined;
  }
  return sign === '-' ? negated(pico8Number(size)) : pico8Number(size);
}

// Hexadecimal or binary digits with an optional point, which parseInt does not read.
function digitsValue(digits: string, base: number): number {
  const [ whole, fraction = '' ] = digits.split('.');
  return (whole === '' ? 0 : parseInt(whole, base)) + (fraction === '' ? 0 : parseInt(fraction, base) / base ** fraction.length);
}

// Parentheses add no node. A minus and its number on either side of an #include line give no value: the range of the two
// would take the line in, or end with the file the minus is in.
function valueOf(arg: Expression, notPasted: IncludeStatement[]): number | undefined {
  if (arg.type === 'NumericLiteral') {
    return pico8Number(arg.value);
  }
  if (arg.type === 'UnaryExpression' && arg.operator === '-' && arg.argument.type === 'NumericLiteral' && inItsFile(arg, notPasted)) {
    return negated(pico8Number(arg.argument.value));
  }
  return undefined;
}
