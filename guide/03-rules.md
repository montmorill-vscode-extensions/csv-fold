# 第 3 章 规则配置入门

[返回目录](README.md)

表头列名和默认约定不一致时，就要写 `csvFold.rules`。在浏览器里改着看：[交互式第 5 课](index.html#rules)。

## 配置写在哪里

在 VS Code 里打开“设置（JSON）”，或者在项目根目录建 `.vscode/settings.json`：

```json
{
	"csvFold.rules": [
		{ "type": "parent", "id": "id", "parent": "上级", "level": "层级" }
	],
	"csvFold.parser": {
		"delimiter": "",
		"quote": "\""
	}
}
```

- `csvFold.rules`：有序规则数组。留空或省略时使用内置默认规则。
- `csvFold.parser`：CSV 解析选项（第 9 章）。`delimiter` 留空时按语言模式自动选择（CSV 为 `,`，TSV 为制表符等），`quote` 默认是 `"`。
- 保存设置后扩展会清掉缓存，下一次请求折叠区间时按新规则重新计算（交互式页面里结果列表会在输入后自动刷新）。

## 为什么默认规则在这份表上不生效

[`examples/03-custom-columns.csv`](examples/03-custom-columns.csv) 的表头改成了中文：

```csv
层级,id,上级,名称
1,1,,总部
2,2,1,技术部
3,3,2,前端组
3,4,2,后端组
2,5,1,市场部
```

默认规则需要 `parent`、`level`、`path` 等英文列名，一个都找不到，所以不折叠。加上这一条规则：

```json
{
	"csvFold.rules": [
		{ "type": "parent", "id": "id", "parent": "上级", "level": "层级" }
	]
}
```

`parent` 规则生效：第 2 行（总部）折叠第 3–6 行，第 3 行（技术部）折叠第 4–5 行。

> 显式规则是“字面”的：写了 `"level": "层级"` 才会使用 level 列，不写就不会自动去找 `level` 列。想要“自动判断策略、只换列名”，用第 8 章的 `auto` 规则。

## 规则按顺序尝试

```text
尝试 rules[0] → 适用则采用它的结果（哪怕结果是空数组），结束
               不适用则继续
尝试 rules[1] → ...
...
全部不适用 → 回退到内置默认规则（仍全部不适用才得到空结果）
```

- 一条规则“不适用”通常指：它需要的列在表头里不存在，或者配置无效（例如未知的 `type`）。此时返回 `null`，继续尝试下一条。
- 一旦某条规则适用，它的返回值（数组，可能为空）就是最终结果，不会继续尝试后面的规则，也不会回退。
- 配置了非空 `rules` 但全部不适用时，回退到内置默认规则——**不是“不折叠”**。只有内置默认规则也不适用时才没有折叠。

如果表里同时有父子列和路径列，规则顺序就决定了用哪种策略：

```json
{
	"csvFold.rules": [
		{ "type": "path", "name": "fullname", "sep": "/" },
		{ "type": "parent", "id": "id", "parent": "pid" }
	]
}
```

只要表头有 `fullname` 列，第一条 `path` 规则就会生效；即使同时有 `id`/`pid` 列，也不会走到第二条。把 `parent` 放到前面则相反。

## 五种规则一览

| `type` | 必填/关键字段 | 作用 | 详见 |
|---|---|---|---|
| `path` | `name`（或 `column`） | 按路径列的前缀分级折叠 | 第 6 章 |
| `parent` | `parent`；`id`（或别名 `name`/`column`，默认候选名 `id`） | 按父子指针建树折叠，支持复合主键 | 第 4、5 章 |
| `level` | `name`（省略时按 `level` 找列） | 按 level 数值嵌套折叠，可选归属校验 | 第 7 章 |
| `prefix`（别名 `code`） | `name`（或 `column`）；可选 `lengths` | 按编号前缀折叠（如行政区划代码） | 第 6 章 |
| `group` | `by`（或 `columns`） | 相邻行在指定列上取值相同则分组折叠 | 第 7 章 |
| `auto` | 无 | 展开内置默认规则链，可覆盖列名与参数 | 第 8 章 |

列名类字段（`name`、`id`、`parent`、`by` 里的字符串等）通常可以写：

- 一个列名：`"name": "fullname"`
- 逗号分隔的候选列名：`"name": "fullname,路径"`（按顺序取第一个存在的列）
- 数组：`"name": ["fullname", "路径"]`（仅规则支持候选名的地方，见各章）

通用可选参数：`ignoreCase: true` 在比较列值时忽略大小写（默认 `false`）。其余参数见第 4、6、7、8 章。

各规则的形态示例：

```json
{ "type": "path", "name": "fullname", "sep": "/" }

{ "type": "parent", "id": "id", "parent": "pid", "level": "level" }
{ "type": "parent", "id": ["学院", "id"], "parent": ["学院", "pid"] }

{ "type": "level", "name": "level", "parent": "parent", "id": "id" }

{ "type": "prefix", "name": "code", "lengths": [2, 4, 6] }

{ "type": "group", "by": ["部门", "专业"] }
{ "type": "group", "by": "部门" }

{ "type": "auto" }
```

## 省略 type 时的推断

如果没写 `type`，扩展按字段推断：

1. 写了 `lengths` → 当作 `prefix`
2. 写了 `parent` 或 `id` → 当作 `parent`
3. 写了 `by` 或 `columns` → 当作 `group`
4. 写了 `name`、`column` 或 `sep` → 当作 `path`
5. 都没有 → 规则无效，不适用

例如 `{ "id": "id", "parent": "pid" }` 等价于 `{ "type": "parent", "id": "id", "parent": "pid" }`。注意 `{ "name": "部门" }` 会被推断成 `path` 而不是单列分组；想按单列分组请写 `{ "type": "group", "by": "部门" }`。

## 动手试试

在交互式第 5 课里把规则里的 `"level": "层级"` 改成 `"level": "level"`：`level` 列不存在，规则不适用，扩展回退到内置默认规则；默认规则在这份中文表上也不适用，于是折叠全部消失。改回来就好了。

[上一章：内置默认规则链](02-defaults.md) · [下一章：parent 父子指针规则 →](04-parent.md)
