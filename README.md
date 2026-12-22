# CSV Tree

让 VSCode 按 CSV 的层级列折叠行。通用扩展，不绑定具体数据集。

默认行为按以下顺序检测层级，第一条所需列存在的规则生效：

1. 有 `level` 和 `parent` 列：按 `parent` 关系建树折叠（父行可见，子树收起）。
   `parent` 指向哪一列会自动识别：有的数据集写父行的 `id`/`code`，有的写父行的 `name`。
   同一标识重复出现时（例如不同城市下同名的区），用 level 排除层级不符的候选项，
   再取行号最近的那一个。子树行号连续时折成一段，不连续时按连续段分别折叠。
2. 只有 `level` 列：按 level 的嵌套关系折叠。
3. 没有 `level` 但有 `parent` 列：把相邻且 `parent` 相同的行折成一组。
4. 只有路径列（默认候选名 `path`、`路径`、`部门路径`，取值形如 `学院/专业/班级`）：
   按路径前缀分级折叠，分隔符在 `/`、`\`、`>` 中自动识别，每一级前缀各折叠自己名下连续的行。
5. 以上都没有时不做任何折叠。

连续若干行的 `parent` 相同、但文件里没有这一父行（父级在上层文件或未收录）时，这些行也会折成一组。

表头名不区分大小写。引号字段里的换行不会被当成新的一行：一条记录跨几个物理行，
折叠区间就会覆盖这几行。

## 规则配置：`csvTree.rules`

在 `csvTree.rules` 中配置有序规则数组，可以覆盖默认的检测顺序和列名。
每条规则按需自带列名；所需列不存在或配置无效时自动跳到下一条；全部不适用时回退到内置默认规则。

```json
"csvTree.rules": [
	{ "type": "path", "name": "fullname", "sep": "/" },
	{ "type": "parent", "name": "id", "parent": "pid" },
	{ "type": "group", "by": ["部门"] },
	{ "type": "auto" }
]
```

规则形态：

| 规则 | 说明 |
|---|---|
| `{ "type": "path", "name": "fullname", "sep": "/" }` | 路径列折叠。`name` 可写一个列名、逗号分隔的候选列名或数组；`sep` 省略或写 `"auto"` 时自动识别 `/`、`\`、`>`；可加 `"multiSep": "，"` 把一个单元格拆成多条路径 |
| `{ "type": "parent", "name": "id", "parent": "pid" }` | 父子指针折叠。`name` 是节点标识列，`parent` 是父级指针列（都可写候选名）。可加 `"level": "level"` 用于消歧；`"ref"` 指定 parent 指向的列（默认指向 `name` 列），写 `"auto"` 时按覆盖率自动识别，识别失败退回 level 折叠（有 level）或相邻 parent 分组（无 level） |
| `{ "type": "parent", "id": ["学院","id"], "parent": ["学院","pid"] }` | 复合主键父子折叠，写法见下一节 |
| `{ "type": "level", "name": "level" }` | 只按 level 列嵌套折叠。可加 `"parent": "parent"`、`"id": "id"` 启用归属校验 |
| `{ "type": "group", "by": ["部门","专业"] }` | 相邻行在指定列上取值相同就折成一组 |
| `{ "type": "auto" }` | 执行内置默认规则 |

省略 `"type"` 时会根据字段推断：有 `parent`/`id` 视为 `parent`，有 `by`/`columns` 视为 `group`，其余视为 `path`。

内置默认规则等价于：

```json
[
	{ "type": "parent", "name": "id", "parent": "parent", "level": "level", "ref": "auto" },
	{ "type": "level", "name": "level", "id": "id" },
	{ "type": "level", "name": "level" },
	{ "type": "group", "by": ["parent"] },
	{ "type": "path", "name": ["path", "路径", "部门路径"], "sep": "auto" }
]
```

## parent 指向列的自动识别

`ref: "auto"` 不写死 `parent` 引用的是 `id` 还是 `name`。扩展统计每个候选列（排除 `parent`、`level` 列）
的取值覆盖了多少个不同的 `parent` 值，覆盖率最高者胜出；同分时优先 `id` 列，
其次 `name` 这类提示列，再次表头靠前的列。非 `id` 列覆盖率低于 10% 时认为只是巧合，
不使用该识别结果。

自动识别不对时把 `ref` 写成具体列名即可。

## 复合主键（多列共同标识一行）

当 `id` 只在分组内唯一（例如不同学院都有 `id=1`），单列 `id`/`pid` 会串树，可以把 `id` 和 `parent` 配成列数组：

```json
"csvTree.rules": [
	{ "type": "parent", "id": ["学院", "id"], "parent": ["学院", "pid"] }
]
```

一行自身的键是 `(学院, id)`，它的父键是 `(学院, pid)`，按位置对应匹配，例如：

```csv
学院,id,pid,name
计算机,1,,计算机学院
计算机,2,1,软件工程
数学,1,,数学学院
数学,2,1,数学系
```

`(计算机, 2)` 的父键 `(计算机, 1)` 只会匹配到计算机学院，`(数学, 2)` 匹配数学系。
没有 `level` 列也可以建树；在规则里加 `"level"` 可按 level 消歧重复键。

也可以写成显式映射（键是当前行的列，值是 `id` 数组中的父级键列）：

```json
{ "type": "parent", "id": ["学院", "id"], "parent": { "学院": "学院", "pid": "id" } }
```

说明：

- 数组表示复合键的列名（每项精确匹配表头，不区分大小写和首尾空白）；单列时仍可写字符串。
- 键按列值元组比较（内部用 `JSON.stringify`，不拼接分隔符，值里含 `|`、`，`、引号都不会冲突）。
- `id` 数组和 `parent` 数组长度必须一致；`parent` 对象的键数必须等于 `id` 数组长度。

## 提示/阈值：`csvTree.hints`

```json
"csvTree.hints": {
	"names": ["name"],
	"pathSeparators": ["/", "\\", ">"],
	"refMinCoverage": 0.1,
	"levelStep": 1
}
```

- `names`：自动识别 parent 指向列时，同覆盖率下优先当作“显示名”的列（`id` 列仍优先于它）
- `pathSeparators`：路径分隔符自动识别的候选，按出现次数判定，同票取靠前者
- `refMinCoverage`：自动识别 parent 指向列时，非 id 列的最低覆盖率（默认 0.1）
- `levelStep`：level 相邻层级的步长（默认 1）

## 折叠策略

VSCode 在 `editor.foldingStrategy` 为 `indentation` 时不会调用扩展提供的折叠区间。
本扩展为 `[csv]` 贡献了语言级默认值 `"editor.foldingStrategy": "auto"`，
其优先级高于全局的普通设置，因此即使全局设成了 `indentation` 也能正常折叠。

## 安装

在项目目录下执行，然后**完全退出并重启** VSCode：

```powershell
.\install.ps1
```

脚本用 `$PSScriptRoot` 定位自身，不依赖当前目录或绝对路径。更新时重复执行并重启。

## 卸载

删除 VSCode 扩展目录下的 `montmorill.csv-tree-*` 目录并重启 VSCode。

## 使用

打开 CSV，点行号左侧的折叠箭头，或：

- `Ctrl+K Ctrl+0` 全部折叠
- `Ctrl+K Ctrl+J` 全部展开
- `Ctrl+K Ctrl+1`…`Ctrl+K Ctrl+4` 折叠到第 n 层

## 调试

`fold.js` 不依赖 vscode，可单独测试：

```js
const lines = require('fs').readFileSync('data.csv', 'utf8').split(/\r?\n/);
console.log(require('./fold.js').computeFolds(lines).length);
```

传入自定义规则和提示：

```js
require('./fold.js').computeFolds(lines, [{ type: 'path', name: 'fullname', sep: '/' }], {});
```
