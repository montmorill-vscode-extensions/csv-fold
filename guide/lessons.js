/* CSV Fold 交互式教程的课程数据。
 * 同时支持浏览器（window.CSV_FOLD_LESSONS）与 Node（module.exports）。
 * expectedFolds 是初始示例的折叠区间（1-based 闭区间，与 computeFolds 排序一致），
 * 用于在页面里提示“当前结果是否与示例预期一致”。
 */
(function (root, factory) {
	const lessons = factory();
	if (typeof module === 'object' && module.exports) {
		module.exports = lessons;
	} else {
		root.CSV_FOLD_LESSONS = lessons;
	}
})(typeof self !== 'undefined' ? self : this, function () {
	const defaultParser = { delimiter: ',', quote: '"' };
	const chapter = (key, title, file) => ({ key, title, file });

	return [
		{
			id: 'quickstart',
			title: '第一次折叠：默认的父子树',
			chapter: chapter('01', '第 1 章 · 快速开始', '01-quickstart.md'),
			body: `
<p><strong>CSV Fold</strong> 是一个 VS Code 扩展：它读取 CSV 里的层级列，算出“哪些行可以折叠”，再把折叠区间交给编辑器。你不需要改数据，只要表头列名符合约定，内置默认规则就会生效。</p>
<p>这份示例有 6 行数据和 1 行表头。第一条记录被当作<strong>表头</strong>（列名不区分大小写、忽略首尾空白），其余每条记录是一个节点。表头里同时有 <code>id</code>、<code>parent</code>、<code>level</code>，于是默认规则第 1 条“父子指针”生效：<code>parent</code> 写的是父行的 <code>id</code>。</p>
<ul>
	<li><code>id=1</code> 总公司 → 技术部（2）、市场部（3）</li>
	<li>技术部 → 前端组（4）、后端组（5）；市场部 → 品牌推广（6）</li>
</ul>
<p>每个有子节点的行都会出现折叠箭头：<strong>第 2 行</strong>（总公司）折叠第 3–7 行，<strong>第 3 行</strong>（技术部）折叠第 4–5 行，<strong>第 6 行</strong>（市场部）折叠第 7 行。折叠区间包含起始行和结束行，收起时隐藏的是起始行的下一行到最后一行。</p>
<p>在 VS Code 里，除了点击行号左侧的箭头，还可以用 <code>Ctrl+K Ctrl+0</code> 全部折叠、<code>Ctrl+K Ctrl+J</code> 全部展开、<code>Ctrl+K Ctrl+1…4</code> 折叠到第 n 层。</p>`,
			tryIt: '点击“全部折叠”按钮看看所有子树收起后的样子，再点“全部展开”。也可以在 CSV 末尾加一行 <code>7,3,3,销售组</code>，观察“市场部”的折叠范围是否把新行也包含进去。',
			csv: `id,parent,level,name
1,,1,总公司
2,1,2,技术部
4,2,3,前端组
5,2,3,后端组
3,1,2,市场部
6,3,3,品牌推广`,
			rules: [],
			parser: defaultParser,
			expectedFolds: [[2, 7], [3, 5], [6, 7]],
		},
		{
			id: 'level-only',
			title: '只有 level 列：按层级嵌套折叠',
			chapter: chapter('02', '第 2 章 · 内置默认规则链', '02-defaults.md'),
			body: `
<p>内置默认规则会按固定顺序尝试多种形态，取第一条所需列存在的规则。这份表没有 <code>id</code>、<code>parent</code>、<code>path</code>，只有 <code>level</code>：父子指针规则需要 <code>parent</code> 和 <code>level</code>，不适用；带 <code>id</code> 校验的 level 规则需要 <code>id</code>，也不适用；最后落到<strong>只按 level 嵌套折叠</strong>。</p>
<p><code>level</code> 数值表示层级：1 是顶层，2 是下一层，3 是再下一层。每个较低 level 的行会拥有它后面、直到出现同级或更高级行之前的所有行。</p>
<ul>
	<li><strong>第 2 行</strong> 第一章 → 折叠第 3–5 行</li>
	<li><strong>第 3 行</strong> 1.1 节 → 折叠第 4 行</li>
	<li><strong>第 6 行</strong> 第二章 → 折叠第 7 行</li>
</ul>
<p>没有 <code>id</code> 与 <code>parent</code> 时不做归属校验，只看 level 的升降。如果文件里不同分支的行交错排列，就需要第 7 章介绍的 <code>parent</code>/<code>id</code> 校验。</p>`,
			tryIt: '把最后一行 <code>2,2.1 节</code> 的 level 改成 <code>1</code>，它就会变成新的一章，折叠区间随之变化。',
			csv: `level,name
1,第一章
2,1.1 节
3,1.1.1 小节
2,1.2 节
1,第二章
2,2.1 节`,
			rules: [],
			parser: defaultParser,
			expectedFolds: [[2, 5], [3, 4], [6, 7]],
		},
		{
			id: 'parent-only',
			title: '只有 parent 列：相邻同组折叠',
			chapter: chapter('02', '第 2 章 · 内置默认规则链', '02-defaults.md'),
			body: `
<p>这份表只有 <code>parent</code> 和 <code>name</code>。父子指针规则需要 <code>level</code> 列，不适用；level 规则没有 <code>level</code> 列，也不适用；最后默认规则里的 <code>group</code> 生效：<strong>相邻且 parent 相同的行折成一组</strong>。</p>
<ul>
	<li>第 2–3 行的 parent 都是 A → <strong>第 2 行</strong>折叠第 3 行</li>
	<li>第 4–6 行的 parent 都是 B → <strong>第 4 行</strong>折叠第 5–6 行</li>
	<li>最后一行 parent 又是 A，但它不与前面的 A 相邻，所以单独留着，不折叠</li>
</ul>
<p>这种形态常见于没有层级编号、但按分组排好序的清单式 CSV。</p>`,
			tryIt: '把最后一行 <code>A,橙子</code> 移到第 3 行之后，让三行 A 相邻，观察折叠区间怎样变化。',
			csv: `parent,name
A,苹果
A,香蕉
B,白菜
B,菠菜
B,土豆
A,橙子`,
			rules: [],
			parser: defaultParser,
			expectedFolds: [[2, 3], [4, 6]],
		},
		{
			id: 'path-default',
			title: '只有 path 列：按路径前缀折叠',
			chapter: chapter('02', '第 2 章 · 内置默认规则链', '02-defaults.md'),
			body: `
<p>表头里只有 <code>path</code> 和 <code>name</code>。默认规则前面的规则都不适用，最后一条 path 规则生效。分隔符在 <code>/</code>、<code>\\</code>、<code>&gt;</code> 中自动识别——这里出现的是 <code>/</code>。</p>
<p>路径 <code>学院/计算机/软件工程</code> 会拆出前缀 <code>学院</code>、<code>学院/计算机</code>、<code>学院/计算机/软件工程</code>。每个前缀收集拥有该前缀的行，只折叠<strong>连续</strong>的行段：</p>
<ul>
	<li><strong>第 2 行</strong> → 折叠第 3–5 行（前缀 <code>学院</code>）</li>
	<li><strong>第 2 行</strong> → 折叠第 3–4 行（前缀 <code>学院/计算机</code>）</li>
	<li><strong>第 2 行</strong> → 折叠第 3 行（前缀 <code>学院/计算机/软件工程</code>）</li>
</ul>
<p>同一行上有多个前缀时，会得到多个共享起点的折叠区间（起点相同、终点不同），下方列表会分别列出；编辑器行号旁只显示一个箭头，点击后会收起这一行下面的整段子树。只有一行匹配的前缀，以及只有一个匹配行的叶子路径，不会产生折叠区间。</p>`,
			tryIt: '把第 4 行 <code>学院/计算机/人工智能,智能1班</code> 改成 <code>学院/数学/人工智能,智能1班</code>，看看“计算机”下的折叠范围缩短到哪一行。',
			csv: `path,name
学院/计算机/软件工程,软件1班
学院/计算机/软件工程,软件2班
学院/计算机/人工智能,智能1班
学院/数学/应用数学,数学1班`,
			rules: [],
			parser: defaultParser,
			expectedFolds: [[2, 5], [2, 4], [2, 3]],
		},
		{
			id: 'rules',
			title: '列名不同时，写第一条规则',
			chapter: chapter('03', '第 3 章 · 规则配置入门', '03-rules.md'),
			body: `
<p>这份表的表头换成了中文：<code>层级</code>、<code>id</code>、<code>上级</code>、<code>名称</code>。内置默认规则只认 <code>level</code>、<code>parent</code>、<code>path</code> 等约定列名，所以什么也没折。把列名告诉扩展的办法是在 settings.json 里写 <code>csvFold.rules</code>。</p>
<p>当前配置里有一条显式规则：</p>
<pre><code>{ "type": "parent", "id": "id", "parent": "上级", "level": "层级" }</code></pre>
<ul>
	<li><code>type</code> 指定规则类型；<code>id</code>、<code>parent</code>、<code>level</code> 是这份表里对应的列名。</li>
	<li>规则按数组顺序尝试，<strong>第一条所需列都存在的规则生效</strong>；如果所有配置的规则都不适用，会回退到内置默认规则（不是“不折叠”）。</li>
	<li>省略 <code>type</code> 也能推断：有 <code>parent</code>/<code>id</code> 视为 parent，有 <code>by</code>/<code>columns</code> 视为 group，其余有 <code>name</code>/<code>sep</code> 视为 path。</li>
</ul>
<p>结果：<strong>第 2 行</strong>（总部）折叠第 3–6 行，<strong>第 3 行</strong>（技术部）折叠第 4–5 行。</p>`,
			tryIt: '把规则里的 <code>"level": "层级"</code> 改成 <code>"level": "level"</code>。此时 <code>level</code> 列不存在，规则不适用并回退到默认规则，折叠全部消失；再改回来就恢复了。',
			csv: `层级,id,上级,名称
1,1,,总部
2,2,1,技术部
3,3,2,前端组
3,4,2,后端组
2,5,1,市场部`,
			rules: [{ type: 'parent', id: 'id', parent: '上级', level: '层级' }],
			parser: defaultParser,
			expectedFolds: [[2, 6], [3, 5]],
		},
		{
			id: 'parent-ref',
			title: 'parent 指向 name：ref 自动识别',
			chapter: chapter('04', '第 4 章 · parent 父子指针规则', '04-parent.md'),
			body: `
<p>这份表的 <code>parent</code> 列写的是“总部”“技术部”这些<strong>名字</strong>，而不是 <code>id</code>。如果写死“parent 必须匹配 id”，树就建不起来。默认 <code>ref: "auto"</code> 会先统计候选列：看每个候选列的取值覆盖了多少个不同的 <code>parent</code> 值，覆盖率最高的胜出。</p>
<ul>
	<li>候选列会排除 <code>parent</code> 列和 <code>level</code> 列，这里剩下 <code>id</code> 与 <code>name</code>。</li>
	<li><code>parent</code> 的去重取值是 <code>{总部, 技术部}</code>。只有 <code>name</code> 列包含这两个值（覆盖率 2/2），所以自动选中 <code>name</code> 作为引用列。</li>
</ul>
<p>结果：<strong>第 2 行</strong>（总部）折叠第 3–6 行，<strong>第 3 行</strong>（技术部）折叠第 4–5 行。</p>
<p>同覆盖率时优先 <code>id</code> 列，其次 <code>refNames</code>（默认 <code>["name"]</code>）里的列，再其次表头靠前的列。非 id 列覆盖率低于 <code>refMinCoverage</code>（默认 0.1）时视为巧合，不使用识别结果：有 <code>level</code> 时退回 level 折叠，没有 level 时退回按 <code>parent</code> 相邻分组。</p>`,
			tryIt: '把规则写成 <code>[{ "type": "parent", "id": "id", "parent": "parent", "level": "level", "ref": "id" }]</code>，强制让 parent 去匹配 id：引用列里找不到这些名字，折叠会退化成按 parent 相邻分组。改回 <code>"ref": "auto"</code> 即恢复。',
			csv: `level,id,parent,name
1,,,总部
2,dept-tech,总部,技术部
3,team-fe,技术部,前端组
3,team-be,技术部,后端组
2,dept-ops,总部,运营部`,
			rules: [],
			parser: defaultParser,
			expectedFolds: [[2, 6], [3, 5]],
		},
		{
			id: 'parent-duplicate',
			title: '重复的 id 与 level 消歧',
			chapter: chapter('04', '第 4 章 · parent 父子指针规则', '04-parent.md'),
			body: `
<p>现实数据里 <code>id</code> 经常只在同一层级或同一分组内唯一。这份省/市/区数据里 <code>id=1</code> 出现了很多次：浙江省、杭州市、西湖区……如果只按 id 匹配，区会被挂到错误的城市下面。规则里的 <code>level</code> 能帮忙消歧。</p>
<ul>
	<li>有 <code>level</code> 时，扩展先找 level 恰好等于 <code>当前 level - levelStep</code>（<code>levelStep</code> 默认 1）的候选；找不到才放宽到 level 更小的候选。</li>
	<li>多个候选都符合时，取行号离当前行最近的那一个（优先前面）。</li>
	<li>例如<strong>第 11 行</strong> 玄武区（<code>id=1, parent=1, level=3</code>）的候选 id=1 有浙江省、杭州市、江苏省、南京市；其中 level=2 的有杭州市和南京市，离它最近的前驱是南京市，所以挂到南京市而不是杭州市。</li>
</ul>
<p>子节点行号连续时折成一段，不连续时按连续段分别折叠，所以数据尽量按先序排（父行后面紧跟它的子树）折叠才整齐。这份数据的结果：</p>
<ul>
	<li>浙江省（第 2 行）折第 3–8 行；杭州市（第 3 行）折第 4–5 行；宁波市（第 6 行）折第 7–8 行</li>
	<li>江苏省（第 9 行）折第 10–14 行；南京市（第 10 行）折第 11–12 行；苏州市（第 13 行）折第 14 行</li>
</ul>`,
			tryIt: '对照列表确认“玄武区”落在南京市的折叠区间（第 10–12 行）里。再把杭州市的 id 从 1 改成 9 试试：其他行仍写着 parent=1，它们会怎样找父级？',
			csv: `level,id,parent,name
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
3,1,2,姑苏区`,
			rules: [],
			parser: defaultParser,
			expectedFolds: [[2, 8], [3, 5], [6, 8], [9, 14], [10, 12], [13, 14]],
		},
		{
			id: 'ref-fix',
			title: 'ref 选错列时：refNames / refExclude / ref',
			chapter: chapter('04', '第 4 章 · parent 父子指针规则', '04-parent.md'),
			body: `
<p><code>ref: "auto"</code> 是启发式规则，有时会选错列。这份表 parent 写的是名称（总部 / 技术部），但表头里有两列都出现了这些值：<code>备注</code> 和 <code>名称</code>。两者覆盖率都是 2/2，且都不是 <code>id</code> 列，也不在默认的 <code>refNames: ["name"]</code> 里，于是同分时按“表头靠前的列”选了 <code>备注</code>——这不是我们想要的引用列。</p>
<p>看当前结果：折叠区间的起点落在第 4 行“前端组”上，把第 5 行“市场部”错当成了它的子节点，这就是自动识别选错列的表现。</p>
<p>三种修法任选其一：</p>
<ol>
	<li><code>"refNames": ["名称"]</code> —— 同覆盖率时优先 <code>名称</code>；</li>
	<li><code>"refExclude": ["备注"]</code> —— 把干扰列排除出候选；</li>
	<li><code>"ref": "名称"</code> —— 干脆写死引用列。</li>
</ol>
<p>修好后，<strong>第 3 行</strong>（技术部）才会折叠第 4 行（前端组），折叠区间应该从第 3 行开始。</p>`,
			tryIt: '在右侧规则的 <code>"ref": "auto"</code> 后面加上 <code>"refNames": ["名称"]</code>，确认结果变成第 2–5 行和第 3–4 行。也可以试试 <code>"refExclude": ["备注"]</code> 或直接写 <code>"ref": "名称"</code>，效果相同。',
			csv: `level,id,parent,备注,名称
1,1,,总部,总部
2,2,总部,总部,技术部
3,3,技术部,技术部,前端组
2,4,总部,技术部,市场部`,
			rules: [{ type: 'parent', id: 'id', parent: 'parent', level: 'level', ref: 'auto' }],
			parser: defaultParser,
			expectedFolds: [[2, 5], [4, 5]],
		},
		{
			id: 'composite',
			title: '复合主键：id 只在分组内唯一',
			chapter: chapter('05', '第 5 章 · 复合主键', '05-composite.md'),
			body: `
<p>两个学院都有 <code>id=1</code> 的根和 <code>id=2</code> 的子节点；单列 id 会串树。把 <code>id</code> 和 <code>parent</code> 配成列数组，就表示按位置比较键元组：</p>
<pre><code>{ "type": "parent", "id": ["学院", "id"], "parent": ["学院", "pid"] }</code></pre>
<ul>
	<li>一行自身的键是 <code>(学院, id)</code>，它的父键是 <code>(学院, pid)</code>。</li>
	<li><code>(计算机, 2)</code> 的父键 <code>(计算机, 1)</code> 只匹配计算机学院；<code>(数学, 2)</code> 的父键 <code>(数学, 1)</code> 只匹配数学学院。</li>
	<li>也可以写成显式映射对象：<code>"parent": { "学院": "学院", "pid": "id" }</code>（键是当前行的列名，值是 <code>id</code> 数组中的父键列名），效果相同。</li>
</ul>
<p>数组长度必须一致；没有 <code>level</code> 列也能建树。需要 level 消歧时在规则里加 <code>"level": "..."</code>。</p>
<p>结果：<strong>第 2 行</strong>（计算机学院）折叠第 3–4 行，<strong>第 5 行</strong>（数学学院）折叠第 6 行。</p>`,
			tryIt: '把规则的 <code>"parent"</code> 改成显式映射对象 <code>{ "学院": "学院", "pid": "id" }</code>，折叠结果应完全一样。',
			csv: `学院,id,pid,name
计算机,1,,计算机学院
计算机,2,1,软件工程
计算机,3,1,计算机科学
数学,1,,数学学院
数学,2,1,数学系`,
			rules: [{ type: 'parent', id: ['学院', 'id'], parent: ['学院', 'pid'] }],
			parser: defaultParser,
			expectedFolds: [[2, 4], [5, 6]],
		},
		{
			id: 'path-rules',
			title: 'path 规则：自定义列名与分隔符自动识别',
			chapter: chapter('06', '第 6 章 · path 路径规则', '06-path.md'),
			body: `
<p>默认 path 规则只认名为 <code>path</code> 的列。这里路径列叫 <code>fullname</code>，分隔符是 <code>&gt;</code>。显式写一条 path 规则即可；<code>sep</code> 省略或写 <code>"auto"</code> 时，会在 <code>separators</code>（默认 <code>/</code>、<code>\\</code>、<code>&gt;</code>）里，统计每个候选分隔符出现在多少个非空单元格里，出现得最多的胜出。</p>
<ul>
	<li>当前规则 <code>{ "type": "path", "name": "fullname" }</code> 没有写 <code>sep</code>，自动识别出 <code>&gt;</code>。</li>
	<li><strong>第 2 行</strong>（工程&gt;计算机&gt;软件）折叠第 3–4 行（前缀 <code>工程</code>），同一行还折叠第 3 行（前缀 <code>工程&gt;计算机</code>）。</li>
	<li>其余路径都是叶子，单行不产生折叠。</li>
</ul>
<p><code>name</code> 可以写一个列名、逗号分隔的候选列名或数组；适用时按顺序取第一个存在的列。也可以把分隔符写死，例如 <code>"sep": "&gt;"</code>。常用可选参数还有 <code>separators</code>（自定义候选分隔符）和 <code>ignoreCase: true</code>（忽略大小写）。</p>`,
			tryIt: '把规则里的 <code>"name": "fullname"</code> 改成 <code>"name": ["path", "fullname"]</code>，确认候选列写法同样生效。',
			csv: `fullname,title
工程>计算机>软件,软件工程导论
工程>计算机>人工智能,机器学习
工程>电子>通信,通信原理
理学>数学>统计,概率论`,
			rules: [{ type: 'path', name: 'fullname' }],
			parser: defaultParser,
			expectedFolds: [[2, 4], [2, 3]],
		},
		{
			id: 'path-multi',
			title: 'multiSep：一个单元格多条路径',
			chapter: chapter('06', '第 6 章 · path 路径规则', '06-path.md'),
			body: `
<p>有些 CSV 把多个分类塞进一个单元格，用顿号、分号或 <code>；</code> 隔开，每个分类本身还带路径。<code>multiSep</code> 会先把单元格拆成多条路径，再对每条路径分别拆前缀归组。</p>
<p>当前规则 <code>{ "type": "path", "name": "tags", "multiSep": "；" }</code>：</p>
<ul>
	<li>第 2 行的 <code>生鲜/蔬菜；促销/蔬菜</code> 拆成 <code>生鲜/蔬菜</code> 和 <code>促销/蔬菜</code>；第 3 行的 <code>水果/苹果；生鲜/苹果</code> 拆成 <code>水果/苹果</code> 和 <code>生鲜/苹果</code>。</li>
	<li>前缀 <code>生鲜</code> 覆盖全部 4 行 → <strong>第 2 行</strong>折叠第 3–5 行。</li>
	<li>前缀 <code>水果</code> 覆盖第 3–5 行 → <strong>第 3 行</strong>折叠第 4–5 行。</li>
	<li>前缀 <code>水果/香蕉</code> 和 <code>生鲜/香蕉</code> 都覆盖最后两行，区间去重后 → <strong>第 4 行</strong>折叠第 5 行。</li>
</ul>
<p>三个折叠区间分别从第 2、3、4 行开始，起点各不相同，因此是真正的嵌套折叠：可以先点第 4 行收起到只剩一行，再点第 3 行、第 2 行逐层收起。如果外层和内层的组从同一行开始，编辑器那一行只有一个箭头；把只属于外层组的行放到最前面，起点就错开了。</p>
<p>不加 <code>multiSep</code> 时，第 3 行只会按 <code>/</code> 拆成 <code>水果</code>、<code>苹果；生鲜</code>、<code>苹果</code>，<code>生鲜</code> 就不会成为覆盖全部行的外层前缀。同一行在多个前缀中出现只计一次；某个前缀的行号不连续时，按连续段分别折叠。</p>`,
			tryIt: '把第 4 行标签顺序改成 <code>4,生鲜/香蕉；水果/香蕉</code>，前缀集合没有变，折叠区间应保持不变；再临时删掉 <code>multiSep</code> 对比，外层 <code>生鲜</code> 的折叠会消失。',
			csv: `id,tags
1,生鲜/蔬菜；促销/蔬菜
2,水果/苹果；生鲜/苹果
3,水果/香蕉；生鲜/香蕉
4,水果/香蕉；生鲜/香蕉`,
			rules: [{ type: 'path', name: 'tags', multiSep: '；' }],
			parser: defaultParser,
			expectedFolds: [[2, 5], [3, 5], [4, 5]],
		},
		{
			id: 'prefix-rules',
			title: 'prefix 规则：只用编号的数字前缀折叠',
			chapter: chapter('06', '第 6 章 · path 路径规则', '06-path.md'),
			body: `
<p>行政区划代码这类编号把层级写在<strong>位数</strong>里，没有分隔符：<code>11</code> 是省级，<code>1301</code> 是地市级，<code>130102</code> 是县级。这份表没有 <code>level</code>、<code>parent</code> 或 <code>path</code> 列，默认规则一条都不适用；用 <code>prefix</code> 规则（别名 <code>code</code>）就能只靠编号折叠。</p>
<p>当前规则 <code>{ "type": "prefix", "name": "code", "lengths": [2, 4, 6] }</code>：按这些长度截取前缀，每个前缀收集拥有它的行，只折叠连续的行段。这里 <code>lengths</code> 省略也可以，因为列里非空取值的长度恰好就是 2、4、6。</p>
<ul>
	<li><strong>第 2 行</strong>（北京市，<code>11</code>）折叠第 3–4 行</li>
	<li><strong>第 5 行</strong>（河北省，<code>13</code>）折叠第 6–10 行</li>
	<li><strong>第 6 行</strong>（石家庄市，<code>1301</code>）折叠第 7–8 行</li>
	<li><strong>第 9 行</strong>（唐山市，<code>1302</code>）折叠第 10 行</li>
</ul>
<p>注意北京只有 <code>11</code> 和六个区县代码，没有 <code>1101</code> 这一行。北京区县的前缀 <code>1101</code> 因为没有对应的行，不会成为锚点——只有前缀本身也是该列的某个取值时才会折叠它名下的行。如果所有代码都是等宽的 6 位（如 <code>110000</code>、<code>110100</code>、<code>110101</code>），自动推断只能得到 <code>[6]</code>，这时需要显式写 <code>lengths</code>。</p>`,
			tryIt: '把规则里的 <code>"lengths": [2, 4, 6]</code> 改成 <code>"lengths": [2]</code>，只剩下省/直辖市级别的折叠（第 2–4 行、第 5–10 行）；再改回来就能看到市级的折叠。',
			csv: `code,name
11,北京市
110101,东城区
110102,西城区
13,河北省
1301,石家庄市
130102,长安区
130104,桥西区
1302,唐山市
130203,路北区`,
			rules: [{ type: 'prefix', name: 'code', lengths: [2, 4, 6] }],
			parser: defaultParser,
			expectedFolds: [[2, 4], [5, 10], [6, 8], [9, 10]],
		},
		{
			id: 'level-validate',
			title: 'level 规则：用 parent/id 做归属校验',
			chapter: chapter('07', '第 7 章 · level 规则与 group 分组', '07-level-group.md'),
			body: `
<p>只按 level 嵌套时，扩展默认相邻行属于同一棵树。但导出数据里常有“雄安新区 level=2 后面紧跟其它省 level=3”这种混排。当前配置是 <code>{ "type": "level", "name": "level" }</code>，它只看 level 升降，会认为第 5 行的雄安新区拥有第 6 行的“某个区”，于是多出一个第 5–6 行的折叠区间。</p>
<p>给 level 规则加上 <code>parent</code>（以及可选的 <code>id</code>）就能做归属校验：</p>
<ul>
	<li>配置了 <code>parent</code> 时，要求当前行的 parent 精确等于祖先的标识，并且当前行的 id 以祖先 id 开头；</li>
	<li>只配置 <code>id</code>、没有 <code>parent</code> 时，只比较标识前缀（没有 id 的行视为可挂靠）。</li>
</ul>
<p>第 6 行 <code>parent=20</code>，不等于雄安新区的标识 <code>1002</code>，所以第 5 行的折叠会在第 6 行之前结束。校验生效后，结果应为：<strong>第 2 行</strong>（广东省）折叠第 3–5 行，<strong>第 3 行</strong>（广州市）折叠第 4 行。</p>
<p>另外，若同时配置了 parent 和 id，连续且 parent 相同、但文件里没有对应父行的行，也会作为一组折叠。</p>`,
			tryIt: '在右侧规则里加上 <code>"parent": "parent", "id": "id"</code>，例如 <code>{ "type": "level", "name": "level", "parent": "parent", "id": "id" }</code>，确认第 5–6 行的多余折叠消失。',
			csv: `level,id,parent,name
1,10,,广东省
2,1001,10,广州市
3,100101,1001,天河区
2,1002,10,雄安新区
3,2001,20,某个区`,
			rules: [{ type: 'level', name: 'level' }],
			parser: defaultParser,
			expectedFolds: [[2, 6], [3, 4], [5, 6]],
		},
		{
			id: 'group',
			title: 'group 规则：按连续相同值分组',
			chapter: chapter('07', '第 7 章 · level 规则与 group 分组', '07-level-group.md'),
			body: `
<p>内置默认的 group 只按 <code>parent</code> 列分组；显式的 group 规则可以指定任意列。<code>by</code> 的行为有两种：</p>
<ul>
	<li><code>by</code> 为<strong>数组</strong>：多列共同作为分组键，所有列的值（元组）完全相同才算同组；</li>
	<li><code>by</code> 为<strong>字符串</strong>：按候选列名取第一个存在的列（不是多列）。</li>
</ul>
<p>只折叠连续的行。当前规则 <code>{ "type": "group", "by": ["部门", "专业"] }</code>：</p>
<ul>
	<li>第 2–3 行（计算机, 软件）同组 → <strong>第 2 行</strong>折叠第 3 行</li>
	<li>第 5–7 行（数学, 统计）同组 → <strong>第 5 行</strong>折叠第 6–7 行</li>
	<li>第 4 行的“计算机, 人工智能”专业不同，是单独一组</li>
</ul>
<p>可以加 <code>"ignoreCase": true</code> 在比较时忽略大小写。</p>`,
			tryIt: '把 <code>by</code> 改成字符串 <code>"部门"</code>，第 2 行现在会折叠第 3–4 行（整个计算机部门一起）；再改成数组对比一下差别。',
			csv: `部门,专业,姓名
计算机,软件,张三
计算机,软件,李四
计算机,人工智能,王五
数学,统计,赵六
数学,统计,钱七
数学,统计,孙八`,
			rules: [{ type: 'group', by: ['部门', '专业'] }],
			parser: defaultParser,
			expectedFolds: [[2, 3], [5, 7]],
		},
		{
			id: 'auto-overrides',
			title: 'auto 规则：只覆盖列名，沿用默认策略',
			chapter: chapter('08', '第 8 章 · auto 规则与列名覆盖', '08-auto.md'),
			body: `
<p>中文列名的表既不想写一长串规则，又想保留“自动判断该用哪种折叠”的策略？写一条 <code>{ "type": "auto", ... }</code>，把列名覆盖成你的表头即可。<code>auto</code> 会按覆盖后的列名展开默认规则链。</p>
<p>当前规则展开成 parent（父子建树）→ level → group → path 几条规则，行为与内置默认规则一致：</p>
<ul>
	<li><strong>第 2 行</strong>（总部）折叠第 3–7 行</li>
	<li><strong>第 3 行</strong>（研发中心）折叠第 4–5 行</li>
	<li><strong>第 6 行</strong>（财务中心）折叠第 7 行</li>
</ul>
<p>列名可以写字符串、逗号分隔的候选名或数组；把某个角色设成空字符串 <code>""</code> 就停用它。规则级参数（<code>refNames</code>、<code>refMinCoverage</code>、<code>refExclude</code>、<code>levelStep</code>、<code>separators</code>、<code>multiSep</code>、<code>ignoreCase</code>）也可以直接写在 <code>auto</code> 上，会透传给展开后的对应规则。</p>
<p>注意：<code>auto</code> 是兜底规则——内部展开的规则都不适用时，它返回空结果而不是“不适用”，所以应把它放在规则数组的最后。</p>`,
			tryIt: '在 auto 规则里加上 <code>"level": ""</code>。父子建树和 level 规则一起被停用，只剩按 <code>父级</code> 相邻分组：结果应该只剩第 4–5 行（前端组、后端组）这一处折叠。',
			csv: `层级,父级,标识,名称,路径
1,,1,总部,总部
2,1,2,研发中心,总部/研发中心
3,2,4,前端组,总部/研发中心/前端组
3,2,5,后端组,总部/研发中心/后端组
2,1,3,财务中心,总部/财务中心
3,3,6,会计组,总部/财务中心/会计组`,
			rules: [{ type: 'auto', level: '层级', parent: '父级', id: '标识', path: '路径' }],
			parser: defaultParser,
			expectedFolds: [[2, 7], [3, 5], [6, 7]],
		},
		{
			id: 'parser',
			title: 'parser：自定义分隔符、引号与多行字段',
			chapter: chapter('09', '第 9 章 · CSV 解析 parser', '09-parser.md'),
			body: `
<p>这份 CSV 用 <code>;</code> 分隔字段、单引号 <code>'</code> 包裹字段，而且有字段内含换行。扩展内置的 CSV 解析器支持通过 <code>csvFold.parser</code> 指定分隔符与引号，两项都只取第一个字符。</p>
<p>引号内的换行属于同一条记录，一条记录可能横跨多个物理行，折叠区间也会覆盖这些物理行：</p>
<ul>
	<li>第 2 行记录（总部）从物理第 2 行跨到第 3 行，它的折叠区间是<strong>第 2–7 行</strong>。</li>
	<li>第 5–6 行的“前端组”同样跨两行，所以<strong>第 4 行</strong>（技术部）折叠的是第 5–6 行。</li>
	<li>多行记录本身也会产生折叠区间：<strong>第 5 行</strong>（前端组记录）折叠第 6 行（它的续行），折起来后整条记录只占一行。</li>
</ul>
<p>引号字段内的转义写法是双写引号（<code>''</code> 或 <code>""</code>）；不在引号内的空行会被跳过。把 <code>delimiter</code> 改回 <code>,</code>，表头就无法按预期解析，折叠会全部消失。</p>`,
			tryIt: '把 <code>"delimiter": ";"</code> 改成 <code>","</code>，观察折叠全部消失；再改回 <code>";"</code> 恢复。也可以把 <code>quote</code> 改成 <code>"</code> 看看引号不再生效时解析会怎样变化。',
			csv: `level;id;parent;name;note
1;1;;总部;'第一行
第二行'
2;2;1;技术部;普通
3;4;2;前端组;'多行
备注'
2;3;1;市场部;'含;分号'`,
			rules: [],
			parser: { delimiter: ';', quote: "'" },
			expectedFolds: [[2, 7], [4, 6], [5, 6]],
		},
	];
});
