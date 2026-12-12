import { LanguageClient, Range } from 'vscode-languageclient/node';

// The interface that other extensions get as the exports of bryanT4N.pico-8-ls, of version 3 in PICO-8-LS 0.8.4. Its
// answers come from the server as plain JSON. The types repeat those of server/src/cart-code.ts, whose first comment
// says which calls each version gives, which arguments have a value or a truth and when a call is certain: the client
// and the server are built apart and share no source.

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

// Each function takes a file URI as vscode.Uri.toString() gives it, and every file in its answer is a file URI of that
// form. It answers once the server has scanned the workspace, and rejects when the server fails to answer, as
// when the server stops while answering.
export interface Pico8LsApi {
  apiVersion: 3;
  cartCode(cart: string): Promise<CartCode>;
  // The .p8 files that include the file, directly or through other files, sorted by path.
  cartsIncluding(file: string): Promise<string[]>;
}

export function pico8LsApi(client: LanguageClient): Pico8LsApi {
  // The client throws at a request while it is not running. Each start of the client has a new ready promise, so a call
  // made while the server restarts after a crash waits for the new server, and one made after a start that failed, or
  // after the server stopped for good, rejects.
  const request = async <R>(method: string, uri: string): Promise<R> => {
    await client.onReady();
    return client.sendRequest<R>(method, { uri });
  };
  return {
    apiVersion: 3,
    cartCode: cart => request<CartCode>('pico-8-ls/cartCode', cart),
    cartsIncluding: file => request<string[]>('pico-8-ls/cartsIncluding', file),
  };
}
