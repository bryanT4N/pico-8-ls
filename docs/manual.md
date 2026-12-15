# PICO-8-LS Manual

English ｜ [简体中文](manual.zh-CN.md)

This manual describes how PICO-8 Lua Language Server (PICO-8-LS) reads code and what it checks. The [README](../README.md) gives an overview and the steps to start.

## Errors

Before PICO-8 compiles a cart's code, it checks, in this order, that the `.p8` file is a cart, that the code is not longer than PICO-8 loads, that each `#include` file can be pasted in and that the code with those files is not longer than PICO-8 runs, and that the code has no more than 8,192 tokens. It reports the first check that fails. PICO-8-LS reports these errors too, and when a file has more problems than `pico-8-ls.maxNumberOfProblems`, it keeps these errors first, in that order. Of the errors in the code itself, PICO-8-LS marks the first at the token where PICO-8 stops reading. PICO-8 itself names the line on which the statement with the error begins, so the two lines can differ. Errors after that one may be less exact. While a cart has an error, its undefined-variable warnings are not shown. They are not shown either for a cart that refers to its global table `_ENV`, for example to create globals from a string, because such a cart can define globals that the analysis cannot see. Where `_ENV` is a local variable, a parameter or a loop variable, a name that no local declares is a field of that table, so it gets no undefined-variable warning, and an assignment to it does not define a global. Go to Definition, hover, completion, Find References and parameter hints still take such a name as the global of that name, since tables used this way often inherit their globals through `__index`.

PICO-8-LS checks these limits of PICO-8:

- 200 levels of nested blocks and expressions;
- 200 local variables in a function, and 141 at the top level of a cart;
- 255 upvalues in a function;
- 8,192 tokens in a cart;
- 65,536 characters in a cart.

It does not check the register limit, which PICO-8 reports as "function or expression too complex", or a few rare cases that PICO-8 rejects.

## `#include`

An `#include` at the start of a line of a cart pastes the code of the named file in its place, as in PICO-8. Code can therefore run from one file into the other. `#include other.p8` includes the code of another cart, and `#include other.p8:2` includes only its tab 2, counting from 0 as PICO-8's editor does. An `#include` inside an included file is not followed, and it is reported as an error, as in PICO-8.

## Which `.lua` files are PICO-8 Lua

A `.lua` file is PICO-8 Lua when it is in a folder that holds a `.p8` file or in a folder below one. It is also PICO-8 Lua when a `.p8` file or another PICO-8 Lua file includes it. Other `.lua` files stay plain Lua. A language chosen for a file with Change Language Mode or `files.associations` is kept.

General Lua extensions, such as Lua (sumneko.lua) and EmmyLua, also read these files, as standard Lua, and report PICO-8's additions to Lua, such as `+=` and `!=`, as errors. Disable them for PICO-8 workspaces with Disable (Workspace) in the Extensions view.

## Large workspaces

PICO-8-LS skips the files and folders that `files.exclude` hides. When the PICO-8 files of the workspace hold more than about 20 million characters, PICO-8-LS analyses only some of them. These are the open files, the files that include them, directly or through other files, and the files those include. Problems are then shown only for the open files, and a message says so once. To restore the features for the whole workspace, exclude large folders with `files.exclude`.

## Settings

| Setting | Default | Description |
| --- | --- | --- |
| `pico-8-ls.maxNumberOfProblems` | `100` | Sets the maximum number of problems shown for a file. |
| `pico-8-ls.trace.server` | `off` | Logs the messages between VS Code and the language server, for debugging. |
| `pico-8-ls.outline.showParameters` | `false` | Lists the parameters of each function in the outline, breadcrumbs, sticky scroll and Go to Symbol in Workspace. |
| `pico-8-ls.outline.showLoopVariables` | `false` | Lists the variables of each `for` loop in the outline, breadcrumbs, sticky scroll and Go to Symbol in Workspace. |
| `pico-8-ls.outline.showBlocks` | `false` | Groups the outline, breadcrumbs and sticky scroll by the blocks that hold their entries, such as `for` loops and `if` branches. |

## Known issues

- Formatting is turned off, because the formatter could change what code means.
- While a renamed folder is being scanned, editing an open file can show a false warning for up to about a second.
