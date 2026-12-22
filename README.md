# CSV Tree

让 VSCode 按 CSV 的层级列折叠行。通用扩展，不绑定具体数据集。

- 有 `level` 列：按 `parent` 关系建树折叠（父行可见，子树收起）。
  `parent` 指向哪一列会自动识别：有的数据集写父行的 `id`/`code`，有的写父行的 `name`，
  都能正确处理。同一标识重复出现时（例如不同城市下同名的区），用 level 排除层级不符的候选项，
  再取行号最近的那一个。
  子树行号连续时折成一段；不连续时（例如按 id 排序导致某个父行的子行散落在别处）
  按连续段分别折叠，不会把其它分支的行吞进来。
- 无 `level` 列但有 `parent` 列：把相邻且 `parent` 相同的行折成一组。
- 连续若干行的 `parent` 相同、但文件里没有这一父行（父级在上层文件或未收录）时，这些行也折成一组，
  否则它们没有任何可折叠的区间。
- 没有 `level`/`parent` 列但有路径列（如 `部门路径`，取值形如 `学院/专业/班级`）：按路径前缀分级折叠，
  每一级前缀（学院、学院/专业、学院/专业/班级）各折叠自己名下连续的行。
  分隔符在 `/`、`\`、`>` 中自动识别。子树的行不连续时（导出顺序未必按路径排序）按连续段分别折叠。
- 以上都没有时不做任何折叠。

表头名不区分大小写。

引号字段里的换行不会被当成新的一行：一条记录跨几个物理行，折叠区间就会覆盖这几行。

## parent 指向列的自动识别

不写死 `parent` 引用的是 `id` 还是 `name`。扩展会统计每个候选列（排除 `parent`、`level` 列）
的取值覆盖了多少个不同的 `parent` 值，覆盖率最高者胜出；同分时优先配置的 `id` 列，
其次 `name`/`title`/`label` 这类名字列，再次表头靠前的列。覆盖率低于 10% 且不是 `id` 列时
认为只是巧合，退回按 `id` 校验归属的旧逻辑。

例如 citypopulation 的导出里 `parent` 写的是 `name`，而 `id` 是行自己的编号；
扩展会自动选中 `name`，折叠关系因此正确。自动识别不对时，可用
`csvTree.fields.ref` 手动指定（见下）。

## 折叠策略

VSCode 在 `editor.foldingStrategy` 为 `indentation` 时不会调用扩展提供的折叠区间。
本扩展为 `[csv]` 贡献了语言级默认值 `"editor.foldingStrategy": "auto"`，
其优先级高于全局的普通设置，因此即使全局设成了 `indentation` 也能正常折叠。

## 字段名配置

列名不写死在代码里，可在 `csvTree.fields` 中按角色配置候选字段名。值用逗号分隔多个候选名，按顺序匹配表头，取第一个存在的名字（不区分大小写、忽略首尾空白）。`level`、`parent`、`id`、`path` 有默认候选名，`ref` 默认留空（自动识别）。

```json
"csvTree.fields": {
	"level": "level, 层级",
	"parent": "parent, 父级, pid",
	"id": "id, code",
	"ref": "name",
	"path": "path, 路径, 部门路径"
}
```

只写需要覆盖的角色即可，其余沿用默认值。把 `level` 设为空字符串 `""` 可忽略 level，改为按相邻且 `parent` 相同的行分组。

`ref` 是 `parent` 指向的目标列，默认留空表示自动识别；只有自动识别不对时才需要写。

`path` 是路径列的候选名，默认 `path`、`路径`、`部门路径`。它在没有 `level`/`parent` 列时生效；设为空字符串 `""` 可关闭路径折叠。

## 规则式检测：`csvTree.rules`

`csvTree.rules` 的默认值就是旧版自动检测逻辑的新版写法，按顺序为：

```json
[
	{ "type": "parent", "name": "id", "parent": "parent", "level": "level", "ref": "auto" },
	{ "type": "level", "name": "level", "id": "id" },
	{ "type": "level", "name": "level" },
	{ "type": "group", "by": "parent" },
	{ "name": "path, 路径, 部门路径", "sep": "auto" }
]
```

即：有 level+parent 时按 parent 建树（ref 自动识别，识别失败退回 level 折叠）；只有 level 时按 level 折叠；没有 level 时按相邻 parent 分组；都没有时按路径列折叠。
`csvTree.fields` 是 `rules` 的兼容别名：自定义 `fields` 时会翻译成等价规则执行（复合主键、禁用 level、自定义列名等），且优先于默认规则，不会出现默认规则抢先命中的情况。

需要按固定优先级决定“用哪一列当层级”时，可以在 `csvTree.rules` 中配置自己的规则（数组，按顺序尝试，第一条所需列都存在的规则生效；都没有命中时回退到自定义 `csvTree.fields` 翻译出的规则，否则回退到默认规则）：

```json
"csvTree.rules": [
	{ "name": "fullname", "sep": "/" },
	{ "name": "id", "parent": "pid" },
	{ "type": "group", "by": ["部门"] },
	{ "type": "auto" }
]
```

含义：先看有没有 `fullname` 列，有就用 `/` 作为层级路径折叠；没有再看有没有 `id` 和 `pid` 列，有就按父子指针折叠。规则可用的形态：

| 规则 | 说明 |
|---|---|
| `{ "name": "fullname", "sep": "/" }` | 路径列折叠。`name` 可写多个候选列（逗号分隔）；`sep` 省略或写 `"auto"` 时自动识别 `/`、`\`、`>`；可加 `"multiSep": "，"` 把一个单元格拆成多条路径（如 `deptPaths`） |
| `{ "name": "id", "parent": "pid" }` | 父子指针折叠；`name` 是节点标识列，`parent` 是父级指针列（都可写逗号分隔的候选名）。可加 `"level": "level"` 用于消歧；`"ref"` 指定 parent 指向的列，默认指向 `name` 列，写 `"auto"` 时按覆盖率自动识别，识别失败则退回 level 栈折叠（有 level）或相邻 parent 分组（无 level） |
| `{ "type": "parent", "id": ["学院","id"], "parent": { "学院": "学院", "pid": "id" } }` | 复合主键父子折叠，写法见下一节 |
| `{ "type": "level", "name": "level" }` | 只按 level 列嵌套折叠。可加 `"parent": "parent", "id": "id"` 启用旧版带 id 前缀校验的 level 栈折叠（`computeLevelFolds`） |
| `{ "type": "group", "by": ["部门","专业"] }` | 相邻行在指定列取值相同就折成一组 |
| `{ "type": "auto" }` | 按内置默认规则执行（即上面的默认规则），不读取用户的 `csvTree.fields` 配置 |

规则所需的列不存在或配置无效时自动跳到下一条规则；`parent` 规则没有 `level` 也能建树（同名候选取行号最近的）。

## 提示/阈值：`csvTree.hints`

自动检测中用到的 hint 都可以覆盖（默认值见 `DEFAULT_CONFIG.hints`）：

```json
"csvTree.hints": {
	"names": ["name"],
	"pathSeparators": ["/", "\\", ">"],
	"refMinCoverage": 0.1,
	"levelStep": 1
}
```

- `names`：`ref: "auto"` 自动识别 parent 指向列时，同覆盖率下优先当“显示名”的列（`id` 列仍优先于它）
- `pathSeparators`：路径列自动识别分隔符的候选，按出现次数判定，同票取靠前者
- `refMinCoverage`：自动 ref 识别对非 id 列的最低覆盖率（默认 0.1）
- `levelStep`：level 层级步长（默认 1）

## 复合主键（多列共同标识一行）

当 `id` 只在分组内唯一（例如不同学院都有 `id=1`），单列 `id`/`pid` 会串树，可以把 `id` 和 `parent` 配成列数组或映射对象：

```json
"csvTree.fields": {
	"level": "",
	"id": ["学院", "id"],
	"parent": ["学院", "pid"]
}
```

含义：一行自身的键是 `(学院, id)`，它的父键是 `(学院, pid)`，按位置对应匹配，例如：

```csv
学院,id,pid,name
计算机,1,,计算机学院
计算机,2,1,软件工程
数学,1,,数学学院
数学,2,1,数学系
```

`(计算机, 2)` 的父键 `(计算机, 1)` 只会匹配到计算机学院，`(数学, 2)` 匹配数学系。没有 `level` 列也可以建树；有 `level` 列时会用它消歧同键重复的行。

也可以写成显式映射（键是当前行的列，值是 `id` 数组中父级键的列）：

```json
"id": ["学院", "id"],
"parent": { "学院": "学院", "pid": "id" }
```

说明：

- 数组是复合键的列名（每项精确匹配表头，不区分大小写和首尾空白），不是候选名；单列候选名仍用逗号分隔的字符串。
- 匹配时按列值元组比较（内部用 `JSON.stringify`，不拼接分隔符，值里含 `|`、`，`、引号都不会冲突）。
- `id` 数组和 `parent` 数组长度必须一致；`parent` 对象的键数必须等于 `id` 数组长度；配置解析失败时回退到普通字段识别。

## 安装

在项目目录下执行，然后**完全退出并重启** VSCode：

```powershell
.\install.ps1
```

脚本用 `$PSScriptRoot` 定位自身，不依赖当前目录或绝对路径。更新时重复执行并重启。

## 卸载

删除上面的目录并重启 VSCode。

## 使用

打开 CSV，点行号左侧的折叠箭头，或：

- `Ctrl+K Ctrl+0` 全部折叠
- `Ctrl+K Ctrl+J` 全部展开
- `Ctrl+K Ctrl+1`…`Ctrl+K Ctrl+4` 折叠到第 n 层

## 调试

`fold.js` 不依赖 vscode，可单独测试：

```js
node -e "console.log(require('./fold.js').computeFolds(require('fs').readFileSync('data.csv','utf8').split(/\r?\n/)).length)"
```
