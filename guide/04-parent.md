# 第 4 章 parent 父子指针规则

[返回目录](README.md)

`parent` 规则处理“每行有一个父指针”的数据：根据 `parent` 列把行连成树，再把每个节点的子树折叠成一段。交互式课程：[`#parent-ref`](index.html#parent-ref)、[`#parent-duplicate`](index.html#parent-duplicate)、[`#ref-fix`](index.html#ref-fix)。

## 字段

```json
{
	"type": "parent",
	"id": "id",
	"parent": "parent",
	"level": "level",
	"ref": "auto",
	"refNames": ["name"],
	"refMinCoverage": 0.1,
	"refExclude": [],
	"levelStep": 1,
	"ignoreCase": false
}
```

| 字段 | 是否必填 | 说明 |
|---|---|---|
| `parent` | 必填 | 父指针列。可写候选名（逗号分隔或数组）。省略或为空时规则不适用 |
| `id` / `name` / `column` | 可选 | 节点标识列，默认按候选名 `id` 找列。`name` 和 `column` 是 `id` 的别名；`id` 优先。可写候选名 |
| `level` | 可选 | 层级列，用于重复标识消歧。**写了就必须存在**，否则整条规则不适用；不写则不使用 level |
| `ref` | 可选 | `parent` 指向的是哪一列：省略或空字符串表示 `id` 列；`"auto"` 自动识别；也可以写具体列名（不存在则规则不适用） |
| `refNames` | 可选 | `ref: "auto"` 时视为“名字列”的候选表头，默认 `["name"]` |
| `refMinCoverage` | 可选 | `ref: "auto"` 时非 id 列的最低覆盖率，默认 `0.1` |
| `refExclude` | 可选 | `ref: "auto"` 时排除的列名，逗号分隔字符串或数组 |
| `levelStep` | 可选 | `parent` 规则的 level 相邻层级步长，默认 `1` |
| `ignoreCase` | 可选 | 比较列值时忽略大小写，默认 `false` |

`id` 数组、`parent` 数组或对象表示复合主键，见[第 5 章](05-composite.md)。

## 建树过程

1. 每条数据记录是一个节点。节点的**标识**取自引用列（`ref` 指定的列；默认是 `id` 列），**父指针**取自 `parent` 列。两者都是去掉首尾空白后的单元格文本。
2. 为每个带父指针的节点找父节点：
   - **有 `level` 列时**：先找标识等于 `parent` 值、且 level 恰好等于 `当前 level - levelStep` 的候选，取行号离当前行最近的（优先前面的行）；找不到才放宽到“标识相等、level 更小”的最近候选。
   - **没有 `level` 列时**：直接在标识相等的候选里取行号最近的（排除自己），优先前面的行。
   - 仍然找不到父节点：这个节点作为一棵独立子树的根。
3. **没有 `parent` 值的顶层行**：如果有有限的 `level` 值，会挂到前面最近的、level 更低的节点下面，让根行能覆盖整棵树。
4. 从下往上收集每个节点的子树包含哪些记录下标。**连续的记录下标折成一段，不连续时按连续段分别折叠**。所以尽量按先序遍历排列数据（父行后面紧跟它的整棵子树），折叠才整齐。
5. 连续若干行的 `parent` 相同、但文件里根本没有这个父键时，这些兄弟行也会折成一组（补的组不会与已有折叠区间交叉）。

同一个标识可以重复出现（例如不同城市下都有 `id=1` 的区）；有 `level` 时按上面的层级规则消歧，多个候选都符合时取行号最近的。

## 例 1：parent 指向 name，`ref: "auto"` 自动识别

[`examples/04-parent-by-name.csv`](examples/04-parent-by-name.csv)：

```csv
level,id,parent,name
1,,,总部
2,dept-tech,总部,技术部
3,team-fe,技术部,前端组
3,team-be,技术部,后端组
2,dept-ops,总部,运营部
```

`parent` 里写的是名字，不是 `id`。`ref` 默认是 `"auto"`，扩展这样判断引用列：

1. 收集 `parent` 列所有非空去重值：这里只有 `总部`、`技术部`。
2. 排除 `parent` 列、`level` 列和 `refExclude` 列，剩下的每列都作为候选。
3. 对每个候选列统计：`parent` 的去重值里，有多少个出现在该列的非空值中。覆盖率 = 命中数 / parent 去重值总数。
   - `id` 列的值是 `dept-tech`、`team-fe` 等，命中 0 个；
   - `name` 列包含 `总部`、`技术部`，命中 2/2，覆盖率最高 → 选中 `name`。
4. 多个候选命中数相同时：优先 `id` 列，其次表头（小写后）出现在 `refNames` 里的列，再次表头靠前的列。
5. 如果胜出的不是 `id` 列，且覆盖率低于 `refMinCoverage`，认为只是巧合：放弃识别结果。此时有 `level` 就退回 `level` 折叠，没有 `level` 就退回按 `parent` 相邻分组。
6. 如果 `parent` 列没有任何非空值，也视为识别失败，走同样的回退。

结果：第 2 行（总部）折叠第 3–6 行，第 3 行（技术部）折叠第 4–5 行。

> `ref` 指定（或识别出）的列同时充当节点的标识列和父指针的匹配目标。`ref: "auto"` 时即使表里没有 `id` 列也能工作。

## 例 2：重复 id 与 level 消歧

[`examples/04-duplicate-id.csv`](examples/04-duplicate-id.csv)：

```csv
level,id,parent,name
1,1,,浙江省
2,1,1,杭州市
3,1,1,西湖区
3,2,1,上城区
2,2,1,宁波市
3,1,2,海曙区
3,2,2,江北区
1,2,,江苏省
2,1,2,南京市
3,1,1,玄武区
3,2,1,秦淮区
2,2,2,苏州市
3,1,2,姑苏区
```

`id=1` 出现了很多次。第 11 行玄武区（`id=1, parent=1, level=3`）要找 level 为 `3 - 1 = 2` 的候选，`id=1` 的 level 2 候选有杭州市、南京市，离它最近的前驱是南京市，所以挂在南京市下面。结果：

| 起始行 | 结束行 |
|---|---|
| 第 2 行 浙江省 | 第 8 行 |
| 第 3 行 杭州市 | 第 5 行 |
| 第 6 行 宁波市 | 第 8 行 |
| 第 9 行 江苏省 | 第 14 行 |
| 第 10 行 南京市 | 第 12 行 |
| 第 13 行 苏州市 | 第 14 行 |

如果相邻层级不是差 1（比如 10、20、30），把规则里的 `levelStep` 写成 `10`。

## 例 3：`ref: "auto"` 选错列时

[`examples/04-ref-auto-conflict.csv`](examples/04-ref-auto-conflict.csv)：

```csv
level,id,parent,备注,名称
1,1,,总部,总部
2,2,总部,总部,技术部
3,3,技术部,技术部,前端组
2,4,总部,技术部,市场部
```

用显式规则 `{ "type": "parent", "id": "id", "parent": "parent", "level": "level", "ref": "auto" }` 时：

- `parent` 去重值是 `总部`、`技术部`。
- `备注` 列的值集合是 `{总部, 技术部}`，命中 2/2。
- `名称` 列的值集合是 `{总部, 技术部, 前端组, 市场部}`，也命中 2/2。
- 两个候选命中数相同；`备注`、`名称` 都不是 `id` 列，也都不在默认的 `refNames: ["name"]` 里（表头是中文），于是按“表头靠前”选了 `备注`。

选错的结果是：第 4 行的“前端组”把第 5 行的“市场部”当成了子节点，折叠区间从第 4 行开始（第 4–5 行）。三种修法任选其一：

```json
{ "type": "parent", "id": "id", "parent": "parent", "level": "level", "ref": "auto", "refNames": ["名称"] }

{ "type": "parent", "id": "id", "parent": "parent", "level": "level", "ref": "auto", "refExclude": ["备注"] }

{ "type": "parent", "id": "id", "parent": "parent", "level": "level", "ref": "名称" }
```

修好后第 3 行（技术部）折叠第 4 行（前端组），折叠区间变成第 2–5 行和第 3–4 行。

## 规则不适用的情况

- 没写 `parent`，或 `parent` 列不存在 → 跳过。
- 写了 `level`，但 `level` 列不存在 → 跳过。
- `ref` 写了具体列名，但该列不存在 → 跳过。
- `ref` 省略（使用 `id` 列）但 `id` 列不存在 → 跳过。
- `ref: "auto"` 时不会因为 `id` 不存在而跳过；识别失败按上面的规则回退。

[上一章：规则配置入门](03-rules.md) · [下一章：复合主键 →](05-composite.md)
