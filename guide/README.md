# CSV Fold 教程与手册

这是 [CSV Fold](../README.md) 的渐进式教程。从“打开一份 CSV 看到折叠箭头”开始，一路讲到规则配置、父子树、路径、复合主键、CSV 解析和故障排查。每一章都配有可以直接拿来试的示例文件。

## 两种学法

### 1. 交互式教程（推荐边看边改）

直接用浏览器打开 [`index.html`](index.html)。页面里内嵌了 Monaco 编辑器（VS Code 使用的编辑器内核），并直接调用本仓库的 `fold.js` 计算折叠区间：

- 左边是课程目录；每课有一段讲解、一份 CSV 示例和一份 `settings.json`。
- 修改 CSV 或 `settings.json`，折叠区间列表实时更新；编辑器行号旁会出现对应的折叠箭头。
- “折叠区间”列表会标出当前结果与初始示例是否一致，方便对照“动手试试”。
- “复制配置”可以把当前 `csvFold.rules` / `csvFold.parser` 直接粘到 VS Code 的 `.vscode/settings.json` 里。

> 页面通过 CDN 加载 Monaco（cdnjs），首次打开需要联网；如果加载失败会自动切换为静态预览，仍可查看示例与折叠结果。直接双击 `index.html` 即可打开，也可以用本地静态服务器访问仓库根目录后打开 `/guide/index.html`。

### 2. 按章节阅读手册

| 章节 | 内容 | 交互式课程 |
|---|---|---|
| [第 1 章 快速开始](01-quickstart.md) | 安装、打开 CSV、折叠快捷键、默认父子树 | `#quickstart` |
| [第 2 章 内置默认规则链](02-defaults.md) | 五条默认规则的顺序与各自行为 | `#level-only` `#parent-only` `#path-default` |
| [第 3 章 规则配置入门](03-rules.md) | `csvFold.rules` 的排序、回退、类型推断 | `#rules` |
| [第 4 章 parent 父子指针规则](04-parent.md) | `id`/`parent`/`level`/`ref`，自动识别与消歧 | `#parent-ref` `#parent-duplicate` `#ref-fix` |
| [第 5 章 复合主键](05-composite.md) | 多列共同标识一行时的父子匹配 | `#composite` |
| [第 6 章 path 路径规则](06-path.md) | 分隔符自动识别、`multiSep`、连续段折叠、`prefix` 编号前缀 | `#path-rules` `#path-multi` `#prefix-rules` |
| [第 7 章 level 规则与 group 分组](07-level-group.md) | 归属校验、按连续相同值分组 | `#level-validate` `#group` |
| [第 8 章 auto 规则与列名覆盖](08-auto.md) | 只换列名、沿用默认策略，停用角色 | `#auto-overrides` |
| [第 9 章 CSV 解析 parser](09-parser.md) | 自定义分隔符与引号、多行字段 | `#parser` |
| [第 10 章 配方、调试与排查](10-recipes-debug.md) | 常见配置模板、Node 调试、故障排查 | — |

交互式课程共 16 课，也可以从 `index.html#课程 id` 直接进入，例如 `index.html#ref-fix`。

## 示例文件

`examples/` 下是各章用到的 CSV 文件，可以直接在 VS Code 中打开（先按第 1 章安装扩展）观察真实折叠效果：

| 文件 | 演示内容 | 对应章节 |
|---|---|---|
| [`01-org-tree.csv`](examples/01-org-tree.csv) | 默认规则：`id`/`parent`/`level` 父子树 | 第 1、2 章 |
| [`02-level-only.csv`](examples/02-level-only.csv) | 只有 `level` 列时的嵌套折叠 | 第 2 章 |
| [`02-parent-only.csv`](examples/02-parent-only.csv) | 只有 `parent` 列时的相邻同组折叠 | 第 2 章 |
| [`02-path.csv`](examples/02-path.csv) | 只有 `path` 列时的路径前缀折叠 | 第 2 章 |
| [`03-custom-columns.csv`](examples/03-custom-columns.csv) | 中文列名 + 显式 parent 规则 | 第 3 章 |
| [`04-parent-by-name.csv`](examples/04-parent-by-name.csv) | `parent` 指向 `name`，`ref` 自动识别 | 第 4 章 |
| [`04-duplicate-id.csv`](examples/04-duplicate-id.csv) | 重复 `id` 用 `level` 消歧 | 第 4 章 |
| [`04-ref-auto-conflict.csv`](examples/04-ref-auto-conflict.csv) | `ref` 选错列与 `refNames`/`refExclude`/`ref` 修法 | 第 4 章 |
| [`05-composite.csv`](examples/05-composite.csv) | 复合主键父子折叠 | 第 5 章 |
| [`06-path-auto.csv`](examples/06-path-auto.csv) | 自定义路径列名 + 分隔符自动识别 | 第 6 章 |
| [`06-path-multi.csv`](examples/06-path-multi.csv) | 一个单元格多条路径（`multiSep`） | 第 6 章 |
| [`06-code-prefix.csv`](examples/06-code-prefix.csv) | 按编号前缀折叠（`prefix` / `code` 规则） | 第 6 章 |
| [`07-level-validate.csv`](examples/07-level-validate.csv) | level 规则的 parent/id 归属校验 | 第 7 章 |
| [`07-group.csv`](examples/07-group.csv) | multi-column group 分组 | 第 7 章 |
| [`08-auto-cn.csv`](examples/08-auto-cn.csv) | 中文列名的 `auto` 覆盖 | 第 8 章 |
| [`08-auto-disable.csv`](examples/08-auto-disable.csv) | 停用 auto 的 level 角色后按父级分组 | 第 8 章 |
| [`09-parser.csv`](examples/09-parser.csv) | 分号分隔、单引号、多行字段 | 第 9 章 |

## 约定

- 文中“第 N 行”都指编辑器里从 1 开始的行号，表头是第 1 行。
- 折叠区间是闭区间 `[起始行, 结束行]`：起始行保持可见，折叠时隐藏起始行的下一行到结束行。
- 代码块里的 settings 片段可以直接写进 VS Code 的 `.vscode/settings.json`（或用户设置）。
- 示例的折叠结果可以用 `node` 直接验证，方法见[第 10 章](10-recipes-debug.md#调试)。
