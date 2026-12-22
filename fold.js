'use strict';

/**
 * 计算 CSV 的折叠区间。
 *
 * 行号从 0 开始，首条记录视为表头。折叠策略由有序的 rules 决定：
 * 按顺序尝试，第一条所需列存在的规则生效；全部不适用时回退到内置默认规则。
 * 规则支持 path（路径）、parent（父子指针）、level（层级）、group（分组）、auto（默认规则）。
 */

// ---------------------------------------------------------------------------
// 配置与默认值
// ---------------------------------------------------------------------------

const DEFAULT_RULES = [
	{ type: 'parent', name: 'id', parent: 'parent', level: 'level', ref: 'auto' },
	{ type: 'level', name: 'level', id: 'id' },
	{ type: 'level', name: 'level' },
	{ type: 'group', by: ['parent'] },
	{ type: 'path', name: ['path', '路径', '部门路径'], sep: 'auto' },
];

const DEFAULT_HINTS = {
	// 自动识别 parent 指向列时，优先当作“显示名”的列名。
	names: ['name'],
	// 路径分隔符自动识别的候选，按出现次数判定，同票取靠前者。
	pathSeparators: ['/', '\\', '>'],
	// 自动识别 parent 指向列时，非 id 列的最低覆盖率。
	refMinCoverage: 0.1,
	// level 相邻层级的步长。
	levelStep: 1,
};

const DEFAULT_CONFIG = {
	section: 'csvTree',
	rules: DEFAULT_RULES,
	hints: DEFAULT_HINTS,
};

function resolveHints(hints) {
	const source = hints && typeof hints === 'object' ? hints : {};
	const listOr = (value, fallback) => {
		const list = typeof value === 'string' || Array.isArray(value) ? parseNameList(value) : null;
		return list && list.length > 0 ? list : fallback;
	};
	const numberOr = (value, fallback) => {
		const number = typeof value === 'string' && value.trim() === '' ? NaN : Number(value);
		return Number.isFinite(number) ? number : fallback;
	};
	return {
		names: listOr(source.names, DEFAULT_HINTS.names),
		pathSeparators: listOr(source.pathSeparators, DEFAULT_HINTS.pathSeparators),
		refMinCoverage: numberOr(source.refMinCoverage, DEFAULT_HINTS.refMinCoverage),
		levelStep: numberOr(source.levelStep, DEFAULT_HINTS.levelStep),
	};
}

// ---------------------------------------------------------------------------
// CSV 解析
// ---------------------------------------------------------------------------

/**
 * 把物理行解析成 CSV 记录，支持双引号包裹与 "" 转义。
 * 引号内的换行属于同一个字段，记录可能横跨多个物理行。
 * 不在引号内的空行跳过。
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

// ---------------------------------------------------------------------------
// 列名与单元格工具
// ---------------------------------------------------------------------------

/**
 * 把列名配置解析成数组。支持逗号分隔的字符串或字符串数组；
 * 无效值返回 fallback。
 * @param {any} value
 * @param {string[]} [fallback]
 * @returns {string[]}
 */
function parseNameList(value, fallback = []) {
	let items;
	if (Array.isArray(value)) {
		items = value;
	} else if (typeof value === 'string') {
		items = value.split(',');
	} else {
		return fallback;
	}
	return items.map((item) => String(item).trim()).filter((item) => item !== '');
}

/**
 * 候选列名按顺序匹配表头（表头已小写化），返回第一个命中的列下标；没有命中返回 -1。
 * @param {string[]} header
 * @param {string[]} candidates
 * @returns {number}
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
 * 解析规则里的列名配置并找到列下标。spec 为空时使用 fallback 候选名。
 * @param {string[]} header
 * @param {any} spec
 * @param {string[]} [fallback]
 * @returns {number}
 */
function resolveColumn(header, spec, fallback = []) {
	if (spec === undefined || spec === null) {
		return findColumn(header, fallback);
	}
	return findColumn(header, parseNameList(spec, fallback));
}

/** 取一行某一列去除首尾空白后的值；列下标无效时返回空字符串。 */
function cellValue(row, index) {
	return index >= 0 ? (row.fields[index] || '').trim() : '';
}

function levelOf(row, levelIndex) {
	return levelIndex >= 0 ? Number.parseInt(row.fields[levelIndex], 10) : NaN;
}

function isConfigured(value) {
	return value !== undefined && value !== null && String(value).trim() !== '';
}

function isPlainObject(value) {
	return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * 解析复合键配置。
 * - id 为列名数组，例如 ["学院", "id"]；单列也允许字符串。
 * - parent 为数组时按位置对应 id 的各列：["学院", "pid"] 表示当前行的
 *   学院/pid 对应父行的 学院/id。
 * - parent 为对象时是显式映射：键是当前行的列，值是 id 数组中的父级键列，
 *   例如 { "学院": "学院", "pid": "id" }。
 * 返回按 id 列顺序排好的 { idCols, parentCols }，不构成复合键或配置无效时返回 null。
 *
 * @param {string[]} header
 * @param {any} idSpec
 * @param {any} parentSpec
 * @returns {{idCols: number[], parentCols: number[]} | null}
 */
function parseCompositeKey(header, idSpec, parentSpec) {
	const composite = Array.isArray(idSpec) || Array.isArray(parentSpec) || isPlainObject(parentSpec);
	if (!composite) {
		return null;
	}

	const idNames = parseNameList(idSpec);
	if (idNames.length === 0) {
		return null;
	}
	const idCols = idNames.map((name) => findColumn(header, [name]));
	if (idCols.some((index) => index < 0)) {
		return null;
	}

	if (Array.isArray(parentSpec)) {
		const childNames = parentSpec.map((item) => String(item).trim());
		if (childNames.length !== idNames.length) {
			return null;
		}
		const parentCols = childNames.map((name) => findColumn(header, [name]));
		if (parentCols.some((index) => index < 0)) {
			return null;
		}
		return { idCols, parentCols };
	}

	if (!isPlainObject(parentSpec)) {
		return null;
	}
	const entries = Object.entries(parentSpec);
	if (entries.length !== idNames.length) {
		return null;
	}
	const positions = new Map(idNames.map((name, index) => [name.toLowerCase(), index]));
	const parentCols = new Array(idNames.length).fill(-1);
	for (const [childName, targetName] of entries) {
		const childCol = findColumn(header, [String(childName).trim()]);
		const position = positions.get(String(targetName).trim().toLowerCase());
		if (childCol < 0 || position === undefined || parentCols[position] !== -1) {
			return null;
		}
		parentCols[position] = childCol;
	}
	if (parentCols.some((index) => index < 0)) {
		return null;
	}
	return { idCols, parentCols };
}

/**
 * 为一组列构造行键函数。单列与复合键走同一条路径：
 * 所有列都为空时返回空字符串（表示无键），否则返回元组 JSON，避免分隔符冲突。
 * @param {number[]} idCols
 * @param {number[]} parentCols
 */
function makeKeyFns(idCols, parentCols) {
	const tupleKey = (row, cols) => {
		const values = cols.map((index) => cellValue(row, index));
		return values.every((value) => value === '') ? '' : JSON.stringify(values);
	};
	return {
		id: (row) => tupleKey(row, idCols),
		parent: (row) => tupleKey(row, parentCols),
	};
}

/**
 * 判断 parent 列的值指向哪一列。
 * 统计每个候选列（排除 parent、level 列）的取值覆盖了多少个不同的 parent 值，
 * 覆盖率最高者胜出；同分时优先 id 列，其次 hints.names 里的名字列，再次表头靠前的列。
 * 低于 refMinCoverage 且不是 id 列时视为巧合，不采用。
 *
 * @param {string[]} header
 * @param {{line: number, fields: string[]}[]} rows
 * @param {number} parentIndex
 * @param {number} levelIndex
 * @param {number} idIndex
 * @param {{names: string[], refMinCoverage: number}} hints
 * @returns {{index: number, count: number, coverage: number}}
 */
function detectParentRef(header, rows, parentIndex, levelIndex, idIndex, hints) {
	const none = { index: -1, count: 0, coverage: 0 };
	if (parentIndex < 0) {
		return none;
	}

	const parents = new Set();
	for (const row of rows) {
		const value = cellValue(row, parentIndex);
		if (value !== '') {
			parents.add(value);
		}
	}
	if (parents.size === 0) {
		return none;
	}

	const rankOf = (column) => {
		if (column === idIndex) return 0;
		if (hints.names.includes(header[column])) return 1;
		return 2;
	};

	let best = none;
	for (let column = 0; column < header.length; column++) {
		if (column === parentIndex || column === levelIndex) {
			continue;
		}
		const values = new Set();
		for (const row of rows) {
			const value = cellValue(row, column);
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

		const rank = rankOf(column);
		const bestRank = best.index >= 0 ? rankOf(best.index) : Infinity;
		const better =
			count > best.count ||
			(count === best.count && (rank < bestRank || (rank === bestRank && column < best.index)));
		if (better) {
			best = { index: column, count, coverage: count / parents.size };
		}
	}

	if (best.index >= 0 && best.coverage < hints.refMinCoverage && best.index !== idIndex) {
		return { index: -1, count: 0, coverage: best.coverage };
	}
	return best;
}

// ---------------------------------------------------------------------------
// 折叠区间收集与各折叠算法
// ---------------------------------------------------------------------------

/**
 * 向折叠结果里添加区间：过滤空区间和重复区间，可选拒绝与已有区间交叉的区间。
 * @param {{startLine: number, endLine: number}[]} folds
 * @param {Set<string>} seen
 * @param {number} startLine
 * @param {number} endLine
 * @param {boolean} rejectCrossing
 */
function addFoldRange(folds, seen, startLine, endLine, rejectCrossing) {
	if (endLine <= startLine) {
		return;
	}
	const key = `${startLine}:${endLine}`;
	if (seen.has(key)) {
		return;
	}
	if (rejectCrossing) {
		const crosses = folds.some(
			(fold) =>
				(fold.startLine < startLine && startLine <= fold.endLine && fold.endLine < endLine) ||
				(startLine < fold.startLine && fold.startLine <= endLine && endLine < fold.endLine),
		);
		if (crosses) {
			return;
		}
	}
	seen.add(key);
	folds.push({ startLine, endLine });
}

/**
 * 把相邻且 key 相同的项切成连续段，逐段调用 callback(startIndex, endIndex, key)。
 * @template T
 * @param {T[]} items
 * @param {(item: T) => string} keyOf
 * @param {(start: number, end: number, key: string) => void} callback
 */
function forEachRun(items, keyOf, callback) {
	if (items.length === 0) {
		return;
	}
	let start = 0;
	let currentKey = keyOf(items[0]);
	for (let i = 1; i <= items.length; i++) {
		const nextKey = i < items.length ? keyOf(items[i]) : undefined;
		if (i === items.length || nextKey !== currentKey) {
			callback(start, i - 1, currentKey);
			start = i;
			currentKey = nextKey;
		}
	}
}

/**
 * 按 level 的严格嵌套关系折叠。可传入 parent/id 列做归属校验：
 * 有 parent 时要求精确指向祖先的标识，且标识以祖先标识开头；
 * 无 parent 时退化为只比较标识前缀。parentIndex/idIndex 为 -1 时不做校验。
 *
 * @param {{line: number, endLine: number, fields: string[]}[]} rows
 * @param {number} levelIndex
 * @param {number} parentIndex
 * @param {number} idIndex
 */
function computeLevelFolds(rows, levelIndex, parentIndex, idIndex) {
	const folds = [];
	const seen = new Set();
	const addFold = (startLine, endLine) => addFoldRange(folds, seen, startLine, endLine, true);

	const idOf = (row) => cellValue(row, idIndex);
	const parentOf = (row) => cellValue(row, parentIndex);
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

	// 排序相邻不代表同一分支，用 parent/标识校验归属，
	// 避免像雄安新区这种 level 为 2、后面紧跟其它省 level 3 的行吞掉后续数据。
	const stack = [];
	const closeAt = (open, endLine) => addFold(open.line, endLine);
	for (let i = 0; i < rows.length; i++) {
		const row = rows[i];
		const level = levelOf(row, levelIndex);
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

	// 同一 parent 的连续行，即使文件里没有这一父行，也作为一个单元折叠。
	if (parentIndex >= 0 && idIndex >= 0) {
		const codes = new Set(rows.map(idOf).filter((id) => id !== ''));
		forEachRun(rows, parentOf, (start, end, parent) => {
			if (parent !== '' && !codes.has(parent)) {
				addFold(rows[start].line, rows[end].endLine);
			}
		});
	}

	return folds;
}

/**
 * 树形折叠：parent 值指向已知的键列。
 * 先按 parent -> 祖先行建立父子关系（用 level 消歧，取最近的前驱），
 * 再后序收集每个节点子树占用的记录下标；连续的下标段折成一组，
 * 不连续时按连续段分别折叠。
 *
 * @param {{line: number, endLine: number, fields: string[]}[]} rows
 * @param {number} levelIndex
 * @param {{id: (row: any) => string, parent: (row: any) => string}} keyFns
 * @param {{levelStep: number}} hints
 */
function computeTreeFolds(rows, levelIndex, keyFns, hints) {
	const folds = [];
	const seen = new Set();
	// 子树折叠之间只可能是包含或不相交，这里只需去重；
	// 补的“缺父行兄弟组”不一定与子树折叠嵌套，仍需排除交叉。
	const addFold = (startLine, endLine) => addFoldRange(folds, seen, startLine, endLine, false);
	const addGroupFold = (startLine, endLine) => addFoldRange(folds, seen, startLine, endLine, true);

	const nodes = rows.map((row, index) => ({
		index,
		line: row.line,
		endLine: row.endLine,
		level: levelOf(row, levelIndex),
		ref: keyFns.id(row),
		parent: keyFns.parent(row),
		children: [],
		parentNode: null,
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
	const pickNearest = (candidates, line, accept) => {
		let before = null;
		let after = null;
		for (const candidate of candidates) {
			if (!accept(candidate)) {
				continue;
			}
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

	for (const node of nodes) {
		let parentNode = null;
		if (node.parent !== '') {
			const candidates = byRef.get(node.parent) || [];
			if (!Number.isFinite(node.level)) {
				// 没有 level 列时：同名/同键候选取行号最近的。
				parentNode = pickNearest(candidates, node.line, (candidate) => candidate !== node);
			} else {
				const expectParentLevel = node.level - hints.levelStep;
				parentNode = pickNearest(
					candidates,
					node.line,
					(candidate) =>
						candidate !== node &&
						Number.isFinite(candidate.level) &&
						candidate.level === expectParentLevel,
				);
				if (!parentNode) {
					parentNode = pickNearest(
						candidates,
						node.line,
						(candidate) =>
							candidate !== node &&
							Number.isFinite(candidate.level) &&
							candidate.level < node.level,
					);
				}
			}
		} else if (Number.isFinite(node.level)) {
			// 没有 parent 的行是顶层行，挂到最近的前驱更低层节点，让根行能覆盖整棵树。
			for (let i = node.index - 1; i >= 0; i--) {
				const previous = nodes[i];
				if (Number.isFinite(previous.level) && previous.level < node.level) {
					parentNode = previous;
					break;
				}
			}
		}
		if (parentNode) {
			parentNode.children.push(node);
			node.parentNode = parentNode;
		}
	}

	// 后序收集子树占用的记录下标，连续的下标段折成一组。
	const collect = (node) => {
		let indices = [node.index];
		for (const child of node.children) {
			indices = mergeSorted(indices, collect(child));
		}
		let start = 0;
		for (let i = 1; i <= indices.length; i++) {
			if (i === indices.length || indices[i] !== indices[i - 1] + 1) {
				addFold(nodes[indices[start]].line, nodes[indices[i - 1]].endLine);
				start = i;
			}
		}
		return indices;
	};

	for (const node of nodes) {
		if (!node.parentNode) {
			collect(node);
		}
	}

	// 父行不在文件里的连续兄弟行，也折成一组。
	forEachRun(nodes, (node) => node.parent, (start, end, parent) => {
		if (parent !== '' && !byRef.has(parent)) {
			addGroupFold(rows[start].line, rows[end].endLine);
		}
	});

	return folds;
}

/**
 * 把两个有序数组合并成一个有序数组。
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
 * 从路径列的取值里猜分隔符：统计每个候选分隔符出现在多少个非空取值里，最多者胜出。
 * 都不出现时返回空字符串，表示整列没有层级、按平铺值分组。
 * @param {string[]} values
 * @param {string[]} separators
 * @returns {string}
 */
function detectPathSeparator(values, separators) {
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
 * 路径列折叠：`A/B/C` 按分隔符拆成层级，每一级前缀各自折叠名下连续的行。
 * 子树的行不一定连续（导出顺序可能不按路径排序），所以只折叠连续的行段。
 *
 * @param {{line: number, endLine: number, fields: string[]}[]} rows
 * @param {number} pathIndex
 * @param {{separator?: string, multiSeparator?: string, separators: string[]}} options
 */
function computePathFolds(rows, pathIndex, options) {
	const values = rows.map((row) => cellValue(row, pathIndex));
	const separator =
		options.separator === undefined || options.separator === null || options.separator === 'auto'
			? detectPathSeparator(values, options.separators)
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
				addFoldRange(folds, seen, rows[indices[start]].line, rows[indices[k - 1]].endLine, false);
				start = k;
			}
		}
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
	const keyOf = (row) => JSON.stringify(columnIndices.map((index) => cellValue(row, index)));
	forEachRun(rows, keyOf, (start, end) => {
		const startLine = rows[start].line;
		const endLine = rows[end].endLine;
		if (endLine > startLine) {
			folds.push({ startLine, endLine });
		}
	});
	return folds;
}

// ---------------------------------------------------------------------------
// 规则解析与执行
// ---------------------------------------------------------------------------

function ruleNameOf(rule) {
	return rule.name !== undefined ? rule.name : rule.column;
}

function ruleTypeOf(rule) {
	const explicit = typeof rule.type === 'string' ? rule.type.trim().toLowerCase() : '';
	if (explicit !== '') {
		return explicit;
	}
	if (rule.parent !== undefined || rule.id !== undefined) {
		return 'parent';
	}
	if (rule.by !== undefined || rule.columns !== undefined) {
		return 'group';
	}
	if (rule.name !== undefined || rule.column !== undefined || rule.sep !== undefined) {
		return 'path';
	}
	return '';
}

function applyPathRule(header, rows, rule, hints) {
	const pathIndex = resolveColumn(header, ruleNameOf(rule));
	if (pathIndex < 0) {
		return null;
	}
	return computePathFolds(rows, pathIndex, {
		separator: rule.sep,
		multiSeparator: rule.multiSep,
		separators: hints.pathSeparators,
	});
}

function applyParentRule(header, rows, rule, hints) {
	const parentSpec = rule.parent;
	const nameSpec = ruleNameOf(rule);
	if (!isConfigured(parentSpec)) {
		return null;
	}
	const idSpec = rule.id !== undefined ? rule.id : isConfigured(nameSpec) ? nameSpec : ['id'];
	const levelConfigured = isConfigured(rule.level);
	const levelIndex = levelConfigured ? resolveColumn(header, rule.level) : -1;
	if (levelConfigured && levelIndex < 0) {
		return null;
	}

	const composite = parseCompositeKey(header, idSpec, parentSpec);
	if (composite) {
		return computeTreeFolds(
			rows,
			levelIndex,
			makeKeyFns(composite.idCols, composite.parentCols),
			hints,
		);
	}

	let idName = idSpec;
	if (Array.isArray(idName) && idName.length === 1) {
		idName = String(idName[0]);
	}
	if (typeof idName !== 'string' || typeof parentSpec === 'object') {
		return null;
	}
	const parentIndex = resolveColumn(header, parentSpec, ['parent']);
	if (parentIndex < 0) {
		return null;
	}

	const refSpec = rule.ref !== undefined && rule.ref !== null ? String(rule.ref).trim() : '';
	const refIsAuto = refSpec.toLowerCase() === 'auto';
	let refIndex = -1;
	if (!refIsAuto && refSpec !== '') {
		refIndex = resolveColumn(header, refSpec);
		if (refIndex < 0) {
			return null;
		}
	}

	const idIndex = resolveColumn(header, idName, ['id']);
	if (refIsAuto) {
		// id 列可以不存在：detectParentRef 排除 parent/level 后自行寻找目标列。
		const detected = detectParentRef(header, rows, parentIndex, levelIndex, idIndex, hints).index;
		if (detected >= 0) {
			return computeTreeFolds(rows, levelIndex, makeKeyFns([detected], [parentIndex]), hints);
		}
		return levelIndex >= 0
			? computeLevelFolds(rows, levelIndex, parentIndex, idIndex)
			: computeGroupFolds(rows, [parentIndex]);
	}
	if (refSpec === '') {
		if (idIndex < 0) {
			return null;
		}
		refIndex = idIndex;
	}
	return computeTreeFolds(rows, levelIndex, makeKeyFns([refIndex], [parentIndex]), hints);
}

function applyLevelRule(header, rows, rule) {
	const levelIndex = resolveColumn(header, ruleNameOf(rule), ['level']);
	if (levelIndex < 0) {
		return null;
	}
	const parentConfigured = isConfigured(rule.parent);
	const idConfigured = isConfigured(rule.id);
	if (!parentConfigured && !idConfigured) {
		return computeLevelFolds(rows, levelIndex, -1, -1);
	}
	const parentIndex = parentConfigured ? resolveColumn(header, rule.parent, ['parent']) : -1;
	const idIndex = idConfigured ? resolveColumn(header, rule.id, ['id']) : findColumn(header, ['id']);
	if ((parentConfigured && parentIndex < 0) || (idConfigured && idIndex < 0)) {
		return null;
	}
	return computeLevelFolds(rows, levelIndex, parentIndex, idIndex);
}

function applyGroupRule(header, rows, rule) {
	const rawColumns = rule.by !== undefined ? rule.by : rule.columns !== undefined ? rule.columns : ruleNameOf(rule);
	const names = parseNameList(rawColumns);
	if (names.length === 0) {
		return null;
	}
	const columnIndices = names.map((name) => findColumn(header, [name]));
	if (columnIndices.some((index) => index < 0)) {
		return null;
	}
	return computeGroupFolds(rows, columnIndices);
}

/**
 * 尝试用一条规则计算折叠区间；规则无效或所需列不存在时返回 null。
 * @param {string[]} header
 * @param {{line: number, endLine: number, fields: string[]}[]} rows
 * @param {any} rule
 * @param {ReturnType<typeof resolveHints>} hints
 */
function applyRule(header, rows, rule, hints) {
	if (!rule || typeof rule !== 'object') {
		return null;
	}
	switch (ruleTypeOf(rule)) {
		case 'path':
			return applyPathRule(header, rows, rule, hints);
		case 'parent':
			return applyParentRule(header, rows, rule, hints);
		case 'level':
			return applyLevelRule(header, rows, rule);
		case 'group':
			return applyGroupRule(header, rows, rule);
		case 'auto': {
			const folds = evaluateRules(header, rows, DEFAULT_RULES, hints);
			return folds === null ? [] : folds;
		}
		default:
			return null;
	}
}

/**
 * 按顺序尝试规则列表，返回第一条适用规则的结果；全部不适用时返回 null。
 */
function evaluateRules(header, rows, rules, hints) {
	for (const rule of rules) {
		const candidate = applyRule(header, rows, rule, hints);
		if (candidate !== null) {
			return candidate;
		}
	}
	return null;
}

// ---------------------------------------------------------------------------
// 入口
// ---------------------------------------------------------------------------

/**
 * 计算折叠区间。行号从 0 开始，首条记录视为表头。
 *
 * @param {string[]} lines 文档的每一行
 * @param {any[]} [rules] 层级检测规则（csvTree.rules）；为空时使用内置默认规则
 * @param {any} [hints] 自动检测提示与阈值（csvTree.hints）
 * @returns {{startLine: number, endLine: number}[]}
 */
function computeFolds(lines, rules, hints) {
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
	const configured = Array.isArray(rules) ? rules : [];
	let folds = configured.length > 0 ? evaluateRules(header, rows, configured, effectiveHints) : null;
	if (folds === null) {
		folds = evaluateRules(header, rows, DEFAULT_RULES, effectiveHints);
	}
	if (folds === null) {
		folds = [];
	}

	folds.sort((a, b) => a.startLine - b.startLine || b.endLine - a.endLine);
	return folds;
}

module.exports = { computeFolds, DEFAULT_CONFIG };
