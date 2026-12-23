# CSV Fold

让 VSCode 按 CSV 的层级列折叠行。通用扩展，不绑定具体数据集。

> 新手教程：阅读 [`docs/README.md`](docs/README.md)，或直接用浏览器打开 [`docs/index.html`](docs/index.html) 在交互式演练场里边改边学。

默认行为按以下顺序检测层级，第一条所需列存在的规则生效：

1. 有 `level` 和 `parent` 列：按 `parent` 关系建树折叠（父行可见，子树收起）。
   `parent` 指向哪一列会自动识别：有的数据集写父行的 `id`/`code`，有的写父行的 `name`。
   同一标识重复出现时（例如不同城市下同名的区），用 level 排除层级不符的候选项，
   再取行号最近的那一个。子树行号连续时折成一段，不连续时按连续段分别折叠。
2. 只有 `level` 列：按 level 的嵌套关系折叠。
3. 没有 `level` 但有 `parent` 列：把相邻且 `parent` 相同的行折成一组。
4. 只有路径列（默认列名为 `path`，取值形如 `学院/专业/班级`）：
   按路径前缀分级折叠，分隔符在 `/`、`\`、`>` 中自动识别，每一级前缀各折叠自己名下连续的行。
   路径列名不同时可用 `auto` 规则覆盖 `path`。
5. 以上都没有时不做任何折叠。

连续若干行的 `parent` 相同、但文件里没有这一父行（父级在上层文件或未收录）时，这些行也会折成一组。

表头名不区分大小写。引号字段里的换行不会被当成新的一行：一条记录跨几个物理行，
折叠区间就会覆盖这几行。

## 规则配置：`csvFold.rules`

在 `csvFold.rules` 中配置有序规则数组，可以覆盖默认的检测顺序和列名。
每条规则按需自带列名；所需列不存在或配置无效时自动跳到下一条；全部不适用时回退到内置默认规则。

```json
"csvFold.rules": [
	{ "type": "path", "name": "fullname", "sep": "/" },
	{ "type": "parent", "name": "id", "parent": "pid" },
	{ "type": "group", "by": ["部门"] },
	{ "type": "auto" }
]
```

规则形态：

| 规则 | 说明 |
|---|---|
| `{ "type": "path", "name": "fullname", "sep": "/" }` | 路径列折叠。`name` 可写一个列名、逗号分隔的候选列名或数组；`sep` 省略或写 `"auto"` 时在 `separators`（默认 `/`、`\`、`>`）中按包含该分隔符的非空单元格数量自动识别；可加 `"multiSep": "，"` 把一个单元格拆成多条路径；`"ignoreCase": true` 忽略大小写 |
| `{ "type": "parent", "name": "id", "parent": "pid" }` | 父子指针折叠。`name` 是节点标识列，`parent` 是父级指针列（都可写候选名）。可加 `"level": "level"` 用于消歧；`"ref"` 指定 parent 指向的列（默认指向 `name` 列），写 `"auto"` 时按覆盖率自动识别，识别失败退回 level 折叠（有 level）或相邻 parent 分组（无 level）。可选参数见下 |
| `{ "type": "parent", "id": ["学院","id"], "parent": ["学院","pid"] }` | 复合主键父子折叠，写法见下一节 |
| `{ "type": "level", "name": "level" }` | 只按 level 列嵌套折叠。可加 `"parent": "parent"`、`"id": "id"` 启用归属校验；`"ignoreCase": true` 忽略大小写 |
| `{ "type": "prefix", "name": "code", "lengths": [2, 4, 6] }` | 编号前缀折叠（别名 `code`），适合行政区划代码这类按位数分层的编号。`lengths` 省略时自动取该列所有非空取值的长度集合；可加 `"ignoreCase": true` |
| `{ "type": "group", "by": ["部门","专业"] }` | 相邻行在指定列上取值相同就折成一组。`by` 为数组时按多列共同分组；为字符串时按候选列名取第一个存在的列；`"ignoreCase": true` 忽略大小写 |
| `{ "type": "auto" }` | 执行内置默认规则。可带 `level`、`parent`、`id`、`path`、`ref` 覆盖列名（支持逗号分隔的候选名或数组）；把这些列名设为空字符串 `""` 可停用对应角色。下面列出的规则参数也可直接写在 `auto` 上，会传递给展开后的对应规则 |

省略 `"type"` 时会根据字段推断：有 `lengths` 视为 `prefix`，有 `parent`/`id` 视为 `parent`，有 `by`/`columns` 视为 `group`，其余视为 `path`。

内置默认规则等价于：

```json
[
	{ "type": "parent", "id": "id", "parent": "parent", "level": "level", "ref": "auto" },
	{ "type": "level", "name": "level", "id": "id" },
	{ "type": "level", "name": "level" },
	{ "type": "group", "by": "parent" },
	{ "type": "path", "name": "path", "sep": "auto" }
]
```

如果列名不同但仍想沿用“自动选择策略”的行为，可以在 `auto` 规则里直接覆盖列名：

```json
"csvFold.rules": [
	{
		"type": "auto",
		"level": "层级",
		"parent": "父级,pid",
		"id": "标识,code",
		"path": "部门路径"
	}
]
```

`auto` 会按覆盖后的列名展开上面的默认规则链；例如把 `"level": ""` 设为空字符串后，不再尝试父子建树和 level 折叠，只保留按 `parent` 分组和路径折叠。复合主键仍需使用显式的 `parent` 规则。

## 编号前缀规则（prefix / code）

当层级完全写在编号的位数里（例如中国行政区划代码：`11` 省级、`1301` 地市级、`130102` 县级），可以用 `prefix` 规则（别名 `code`），不依赖 `parent` 或 `level`：

```json
"csvFold.rules": [
	{ "type": "prefix", "name": "code", "lengths": [2, 4, 6] }
]
```

- `lengths` 决定截取哪些长度的前缀；也可以写逗号分隔字符串 `"2,4,6"`。省略时会自动取该列所有非空取值的长度集合（对 `11`、`1301`、`130102` 混合的文件就是 `[2, 4, 6]`）。如果所有代码都是等宽的 6 位（如 `110000`、`110100`、`110101`），需要显式写 `"lengths": [2, 4, 6]`。
- 只有**前缀本身也是该列的某个取值**时，才把它当作锚点去折叠名下连续的行。例如只有 `110101` 这样的县级代码而没有 `1101` 市辖区行时，不会凭空以第一个区为起点折叠其它区；它们仍会折在省级 `11` 下面。
- 每个锚点前缀折叠它名下连续的行段，规则与 `path` 相同；行号不连续时按连续段分别折叠。
- 列值会去掉首尾空白；`"ignoreCase": true` 在截取前缀前把值转成小写。

例如下面的文件：

```csv
code,name
11,北京市
110101,东城区
110102,西城区
13,河北省
1301,石家庄市
130102,长安区
130104,桥西区
1302,唐山市
130203,路北区
```

配置 `{ "type": "prefix", "name": "code" }` 后得到折叠区间：第 2–4 行（北京）、第 5–10 行（河北）、第 6–8 行（石家庄）、第 9–10 行（唐山）。

## parent 指向列的自动识别

`ref: "auto"` 不写死 `parent` 引用的是 `id` 还是 `name`。扩展统计每个候选列（排除 `parent`、`level` 列和 `refExclude`）
的取值覆盖了多少个不同的 `parent` 值，覆盖率最高者胜出；同分时优先 `id` 列，
其次 `refNames` 里的名字列，再次表头靠前的列。非 `id` 列覆盖率低于 `refMinCoverage` 时认为只是巧合，
不使用该识别结果。

自动识别不对时把 `ref` 写成具体列名，或用 `refExclude` 排除干扰列。

## 复合主键（多列共同标识一行）

当 `id` 只在分组内唯一（例如不同学院都有 `id=1`），单列 `id`/`pid` 会串树，可以把 `id` 和 `parent` 配成列数组：

```json
"csvFold.rules": [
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

## 规则级参数

所有自动检测参数都写在具体规则上，不再有全局 hints：

| 参数 | 适用规则 | 默认值 | 说明 |
|---|---|---|---|
| `ignoreCase` | 全部 | `false` | 列值比较是否忽略大小写 |
| `separators` | `path`（以及 `auto`） | `["/", "\\", ">"]` | `sep: "auto"` 时自动识别分隔符的候选列表 |
| `refNames` | `parent`（以及 `auto`） | `["name"]` | `ref: "auto"` 时同覆盖率下优先当作显示名的列（`id` 列仍优先于它） |
| `refMinCoverage` | `parent`（以及 `auto`） | `0.1` | `ref: "auto"` 时非 id 列的最低覆盖率 |
| `refExclude` | `parent`（以及 `auto`） | `[]` | `ref: "auto"` 时额外排除的列名，可写逗号分隔字符串或数组 |
| `levelStep` | `parent`（以及 `auto`） | `1` | level 相邻层级的步长 |

示例：

```json
"csvFold.rules": [
	{
		"type": "parent",
		"name": "id",
		"parent": "pid",
		"level": "level",
		"ref": "auto",
		"refNames": ["名称"],
		"refMinCoverage": 0.2,
		"refExclude": ["备注"],
		"levelStep": 10,
		"ignoreCase": true
	},
	{
		"type": "path",
		"name": "路径",
		"sep": "auto",
		"separators": ["/", ">"],
		"ignoreCase": true
	}
]
```

## CSV 解析：`csvFold.parser`

```json
"csvFold.parser": {
	"delimiter": "",
	"quote": "\""
}
```

- `delimiter`：字段分隔符（取第一个字符）。留空时按当前语言模式自动选择，见下表；显式设置后对所有语言模式生效
- `quote`：引号字符（取第一个字符），默认 `"`；字段内的引号用双写转义

## 衍生格式

除 `csv` 外，扩展同时支持常见的 CSV 衍生语言模式（`tsv`、`csv (pipe)` 等通常由 Rainbow CSV 等扩展注册）：

| 语言模式 | 默认分隔符 | 说明 |
|---|---|---|
| `csv` | `,` | 普通 CSV |
| `tsv` | 制表符 `\t` | 制表符分隔 |
| `ssv` / `csv (whitespace)` | 空白 | 连续空格/制表符视为一个分隔符，行首行尾空白忽略 |
| `psv` / `csv (pipe)` | `\|` | 竖线分隔 |
| `csv (semicolon)` | `;` | 分号分隔 |
| `dynamic csv` | 自动探测 | 在 `,`、`\t`、`;`、`\|` 中按首行出现次数选择 |

其他语言模式按 `,` 处理。需要覆盖语言默认值时，在 `csvFold.parser.delimiter` 里显式指定分隔符即可。

## 折叠策略

VSCode 在 `editor.foldingStrategy` 为 `indentation` 时不会调用扩展提供的折叠区间。
本扩展为上述所有语言模式贡献了语言级默认值 `"editor.foldingStrategy": "auto"`，
其优先级高于全局的普通设置，因此即使全局设成了 `indentation` 也能正常折叠。

## 安装

在项目目录下执行，然后**完全退出并重启** VSCode：

```powershell
.\install.ps1
```

脚本用 `$PSScriptRoot` 定位自身，不依赖当前目录或绝对路径。更新时重复执行并重启。

## 卸载

删除 VSCode 扩展目录下的 `montmorill.csv-fold-*` 目录并重启 VSCode。

## 使用

打开 CSV，点行号左侧的折叠箭头，或：

- `Ctrl+K Ctrl+0` 全部折叠
- `Ctrl+K Ctrl+J` 全部展开
- `Ctrl+K Ctrl+1`…`Ctrl+K Ctrl+4` 折叠到第 n 层

## 命令

在命令面板（`Ctrl+Shift+P`）输入 `CSV Fold`，或在 CSV 编辑器的右键菜单里使用：

| 命令 | 说明 |
|---|---|
| `CSV Fold: 按层级排序行` | 按当前生效规则的层级重排数据行：父行在子树之前、每棵子树连续。`parent` 规则按树先序遍历（同级保持原始相对顺序）；`path` 按路径各段、`prefix` 按编号字符串、`group` 按分组键排序；`level` 规则的层级由行序决定，保持原顺序。表头和每行原始文本（含引号字段里的换行）保持不变，修改可用 `Ctrl+Z` 撤销 |
| `CSV Fold: 快速编辑规则…` | 快捷菜单：通过问答添加一条规则（parent / level / path / prefix / group / auto）、打开规则设置 JSON、显示当前生效规则、清空自定义规则 |
| `CSV Fold: 打开规则设置 JSON` | 打开工作区（或用户）的 `settings.json` 编辑 `csvFold.rules` |
| `CSV Fold: 清空自定义规则（恢复默认）` | 确认后把 `csvFold.rules` 设为 `[]`，回到内置默认规则 |
| `CSV Fold: 显示当前生效规则` | 在“CSV Fold”输出面板列出表头列、规则来源（自定义/内置默认/auto 展开）、生效规则 JSON、折叠区间数量与预览 |

`快速编辑规则…` 的“添加规则”会用当前文件的表头列作为选项；已有规则时可以选择追加、插到最前或替换。规则会写入工作区设置（没有打开工作区时写入用户设置）。

## 调试

`fold.js` 不依赖 vscode，可单独测试：

```js
const lines = require('fs').readFileSync('data.csv', 'utf8').split(/\r?\n/);
console.log(require('./fold.js').computeFolds(lines).length);
```

传入自定义规则和解析选项：

```js
require('./fold.js').computeFolds(lines, [{ type: 'path', name: 'fullname', sep: '/' }], {
	parser: { delimiter: ',' },
});
```
