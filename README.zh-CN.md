<div align="center">

<img src="img/icon.png" alt="" width="128">

# PICO-8 Lua Language Server

[English](README.md) ｜ 简体中文

[![VS Code 1.63+](https://img.shields.io/badge/VS_Code-1.63%2B-007ACC)](https://code.visualstudio.com/)
[![license MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

</div>

PICO-8 Lua Language Server（PICO-8-LS）是用于 PICO-8 卡带 Lua 代码的 Visual Studio Code 扩展。它在 PICO-8 0.2.7 报错的位置报告错误，并为 `.p8` 卡带及其包含的 `.lua` 文件提供大纲、跳转、悬停和补全。

**[从 Visual Studio Marketplace 安装](https://marketplace.visualstudio.com/items?itemName=bryanT4N.pico-8-ls)**

## 功能

- 遵循 PICO-8 0.2.7 的错误报告，第一个错误精确标在 PICO-8 停止解析的 token 上。
- 检查 PICO-8 对 token、字符、局部变量、上值和嵌套层数的限制。
- 未定义变量的警告。
- 列出定义的大纲，表的成员归在所属的表下，痕迹导航和粘滞滚动显示同一份大纲。
- 转到定义、查找所有引用、带文档注释的悬停、代码补全和参数提示，也覆盖 PICO-8 的 API。
- 支持用 `#include` 包含 `.lua` 文件、其他卡带或其他卡带的单个标签页，被包含的代码与 PICO-8 一样作为卡带的一部分读取。
- 卡带中每个段的语法高亮，包括数据段。
- 折叠函数、代码块、长注释、`-->8` 标签页、`#region` 标记和卡带的各个段。
- PICO-8 字体中字形的代码片段，例如用 `p8-heart` 输入 ♥。
- 与 [PICO-8 Toolbox](https://marketplace.visualstudio.com/items?itemName=bryanT4N.pico-8-toolbox) 配合使用，PICO-8 Toolbox 通过 PICO-8-LS 获取卡带代码中的调用。

## 快速开始

1. 从 VS Code 的「扩展」视图或 Marketplace 安装 PICO-8-LS。
2. 打开 `.p8` 卡带。位于含有 `.p8` 文件的文件夹或其下级文件夹中的 `.lua` 文件，以及被卡带包含的 `.lua` 文件，按 PICO-8 Lua 读取。

[使用手册](docs/manual.zh-CN.md)详细说明错误、`#include`、大型工作区和各项设置。

## 环境要求

- VS Code 1.63 或更高版本。
- 不需要安装 PICO-8。

## 已知问题

- Lua（sumneko.lua）和 EmmyLua 等通用 Lua 扩展也会把这些文件当作标准 Lua 读取，并把 PICO-8 对 Lua 的扩充（例如 `+=` 和 `!=`）报为错误。请在 PICO-8 的工作区中对它们选择「禁用(工作区)」。
- 格式化已关闭，因为格式化程序可能改变代码的含义。
- 工作区中的 PICO-8 文件合计超过约 2000 万个字符时，只分析打开的文件以及通过 `#include` 与它们相关的文件。用 `files.exclude` 隐藏大型文件夹后，其余文件恢复分析。

其他问题请在 [GitHub Issues](https://github.com/bryanT4N/pico-8-ls/issues) 中报告。

## 开发

在仓库根目录构建和测试：

```sh
npm install
npm run compile
npm run lint
cd server && npm run test
```

在 VS Code 中，「Launch Client」启动配置会打开一个已加载本扩展的窗口。`npx @vscode/vsce package` 生成 `.vsix` 文件。

## 致谢与许可证

PICO-8-LS 基于 JanPaul Bergeson 的 [PICO-8 LS](https://github.com/japhib/pico8-ls)，其解析器源自 [luaparse](https://github.com/fstirlitz/luaparse)。PICO-8-LS 以 [MIT 许可证](LICENSE)发布。
