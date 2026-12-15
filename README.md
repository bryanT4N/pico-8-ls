<div align="center">

<img src="img/icon.png" alt="" width="128">

# PICO-8 Lua Language Server

English ｜ [简体中文](README.zh-CN.md)

[![VS Code 1.63+](https://img.shields.io/badge/VS_Code-1.63%2B-007ACC)](https://code.visualstudio.com/)
[![license MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

</div>

PICO-8 Lua Language Server (PICO-8-LS) is a Visual Studio Code extension for the Lua of PICO-8 carts. It reports errors where PICO-8 0.2.7 reports them, and gives `.p8` carts and the `.lua` files they include an outline, navigation, hover and completion.

**[Install from the Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=bryanT4N.pico-8-ls)**

## Features

- Errors as PICO-8 0.2.7 reports them. The first error is marked at the exact token where PICO-8 stops parsing.
- Checks of PICO-8's limits on tokens, characters, local variables, upvalues and nesting.
- Warnings for undefined variables.
- An outline of definitions, with table members grouped under their table, also shown in breadcrumbs and sticky scroll.
- Go to Definition, Find References, hover with doc comments, completion and parameter hints, also for PICO-8's API.
- `#include` of `.lua` files, of other carts and of single tabs of other carts, whose code is read as part of the cart, as in PICO-8.
- Syntax highlighting of every section of a cart, the data sections included.
- Folding of functions, blocks, long comments, `-->8` tabs, `#region` markers and cart sections.
- Snippets for the glyphs of PICO-8's font, such as `p8-heart` for ♥.
- Works with [PICO-8 Toolbox](https://marketplace.visualstudio.com/items?itemName=bryanT4N.pico-8-toolbox), which reads the calls in a cart's code through PICO-8-LS.

## Getting started

1. Install PICO-8-LS from the Extensions view of VS Code or from the Marketplace.
2. Open a `.p8` cart. A `.lua` file is read as PICO-8 Lua when it lies in a folder with a `.p8` file, or below one, or when a cart includes it.

The [manual](docs/manual.md) describes the errors, `#include`, large workspaces and the settings in full.

## Requirements

- VS Code 1.63 or later.
- PICO-8 itself is not needed.

## Known issues

- General Lua extensions, such as Lua (sumneko.lua) and EmmyLua, also read these files as standard Lua and report PICO-8's additions, such as `+=` and `!=`, as errors. Choose **Disable (Workspace)** for them in PICO-8 workspaces.
- Formatting is turned off, because the formatter could change what code means.
- In a workspace whose PICO-8 files hold more than about 20 million characters, only the open files and the files linked to them by `#include` are analysed. Hide large folders with `files.exclude` to analyse the rest.

Report other problems on [GitHub Issues](https://github.com/bryanT4N/pico-8-ls/issues).

## Development

Build and test from the repository root:

```sh
npm install
npm run compile
npm run lint
cd server && npm run test
```

In VS Code, the **Launch Client** configuration opens a window with the extension loaded. `npx @vscode/vsce package` builds a `.vsix` file.

## Credits and license

PICO-8-LS is based on [PICO-8 LS](https://github.com/japhib/pico8-ls) by JanPaul Bergeson. Its parser derives from [luaparse](https://github.com/fstirlitz/luaparse). PICO-8-LS is released under the [MIT license](LICENSE).
