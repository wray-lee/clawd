<div align="center">

<img src=".claude-plugin/icon.png" width="112" alt="Clawd">

# clawd

**让 Claude Code 的吉祥物 Clawd 住在输入框上方，把 Claude 正在做的事演出来。**

[![CI](https://github.com/wray-lee/clawd/actions/workflows/ci.yml/badge.svg)](https://github.com/wray-lee/clawd/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/wray-lee/clawd)](https://github.com/wray-lee/clawd/releases)
[![Claude Code](https://img.shields.io/badge/Claude%20Code-2.1.319%2B-D97757)](https://claude.com/claude-code)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

[English](README.md) | 简体中文 | [日本語](README.ja.md)

<img src="docs/assets/demo.gif" alt="Clawd 跑命令，四个子代理出现四只小 Clawd，各自完成后依次离开" width="100%">

</div>

## 特性

- **把工作演出来**：Claude 思考时来回走，跑命令时打字，读文件时举着文件页，搜索时举放大镜，抓取网页时看着下载进度条，改代码时挥锤子，用 skill 时施魔法，调 MCP 时头顶天线发信号，写任务清单时打勾，plan 模式下画图纸，压缩对话时被两边挤着。
- **每个子代理一只小 Clawd**：每个运行中的子代理（包括 workflow 里的）都有一只自己颜色的小 Clawd。子代理再开的子代理更小。workflow 的代理戴一顶紫色礼帽。代理结束，小 Clawd 就离开。
- **会回应你**：你在输入框打字时它跟着打，头顶举着你刚按的键；点它一下，它按当前状态做出反应。点击永远不会选中 Clawd 的文字，所以不会反色，也不会被复制。
- **有情绪**：会话开始时打招呼，一轮回答完成会庆祝，被你打断会耸肩，出错时会难过，工具出错会吓一跳，等待时会做小动作，安静十分钟后睡着。
- **色彩丰富**：Clawd 保留欢迎界面同款主题橙色；小 Clawd 有 12 种颜色，彩纸、星星、`z`、信号、烟雾也各有颜色。所有字符都是单列宽，CJK 终端不会错位。

## 安装

在 Claude Code 终端会话的输入框里：

```
/plugin install clawd --marketplace wray-lee/clawd
```

按 `y` 添加 marketplace，再选作用域（user 作用域在每个会话加载）。也可以在 shell 里：

```sh
claude plugin install clawd --marketplace wray-lee/clawd
```

装好后重启 Claude Code。`/clawd` 隐藏或显示横栏，`/clawd chan` 在 Clawd 和 Claude 娘之间切换。

## Clawd 会做什么

<img src="docs/assets/actions.gif" alt="Clawd 所有动作的宫格，同时播放" width="100%">

| 时机 | Clawd |
| --- | --- |
| Claude 思考时 | 来回走 |
| 运行 shell 命令时 | 打字，头顶 `>_` |
| 读文件时 | 身旁举着摊开的文件页，时不时翻一页 |
| 抓取网页时 | 头顶下载进度条 `[==...]` 慢慢填满 |
| 搜索时（Grep、Glob、网页搜索） | 左右举放大镜，头顶 `?` |
| 编辑文件时 | 挥锤，冒火花 |
| 使用 skill 时 | 举起双手，两串火花绕着头转 |
| 调用 MCP 工具时 | 头顶天线发出 `( ( \| ) )` |
| 写任务清单时 | 头顶的 `[x]` 一个个打勾 |
| 进入或退出 plan 模式时 | 举着一张青绿色图纸，在上面画路线 |
| 压缩对话时 | 两边 `>>` `<<` 挤着它，直到压缩完 |
| 会话开始时 | 笑眼挥手，`hi!` |
| 一轮回答完成时 | 笑眼、蹦跳、撒彩纸 |
| 工具出错时 | `!` 加抖一下 |
| 你打断这一轮时 | 耸肩，`-.-` |
| 这一轮因出错或拒答结束时 | 眼睛低垂，掉一滴眼泪 |
| 空闲时 | 眨眼，每 8 秒从 14 种小动作里随机做一个：蹦跳、挥手、伸懒腰、东张西望、跳舞、哼歌、打哈欠、打喷嚏、冒爱心 `<3`、抛球、蹲下再跳、看星星、欢呼、打瞌睡后惊醒 |
| 空闲 10 分钟后 | 睡觉冒 `z Z`，你一打字就醒 |
| 你在输入框打字时 | 跟着打字，举着你刚按的键 |

每个工具的动作至少播放 1.5 秒，快速的搜索或 skill 也看得到，不会一闪而过。

<img src="docs/assets/actions.png" alt="每个动作一帧，带说明" width="100%">

弹出对话框（权限确认或提问）占住输入框时，引擎会隐藏这块区域，Clawd 不显示。

### 子代理小 Clawd

<img src="docs/assets/workflow.gif" alt="一只普通子代理的小 Clawd，旁边三只戴紫色礼帽的 workflow 代理，蹦跳着，代理结束后依次离开" width="100%">

<img src="docs/assets/helpers.png" alt="Clawd 旁边四只不同颜色的小 Clawd，以及一只代表嵌套子代理的更小的" width="100%">

- 每个子代理一只 5 列宽的小 Clawd；子代理开出的子代理是 3 列宽的更小一只；第三层及更深的只画成一个像素点。每只都紧跟在它的父代理后面。
- 颜色从 12 种颜色的色库（`hooks/palette.ts`）里随机挑。都是 xterm-256 色，256 色终端里也不会混成一样；12 种用完之前，同屏的小 Clawd 不会撞色。
- workflow 启动的代理戴一顶礼帽，颜色是 `ultracode` 标签的紫色，一眼就能和普通子代理区分。小 Clawd 的身体永远不会是这种紫色。
- 小 Clawd 排在 Clawd 空间更大的那一侧。完整和小号的最多画 8 只；像素点不算在内，有空间就都画出来。其余的在 `[-]` 下方纵向排成两窄列：先是普通子代理，再是 workflow 代理，各自是 `+N`（workflow 的用礼帽紫色），下面是每只对应颜色的像素点。小 Clawd 会避开 Clawd 的特效，锤子、彩纸都不会被挡住。
- 小 Clawd 轮流动：每 1.2 秒一拍，这只蹦一下，下一只眨眼，再下一只不动，所以来再多只也不会多重绘。
- 引擎报告代理已完成、失败或被终止，转为 idle，或者不再列出它时，小 Clawd 离开；还在等后台任务的子代理会继续留着。做完任务后 idle 的命名 agent 收到消息恢复时，小 Clawd 会回来。
- `/reload-plugins` 之后，仍在运行的子代理会重新出现。重载前就开始的 workflow 先显示成一只戴帽子的小 Clawd，等看到它的代理后再换成它们，workflow 结束时离开。

<img src="docs/assets/crowd.png" alt="Clawd 旁边八只小 Clawd；[-] 下方一列是普通子代理的 +4 和彩色像素点，一列是紫色的 workflow 代理 +2" width="100%">

### 点击 Clawd

| Clawd 正在 | 点一下 |
| --- | --- |
| 空闲 | 笑眼咯咯笑，冒星星 |
| 睡觉 | 被叫醒，头顶 `!` |
| 走路 | 原地转身，晕乎乎 |
| 跑命令或压缩对话 | 挥手赶你，`!?` |
| 看书、抓网页、写清单或做计划 | 抬头看你，`o.o` |
| 敲代码 | 锤子砸到自己头上 |
| 庆祝 | 和你击掌 |
| 搜索 | 找到了！举起放大镜，`!` |
| 用 skill | 魔法失败，噗地冒一团烟 |
| 调 MCP | 信号滋滋作响 |

> [!NOTE]
> 点击需要全屏布局（终端才会上报鼠标）。在 tmux 里请设置 `CLAUDE_CODE_NO_FLICKER=1`。横栏画在自己的独立区域里，按下去不会开始选中文字。

<img src="docs/assets/celebrate.png" alt="一轮回答完成，Clawd 笑眼蹦跳庆祝" width="100%">

### 彩蛋

快速连点 Clawd 七下（或运行 `/clawd chan`），Clawd 会在一团烟雾里变成 Claude 娘：一个 Q 版像素小姑娘，用她自己的姿势演同样的活。她身边的小帮手是完整大小的 Clawd，workflow 的照样戴帽子。再来一次就换回 Clawd，选择会跨会话保留。她有 16 行和 12 行两种尺寸，都是手绘的，空间不够大时自动用小的；空余不到 12 行时由 Clawd 代班，并弹出提示。

<img src="docs/assets/claude-chan-small.png" alt="Claude 娘 12 行尺寸的各个姿势" width="100%">

<img src="docs/assets/claude-chan.png" alt="Claude 娘每个姿势各一帧：干活、情绪、点击反应和闲时小动作" width="100%">

## 省资源

Clawd 的动画在横栏自己的绘制模块里跑，用的是绘制端的时钟。钩子只告诉它发生了什么（工具开始、一轮结束、敲了一个键），所以每一帧动画都不需要发消息、不跑渲染钩子，钩子里也没有计时器。画面没变化的那一拍什么都不画：闲着时大约每秒重绘一次，带着任意多只小 Clawd 也只是每秒两次左右。终端开了"减少动画"时，Clawd 保持静止。

## 要求

- Claude Code 2.1.319 或更新版本，在终端里使用。横栏只在终端绘制，桌面版和手机 App 不显示。
- 输入框上方需要 4 行空间，不够时 Clawd 自动隐藏。

## 常见问题

<details>
<summary>Clawd 能做成对话记录后面的真背景吗？</summary>

不能。终端里的 mod 只能画在自己的横栏里，超出横栏的内容会被裁掉。横栏旁边的 `[-]` 是引擎画的，插件去不掉。
</details>

<details>
<summary>装了新版本但没变化？</summary>

重启 Claude Code。已安装的插件在启动时加载，`/reload-plugins` 不会换成新版本。
</details>

<details>
<summary>怎么让 Clawd 别动了？</summary>

运行 `/clawd`。隐藏后什么都不画，也不再重绘。
</details>

## 开发

```sh
git clone https://github.com/wray-lee/clawd
cd clawd
claude --plugin-dir .      # 用本地代码启动 Claude Code
claude plugin validate .
claude plugin test .
```

目录结构和新增动作的方法见 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 类似项目

- [zhanbodev/clawd-buddy](https://github.com/zhanbodev/clawd-buddy)
- [CodeChrisB/MyClawd](https://github.com/CodeChrisB/MyClawd)

## 许可证

[MIT](LICENSE)。Clawd 是 Anthropic 的吉祥物，本项目是粉丝作品，不是 Anthropic 官方产品。
