# CSV Hierarchy Fold

让 VSCode 按 CSV 的层级列折叠行。通用扩展，不绑定具体数据集。

- 有 `level` 列：按 level 的嵌套关系折叠（父行可见，子树收起）。要求数据按层级排序、子树连续。
  同时用 `parent` / 标识列校验归属：行的 `parent` 必须等于祖先的标识，
  且标识需以祖先标识开头；不匹配就结束当前折叠，避免把排序上相邻但不同分支的行吞进来。
  连续若干行的 `parent` 相同、但文件里没有这一父行（父级在上层文件或未收录）时，这些行也折成一组，
  否则它们没有任何可折叠的区间。
- 无 `level` 列但有 `parent` 列：把相邻且 `parent` 相同的行折成一组。
- 两列都没有时不做任何折叠。

表头名不区分大小写。

## 折叠策略

VSCode 在 `editor.foldingStrategy` 为 `indentation` 时不会调用扩展提供的折叠区间。
本扩展为 `[csv]` 贡献了语言级默认值 `"editor.foldingStrategy": "auto"`，
其优先级高于全局的普通设置，因此即使全局设成了 `indentation` 也能正常折叠。

## 字段名配置

列名不写死在代码里，可在 `csvHierarchyFold.fields` 中按角色配置候选字段名。值用逗号分隔多个候选名，按顺序匹配表头，取第一个存在的名字（不区分大小写、忽略首尾空白）。默认为 `level`、`parent`、`id`。

```json
"csvHierarchyFold.fields": {
	"level": "level, 层级",
	"parent": "parent, 父级, pid",
	"id": "id, code"
}
```

只写需要覆盖的角色即可，其余沿用默认值。把 `level` 设为空字符串 `""` 可忽略 level，改为按相邻且 `parent` 相同的行分组。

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
