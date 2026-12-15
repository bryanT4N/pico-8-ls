import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import { Range } from 'vscode-languageserver/node';
import { Arg, Call, collectCalls } from '../cart-code';
import { analyzeCode } from '../parser/test/test-utils';

const HEAD = 'pico-8 cartridge // http://www.pico-8.com\nversion 42\n__lua__\n';
const name = (uri: string) => uri.slice(uri.lastIndexOf('/') + 1);
const read = (code: string, files: Record<string, string> = {}) => {
  const { chunk, analysis } = analyzeCode(HEAD + code, files);
  return collectCalls(chunk, analysis);
};
// A call as its file, its line counted from 1 as the errors count it, its column, its name with ? when it is not certain,
// and its arguments' values or truths, _ for one with neither.
const show = (call: Call) => `${name(call.file)} ${call.range.start.line + 1}:${call.range.start.character} ${call.name}${call.certain ? '' : '?'}`
  + `(${call.args.map(arg => arg.value ?? arg.truth ?? '_').join(',')})`;
const calls = (code: string, files?: Record<string, string>) => read(code, files).calls.map(show);
const marks = (code: string, files?: Record<string, string>) => read(code, files).calls.map(call => call.name + (call.certain ? '' : '?'));
const problems = (code: string, files?: Record<string, string>) => read(code, files).incomplete.map(item => item.kind === 'not-read' ? item.message
  : `${item.kind} ${name(item.file)} ${item.range.start.line + 1}:${item.range.start.character} ${item.kind === 'syntax-error' ? item.message : item.name}`);
// The text of a range in one-line code.
const textOf = (code: string, range: Range) => code.slice(range.start.character, range.end.character);
// An argument of a pal call as its value; its table as {…} of [k]=v for a literal key, k=v for a place and [_]=v for
// another key, _ for no value; its split as split[separator](values); or _ for none of these; then ... when it spreads.
const shownArg = (arg: Arg) => (arg.value !== undefined ? `${arg.value}`
  : arg.table ? `{${arg.table.map(item => `${item.positional ? item.key : `[${item.key ?? '_'}]`}=${item.value ?? '_'}`).join(',')}}`
    : arg.split ? `split[${arg.split.separator}](${arg.split.items.map(item => item.value ?? '_').join(',')})` : '_')
  + (arg.spreads ? '...' : '');
const palArgs = (code: string, files?: Record<string, string>) => read(code, files).calls.filter(call => call.name === 'pal')
  .map(call => call.args.map(shownArg));
// The arguments of each palt call, each as its value, its truth or _ for neither.
const paltArgs = (code: string, files?: Record<string, string>) => read(code, files).calls.filter(call => call.name === 'palt')
  .map(call => call.args.map(arg => arg.value ?? arg.truth ?? '_'));

describe('the calls of a cart\'s code', () => {
  it('collects the nine calls whose base is a bare name, in the forms f(...), f"..." and f{...}', () => {
    assert.deepStrictEqual(calls('sfx(3) music(1) spr(2) sspr(0,64) fget(5) fset(5,1) mget(1,2) mset(1,2,3) map(0,32)\n'
      + 'sfx"3" sfx{3} o.sfx(1) o:sfx(1) print(1) sfx()'), [
      'main_test_file 4:0 sfx(3)', 'main_test_file 4:7 music(1)', 'main_test_file 4:16 spr(2)', 'main_test_file 4:23 sspr(0,64)',
      'main_test_file 4:34 fget(5)', 'main_test_file 4:42 fset(5,1)', 'main_test_file 4:52 mget(1,2)', 'main_test_file 4:62 mset(1,2,3)',
      'main_test_file 4:74 map(0,32)', 'main_test_file 5:0 sfx(_)', 'main_test_file 5:7 sfx(_)', 'main_test_file 5:41 sfx()' ]);
  });

  it('collects the calls among the values of an assignment past its targets, which Lua evaluates too', () => {
    assert.deepStrictEqual(calls('x = 1, spr(2)\nlocal a = 1, sfx(3)'), [ 'main_test_file 4:7 spr(2)', 'main_test_file 5:13 sfx(3)' ]);
  });

  it('gives the value PICO-8 reads from a literal number: 16.16, wrapped, its fraction cut, with one minus and any parentheses', () => {
    // m2 q2, and the oracle's 4.num.big for 99999.
    const table: [string, number][] = [
      [ '0xffff', -1 ], [ '32767', 32767 ], [ '0x8000', -32768 ], [ '32768', -32768 ], [ '0x7fff.ffff', 32767 + 65535 / 65536 ], [ '65535', -1 ],
      [ '65536', 0 ], [ '0x10000', 0 ], [ '32767.99999', 32767 + 65535 / 65536 ], [ '0x12345', 9029 ], [ '0.1', 6553 / 65536 ], [ '0x1.00008', 1 ],
      [ '0x.00008', 0 ], [ '0.3', 0x4ccc / 65536 ], [ '0x0.ffff8', 65535 / 65536 ], [ '0.6', 0x9999 / 65536 ], [ '0b1.1', 1.5 ], [ '0.7', 0xb333 / 65536 ],
      [ '0b1.01', 1.25 ], [ '1.6', 1 + 0x9999 / 65536 ], [ '0.99999', 65535 / 65536 ], [ '-0x8000', -32768 ], [ '0.999999', 65535 / 65536 ],
      [ '-32768', -32768 ], [ '0.00001', 0 ], [ '-32769', 32767 ], [ '0.00002', 1 / 65536 ], [ '-0x7fff.ffff', -32768 + 1 / 65536 ], [ '0.0000076', 0 ],
      [ '-0xffff', 1 ], [ '-1', -1 ], [ '-0.1', -6553 / 65536 ], [ '-0.999999', -65535 / 65536 ], [ '99999', -31073 ], [ '0B11', 3 ], [ '0x1.8', 1.5 ],
      [ '(3)', 3 ], [ '((3))', 3 ], [ '-(3)', -3 ], [ '(-3)', -3 ],
    ];
    assert.deepStrictEqual(table.map(([ literal ]) => [ literal, read(`sfx(${literal})`).calls[0].args[0].value ]), table);
  });

  it('gives each argument its range without its outer parentheses, and a value only to a literal number', () => {
    const code = 'spr(n, (3), -(4), - -5, "6", {7}, 1+2) sfx"6" sfx{7}';
    assert.deepStrictEqual(read(code).calls.map(call => call.args.map(arg => [ code.slice(arg.range.start.character, arg.range.end.character), arg.value ])), [
      [[ 'n', undefined ], [ '3', 3 ], [ '-(4)', -4 ], [ '- -5', undefined ], [ '"6"', undefined ], [ '{7}', undefined ], [ '1+2', undefined ]],
      [[ '"6"', undefined ]], [[ '{7}', undefined ]]]);
  });

  it('leaves out a call whose name is a local, a parameter or a loop variable there', () => {
    assert.deepStrictEqual(marks('local spr=spr spr(1)\nfunction f(sfx) sfx(2) end\nfor music in all({}) do music(3) end\nfor map=1,2 do map(4) end\nmget(5)'), [ 'mget' ]);
  });

  it('marks a call uncertain where the code assigns or defines its name anywhere, before the call or after it, in any file', () => {
    // m2 q1: the redefinition reaches earlier functions, other tabs and included files.
    assert.deepStrictEqual(calls('spr(1) sfx(2)\nfunction early() spr(3) end\n#include a.lua\nfget(4)', { 'a.lua': 'function spr() end\n' }),
      [ 'main_test_file 4:0 spr?(1)', 'main_test_file 4:7 sfx(2)', 'main_test_file 5:17 spr?(3)', 'main_test_file 7:0 fget(4)' ]);
    assert.deepStrictEqual([ marks('music(1)\nmusic+=1'), marks('map(1)\nmap=nil'), marks('do local _ENV={} function mget() end end\nmget(1)') ],
      [[ 'music?' ], [ 'map?' ], [ 'mget?' ]]);
  });

  it('marks sfx, music and map uncertain under a local _ENV and where the code refers to its global _ENV, and the other six never for _ENV', () => {
    // m2 q1: spr, sspr, fget, fset, mget and mset are locals of the cart's main function.
    assert.deepStrictEqual([
      marks('do local _ENV={} sfx(1) music(2) map(3) spr(4) sspr(5) fget(6) fset(7) mget(8) mset(9) end'),
      marks('function f(_ENV) sfx(1) spr(2) end'), marks('for _ENV in all({}) do map(1) mget(2) end'),
      marks('sfx(1) spr(2)\nx=_ENV'), marks('_ENV.spr=nil\nspr(1) music(2)'),
    ], [[ 'sfx?', 'music?', 'map?', 'spr', 'sspr', 'fget', 'fset', 'mget', 'mset' ], [ 'sfx?', 'spr' ], [ 'map?', 'mget' ], [ 'sfx?', 'spr' ], [ 'spr', 'music?' ]]);
  });

  it('marks a call uncertain whose name has no reference in the analysis given, as in the analysis of another parse', () => {
    const code = HEAD + 'spr(1)';
    assert.deepStrictEqual(collectCalls(analyzeCode(code).chunk, analyzeCode(code).analysis).calls.map(call => call.name + (call.certain ? '' : '?')),
      [ 'spr?' ]);
  });

  it('gives the calls before the first syntax or lexical error in PICO-8\'s reading order, and where that error is', () => {
    const lib = { 'a.lua': 'spr(2)\nx = = 1\nspr(3)' };
    assert.deepStrictEqual([ calls('spr(1)\n#include a.lua\nspr(4)', lib), problems('spr(1)\n#include a.lua\nspr(4)', lib) ],
      [[ 'main_test_file 4:0 spr(1)', 'a.lua 1:0 spr(2)' ], [ 'syntax-error a.lua 2:4 <expression> expected near \'=\'' ]]);
    // An included file is read after the cart's lines above its #include line and before those below it.
    assert.deepStrictEqual(calls('spr(1)\nx = = 1\n#include a.lua', { 'a.lua': 'spr(2)' }), [ 'main_test_file 4:0 spr(1)' ]);
    assert.deepStrictEqual(calls('spr(1)\n#include a.lua\nx = = 1\nspr(3)', { 'a.lua': 'spr(2)' }), [ 'main_test_file 4:0 spr(1)', 'a.lua 1:0 spr(2)' ]);
    // A call that holds the error was not read whole.
    assert.deepStrictEqual(marks('sfx(1) spr(0x1p4) music(2)'), [ 'sfx' ]);
  });

  it('keeps the calls read whole before an error at the end of the file, which Lua reports at the last token it read', () => {
    assert.deepStrictEqual([ calls('function f()\nspr(1)'), problems('function f()\nspr(1)') ],
      [[ 'main_test_file 5:0 spr(1)' ], [ 'syntax-error main_test_file 5:5 \'end\' expected (to close \'function\' at line 4) near \'<eof>\'' ]]);
    assert.deepStrictEqual([ calls('function f()\nspr(1) \n'), calls('sfx(0)\nfunction f()\nspr(1)\nmusic(2)') ],
      [[ 'main_test_file 5:0 spr(1)' ], [ 'main_test_file 4:0 sfx(0)', 'main_test_file 6:0 spr(1)', 'main_test_file 7:0 music(2)' ]]);
    // Lua reads the comment after the last token, and stops there before it comes to the end of the file.
    assert.deepStrictEqual(problems('function f()\nspr(1)\n--[['),
      [ 'syntax-error main_test_file 6:0 unfinished long comment (starting at line 6) near \'<eof>\'' ]);
  });

  it('does not stop at a limit, a goto or label error, a return in the cart or an #include it cannot read', () => {
    const big = `x={${Array.from({ length: 9000 }, (_, k) => k).join(',')}}\n`;
    for (const code of [ big + 'spr(1)', 'goto nowhere\nspr(1)', 'spr(1)\nreturn', '#include nope.lua\nspr(1)' ]) {
      assert.deepStrictEqual(marks(code), [ 'spr' ], code.slice(0, 20));
    }
    assert.deepStrictEqual([ problems(big + 'spr(1)'), problems('goto nowhere\nspr(1)'), problems('spr(1)\nreturn') ], [[], [], []]);
  });

  it('does not stop at too many local variables or upvalues, a break outside a loop or a label defined twice', () => {
    const names = (from: number, n: number) => Array.from({ length: n }, (_, k) => 'u' + (from + k));
    const upvalues = [ 0, 100, 200 ].map(from => `function o${from}()\nlocal ${names(from, 100).join(',')}\n`).join('')
      + `function inner()\nreturn ${names(0, 256).join('+')}\nend\nend\nend\nend\n`;
    for (const [ code, error ] of [[ `local ${names(0, 142).join(',')}\n`, 'too many local variables' ], [ upvalues, 'too many upvalues' ],
      [ 'break\n', 'no loop to break' ], [ '::a::\n::a::\n', 'label \'a\' already defined' ]]) {
      assert.ok(analyzeCode(HEAD + code + 'spr(1)').chunk.errors.some(({ message }) => message.startsWith(error)), error);
      assert.deepStrictEqual([ marks(code + 'spr(1)'), problems(code + 'spr(1)') ], [[ 'spr' ], []], error);
    }
  });

  it('cuts a call by where it is read to its end, and gives no value to an argument whose text is not all in the call\'s file', () => {
    // The call runs from the included file into the cart, past the malformed number there.
    assert.deepStrictEqual([ calls('#include a.lua\n1..2)', { 'a.lua': 'spr(1,' }), calls('sfx(1) spr(1..2) music(2)') ],
      [[], [ 'main_test_file 4:0 sfx(1)' ]]);
    // The argument is in the other file.
    assert.deepStrictEqual([ calls('spr(\n#include a.lua\n)', { 'a.lua': '5' }), calls('spr(\n#include a.lua\n)', { 'a.lua': '-3' }),
      calls('#include a.lua\n5)', { 'a.lua': 'spr(' }) ], [[ 'main_test_file 4:0 spr(_)' ], [ 'main_test_file 4:0 spr(_)' ], [ 'a.lua 1:0 spr(_)' ]]);
    // A minus and its number are on either side of an #include line.
    assert.deepStrictEqual([ calls('spr(-\n#include a.lua\n3)', { 'a.lua': '' }), calls('spr(-\n#include nope.lua\n3)'), calls('spr(-\n3)') ],
      [[ 'main_test_file 4:0 spr(_)' ], [ 'main_test_file 4:0 spr(_)' ], [ 'main_test_file 4:0 spr(-3)' ]]);
  });

  it('lists each #include whose file it does not paste in, and goes on with the rest', () => {
    const code = 'spr(1)\n#include nope.lua\n#include x.p8:3\nspr(2)';
    assert.deepStrictEqual([ marks(code, { 'x.p8': HEAD + 'sfx(9)' }), problems(code, { 'x.p8': HEAD + 'sfx(9)' }) ], [[ 'spr', 'spr' ],
      [ 'missing-include main_test_file 5:0 nope.lua', 'missing-include main_test_file 6:0 x.p8:3' ]]);
  });

  it('lists the calls in reading order, and a call of a file pasted in twice once, certain only where every reading is', () => {
    assert.deepStrictEqual(calls('spr(1)\n#include a.lua\nspr(3)', { 'a.lua': 'spr(2)' }),
      [ 'main_test_file 4:0 spr(1)', 'a.lua 1:0 spr(2)', 'main_test_file 6:0 spr(3)' ]);
    assert.deepStrictEqual(calls('#include a.lua\ndo local _ENV={}\n#include a.lua\nend', { 'a.lua': 'sfx(1) spr(2)\n' }), [ 'a.lua 1:0 sfx?(1)', 'a.lua 1:7 spr(2)' ]);
    // A reading where the name is a local's leaves the call uncertain, and one that every reading leaves out is not listed.
    const lib = { 'a.lua': 'spr(1)' };
    assert.deepStrictEqual([ calls('do local spr=print\n#include a.lua\nend\n#include a.lua', lib),
      calls('#include a.lua\ndo local spr=print\n#include a.lua\nend', lib), calls('local spr=print\n#include a.lua\n#include a.lua', lib) ],
    [[ 'a.lua 1:0 spr?(1)' ], [ 'a.lua 1:0 spr?(1)' ], []]);
  });

  it('lists the cart, then each file it pastes in, once, in reading order', () => {
    assert.deepStrictEqual(read('#include b.lua\n#include a.lua\n#include b.lua\n#include nope.lua\n#include x.p8:3', { 'a.lua': '', 'b.lua': '', 'x.p8': HEAD })
      .files.map(name), [ 'main_test_file', 'b.lua', 'a.lua' ]);
  });
});

describe('the pal calls of a cart\'s code', () => {
  it('reports pal calls, which only a local named pal leaves out and only a write to the name makes uncertain, as for spr', () => {
    // m5 §4: _ENV does not reach pal, and a local named pal hides it.
    assert.deepStrictEqual([
      marks('pal(1,129,1) pal{1} pal"1" pal()'),
      marks('do local _ENV={} pal(1,129,1) end\nfunction f(_ENV) pal(2,130,1) end\nx=_ENV'),
      marks('local pal=print pal(1,129,1)\nfunction g(pal) pal(2) end'),
      marks('pal(1,129,1)\nfunction pal() end'), marks('pal(1,129,1)\npal+=1'),
    ], [[ 'pal', 'pal', 'pal', 'pal' ], [ 'pal', 'pal' ], [], [ 'pal?' ], [ 'pal?' ]]);
  });

  it('gives pal\'s arguments as the other calls give theirs, and marks a last argument that is a call or ... outside parentheses', () => {
    assert.deepStrictEqual(palArgs('pal(1,129,1) pal(2,-3,1) pal(5,131.5,1) pal(c,"131",1) pal(1,(f()),1) pal(t,f(),1)'),
      [[ '1', '129', '1' ], [ '2', '-3', '1' ], [ '5', '131.5', '1' ], [ '_', '_', '1' ], [ '1', '_', '1' ], [ '_', '_', '1' ]]);
    assert.deepStrictEqual(palArgs('pal(1,f()) pal(f()) pal(1,2,o:p()) pal(t,g"1") pal{1} function h(...) pal(1,...) end'),
      [[ '1', '_...' ], [ '_...' ], [ '1', '2', '_...' ], [ '_', '_...' ], [ '{1=1}' ], [ '1', '_...' ]]);
    // Parentheses keep only the first value, and a call with a table as its argument gives all of its values.
    assert.deepStrictEqual(palArgs('pal(1,(f())) function h(...) pal(1,(...)) end pal(1,f{})'), [[ '1', '_' ], [ '1', '_' ], [ '1', '_...' ]]);
    // Lua passes on a call's values wherever its text is, also in an included file.
    assert.deepStrictEqual(palArgs('pal(1,\n#include a.lua\n)', { 'a.lua': 'f()' }), [[ '1', '_...' ]]);
    // The nine calls of apiVersion 1 get no new field.
    assert.deepStrictEqual(read('spr({1},f()) sfx"1" map{}').calls.map(call => call.args.map(arg => Object.keys(arg))),
      [[[ 'range' ], [ 'range' ]], [[ 'range' ]], [[ 'range' ]]]);
  });

  it('gives the items of a table given to pal, each with its place or literal [k] as its key, and its value', () => {
    // m5 §2 and §4.
    const places = (values: number[]) => values.map((value, k) => `${k + 1}=${value}`).join(',');
    assert.deepStrictEqual(palArgs('pal({[0]=128,129,130},1) pal({1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,140},1) pal({[3]=131,[20]=5},1)\n'
      + 'pal({129,130}) pal({[0]=128,[1]=129,130},1) pal({129,130},1,7)'), [
      [ '{[0]=128,1=129,2=130}', '1' ], [ `{${places([ 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 140 ])}}`, '1' ],
      [ '{[3]=131,[20]=5}', '1' ], [ '{1=129,2=130}' ], [ '{[0]=128,[1]=129,1=130}', '1' ], [ '{1=129,2=130}', '1', '7' ]]);
    // A key or value that is not a literal number has none, and a positional item keeps its place.
    assert.deepStrictEqual(palArgs('pal({[-1]=2,[(3)]=-(4),[0x10]=5,[i]=6,x=7,["8"]=9,c,"11",{12},f()},1)'),
      [[ '{[-1]=2,[3]=-4,[16]=5,[_]=6,[_]=7,[_]=9,1=_,2=_,3=_,4=_}', '1' ]]);
    const code = 'pal({ [0]=(128), 129 ; x=7 },1)';
    const [ table ] = read(code).calls[0].args;
    assert.deepStrictEqual([ textOf(code, table.range), table.table?.map(item => textOf(code, item.range)) ],
      [ '{ [0]=(128), 129 ; x=7 }', [ '128', '129', '7' ]]);
  });

  it('gives a table as not literal when its text is not all in the call\'s file or holds an #include line', () => {
    // The Toolbox replaces the whole argument, which must not take an #include line in.
    assert.deepStrictEqual([ palArgs('pal({1,\n#include a.lua\n},1)', { 'a.lua': '2,' }), palArgs('pal({1,\n#include nope.lua\n2},1)') ],
      [[[ '_', '1' ]], [[ '_', '1' ]]]);
    // A table in another file than the call has its ranges in that file, not in the call's.
    assert.deepStrictEqual(palArgs('pal(\n#include a.lua\n,1)', { 'a.lua': '{1,2}' }), [[ '_', '1' ]]);
  });

  it('reads a split string given to pal as PICO-8 0.2.7 does: hex, a leading space and a minus, an empty item or one without a digit as 0, another separator', () => {
    // m5 §4, and m5 §2 for the third line.
    assert.deepStrictEqual(palArgs('pal(split"129,0x82,-3, 4,,5",1) pal(split("1;130;3",";"),1) pal(split"a,131",1)\n'
      + 'pal(split"1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,140",1)\npal(split"129,132,131,4,5,6,7,3,137,9,11,133,13,128,10",1)'), [
      [ 'split[,](129,130,-3,4,0,5)', '1' ], [ 'split[;](1,130,3)', '1' ], [ 'split[,](0,131)', '1' ],
      [ 'split[,](1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,140)', '1' ], [ 'split[,](129,132,131,4,5,6,7,3,137,9,11,133,13,128,10)', '1' ]]);
    assert.deepStrictEqual(palArgs('pal(split("129,130",",",false),1)'), [[ 'split[,](129,130)', '1' ]]);
  });

  it('reads a split item in hex of either case, with blanks, a sign, leading zeros, a fraction, binary digits or an exponent, wraps it into 16.16, and gives 0 to one that is no number, a last one of blanks or nothing too', () => {
    // m5 §5.
    assert.deepStrictEqual(palArgs('pal(split"0xff,0X1F,-0x10, -2,007,-32768,32767, ,-,abc",1)\n'
      + 'pal(split"4 ,1.5,0b11,1e3,0x,12a,--1,\t1,32768,0xffff,-32769",1) pal(split"1,2,",1) pal(split"",1)'), [
      [ 'split[,](255,31,-16,-2,7,-32768,32767,0,0,0)', '1' ], [ 'split[,](4,1.5,3,1000,0,0,0,1,-32768,-1,32767)', '1' ],
      [ 'split[,](1,2,0)', '1' ], [ 'split[,](0)', '1' ]]);
    // Blanks around an item are skipped, so an item of spaces, tabs or line breaks only is 0, as an empty one is: a list
    // that ends with a separator and a line break sets one colour more.
    assert.deepStrictEqual(palArgs('pal(split"1, ",1) pal(split" ",1)'), [[ 'split[,](1,0)', '1' ], [ 'split[,](0)', '1' ]]);
    assert.deepStrictEqual(palArgs('pal(split"1,2,\t",1) pal(split[[\n129,130,\n]],1) pal(split"1,\\r",1)'),
      [[ 'split[,](1,2,0)', '1' ], [ 'split[,](129,130,0)', '1' ], [ 'split[,](1,0)', '1' ]]);
  });

  it('reads each item of a split string as tonum does: blanks around it, a sign, a point, an exponent, hex and binary', () => {
    // m5 §5.
    assert.deepStrictEqual(palArgs('pal(split" 129 ,\\t130\\t,+131,-3",1) pal(split"129.5,129.,.5,-0.5,0x81.8,0x.8,0b1.1,0b.1",1)\n'
      + 'pal(split"1e2,1E2,1e+2,1.5e1,5.e1,.5e1,5e-1,3e4",1) pal(split"0x8A,0X81,0x1e2,+0x10,-0x10,0b10000001,0B11,007",1)\n'
      + 'pal(split"32768,-32769,65536,0xffff,0x10000,0.00001,-0",1)'), [
      [ 'split[,](129,130,131,-3)', '1' ], [ 'split[,](129.5,129,0.5,-0.5,129.5,0.5,1.5,0.5)', '1' ],
      [ 'split[,](100,100,100,15,50,5,0.5,30000)', '1' ], [ 'split[,](138,129,482,16,-16,129,3,7)', '1' ],
      [ 'split[,](-32768,32767,0,-1,0,0,0)', '1' ]]);
    // A list written over lines of its own: the line breaks around an item are blanks.
    assert.deepStrictEqual(palArgs('pal(split[[\n129,\n130\n]],1)'), [[ 'split[,](129,130)', '1' ]]);
  });

  it('gives 0 to an item that tonum does not read, the last one included', () => {
    // m5 §5: pal takes what is not a number as 0, and every item counts.
    const zeros = (count: number) => `split[,](${Array(count).fill(0).join(',')})`;
    assert.deepStrictEqual(palArgs('pal(split"1 29,- 129,+ 1,1e 2,0x 81,--1,-+1,1e,e2,1e+,1e2.5,1.2.3,.,+,-",1)\n'
      + 'pal(split"0x,0b,0b2,0x1G,0x-1,0x8.8.8,0x1p4,0x1.8p1,0x1e+2,0b101e1,1_29,12a,00x81,inf,nan,nil,true,a",1)'),
    [[ zeros(15), '1' ], [ zeros(18), '1' ]]);
    assert.deepStrictEqual(palArgs('pal(split"129,130,",1) pal(split"129, ",1) pal(split"",1) pal(split" ",1) pal(split"129,130,\\t",1)\n'
      + 'pal(split[[\n129,130,\n]],1)'), [
      [ 'split[,](129,130,0)', '1' ], [ 'split[,](129,0)', '1' ], [ 'split[,](0)', '1' ], [ 'split[,](0)', '1' ], [ 'split[,](129,130,0)', '1' ],
      [ 'split[,](129,130,0)', '1' ]]);
  });

  it('wraps a number written with an exponent as any other, and gives an item no value only where it holds a character outside those measured or a number past what a double holds without loss', () => {
    // m5 §5: an exponent scales the exact decimal, and 1e400, which PICO-8 reads as 0, is past what a double holds.
    assert.deepStrictEqual(palArgs('pal(split"1e5,4e4,-4e4,3.2768e4,1e10,1.1e1,0.0001e4,40000e-1",1)'),
      [[ 'split[,](-31072,-25536,25536,-32768,-7168,11,1,4000)', '1' ]]);
    assert.deepStrictEqual(palArgs('pal(split"1e400,1e11,1234567890123456,0x12345678901234,12\\v,\\1281,130",1)'),
      [[ 'split[,](_,_,_,_,_,_,130)', '1' ]]);
  });

  it('reads a split with a digit as its separator and with true or false as its third argument, and no other third argument', () => {
    // m5 §5.
    assert.deepStrictEqual(palArgs('pal(split("1295131","5"),1) pal(split("129,130",",",false),1) pal(split("0x81,a",",",true),1)\n'
      + 'pal(split("129131",3),1) pal(split("1,2",",",x),1) pal(split("1,2",",",0),1) pal(split("1,2",",",false,1),1)'), [
      [ 'split[5](129,131)', '1' ], [ 'split[,](129,130)', '1' ], [ 'split[,](129,0)', '1' ],
      [ '_', '1' ], [ '_', '1' ], [ '_', '1' ], [ '_', '1' ]]);
  });

  it('gives each item of a split string its place in the string, or the whole string where the string\'s text is not its value', () => {
    const code = 'pal(split"129,0x82,-3, 4,,5",1) pal(split([[1;2]],";"),1)';
    const [ first, second ] = read(code).calls.map(call => call.args[0]);
    assert.deepStrictEqual([ textOf(code, first.range), first.split?.items.map(item => textOf(code, item.range)),
      textOf(code, second.range), second.split?.items.map(item => textOf(code, item.range)) ],
    [ 'split"129,0x82,-3, 4,,5"', [ '129', '0x82', '-3', ' 4', '', '5' ], 'split([[1;2]],";")', [ '1', '2' ]]);
    // An item's place, its line too; and a string on two lines gives the whole string, also where its text is its value,
    // as with LF line breaks.
    const at = (line: number, from: number, to: number) => ({ start: { line, character: from }, end: { line, character: to } });
    assert.deepStrictEqual(read('x=1\npal(split"7,8",1)').calls[0].args[0].split?.items,
      [{ range: at(4, 10, 11), value: 7 }, { range: at(4, 12, 13), value: 8 }]);
    const twoLines = { start: { line: 3, character: 9 }, end: { line: 4, character: 3 } };
    assert.deepStrictEqual(read('pal(split[[1,\n2]],1)').calls[0].args[0].split?.items, [{ range: twoLines, value: 1 }, { range: twoLines, value: 2 }]);
    // An escape, and a long string that starts with a line break, which Lua skips.
    const escaped = 'pal(split"1\\x2c2",1)';
    assert.deepStrictEqual(read(escaped).calls[0].args[0].split?.items.map(item => [ item.value, textOf(escaped, item.range) ]),
      [[ 1, '"1\\x2c2"' ], [ 2, '"1\\x2c2"' ]]);
    const whole = { start: { line: 3, character: 9 }, end: { line: 4, character: 5 } };
    assert.deepStrictEqual(read('pal(split[[\n1,2]],1)').calls[0].args[0].split?.items, [{ range: whole, value: 1 }, { range: whole, value: 2 }]);
    // A long bracket of a level above 0, whose delimiters are longer.
    const level = 'pal(split[=[1,2]=],1)';
    assert.deepStrictEqual(read(level).calls[0].args[0].split?.items.map(item => textOf(level, item.range)), [ '1', '2' ]);
  });

  it('reads only PICO-8\'s split, by the rule of sfx, on a string literal with a one-character separator, and else gives the argument as not literal', () => {
    // m5 §4: split is a global, which a local _ENV hides, while pal stays PICO-8's there.
    assert.deepStrictEqual([
      palArgs('pal(split"1",1) pal(split("1"),1) pal(split(("1;2"),";"),1)'),
      palArgs('local split=split pal(split"1",1)'), palArgs('do local _ENV={} pal(split"1",1) end'),
      palArgs('pal(split"1",1)\nx=_ENV'), palArgs('pal(split"1",1)\nfunction split() end'),
      palArgs('pal(split("12",1),1) pal(split("1",""),1) pal(split("1",",,"),1) pal(split(s),1) pal(split("1",sep),1) pal(split"1"..x,1) pal(o.split"1",1)\n'
        + 'pal(split(),1)'),
    ], [
      [[ 'split[,](1)', '1' ], [ 'split[,](1)', '1' ], [ 'split[;](1,2)', '1' ]],
      [[ '_', '1' ]], [[ '_', '1' ]], [[ '_', '1' ]], [[ '_', '1' ]],
      [[ '_', '1' ], [ '_', '1' ], [ '_', '1' ], [ '_', '1' ], [ '_', '1' ], [ '_', '1' ], [ '_', '1' ], [ '_', '1' ]],
    ]);
    // A digit separates as any other character does (m5 §5).
    assert.deepStrictEqual(palArgs('pal(split("10203","0"),1)'), [[ 'split[0](1,2,3)', '1' ]]);
    // So does a character of one byte that the lexer holds as two UTF-16 units, as it holds byte 130.
    assert.deepStrictEqual(palArgs('pal(split("1\\1302","\\130"),1)'), [[ 'split[\u{1f431}](1,2)', '1' ]]);
    // split gives one value, so a split as the last argument does not spread.
    assert.deepStrictEqual([ marks('do local _ENV={} pal(split"1",1) end'), palArgs('pal(split"1,2")') ], [[ 'pal' ], [[ 'split[,](1,2)' ]]]);
    // A split that is not read is a call like any other, which may give more values.
    assert.deepStrictEqual([ palArgs('pal(1,split(s))'), palArgs('local split=f pal(1,split"1")') ], [[[ '1', '_...' ]], [[ '1', '_...' ]]]);
  });

  it('gives a split as not literal when its text is not all in the call\'s file, and where a reading of a file pasted in twice has another split', () => {
    assert.deepStrictEqual([ palArgs('pal(split(\n#include a.lua\n),1)', { 'a.lua': '"1,2"' }), palArgs('pal(split(\n#include nope.lua\n"1"),1)') ],
      [[[ '_', '1' ]], [[ '_', '1' ]]]);
    assert.deepStrictEqual(palArgs('pal(\n#include a.lua\n,1)', { 'a.lua': 'split"1,2"' }), [[ '_', '1' ]]);
    const lib = { 'a.lua': 'pal(split"1,2",1)\n' };
    assert.deepStrictEqual([ palArgs('#include a.lua\n#include a.lua', lib), palArgs('#include a.lua\ndo local split=print\n#include a.lua\nend', lib),
      palArgs('do local _ENV={}\n#include a.lua\nend\n#include a.lua', lib) ], [[[ 'split[,](1,2)', '1' ]], [[ '_', '1' ]], [[ '_', '1' ]]]);
  });

  it('lists each reading of a pal call that a file pasted in twice leaves open as a call of its own, as its last arguments differ', () => {
    const twice = (end1: string, end2: string) => `#include a.lua\n${end1}\n#include a.lua\n${end2}`;
    assert.deepStrictEqual([
      palArgs(twice(')', ',1)'), { 'a.lua': 'pal(1,129' }), palArgs(twice(')', '+1)'), { 'a.lua': 'pal(1,129,0' }),
      palArgs(twice(')', '1,129,1)'), { 'a.lua': 'pal(' }), palArgs(twice(')', ',1)'), { 'a.lua': 'pal({1,2}' }),
    ], [
      [[ '1', '129' ], [ '1', '129', '_' ]], [[ '1', '129', '0' ], [ '1', '129', '_' ]], [[], [ '_', '_', '_' ]],
      [[ '{1=1,2=2}' ], [ '{1=1,2=2}', '_' ]],
    ]);
    // Both stand at the call's place in the file, each certain by its own reading, and a reading where pal is a local is
    // left out as a local's call is.
    assert.deepStrictEqual([ calls(twice(')', ',1)'), { 'a.lua': 'pal(1,129' }),
      calls('#include a.lua\n)\ndo local pal=print\n#include a.lua\n,1)\nend', { 'a.lua': 'pal(1,129' }) ],
    [[ 'a.lua 1:0 pal(1,129)', 'a.lua 1:0 pal(1,129,_)' ], [ 'a.lua 1:0 pal(1,129)' ]]);
    // The nine calls of apiVersion 1 are listed once, as that version lists them.
    assert.deepStrictEqual(calls(twice('2)', '3)'), { 'a.lua': 'spr(1,' }), [ 'a.lua 1:0 spr(1,_)' ]);
  });
});

describe('the palt calls of a cart\'s code', () => {
  it('reports palt calls with their places, certain as spr\'s are also under a local _ENV, with the values of literal numbers and the truths of literal true, false and nil', () => {
    // m6-palt: palt makes a colour transparent where its second argument is anything but false or nil, so the two read alike.
    assert.deepStrictEqual(calls('palt(14,true) palt(3,false) palt(3,nil) palt(3,0)\npalt(-1) palt(0x8000) palt() palt(c,t) palt("14",true)\n'
      + 'do local _ENV={} function f() palt(3,true) sfx(1) end end\nfunction g(_ENV) palt(3,true) end'), [
      'main_test_file 4:0 palt(14,true)', 'main_test_file 4:14 palt(3,false)', 'main_test_file 4:28 palt(3,false)', 'main_test_file 4:40 palt(3,0)',
      'main_test_file 5:0 palt(-1)', 'main_test_file 5:9 palt(-32768)', 'main_test_file 5:22 palt()', 'main_test_file 5:29 palt(_,_)',
      'main_test_file 5:39 palt(_,true)', 'main_test_file 6:30 palt(3,true)', 'main_test_file 6:43 sfx?(1)', 'main_test_file 7:17 palt(3,true)' ]);
  });

  it('leaves out a palt call whose name is a local and marks it uncertain where the code writes the name, as for spr', () => {
    assert.deepStrictEqual([ marks('local palt=print palt(1)\nfunction h(palt) palt(2) end'), marks('palt(1)\nfunction palt() end'), marks('palt(1)\npalt=nil') ],
      [[], [ 'palt?' ], [ 'palt?' ]]);
  });

  it('gives a truth to a literal true, false or nil without its parentheses, and none to another argument or one not in the call\'s file', () => {
    assert.deepStrictEqual(paltArgs('palt(3,(true)) palt((3),(nil)) palt(3,{}) palt(3,"") palt(3,not nil) palt(true) palt(nil,false) palt"14" palt{}'),
      [[ 3, true ], [ 3, false ], [ 3, '_' ], [ 3, '_' ], [ 3, '_' ], [ true ], [ false, false ], [ '_' ], [ '_' ]]);
    assert.deepStrictEqual([ paltArgs('palt(3,\n#include a.lua\n)', { 'a.lua': 'true' }), paltArgs('palt(\n#include a.lua\n,nil)', { 'a.lua': 'false' }) ],
      [[[ 3, '_' ]], [[ '_', false ]]]);
    assert.deepStrictEqual(read('palt(14,true)').calls[0].args.map(arg => Object.keys(arg)), [[ 'range', 'value' ], [ 'range', 'truth' ]]);
  });

  it('gives a truth to no argument of another call', () => {
    assert.deepStrictEqual(read('spr(true) pal(1,nil) sfx(false)').calls.map(call => call.args.map(arg => Object.keys(arg))),
      [[[ 'range' ]], [[ 'range', 'value' ], [ 'range' ]], [[ 'range' ]]]);
  });

  it('lists a palt call of a file pasted in twice once, certain only where every reading is, and each reading of one that runs out of the file as a call of its own, as pal\'s', () => {
    // m6 design 2.3: palt is read as pal is. The readings of palt(3 below are palt(3) and palt(3,true), whose true is not in
    // the call's file; listed once, as its first reading, the call would read as setting all 16 colours.
    const lib = { 'a.lua': 'palt(3,true)\n' };
    assert.deepStrictEqual([ calls('#include a.lua\n#include a.lua', lib), calls('#include a.lua\ndo local palt=print\n#include a.lua\nend', lib),
      calls('#include a.lua\n)\n#include a.lua\n,true)', { 'a.lua': 'palt(3' }) ],
    [[ 'a.lua 1:0 palt(3,true)' ], [ 'a.lua 1:0 palt?(3,true)' ], [ 'a.lua 1:0 palt(3)', 'a.lua 1:0 palt(3,_)' ]]);
  });
});

// The client and the server share no source, so the client's interface repeats the wire types and the request names.
describe('the interface the client exports', () => {
  const source = (file: string) => fs.readFileSync(path.join(__dirname, '../../..', file), 'utf8').replace(/\r\n/g, '\n');

  it('repeats the server\'s wire types, comments included, and sends the two requests the server answers after its scans', () => {
    const wireTypes = (text: string) => /^export type CallName [\s\S]*?^export interface CartCode .*$/m.exec(text)?.[0];
    const client = source('client/src/api.ts');
    assert.ok(wireTypes(client));
    assert.deepStrictEqual(client.match(/apiVersion: \d+/g), [ 'apiVersion: 3', 'apiVersion: 3' ]);
    assert.strictEqual(wireTypes(client), wireTypes(source('server/src/cart-code.ts')));
    const sent = client.match(/(?<=request<[^>]*>\(')[^']+/g);
    assert.strictEqual(sent?.length, 2);
    assert.deepStrictEqual(sent, source('server/src/server.ts').match(/(?<=connection\.onRequest\(')[^']+(?=', afterScans\()/g));
  });
});
