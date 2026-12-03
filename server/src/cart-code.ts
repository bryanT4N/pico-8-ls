import { Range } from 'vscode-languageserver/node';
import { Analysis, Reference } from './parser/analysis/model';
import { placeOf } from './parser/analysis/queries';
import { CallExpression, Comment_, Expression, Identifier, isComment, StringCallExpression, TableCallExpression } from './parser/expressions';
import { fileURLToPath, hasP8Extension } from './parser/file-resolver';
import { readingOrder } from './parser/parser';
import { Chunk, IncludeStatement } from './parser/statements';
import { ASTNode, Bounds, boundsContain, CodeLocation } from './parser/types';
import { compareStrings } from './parser/util';
import { ASTVisitor } from './parser/visitor';
import { rangeOf } from './ranges';

// What other extensions learn of a cart's code: the calls of the nine API functions that take a sprite, a map cell, a
// sound or a music pattern, as f(...), f"..." and f{...}. An argument that is a literal number, with one minus and any
// parentheses, has the value PICO-8 reads from it (m2 q2). A string or a table has none: PICO-8 reads a string as the
// number it holds, or else 0, and a table as 0 (m2 q5), and not every string has been measured. A call is certain when
// its name is sure to reach PICO-8's function: nothing in the code assigns the name, and for sfx, music and map, which
// are globals, the call is under no local _ENV and the code does not refer to its global _ENV. The other six are locals
// of the cart's main function, which _ENV does not reach (m2 q1).

export type CallName = 'sfx' | 'music' | 'spr' | 'sspr' | 'fget' | 'fset' | 'mget' | 'mset' | 'map';
export interface Arg { range: Range; value?: number }
// range: the call, or its part in file for a call that runs from one file into another. args: the arguments as written,
// in order, each without its outer parentheses. An argument whose text is not all in file, or holds an #include line,
// has no value, and its range is in the file it starts in.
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

const NAMES: readonly string[] = [ 'sfx', 'music', 'spr', 'sspr', 'fget', 'fset', 'mget', 'mset', 'map' ];
// The three of the nine that are globals of the cart.
const GLOBALS: readonly string[] = [ 'sfx', 'music', 'map' ];

// PICO-8 reads a number into 32 bits, 16 of them for the fraction: it cuts the fraction's bits past those and wraps the
// integer part (m2 q2).
export function pico8Number(value: number): number {
  return (Math.trunc(value * 65536) | 0) / 65536;
}

type Found = { name: CallName, node: CallExpression | StringCallExpression | TableCallExpression, base: Identifier, args: Expression[] };

class CallFinder extends ASTVisitor<void> {
  readonly found: Found[] = [];

  createDefaultScope(): void {
    return;
  }

  override visitCallExpression(node: CallExpression): void {
    this.take(node, node.arguments.filter((arg: Expression | Comment_): arg is Expression => !isComment(arg)));
  }

  override visitStringCallExpression(node: StringCallExpression): void {
    this.take(node, [ node.argument ]);
  }

  override visitTableCallExpression(node: TableCallExpression): void {
    this.take(node, [ node.arguments ]);
  }

  private take(node: Found['node'], args: Expression[]): void {
    if (node.base.type === 'Identifier' && NAMES.includes(node.base.name)) {
      this.found.push({ name: node.base.name as CallName, node, base: node.base, args });
    }
  }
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

  const finder = new CallFinder();
  finder.visit(chunk);
  const stop = chunk.stopsReadingAt;
  // A file pasted in twice is read twice, and its calls are the same text: one call, at its first reading.
  const calls = new Map<string, Call>();
  // The places of the readings whose name is a local's there.
  const locals = new Set<string>();
  for (const { name, node, base, args } of finder.found.sort((a, b) => order(a.node.loc!.start, b.node.loc!.start))) {
    if (stop && order(endOf(node, order), stop) > 0) {
      continue;
    }
    const place = placeOf(node.loc!);
    // Without a reference, nothing shows that the name reaches PICO-8's function.
    const reference = references.get(base.loc!);
    if (reference && reference.symbol.kind !== 'global') {
      locals.add(place);
      continue;
    }
    const certain = reference !== undefined && !reference.symbol.references.some(({ write }) => write)
      && !(GLOBALS.includes(name) && (reference.underLocalEnv || globalEnv));
    const first = calls.get(place);
    if (first) {
      first.certain &&= certain;
      continue;
    }
    const file = node.loc!.start.filename;
    calls.set(place, { name, file: file.fileURL, range: rangeOf(node.loc!), certain, args: args.map(arg => {
      // An argument that starts in another file than the call has its range there, not in the call's file.
      const value = arg.loc!.start.filename === file ? valueOf(arg, notPasted) : undefined;
      return value === undefined ? { range: rangeOf(arg.loc!) } : { range: rangeOf(arg.loc!), value };
    }) });
  }
  for (const [ place, call ] of calls) {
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

  return { files, calls: [ ...calls.values() ], incomplete: problems.map(({ problem }) => problem) };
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

// Parentheses add no node. A minus and its number on either side of an #include line give no value: the range of the two
// would take the line in, or end with the file the minus is in.
function valueOf(arg: Expression, notPasted: IncludeStatement[]): number | undefined {
  if (arg.type === 'NumericLiteral') {
    return pico8Number(arg.value);
  }
  if (arg.type === 'UnaryExpression' && arg.operator === '-' && arg.argument.type === 'NumericLiteral' && !arg.elsewhere
    && !notPasted.some(({ loc }) => boundsContain(arg.loc!, loc!))) {
    // The minus negates the 32 bits and wraps (m2 q2).
    return (-(pico8Number(arg.argument.value) * 65536) | 0) / 65536;
  }
  return undefined;
}
