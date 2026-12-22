# 第 8 章 auto 规则与列名覆盖

[返回目录](README.md)

如果表头列名和默认约定不同，但又想保留“自动判断该用哪种折叠”的策略，可以用 `auto` 规则：只覆盖列名，规则链仍然按内置默认顺序展开。交互式课程：[`#auto-overrides`](index.html#auto-overrides)。

## 字段

```json
{
	"type": "auto",
	"level": "层级",
	"parent": "父级",
	"id": "标识",
	"path": "路径",
	"ref": "auto",
	"refNames": ["名称"],
	"refMinCoverage": 0.1,
	"refExclude": [],
	"levelStep": 1,
	"separators": ["/", "\\", ">"],
	"multiSep": "",
	"ignoreCase": false
}
```

- `level`、`parent`、`id`、`path` 默认分别是 `"level"`、`"parent"`、`"id"`、`"path"`。
- 可以写字符串、逗号分隔的候选名或数组。设成空字符串 `""` 表示**停用这个角色**。
- `ref` 默认 `"auto"`；写空字符串也会按 `"auto"` 处理。要固定引用列就写具体列名。
- 规则级参数会透传给展开后对应的规则：
  - `refNames`、`refMinCoverage`、`refExclude`、`levelStep` → `parent` 规则；
  - `separators`、`multiSep` → `path` 规则；
  - `ignoreCase` → `parent`、`level`、`group`、`path` 都会带上。

## 展开规则

`auto` 按下面的条件展开成有序数组（省略 `auto` 本身，就是内置默认规则）：

1. 如果 `level` 和 `parent` 都非空 → `{ "type": "parent", "id": id, "parent": parent, "level": level, "ref": ref }`
2. 如果 `level` 非空：
   - 如果 `id` 也非空 → `{ "type": "level", "name": level, "id": id }`
   - 再追加 `{ "type": "level", "name": level }`
3. 如果 `parent` 非空 → `{ "type": "group", "by": parent }`
4. 如果 `path` 非空 → `{ "type": "path", "name": path, "sep": "auto" }`

`{ "type": "auto" }` 的展开结果就是第 2 章列出的五条默认规则。展开后仍然遵守“第一条适用规则生效”的规则。

## 例：中文表头

[`examples/08-auto-cn.csv`](examples/08-auto-cn.csv)：

```csv
层级,父级,标识,名称,路径
1,,1,总部,总部
2,1,2,研发中心,总部/研发中心
3,2,4,前端组,总部/研发中心/前端组
3,2,5,后端组,总部/研发中心/后端组
2,1,3,财务中心,总部/财务中心
3,3,6,会计组,总部/财务中心/会计组
```

```json
{
	"csvFold.rules": [
		{ "type": "auto", "level": "层级", "parent": "父级", "id": "标识", "path": "路径" }
	]
}
```

展开后的第一条 `parent` 规则用 `id=标识`、`parent=父级`、`level=层级`、`ref=auto`，在 `父级` 列与 `标识`/`名称`/`路径` 之间自动识别出 `标识`。结果：

| 区间 | 节点 |
|---|---|
| 第 2–7 行 | 总部 |
| 第 3–5 行 | 研发中心 |
| 第 6–7 行 | 财务中心 |

## 停用角色

在 `.vscode/settings.json` 里把角色设成空字符串即可：

```json
{ "type": "auto", "level": "", "parent": "父级", "id": "标识", "path": "" }
```

对 [`examples/08-auto-disable.csv`](examples/08-auto-disable.csv)：

```csv
父级,标识,名称
1,2,研发中心
1,3,财务中心
2,4,前端组
2,5,后端组
```

- `level: ""` → 不生成 `parent` 规则，也不生成任何 `level` 规则；
- `parent: "父级"` → 保留 `{ "type": "group", "by": "父级" }`；
- `path: ""` → 不生成 `path` 规则。

结果按 `父级` 相邻分组：第 2–3 行和第 4–5 行。

几个角色的效果：

| 停用 | 影响 |
|---|---|
| `level: ""` | 去掉父子建树与 level 规则；只保留按 parent 分组和 path 折叠 |
| `parent: ""` | 去掉父子建树与 parent 分组；保留 level 规则（若 `level` 列存在）和 path |
| `id: ""` | 去掉带 id 校验的 level 规则；parent 规则的 `ref: "auto"` 仍可识别其他列（只是少了 id 列的优先权） |
| `path: ""` | 去掉 path 规则 |

> 如果表里同时有 `level` 和 `parent` 列，但你只想按 level 折叠，不要用 `auto` 改 `level`：那会连 level 规则一起停用。直接写显式的 `{ "type": "level", "name": "level" }` 规则即可。

## auto 是兜底规则

`auto` 展开后的规则都不适用时，它返回空数组 `[]`，而不是“不适用”的 `null`。所以 `auto` 一旦被执行就会终止规则链：

```json
[
	{ "type": "auto", "level": "层级" },
	{ "type": "group", "by": ["部门"] }
]
```

第二条永远不会被尝试。把 `auto` 放在规则数组的**最后**。

[上一章：level 规则与 group 分组](07-level-group.md) · [下一章：CSV 解析 parser →](09-parser.md)
