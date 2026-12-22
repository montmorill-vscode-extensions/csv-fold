# 第 10 章 配方、调试与排查

[返回目录](README.md)

## 常见配方

下面的 settings 片段都可以直接写进 `.vscode/settings.json`。

### 标准组织架构（默认规则）

```csv
id,parent,level,name
```

不用配置。如果想显式写出来：

```json
{
	"csvFold.rules": [
		{ "type": "parent", "id": "id", "parent": "parent", "level": "level", "ref": "auto" }
	]
}
```

### parent 指向名称

```json
{
	"csvFold.rules": [
		{ "type": "parent", "id": "id", "parent": "parent", "level": "level", "ref": "auto", "refNames": ["name", "名称"] }
	]
}
```

或者干脆写死 `"ref": "名称"`。

### 中文表头，保留自动策略

```json
{
	"csvFold.rules": [
		{ "type": "auto", "level": "层级", "parent": "父级", "id": "标识", "path": "路径" }
	]
}
```

### 只有层级数字的大纲

```json
{
	"csvFold.rules": [
		{ "type": "level", "name": "level", "parent": "parent", "id": "id" }
	]
}
```

混排数据一定要带 `parent`/`id` 做归属校验；纯大纲可以只写 `{ "type": "level", "name": "level" }`。

### 路径分类

```json
{
	"csvFold.rules": [
		{ "type": "path", "name": "fullname", "sep": "auto" }
	]
}
```

一个单元格多条路径（例如 `生鲜/蔬菜；促销/蔬菜`）：

```json
{
	"csvFold.rules": [
		{ "type": "path", "name": "tags", "multiSep": "；" }
	]
}
```

### 行政区划代码（只用编号前缀）

`省市区县.csv` 这类文件如果只有 `code` 列（没有 `level`/`parent`），或者不想依赖它们：

```json
{
	"csvFold.rules": [
		{ "type": "prefix", "name": "code", "lengths": [2, 4, 6] }
	]
}
```

`11`/`1301`/`130102` 这种变长代码可以省略 `lengths`（自动取该列出现过的长度集合），规则写 `{ "type": "prefix", "name": "code" }` 即可；等宽的 6 位标准代码则要显式写 `"lengths": [2, 4, 6]`。如果文件本身带有 `level,parent,code,...` 且 `parent` 写的是上级 `code`，内置默认规则通过 `ref: "auto"` 就能自动选中 `code` 建树，无需额外配置。

### 按列分组

```json
{
	"csvFold.rules": [
		{ "type": "group", "by": ["部门", "专业"], "ignoreCase": true }
	]
}
```

### 多分组内编号重复

```json
{
	"csvFold.rules": [
		{ "type": "parent", "id": ["学院", "id"], "parent": ["学院", "pid"] }
	]
}
```

### 一条组合规则

先试路径列，再试父子树，最后退回按部门分组：

```json
{
	"csvFold.rules": [
		{ "type": "path", "name": ["fullname", "路径"], "sep": "auto" },
		{ "type": "parent", "id": "id", "parent": "pid", "level": "level", "ref": "auto" },
		{ "type": "group", "by": "部门" },
		{ "type": "auto" }
	]
}
```

## 调试

`fold.js` 不依赖 `vscode`，可以在 Node 里单独调用，传入每一行文本、规则和解析选项：

```js
const fs = require('fs');
const { computeFolds } = require('./fold.js');

const lines = fs.readFileSync('guide/examples/01-org-tree.csv', 'utf8').split(/\r?\n/);
console.log(computeFolds(lines));
// [ { startLine: 1, endLine: 6 }, { startLine: 2, endLine: 4 }, { startLine: 5, endLine: 6 } ]
```

返回值是 0 起始的 `{ startLine, endLine }` 闭区间（表头是第 0 行），按起始行升序、同起点按结束行降序排列。加上编辑器行号只需 `+ 1`。

传入自定义规则和 parser：

```js
const folds = computeFolds(
	['层级,id,上级,名称', '1,1,,总部', '2,2,1,技术部', '3,3,2,前端组'],
	[{ type: 'parent', id: 'id', parent: '上级', level: '层级' }],
	{ parser: { delimiter: ',', quote: '"' } },
);
console.log(folds);
// [ { startLine: 1, endLine: 3 }, { startLine: 2, endLine: 3 } ]
```

浏览器里的交互式演练场（`guide/index.html`）用的是同一个 `computeFolds`，可以快速验证一份 CSV + 一套规则会产生哪些折叠区间。

## 故障排查

| 现象 | 可能原因与处理 |
|---|---|
| 打开 CSV 没有折叠箭头 | 1) 文件语言模式不在支持列表中（看 VS Code 状态栏，应为 `CSV`、`TSV`、`SSV`、`CSV (pipe)` 等；扩展在对应语言模式下激活）。2) 对应语言级设置（如 `[csv]`）里 `editor.foldingStrategy` 被你手动改成了 `indentation`——扩展贡献的默认值是 `auto`，若被覆盖请删掉自定义项。3) 表头列名与规则不匹配，所有规则（含默认规则）都不适用。4) `csvFold.parser` 的分隔符/引号与文件不符（显式设置的 `delimiter` 会覆盖语言模式的默认分隔符），表头没解析出列。 |
| 写了规则但没生效 | 检查 `type` 是否拼对、列名是否与表头一致（大小写和首尾空白本身不敏感）、必需的列是否存在。注意显式 `parent` 规则写了 `level` 时 level 列必须存在，否则整条规则会被跳过。也检查是不是排在前面的另一条规则已经生效了。 |
| 规则不适用时结果空白 | 配置的规则全部不适用会回退到**内置默认规则**，不是“不折叠”。若默认规则也不适用才会空白。 |
| `auto` 后面的规则永远不执行 | `auto` 是兜底规则，展开后都不适用时返回空数组而不是不适用，会终止规则链。把它放到最后。 |
| 父子树挂错父级 | 1) `id` 重复：补上 `level`（和正确的 `levelStep`），或改用[复合主键](05-composite.md)。2) `ref: "auto"` 选错引用列：用 `refNames`、`refExclude` 或显式 `ref` 指定。3) 没有 `level` 列时按“行号最近的同名候选”匹配，检查是否重名。 |
| 折叠区间断开成好几段 | 子树的行号不连续时按连续段分别折叠；尽量按先序遍历排序数据。路径前缀同理，只折叠连续的行段。 |
| `parent` 为空的顶层行被折进前一个节点 | 没有 `parent` 但有有限 `level` 的行会挂到前面最近的更低层节点；检查这些行的 `parent` 或 `level` 是否填错。 |
| 缺父行的兄弟行折成了一组 | 这是有意行为：连续且 `parent` 相同、但文件里没有该父键的行会折成一组。 |
| level 折叠吞掉了后续无关行 | 只按 level 的嵌套没有归属校验；给 `level` 规则加 `parent` 和 `id`。 |
| 路径列没按预期分层 | 检查 `sep`：自动识别只会在 `separators` 候选里挑包含它的单元格最多的一个；混合分隔符时写死 `sep` 或清洗数据。一个单元格多条路径需要 `multiSep`。 |
| 多行字段的折叠行号不对 | 检查 `csvFold.parser` 的 `quote`（引号只在字段开头生效）与 `delimiter`；引号内的换行算同一条记录、占多个物理行，这是预期行为。 |
| 修改了设置但没变化 | 确认保存的是 `csvFold.rules` / `csvFold.parser` 实际生效的作用域（工作区设置覆盖用户设置）；扩展监听配置变化并清空缓存，下一次折叠请求生效。 |
| 想确认某一层的折叠区间 | 在设置里临时把该条规则单独放进 `csvFold.rules`，或用上面的 Node 片段直接算。 |

## 回看默认行为

```json
[
	{ "type": "parent", "id": "id", "parent": "parent", "level": "level", "ref": "auto" },
	{ "type": "level", "name": "level", "id": "id" },
	{ "type": "level", "name": "level" },
	{ "type": "group", "by": "parent" },
	{ "type": "path", "name": "path", "sep": "auto" }
]
```

[上一章：CSV 解析 parser](09-parser.md) · [返回目录](README.md)
