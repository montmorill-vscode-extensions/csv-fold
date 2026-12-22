'use strict';

/**
 * 把物理行解析成 CSV 记录，支持双引号包裹与 "" 转义。
 *
 * 引号内的换行属于同一个字段，记录因此可能横跨多个物理行，
 * 折叠区间要用 endLine 而不是下一行的行号。不在引号内的空行跳过。
 *
 * @param {string[]} lines
 * @returns {{startLine: number, endLine: number, fields: string[]}[]}
 */
function parseCsvRecords(lines) {
	const records = [];
	let fields = [];
	let field = '';
	let inQuotes = false;
	let startLine = -1;

	const finish = (endLine) => {
		fields.push(field);
		records.push({ startLine, endLine, fields });
		fields = [];
		field = '';
		startLine = -1;
	};

	for (let i = 0; i < lines.length; i++) {
		const line = lines[i];
		if (!inQuotes && startLine < 0) {
			if (line.trim() === '') {
				continue;
			}
			startLine = i;
		}

		for (let j = 0; j < line.length; j++) {
			const ch = line[j];
			if (inQuotes) {
				if (ch === '"') {
					if (line[j + 1] === '"') {
						field += '"';
						j += 1;
					} else {
						inQuotes = false;
					}
				} else {
					field += ch;
				}
			} else if (ch === '"' && field === '') {
				inQuotes = true;
			} else if (ch === ',') {
				fields.push(field);
				field = '';
			} else {
				field += ch;
			}
		}

		if (inQuotes) {
			field += '\n';
		} else {
			finish(i);
		}
	}

	// 文件在引号内结束：把剩余内容当成最后一条记录。
	if (startLine >= 0) {
		finish(lines.length - 1);
	}

	return records;
}

/**
 * 拆单行 CSV。跨行引号请用 parseCsvRecords。
 * @param {string} line
 * @returns {string[]}
 */
function splitCsvLine(line) {
	const records = parseCsvRecords([line]);
	return records.length > 0 ? records[0].fields : [''];
}

// 默认规则：把旧版 fields 自动检测的优先级写成新版 rules 配置。
// 按 level+parent+id 建树，否则退回各形态的 level 折叠；无 level 时按 parent 分组；最后按路径折叠。
const DEFAULT_RULES = [
	{ type: 'parent', name: 'id', parent: 'parent', level: 'level', ref: 'auto' },
	{ type: 'level', name: 'level', id: 'id' },
	{ type: 'level', name: 'level' },
	{ type: 'group', by: 'parent' },
	{ name: 'path, 路径, 部门路径', sep: 'auto' },
];

// Defaults. Field names / hint keywords live here rather than scattered through the code.
// Items under hints can be overridden via csvTree.hints.* configuration.
const DEFAULT_CONFIG = {
	section: 'csvTree',
	fields: {
		level: ['level'],
		parent: ['parent'],
		id: ['id'],
		ref: [],
		path: ['path', '路径', '部门路径'],
	},
	rules: DEFAULT_RULES,
	hints: {
		// Column names preferred as display targets when auto-detecting the column parent points to.
		names: ['name'],
		// Candidate separators for auto-detecting a path column separator.
		pathSeparators: ['/', '\\', '>'],
		// Minimum coverage for a non-id column to be accepted by auto ref detection.
		refMinCoverage: 0.1,
		// Default level step between adjacent levels.
		levelStep: 1,
	},
};
const DEFAULT_FIELDS = DEFAULT_CONFIG.fields;

function resolveHints(hints) {
	const source = hints && typeof hints === 'object' ? hints : {};
	const defaults = DEFAULT_CONFIG.hints;
	const arrayOr = (value, fallback) => {
		const list = Array.isArray(value) ? value : typeof value === 'string' ? parseFieldList(value, []) : null;
		return list && list.length > 0 ? list.map((item) => String(item)) : fallback;
	};
	const numberOr = (value, fallback) => {
		const number = typeof value === 'string' && value.trim() === '' ? NaN : Number(value);
		return Number.isFinite(number) ? number : fallback;
	};
	return {
		names: arrayOr(source.names, defaults.names),
		pathSeparators: arrayOr(source.pathSeparators, defaults.pathSeparators),
		refMinCoverage: numberOr(source.refMinCoverage, defaults.refMinCoverage),
		levelStep: numberOr(source.levelStep, defaults.levelStep),
	};
}

/**
 * 候选字段名按顺序匹配表头，返回第一个命中的列下标；没有命中返回 -1。
 * @param {string[]} header 已小写化的表头
 * @param {string[]} candidates 候选字段名
 */
function findColumn(header, candidates) {
	for (const candidate of candidates) {
		const name = String(candidate).trim().toLowerCase();
		if (name === '') {
			continue;
		}
		const index = header.indexOf(name);
		if (index >= 0) {
			return index;
		}
	}
	return -1;
}

/**
 * 把字段名配置解析成候选数组。支持逗号分隔的字符串或数组；
 * 空字符串表示该角色停用，未提供时使用默认值。
 * @param {string|string[]|undefined} value
 * @param {string[]} fallback
 * @returns {string[]}
 */
function parseFieldList(value, fallback) {
	if (Array.isArray(value)) {
		return value.map((item) => String(item).trim()).filter((item) => item !== '');
	}
	if (typeof value === 'string') {
		return value
			.split(',')
			.map((item) => item.trim())
			.filter((item) => item !== '');
	}
	return fallback;
}

/**
 * 精确匹配单个列名（不区分大小写、忽略首尾空白），找不到返回 -1。
 * @param {string[]} header 已小写化的表头
 * @param {string} name
 */
function exactColumn(header, name) {
	const key = String(name == null ? '' : name).trim().toLowerCase();
	return key === '' ? -1 : header.indexOf(key);
}

/**
 * 解析复合键配置。
 *
 * - id 为数组时表示复合主键的列名列表，例如 ["学院", "id"]。
 * - parent 为数组时按位置对应 id 的各列，例如 ["学院", "pid"] 表示
 *   当前行的 学院/pid 对应父行的 学院/id。
 * - parent 为对象时是显式映射：键是当前行的列，值是 id 数组中的父级键列，
 *   例如 { "学院": "学院", "pid": "id" }。
 *
 * 返回 { idCols, pairs }，pairs 已按 idCols 的顺序排好；不构成复合键或配置无效时返回 null。
 *
 * @param {string[]} header
 * @param {any} rawId
 * @param {any} rawParent
 * @returns {{idCols: number[], pairs: [number, number][] } | null}
 */
function parseCompositeKey(header, rawId, rawParent) {
	const parentIsObject = rawParent !== null && typeof rawParent === 'object' && !Array.isArray(rawParent);
	const isComposite = Array.isArray(rawId) || Array.isArray(rawParent) || parentIsObject;
	if (!isComposite) {
		return null;
	}

	let idNames;
	if (Array.isArray(rawId)) {
		idNames = rawId.map((item) => String(item).trim()).filter((item) => item !== '');
	} else if (typeof rawId === 'string' && rawId.trim() !== '') {
		idNames = [rawId.trim()];
	} else {
		return null;
	}
	if (idNames.length === 0) {
		return null;
	}

	const idCols = [];
	for (const name of idNames) {
		const index = exactColumn(header, name);
		if (index < 0) {
			return null;
		}
		idCols.push(index);
	}

	let pairs;
	if (Array.isArray(rawParent)) {
		const childNames = rawParent.map((item) => String(item).trim());
		if (childNames.length !== idNames.length) {
			return null;
		}
		pairs = [];
		for (let i = 0; i < childNames.length; i++) {
			const childIndex = exactColumn(header, childNames[i]);
			if (childIndex < 0) {
				return null;
			}
			pairs.push([childIndex, idCols[i]]);
		}
	} else if (parentIsObject) {
		const entries = Object.entries(rawParent).map(([child, target]) => [
			String(child).trim(),
			String(target).trim(),
		]);
		if (entries.length !== idNames.length) {
			return null;
		}
		const targetPositions = new Map(idNames.map((name, i) => [name.toLowerCase(), i]));
		const ordered = new Array(idNames.length).fill(-1);
		for (const [childName, targetName] of entries) {
			const childIndex = exactColumn(header, childName);
			const position = targetPositions.get(targetName.toLowerCase());
			if (childIndex < 0 || position === undefined || ordered[position] !== -1) {
				return null;
			}
			ordered[position] = childIndex;
		}
		if (ordered.some((index) => index < 0)) {
			return null;
		}
		pairs = ordered.map((childIndex, i) => [childIndex, idCols[i]]);
	} else {
		return null;
	}

	return { idCols, pairs };
}

/**
 * 判断 parent 列的值指向的是哪一列。
 *
 * 数据集之间 parent 的写法并不统一：有的写父行的 id/code，有的写父行的 name
 * （citypopulation 的导出就是后者）。这里统计每个候选列（排除 parent、level 列）
 * 的取值覆盖了多少个不同的 parent 值，覆盖率最高者胜出；同分时优先配置的 id 列，
 * 其次 name/title/label 这类名字列，再次表头靠前的列。
 *
 * 覆盖率低于 10% 且命中的不是 id 列时，认为只是巧合，不启用自动识别。
 *
 * @param {string[]} header 已小写化的表头
 * @param {{line: number, fields: string[]}[]} rows
 * @param {number} parentIndex
 * @param {number} levelIndex
 * @param {number} idIndex
 * @returns {{index: number, count: number, coverage: number}} index 为 -1 表示未识别
 */
function detectParentRef(header, rows, parentIndex, levelIndex, idIndex, hints = DEFAULT_CONFIG.hints) {
	if (parentIndex < 0) {
		return { index: -1, count: 0, coverage: 0 };
	}

	const parents = new Set();
	for (const row of rows) {
		const value = (row.fields[parentIndex] || '').trim();
		if (value !== '') {
			parents.add(value);
		}
	}
	if (parents.size === 0) {
		return { index: -1, count: 0, coverage: 0 };
	}

	const rankOf = (index) => {
		if (index === idIndex) {
			return 0;
		}
		if (hints.names.includes(header[index])) {
			return 1;
		}
		return 2;
	};

	let best = { index: -1, count: 0, coverage: 0 };
	for (let column = 0; column < header.length; column++) {
		if (column === parentIndex || column === levelIndex) {
			continue;
		}

		const values = new Set();
		for (const row of rows) {
			const value = (row.fields[column] || '').trim();
			if (value !== '') {
				values.add(value);
			}
		}
		if (values.size === 0) {
			continue;
		}

		let count = 0;
		for (const parent of parents) {
			if (values.has(parent)) {
				count += 1;
			}
		}
		if (count === 0) {
			continue;
		}

		const better =
			count > best.count ||
			(count === best.count &&
				(best.index < 0 ||
					rankOf(column) < rankOf(best.index) ||
					(rankOf(column) === rankOf(best.index) && column < best.index)));
		if (better) {
			best = { index: column, count, coverage: count / parents.size };
		}
	}

	if (best.index >= 0 && best.coverage < hints.refMinCoverage && best.index !== idIndex) {
		return { index: -1, count: 0, coverage: best.coverage };
	}
	return best;
}

/**
 * 把两个有序行号数组合并成一个有序数组。
 * @param {number[]} left
 * @param {number[]} right
 * @returns {number[]}
 */
function mergeSorted(left, right) {
	const merged = new Array(left.length + right.length);
	let i = 0;
	let j = 0;
	let k = 0;
	while (i < left.length && j < right.length) {
		if (left[i] <= right[j]) {
			merged[k++] = left[i++];
		} else {
			merged[k++] = right[j++];
		}
	}
	while (i < left.length) {
		merged[k++] = left[i++];
	}
	while (j < right.length) {
		merged[k++] = right[j++];
	}
	return merged;
}

/**
 * 只按 parent 分组：相邻且 parent 相同的行折成一组（没有 level 列时的行为）。
 * @param {{line: number, endLine: number, fields: string[]}[]} rows
 * @param {number} parentIndex
 * @returns {{startLine: number, endLine: number}[]}
 */
function computeFlatFolds(rows, parentIndex) {
	const folds = [];
	let start = 0;
	const parentOf = (row) => (row.fields[parentIndex] || '').trim();

	for (let i = 1; i <= rows.length; i++) {
		if (i === rows.length || parentOf(rows[i]) !== parentOf(rows[start])) {
			const startLine = rows[start].line;
			const endLine = rows[i - 1].endLine;
			if (endLine > startLine) {
				folds.push({ startLine, endLine });
			}
			start = i;
		}
	}
	return folds;
}

/**
 * 旧的层级栈折叠：按 level 的严格嵌套关系折叠，并用 id / id 前缀校验归属。
 * 无法识别 parent 指向哪一列时使用它。
 * @param {{line: number, endLine: number, fields: string[]}[]} rows
 * @param {number} levelIndex
 * @param {number} parentIndex
 * @param {number} idIndex
 * @returns {{startLine: number, endLine: number}[]}
 */
function computeLevelFolds(rows, levelIndex, parentIndex, idIndex) {
	const folds = [];

	const valueOf = (row, index) => (index >= 0 ? (row.fields[index] || '').trim() : '');
	const idOf = (row) => valueOf(row, idIndex);
	const parentOf = (row) => valueOf(row, parentIndex);

	// 校验 row 是否真的属于 ancestor：有 parent 时必须精确指向祖先的标识，
	// 且标识应以祖先标识开头；缺 parent 时退化为只比较标识前缀。
	const attachesTo = (row, ancestor) => {
		if (!ancestor.id) {
			return true;
		}
		const id = idOf(row);
		const parent = parentOf(row);
		if (parent) {
			return parent === ancestor.id && (!id || id.startsWith(ancestor.id));
		}
		return !id || id.startsWith(ancestor.id);
	};

	// 只接受不会与已有区间交叉的折叠，避免把不同分支的行拼在一起。
	const addFold = (startLine, endLine) => {
		if (endLine <= startLine) {
			return;
		}
		const crosses = folds.some(
			(fold) =>
				(fold.startLine < startLine && startLine <= fold.endLine && fold.endLine < endLine) ||
				(startLine < fold.startLine && fold.startLine <= endLine && endLine < fold.endLine),
		);
		const duplicate = folds.some(
			(fold) => fold.startLine === startLine && fold.endLine === endLine,
		);
		if (!crosses && !duplicate) {
			folds.push({ startLine, endLine });
		}
	};

	const closeAt = (open, endLine) => addFold(open.line, endLine);

	// 数据按标识排序后，每个父行的子树是连续的，用栈即可得到嵌套区间。
	// 但排序相邻不代表同一分支，所以还要用 parent/标识校验归属，
	// 否则像雄安新区这种 level 为 2、后面紧跟其它省 level 3 的行会吞掉后续数据。
	const stack = [];

	for (let i = 0; i < rows.length; i++) {
		const row = rows[i];
		const level = Number.parseInt(row.fields[levelIndex], 10);
		if (!Number.isFinite(level)) {
			continue;
		}

		while (stack.length > 0 && stack[stack.length - 1].level >= level) {
			closeAt(stack.pop(), rows[i - 1].endLine);
		}

		while (stack.length > 0 && !attachesTo(row, stack[stack.length - 1])) {
			closeAt(stack.pop(), rows[i - 1].endLine);
		}

		stack.push({ level, line: row.line, id: idOf(row) });
	}

	const lastLine = rows[rows.length - 1].endLine;
	while (stack.length > 0) {
		closeAt(stack.pop(), lastLine);
	}

	// 同一 parent 的连续行，即使文件里没有这一父行（父级在上层文件或根本未收录），
	// 也作为一个单元折叠，否则这些兄弟行没有任何可折叠的区间。
	if (parentIndex >= 0 && idIndex >= 0) {
		const codes = new Set(rows.map(idOf).filter((id) => id !== ''));
		let start = 0;
		for (let i = 1; i <= rows.length; i++) {
			if (i === rows.length || parentOf(rows[i]) !== parentOf(rows[start])) {
				const parent = parentOf(rows[start]);
				if (parent !== '' && !codes.has(parent)) {
					addFold(rows[start].line, rows[i - 1].endLine);
				}
				start = i;
			}
		}
	}

	return folds;
}

/**
 * 树形折叠：parent 的取值已经被识别出指向哪一列时使用。
 *
 * 先按 parent → 祖先行建立父子关系（用 level 消歧，取最近的前驱），
 * 再后序收集每个节点子树占用的行号。子树行号连续的段直接折叠；
 * 不连续的（例如按 id 排序导致某个父行的子行散落在别处）按连续段分别折叠。
 * 这样既不依赖“父行紧跟子行”的排序假设，也能得到正确的嵌套关系。
 *
 * @param {{line: number, endLine: number, fields: string[]}[]} rows
 * @param {number} levelIndex
 * @param {number} parentIndex
 * @param {number} refIndex parent 值指向的列
 * @returns {{startLine: number, endLine: number}[]}
 */
function computeTreeFolds(rows, levelIndex, parentIndex, refIndex, keyFns, hints = DEFAULT_CONFIG.hints) {
	const folds = [];
	const seen = new Set();
	const valueOf = (row, index) => (index >= 0 ? (row.fields[index] || '').trim() : '');
	const idKeyOf = keyFns ? keyFns.id : (row) => valueOf(row, refIndex);
	const parentKeyOf = keyFns ? keyFns.parent : (row) => valueOf(row, parentIndex);

	// 子树折叠之间只可能是包含或不相交，天然不会交叉，这里只需去重。
	const addFold = (startLine, endLine) => {
		if (endLine <= startLine) {
			return;
		}
		const key = `${startLine}:${endLine}`;
		if (seen.has(key)) {
			return;
		}
		seen.add(key);
		folds.push({ startLine, endLine });
	};

	// 补的“缺父行兄弟组”不一定与子树折叠嵌套，仍需排除交叉。
	const addGroupFold = (startLine, endLine) => {
		if (endLine <= startLine) {
			return;
		}
		const key = `${startLine}:${endLine}`;
		if (seen.has(key)) {
			return;
		}
		const crosses = folds.some(
			(fold) =>
				(fold.startLine < startLine && startLine <= fold.endLine && fold.endLine < endLine) ||
				(startLine < fold.startLine && fold.startLine <= endLine && endLine < fold.endLine),
		);
		if (crosses) {
			return;
		}
		seen.add(key);
		folds.push({ startLine, endLine });
	};

	const nodes = rows.map((row, index) => ({
		index,
		line: row.line,
		endLine: row.endLine,
		level: Number.parseInt(row.fields[levelIndex], 10),
		ref: idKeyOf(row),
		parent: parentKeyOf(row),
		children: [],
	}));

	const byRef = new Map();
	for (const node of nodes) {
		if (node.ref === '') {
			continue;
		}
		const list = byRef.get(node.ref);
		if (list) {
			list.push(node);
		} else {
			byRef.set(node.ref, [node]);
		}
	}

	// 同一标识可能重复（例如不同城市下同名的区），取行号最近的那一个。
	const pickNearest = (candidates, line) => {
		let before = null;
		let after = null;
		for (const candidate of candidates) {
			if (candidate.line < line) {
				if (!before || candidate.line > before.line) {
					before = candidate;
				}
			} else if (candidate.line > line) {
				if (!after || candidate.line < after.line) {
					after = candidate;
				}
			}
		}
		return before || after;
	};

	const finite = (value) => Number.isFinite(value);

	for (const node of nodes) {
		let parentNode = null;

		if (node.parent !== '') {
			const candidates = (byRef.get(node.parent) || []).filter(
				(candidate) => candidate !== node,
			);
			if (candidates.length > 0) {
				if (!finite(node.level)) {
					// 没有 level 列（复合键树折叠等）：同名/同键候选取行号最近的。
					parentNode = pickNearest(candidates, node.line);
				} else {
					const expected = candidates.filter(
						(candidate) => finite(candidate.level) && candidate.level === node.level - hints.levelStep,
					);
					if (expected.length > 0) {
						parentNode = pickNearest(expected, node.line);
					} else {
						const lower = candidates.filter(
							(candidate) =>
								finite(node.level) && finite(candidate.level) && candidate.level < node.level,
						);
						parentNode = pickNearest(lower, node.line);
					}
				}
			}
		} else if (finite(node.level)) {
			// 没有 parent 的行是顶层行，挂到最近的前驱更低层节点，
			// 让根行的折叠能覆盖整棵树。
			for (let i = node.index - 1; i >= 0; i--) {
				const previous = nodes[i];
				if (finite(previous.level) && previous.level < node.level) {
					parentNode = previous;
					break;
				}
			}
		}

		if (parentNode) {
			parentNode.children.push(node);
		}
	}

	// 后序收集子树占用的记录下标，连续的下标段折成一组。
	// 跨行记录占用的物理行不止一行，折叠结束位置用该记录的 endLine。
	const collect = (node) => {
		let indices = [node.index];
		for (const child of node.children) {
			indices = mergeSorted(indices, collect(child));
		}

		let start = 0;
		for (let i = 1; i <= indices.length; i++) {
			if (i === indices.length || indices[i] !== indices[i - 1] + 1) {
				addFold(nodes[indices[start]].line, nodes[indices[i - 1]].endLine);
				if (i < indices.length) {
					start = i;
				}
			}
		}

		return indices;
	};

	const hasParent = new Set();
	for (const node of nodes) {
		for (const child of node.children) {
			hasParent.add(child);
		}
	}
	for (const node of nodes) {
		if (!hasParent.has(node)) {
			collect(node);
		}
	}

	// 父行不在文件里的连续兄弟行，也折成一组。
	const refValues = new Set(nodes.map((node) => node.ref).filter((ref) => ref !== ''));
	let start = 0;
	for (let i = 1; i <= rows.length; i++) {
		const parent = parentKeyOf(rows[start]);
		if (i === rows.length || parentKeyOf(rows[i]) !== parent) {
			if (parent !== '' && !refValues.has(parent) && i - 1 > start) {
				addGroupFold(rows[start].line, rows[i - 1].endLine);
			}
			start = i;
		}
	}

	return folds;
}

/**
 * 从路径列的取值里猜分隔符：统计每个候选分隔符出现在多少个非空取值里，最多者胜出。
 * 都不出现时返回空字符串，表示整列没有层级、按平铺值分组。
 * @param {string[]} values
 * @returns {string}
 */
function detectPathSeparator(values, separators = DEFAULT_CONFIG.hints.pathSeparators) {
	let best = '';
	let bestCount = 0;

	for (const separator of separators) {
		let count = 0;
		for (const value of values) {
			if (value !== '' && value.includes(separator)) {
				count += 1;
			}
		}
		if (count > bestCount) {
			best = separator;
			bestCount = count;
		}
	}

	return best;
}

/**
 * 路径列折叠：`A/B/C` 这样的取值按分隔符拆成层级，
 * 每一级前缀（学院、学院/专业、学院/专业/班级）各自折叠自己名下的行。
 *
 * 子树的行不一定连续（导出顺序可能按部门 id 而不是路径），
 * 所以每个前缀只折叠它那些连续的行段，不会把别的分支吞进来。
 * 同一前缀的不同层级可能得到相同区间，去重即可。
 *
 * @param {{line: number, endLine: number, fields: string[]}[]} rows
 * @param {number} pathIndex
 * @returns {{startLine: number, endLine: number}[]}
 */
function computePathFolds(rows, pathIndex, options = {}) {
	const values = rows.map((row) => (row.fields[pathIndex] || '').trim());
	const separator =
		options.separator === undefined || options.separator === null || options.separator === 'auto'
			? detectPathSeparator(values, options.separators || DEFAULT_CONFIG.hints.pathSeparators)
			: String(options.separator);
	const multiSeparator = options.multiSeparator ? String(options.multiSeparator) : '';

	// prefix -> 属于该前缀（含更深层级）的记录下标，按行序天然升序。
	const groups = new Map();
	for (let i = 0; i < rows.length; i++) {
		if (values[i] === '') {
			continue;
		}
		const alternatives = multiSeparator
			? values[i]
					.split(multiSeparator)
					.map((item) => item.trim())
					.filter((item) => item !== '')
			: [values[i]];
		const seenPrefixes = new Set();
		for (const value of alternatives) {
			const segments =
				separator === ''
					? [value]
					: value
							.split(separator)
							.map((segment) => segment.trim())
							.filter((segment) => segment !== '');
			if (segments.length === 0) {
				continue;
			}

			let prefix = segments[0];
			for (let depth = 0; depth < segments.length; depth++) {
				if (depth > 0) {
					prefix += separator + segments[depth];
				}
				if (seenPrefixes.has(prefix)) {
					continue;
				}
				seenPrefixes.add(prefix);
				const indices = groups.get(prefix);
				if (indices) {
					if (indices[indices.length - 1] !== i) {
						indices.push(i);
					}
				} else {
					groups.set(prefix, [i]);
				}
			}
		}
	}

	const folds = [];
	const seen = new Set();
	for (const indices of groups.values()) {
		let start = 0;
		for (let k = 1; k <= indices.length; k++) {
			if (k === indices.length || indices[k] !== indices[k - 1] + 1) {
				const startLine = rows[indices[start]].line;
				const endLine = rows[indices[k - 1]].endLine;
				const key = `${startLine}:${endLine}`;
				if (endLine > startLine && !seen.has(key)) {
					seen.add(key);
					folds.push({ startLine, endLine });
				}
				start = k;
			}
		}
	}

	return folds;
}

/**
 * 复合键的键函数：id 取 idCols 上的元组，parent 取父子关联列上的元组。
 * 用 JSON.stringify 不用分隔符拼接，列值里出现任何字符都不会冲突。
 */
function compositeKeyFns(composite) {
	const { idCols, pairs } = composite;
	const norm = (row, index) => (index >= 0 ? (row.fields[index] || '').trim() : '');
	return {
		id: (row) => JSON.stringify(idCols.map((index) => norm(row, index))),
		parent: (row) => {
			const values = pairs.map(([childIndex]) => norm(row, childIndex));
			return values.every((value) => value === '') ? '' : JSON.stringify(values);
		},
	};
}

/**
 * 仅按 level 列的嵌套折叠（不需要 parent/id）：层级变化时用栈维护未关闭的层级。
 * @param {{line: number, endLine: number, fields: string[]}[]} rows
 * @param {number} levelIndex
 */
function computeLevelOnlyFolds(rows, levelIndex) {
	const folds = [];
	const seen = new Set();
	const stack = [];
	const addFold = (startLine, endLine) => {
		if (endLine <= startLine) {
			return;
		}
		const key = `${startLine}:${endLine}`;
		if (!seen.has(key)) {
			seen.add(key);
			folds.push({ startLine, endLine });
		}
	};
	for (let i = 0; i < rows.length; i++) {
		const level = Number.parseInt(rows[i].fields[levelIndex], 10);
		if (!Number.isFinite(level)) {
			continue;
		}
		while (stack.length > 0 && stack[stack.length - 1].level >= level) {
			addFold(stack.pop().line, rows[i - 1].endLine);
		}
		stack.push({ level, line: rows[i].line });
	}
	const lastLine = rows[rows.length - 1].endLine;
	while (stack.length > 0) {
		addFold(stack.pop().line, lastLine);
	}
	return folds;
}

/**
 * 连续同值/同元组分组折叠：相邻行在指定列上取值完全相同则折成一组。
 * @param {{line: number, endLine: number, fields: string[]}[]} rows
 * @param {number[]} columnIndices
 */
function computeGroupFolds(rows, columnIndices) {
	const folds = [];
	const keyOf = (row) =>
		JSON.stringify(columnIndices.map((index) => (row.fields[index] || '').trim()));
	let start = 0;
	for (let i = 1; i <= rows.length; i++) {
		if (i === rows.length || keyOf(rows[i]) !== keyOf(rows[start])) {
			const startLine = rows[start].line;
			const endLine = rows[i - 1].endLine;
			if (endLine > startLine) {
				folds.push({ startLine, endLine });
			}
			start = i;
		}
	}
	return folds;
}

function arraysEqual(a, b) {
	return a.length === b.length && a.every((item, index) => item === b[index]);
}

/**
 * fieldNames 是否就是默认的 fields 配置（未自定义）。
 * 默认时使用内建 DEFAULT_RULES；自定义时翻译成等价规则（fields 是 rules 的兼容别名）。
 * @param {any} fieldNames
 */
function fieldsAreDefault(fieldNames) {
	if (fieldNames === undefined || fieldNames === null) {
		return true;
	}
	if (typeof fieldNames !== 'object') {
		return false;
	}
	const defaults = DEFAULT_CONFIG.fields;
	for (const role of ['level', 'parent', 'id', 'ref', 'path']) {
		const raw = fieldNames[role];
		if (raw === undefined) {
			continue;
		}
		// 复合主键（数组 / 映射对象）只属于旧版配置。
		if (raw !== null && typeof raw === 'object') {
			return false;
		}
		if (!arraysEqual(parseFieldList(raw, defaults[role]), defaults[role])) {
			return false;
		}
	}
	return true;
}

function deepEqual(left, right) {
	if (left === right) {
		return true;
	}
	if (typeof left !== 'object' || typeof right !== 'object' || left === null || right === null) {
		return false;
	}
	if (Array.isArray(left) !== Array.isArray(right)) {
		return false;
	}
	if (Array.isArray(left)) {
		return left.length === right.length && left.every((item, index) => deepEqual(item, right[index]));
	}
	const leftKeys = Object.keys(left).filter((key) => left[key] !== undefined);
	const rightKeys = Object.keys(right).filter((key) => right[key] !== undefined);
	return (
		leftKeys.length === rightKeys.length &&
		leftKeys.every((key) => Object.prototype.hasOwnProperty.call(right, key) && deepEqual(left[key], right[key]))
	);
}

/**
 * 配置的规则是否就是内建默认规则（等于旧版自动检测的新版写法）。
 * 自定义 fields 时默认规则让位给 fields 翻译出的规则。
 * @param {any[]} rules
 */
function isDefaultRules(rules) {
	return Array.isArray(rules) && deepEqual(rules, DEFAULT_RULES);
}

/**
 * 把旧版 fields 配置翻译成等价的默认规则链（fields 是 rules 的兼容别名）。
 * 翻译结果沿用旧版的判定优先级：复合主键 → 有 level 时建树或层级折叠 →
 * 无 level 时按相邻 parent 分组 → 路径折叠；所需列不存在时不返回对应规则。
 *
 * @param {string[]} header 已小写化的表头
 * @param {{line: number, endLine: number, fields: string[]}[]} rows
 * @param {any} fieldNames
 * @returns {any[]}
 */
function fieldsToRules(header, rows, fieldNames, hints = DEFAULT_CONFIG.hints) {
	const defaults = DEFAULT_CONFIG.fields;
	const rawId = fieldNames && fieldNames.id;
	const rawParent = fieldNames && fieldNames.parent;
	const names = {
		level: parseFieldList(fieldNames && fieldNames.level, defaults.level),
		parent: parseFieldList(rawParent, defaults.parent),
		id: parseFieldList(rawId, defaults.id),
		ref: parseFieldList(fieldNames && fieldNames.ref, defaults.ref),
		path: parseFieldList(fieldNames && fieldNames.path, defaults.path),
	};

	const levelIndex = findColumn(header, names.level);
	const parentIndex = findColumn(header, names.parent);
	const idIndex = findColumn(header, names.id);
	const pathIndex = findColumn(header, names.path);

	const composite = parseCompositeKey(header, rawId, rawParent);
	if (composite) {
		const rule = { type: 'parent', id: rawId, parent: rawParent };
		if (levelIndex >= 0) {
			rule.level = header[levelIndex];
		}
		return [rule];
	}

	if (levelIndex >= 0) {
		const levelName = header[levelIndex];
		const explicitRef = findColumn(header, names.ref);
		const refIndex =
			explicitRef >= 0
				? explicitRef
				: detectParentRef(header, rows, parentIndex, levelIndex, idIndex, hints).index;

		if (refIndex >= 0 && parentIndex >= 0) {
			const rule = {
				type: 'parent',
				parent: header[parentIndex],
				level: levelName,
				ref: header[refIndex],
			};
			if (idIndex >= 0) {
				rule.name = header[idIndex];
			}
			return [rule];
		}
		if (refIndex >= 0) {
			// 没有 parent 列时按 parent 建树等价于按 level 嵌套。
			return [{ type: 'level', name: levelName }];
		}
		// 没有可用的 ref：用带 id 校验的 level 栈折叠；无 id 列时等价于纯 level 折叠。
		if (idIndex >= 0) {
			const rule = { type: 'level', name: levelName, id: header[idIndex] };
			if (parentIndex >= 0) {
				rule.parent = header[parentIndex];
			}
			return [rule];
		}
		return [{ type: 'level', name: levelName }];
	}

	if (parentIndex >= 0) {
		return [{ type: 'group', by: header[parentIndex] }];
	}
	if (pathIndex >= 0) {
		return [{ name: header[pathIndex], sep: 'auto' }];
	}
	return [];
}

/**
 * 按一条 hierarchy 规则尝试计算折叠区间；规则所需的列不存在或配置无效时返回 null（跳到下一条规则）。
 *
 * 支持的规则形态：
 * - 路径：{ "name": "fullname", "sep": "/" }（sep 省略/auto 时自动识别，可加 multiSep）
 * - 父子：{ "name": "id", "parent": "pid" } 或 { "type": "parent", "id": [...], "parent": [...] }（支持复合键、可选 level/ref）
 * - 层级：{ "type": "level", "name": "level" }
 * - 分组：{ "type": "group", "by": ["部门"] } 或 { "name": "parent" }
 * - 自动：{ "type": "auto" }（等价于旧 fields 逻辑）
 */
function computeHierarchyRule(header, rows, rule, fieldNames, hints = DEFAULT_CONFIG.hints) {
	if (!rule || typeof rule !== 'object') {
		return null;
	}
	const defaults = DEFAULT_CONFIG.fields;
	const type = typeof rule.type === 'string' ? rule.type.toLowerCase() : '';
	const rawName = rule.name !== undefined ? rule.name : rule.column;
	const name = rawName !== undefined && rawName !== null ? String(rawName) : '';
	const hasName = name.trim() !== '';

	const columnOf = (value, fallbackCandidates) => {
		if (value === undefined || value === null) {
			return findColumn(header, fallbackCandidates);
		}
		return findColumn(header, parseFieldList(value, fallbackCandidates));
	};

	const isParentRule = type === 'parent' || (!type && (rule.parent !== undefined || rule.id !== undefined));
	const isPathRule =
		type === 'path' ||
		(!type && !isParentRule && rule.by === undefined && (rule.sep !== undefined || hasName));

	if (isPathRule) {
		const pathIndex = columnOf(rawName, []);
		if (pathIndex < 0) {
			return null;
		}
		const separator =
			rule.sep === undefined || rule.sep === null || rule.sep === 'auto' ? undefined : String(rule.sep);
		const multiSeparator = rule.multiSep !== undefined && rule.multiSep !== null ? String(rule.multiSep) : '';
		return computePathFolds(rows, pathIndex, { separator, multiSeparator, separators: hints.pathSeparators });
	}

	if (isParentRule) {
		const parentCfg = rule.parent;
		if (parentCfg === undefined || parentCfg === null || parentCfg === '') {
			return null;
		}
		const idCfg = rule.id !== undefined ? rule.id : hasName ? rawName : defaults.id;
		const levelConfigured =
			rule.level !== undefined && rule.level !== null && String(rule.level).trim() !== '';
		const levelIndex = levelConfigured ? columnOf(rule.level, []) : -1;
		if (levelConfigured && levelIndex < 0) {
			return null;
		}

		const compositeRequested =
			Array.isArray(rule.id) ||
			Array.isArray(parentCfg) ||
			(parentCfg !== null && typeof parentCfg === 'object');
		const composite = compositeRequested ? parseCompositeKey(header, idCfg, parentCfg) : null;
		if (composite) {
			return computeTreeFolds(rows, levelIndex, -1, -1, compositeKeyFns(composite), hints);
		}

		let idCfgSingle = idCfg;
		if (Array.isArray(idCfgSingle) && idCfgSingle.length === 1) {
			idCfgSingle = String(idCfgSingle[0]);
		}
		if (typeof idCfgSingle !== 'string') {
			return null;
		}
		if (typeof parentCfg === 'object') {
			return null;
		}
		const parentIndex = columnOf(parentCfg, defaults.parent);
		if (parentIndex < 0) {
			return null;
		}

		const refRaw = rule.ref !== undefined && rule.ref !== null ? String(rule.ref).trim() : '';
		const refIsAuto = refRaw.toLowerCase() === 'auto';
		let refIndex = -1;
		if (!refIsAuto && refRaw !== '') {
			refIndex = columnOf(refRaw, []);
			if (refIndex < 0) {
				return null;
			}
		}

		const idIndex = columnOf(idCfgSingle, defaults.id);
		if (refIsAuto) {
			// id 列可以不存在：detectParentRef 会排除 parent/level 后自行寻找目标列。
			const detected = detectParentRef(header, rows, parentIndex, levelIndex, idIndex, hints).index;
			if (detected >= 0) {
				return computeTreeFolds(rows, levelIndex, parentIndex, detected, null, hints);
			}
			// 自动识别失败时仿照 fields 的旧行为：有 level 用带校验的 level 栈折叠，否则按 parent 分组。
			return levelIndex >= 0
				? computeLevelFolds(rows, levelIndex, parentIndex, idIndex)
				: computeFlatFolds(rows, parentIndex);
		}
		if (refRaw === '') {
			// 未指定 ref 时默认指向 id 列。
			if (idIndex < 0) {
				return null;
			}
			refIndex = idIndex;
		}
		return computeTreeFolds(rows, levelIndex, parentIndex, refIndex, null, hints);
	}

	if (type === 'level') {
		const levelIndex = columnOf(rawName, defaults.level);
		if (levelIndex < 0) {
			return null;
		}
		const parentConfigured =
			rule.parent !== undefined && rule.parent !== null && String(rule.parent).trim() !== '';
		const idConfigured = rule.id !== undefined && rule.id !== null && String(rule.id).trim() !== '';
		if (parentConfigured || idConfigured) {
			const parentIndex = parentConfigured ? columnOf(rule.parent, defaults.parent) : -1;
			const idIndex = idConfigured ? columnOf(rule.id, defaults.id) : findColumn(header, defaults.id);
			if (parentConfigured && parentIndex < 0) {
				return null;
			}
			if (idConfigured && idIndex < 0) {
				return null;
			}
			return computeLevelFolds(rows, levelIndex, parentIndex, idIndex);
		}
		return computeLevelOnlyFolds(rows, levelIndex);
	}

	if (type === 'group') {
		const rawColumns = rule.by !== undefined ? rule.by : rule.columns !== undefined ? rule.columns : rawName;
		const columnNames = Array.isArray(rawColumns) ? rawColumns : [rawColumns];
		const columnIndices = [];
		for (const columnName of columnNames) {
			const index = columnOf(columnName, []);
			if (index < 0) {
				return null;
			}
			columnIndices.push(index);
		}
		if (columnIndices.length === 0) {
			return null;
		}
		return computeGroupFolds(rows, columnIndices);
	}

	if (type === 'auto') {
		// auto 使用内置默认规则，不依赖用户是否配置了 csvTree.fields。
		const folds = evaluateRules(header, rows, DEFAULT_RULES, fieldNames, hints);
		return folds === null ? [] : folds;
	}

	return null;
}

/**
 * 按顺序尝试规则列表，返回第一条适用规则的结果；全部不适用时返回 null。
 */
function evaluateRules(header, rows, rules, fieldNames, hints) {
	for (const rule of rules) {
		const candidate = computeHierarchyRule(header, rows, rule, fieldNames, hints);
		if (candidate !== null) {
			return candidate;
		}
	}
	return null;
}

/**
 * 计算折叠区间。行号从 0 开始，首行视为表头。
 *
 * 列按 fieldNames 中的候选名依次匹配表头，第一个命中的生效。
 * parent 列指向的列（id/code/name 等）会自动识别，因此 parent 写 id 或写名称都能处理；
 * 也可以用 fieldNames.ref 手动指定。
 *
 * - 有 level 列：按 parent 关系建树，父行保持可见，子树折叠。
 * - 无 level 但有 parent 列：把相邻且 parent 相同的行视为一组折叠。
 * - 两者都没有但有 path 列：按路径前缀分级折叠（`A/B/C` 的每一级各折一段）。
 *
 * 引号字段里的换行不拆行，记录按跨越的物理行整体折叠。
 *
 * @param {string[]} lines 文档的每一行
 * @param {{level?: string|string[], parent?: string|string[], id?: string|string[], ref?: string|string[], path?: string|string[]}} [fieldNames] 各角色的候选字段名，可用逗号分隔字符串
 * @returns {{startLine: number, endLine: number}[]}
 */
function computeFolds(lines, fieldNames, hierarchy, hints) {
	let header = null;
	const rows = [];

	for (const record of parseCsvRecords(lines)) {
		if (header === null) {
			header = record.fields.map((field) => field.trim().toLowerCase());
			continue;
		}
		rows.push({ line: record.startLine, endLine: record.endLine, fields: record.fields });
	}

	if (rows.length === 0) {
		return [];
	}

	const effectiveHints = resolveHints(hints);
	const defaultFields = fieldsAreDefault(fieldNames);
	const configured = Array.isArray(hierarchy) ? hierarchy : [];
	const skipDefaultRules = !defaultFields && isDefaultRules(configured);
	const fieldsRules = defaultFields ? DEFAULT_RULES : fieldsToRules(header, rows, fieldNames, effectiveHints);
	let folds = null;
	if (configured.length > 0 && !skipDefaultRules) {
		folds = evaluateRules(header, rows, configured, fieldNames, effectiveHints);
	}
	if (folds === null && !(defaultFields && isDefaultRules(configured))) {
		// 自定义 fields 作为 rules 的兼容别名：翻译成等价规则后尝试；默认 fields 用 DEFAULT_RULES。
		folds = evaluateRules(header, rows, fieldsRules, fieldNames, effectiveHints);
	}
	if (folds === null) {
		folds = [];
	}

	folds.sort((a, b) => a.startLine - b.startLine || b.endLine - a.endLine);
	return folds;
}

module.exports = {
	computeFolds,
	parseCsvRecords,
	splitCsvLine,
	findColumn,
	parseFieldList,
	detectParentRef,
	detectPathSeparator,
	computePathFolds,
	computeHierarchyRule,
	parseCompositeKey,
	DEFAULT_FIELDS,
	DEFAULT_CONFIG,
	DEFAULT_RULES,
	resolveHints,
};
