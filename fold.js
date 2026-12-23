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

// 内置默认规则就是不带覆盖项的 auto 规则展开结果。
const DEFAULT_RULES = expandAutoRule({ type: 'auto' });

// 规则级默认参数。
const DEFAULT_REF_NAMES = ['name'];
const DEFAULT_REF_MIN_COVERAGE = 0.1;
const DEFAULT_LEVEL_STEP = 1;
const DEFAULT_PATH_SEPARATORS = ['/', '\\', '>'];
const DEFAULT_DELIMITER = ',';
const DEFAULT_QUOTE = '"';

// 按 VS Code 语言模式选择默认分隔符，覆盖常见的 CSV 衍生格式。
// 键均为小写；未列出的语言模式按逗号处理。
const LANGUAGE_DELIMITERS = {
	csv: ',',
	tsv: '\t',
	ssv: ' ',
	psv: '|',
	'csv (pipe)': '|',
	'csv (semicolon)': ';',
	'csv (whitespace)': ' ',
};
const WHITESPACE_LANGUAGES = new Set(['ssv', 'csv (whitespace)']);
const DYNAMIC_CSV_LANGUAGES = new Set(['dynamic csv']);
const DYNAMIC_DELIMITER_CANDIDATES = [',', '\t', ';', '|'];

const DEFAULT_CONFIG = {
	section: 'csvFold',
	parser: { delimiter: DEFAULT_DELIMITER, quote: DEFAULT_QUOTE },
};

function parseSeparators(value, fallback = DEFAULT_PATH_SEPARATORS) {
	if (Array.isArray(value)) {
		const list = value.map((item) => String(item)).filter((item) => item !== '');
		return list.length > 0 ? list : fallback;
	}
	if (typeof value === 'string' && value !== '') {
		return [value];
	}
	return fallback;
}

function numberOption(value, fallback) {
	const number = typeof value === 'string' && value.trim() === '' ? NaN : Number(value);
	return Number.isFinite(number) ? number : fallback;
}

function charOption(value, fallback) {
	return typeof value === 'string' && value.length > 0 ? value[0] : fallback;
}

function languageKey(language) {
	return typeof language === 'string' ? language.trim().toLowerCase() : '';
}

function resolveParser(parser, language) {
	const source = parser && typeof parser === 'object' ? parser : {};
	const lang = languageKey(language);
	const configuredDelimiter = charOption(source.delimiter, '');
	const whitespace = configuredDelimiter === '' && WHITESPACE_LANGUAGES.has(lang);
	const dynamic = configuredDelimiter === '' && DYNAMIC_CSV_LANGUAGES.has(lang);
	const delimiter =
		configuredDelimiter !== ''
			? configuredDelimiter
			: whitespace
				? ' '
				: LANGUAGE_DELIMITERS[lang] || DEFAULT_DELIMITER;
	return {
		delimiter,
		quote: charOption(source.quote, DEFAULT_QUOTE),
		whitespace,
		dynamic,
	};
}

/**
 * 在候选分隔符中挑出首条非空记录里（引号外）出现次数最多的一个，
 * 用于 dynamic csv 语言模式。没有命中时回到逗号。
 */
function detectDelimiter(lines, quote) {
	let line = '';
	for (const item of lines) {
		if (item.trim() !== '') {
			line = item;
			break;
		}
	}
	if (line === '') {
		return DEFAULT_DELIMITER;
	}

	const counts = new Map(DYNAMIC_DELIMITER_CANDIDATES.map((candidate) => [candidate, 0]));
	let inQuotes = false;
	for (let i = 0; i < line.length; i++) {
		const ch = line[i];
		if (ch === quote) {
			if (inQuotes && line[i + 1] === quote) {
				i += 1;
			} else {
				inQuotes = !inQuotes;
			}
		} else if (!inQuotes && counts.has(ch)) {
			counts.set(ch, counts.get(ch) + 1);
		}
	}

	let best = DEFAULT_DELIMITER;
	let bestCount = 0;
	for (const candidate of DYNAMIC_DELIMITER_CANDIDATES) {
		const count = counts.get(candidate);
		if (count > bestCount) {
			best = candidate;
			bestCount = count;
		}
	}
	return best;
}

// ---------------------------------------------------------------------------
// CSV 解析
// ---------------------------------------------------------------------------

/**
 * 把物理行解析成 CSV 记录，支持 quote 字符包裹与双写转义（如 ""）。
 * 引号内的换行属于同一个字段，记录可能横跨多个物理行。
 * 不在引号内的空行跳过。
 * 空白分隔模式（ssv / csv (whitespace)）下，连续空白视为一个分隔符，
 * 行首行尾空白忽略；引号字段内仍保留空白。
 *
 * @param {string[]} lines
 * @param {{delimiter?: string, quote?: string}} [parser]
 * @param {string} [language] VS Code 语言模式，用于选择默认分隔符
 * @returns {{startLine: number, endLine: number, fields: string[]}[]}
 */
function parseCsvRecords(lines, parser = {}, language = '') {
	const resolved = resolveParser(parser, language);
	const { quote, whitespace } = resolved;
	const delimiter = resolved.dynamic ? detectDelimiter(lines, quote) : resolved.delimiter;
	const records = [];
	let fields = [];
	let field = '';
	let fieldStarted = false;
	let inQuotes = false;
	let startLine = -1;

	const finish = (endLine) => {
		// 空白分隔模式没有空字段：行尾空白切分后不再补一个空字段。
		if (!whitespace || fieldStarted || fields.length === 0) {
			fields.push(field);
		}
		records.push({ startLine, endLine, fields });
		fields = [];
		field = '';
		fieldStarted = false;
		startLine = -1;
	};

	const isSeparator = (ch) => (whitespace ? ch === ' ' || ch === '\t' : ch === delimiter);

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
				if (ch === quote) {
					if (line[j + 1] === quote) {
						field += quote;
						j += 1;
					} else {
						inQuotes = false;
					}
				} else {
					field += ch;
				}
				fieldStarted = true;
			} else if (ch === quote && field === '') {
				inQuotes = true;
				fieldStarted = true;
			} else if (isSeparator(ch)) {
				if (whitespace) {
					if (fieldStarted) {
						fields.push(field);
						field = '';
						fieldStarted = false;
					}
				} else {
					fields.push(field);
					field = '';
					fieldStarted = false;
				}
			} else {
				field += ch;
				fieldStarted = true;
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
function cellValue(row, index, ignoreCase = false) {
	if (index < 0) {
		return '';
	}
	const value = (row.fields[index] || '').trim();
	return ignoreCase ? value.toLowerCase() : value;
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
 * @param {boolean} [ignoreCase]
 */
function makeKeyFns(idCols, parentCols, ignoreCase = false) {
	const tupleKey = (row, cols) => {
		const values = cols.map((index) => cellValue(row, index, ignoreCase));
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
 * 覆盖率最高者胜出；同分时优先 id 列，其次 names 里的名字列，再次表头靠前的列。
 * 低于 minCoverage 且不是 id 列时视为巧合，不采用。
 *
 * @param {string[]} header
 * @param {{line: number, fields: string[]}[]} rows
 * @param {number} parentIndex
 * @param {number} levelIndex
 * @param {number} idIndex
 * @param {{names?: string[], minCoverage?: number, exclude?: Set<number>, ignoreCase?: boolean}} [options]
 * @returns {{index: number, count: number, coverage: number}}
 */
function detectParentRef(header, rows, parentIndex, levelIndex, idIndex, options = {}) {
	const {
		names = DEFAULT_REF_NAMES,
		minCoverage = DEFAULT_REF_MIN_COVERAGE,
		exclude = new Set(),
		ignoreCase = false,
	} = options;
	const none = { index: -1, count: 0, coverage: 0 };
	if (parentIndex < 0) {
		return none;
	}

	const parents = new Set();
	for (const row of rows) {
		const value = cellValue(row, parentIndex, ignoreCase);
		if (value !== '') {
			parents.add(value);
		}
	}
	if (parents.size === 0) {
		return none;
	}

	const rankOf = (column) => {
		if (column === idIndex) return 0;
		if (names.includes(header[column])) return 1;
		return 2;
	};

	let best = none;
	for (let column = 0; column < header.length; column++) {
		if (column === parentIndex || column === levelIndex || exclude.has(column)) {
			continue;
		}
		const values = new Set();
		for (const row of rows) {
			const value = cellValue(row, column, ignoreCase);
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

	if (best.index >= 0 && best.coverage < minCoverage && best.index !== idIndex) {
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
 * @param {boolean} [ignoreCase]
 */
function computeLevelFolds(rows, levelIndex, parentIndex, idIndex, ignoreCase = false) {
	const folds = [];
	const seen = new Set();
	const addFold = (startLine, endLine) => addFoldRange(folds, seen, startLine, endLine, true);

	const idOf = (row) => cellValue(row, idIndex, ignoreCase);
	const parentOf = (row) => cellValue(row, parentIndex, ignoreCase);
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
 * 按 parent -> 祖先行建立父子关系（用 level 消歧，取最近的前驱）。
 * computeTreeFolds 与按层级排序共用这份节点关系。
 *
 * @param {{line: number, endLine: number, fields: string[]}[]} rows
 * @param {number} levelIndex
 * @param {{id: (row: any) => string, parent: (row: any) => string}} keyFns
 * @param {{levelStep: number}} options
 */
function buildTreeNodes(rows, levelIndex, keyFns, options) {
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
				const expectParentLevel = node.level - options.levelStep;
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

	return nodes;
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
 * @param {{levelStep: number}} options
 */
function computeTreeFolds(rows, levelIndex, keyFns, options) {
	const folds = [];
	const seen = new Set();
	// 子树折叠之间只可能是包含或不相交，这里只需去重；
	// 补的“缺父行兄弟组”不一定与子树折叠嵌套，仍需排除交叉。
	const addFold = (startLine, endLine) => addFoldRange(folds, seen, startLine, endLine, false);
	const addGroupFold = (startLine, endLine) => addFoldRange(folds, seen, startLine, endLine, true);

	const nodes = buildTreeNodes(rows, levelIndex, keyFns, options);
	const refs = new Set(nodes.map((node) => node.ref).filter((ref) => ref !== ''));

	// 后序收集子树占用的记录下标，连续的下标段折成一组。
	// 用显式栈代替递归，避免层级很深时栈溢出。
	const collectRoot = (root) => {
		const stack = [root];
		const order = [];
		while (stack.length > 0) {
			const node = stack.pop();
			order.push(node);
			for (const child of node.children) {
				stack.push(child);
			}
		}
		for (let i = order.length - 1; i >= 0; i--) {
			const node = order[i];
			let indices = [node.index];
			for (const child of node.children) {
				if (child.subtreeIndices) {
					indices = mergeSorted(indices, child.subtreeIndices);
					child.subtreeIndices = null;
				}
			}
			let start = 0;
			for (let k = 1; k <= indices.length; k++) {
				if (k === indices.length || indices[k] !== indices[k - 1] + 1) {
					addFold(nodes[indices[start]].line, nodes[indices[k - 1]].endLine);
					start = k;
				}
			}
			node.subtreeIndices = indices;
		}
		root.subtreeIndices = null;
	};

	for (const node of nodes) {
		if (!node.parentNode) {
			collectRoot(node);
		}
	}

	// 父行不在文件里的连续兄弟行，也折成一组。
	forEachRun(nodes, (node) => node.parent, (start, end, parent) => {
		if (parent !== '' && !refs.has(parent)) {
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
 * @param {{separator?: string, multiSeparator?: string, separators: string[], ignoreCase?: boolean}} options
 */
function computePathFolds(rows, pathIndex, options) {
	const ignoreCase = options.ignoreCase === true;
	const values = rows.map((row) => cellValue(row, pathIndex, ignoreCase));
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
 * 解析 prefix 规则的 lengths 参数：支持数组、逗号分隔字符串或单个数字。
 * 返回升序去重后的正整数数组；无效项忽略。
 * @param {any} value
 * @returns {number[]}
 */
function parseLengths(value) {
	let items;
	if (Array.isArray(value)) {
		items = value;
	} else if (typeof value === 'string') {
		items = value.split(',');
	} else if (typeof value === 'number') {
		items = [value];
	} else {
		return [];
	}
	const lengths = [];
	for (const item of items) {
		const length = Number.parseInt(String(item).trim(), 10);
		if (Number.isFinite(length) && length > 0 && !lengths.includes(length)) {
			lengths.push(length);
		}
	}
	lengths.sort((a, b) => a - b);
	return lengths;
}

/**
 * 编号前缀折叠（如行政区划代码）：按 lengths 截取列值前缀，
 * 只保留在列里实际作为某个取值出现过（更精确地说，等于某个非空单元格）
 * 的前缀作为锚点，每个锚点折叠名下连续的行段。
 * lengths 为空时自动取该列所有非空取值的长度集合。
 *
 * @param {{line: number, endLine: number, fields: string[]}[]} rows
 * @param {number} columnIndex
 * @param {{lengths: number[], ignoreCase?: boolean}} options
 */
function computePrefixFolds(rows, columnIndex, options) {
	const ignoreCase = options.ignoreCase === true;
	const values = rows.map((row) => cellValue(row, columnIndex, ignoreCase));
	let lengths = options.lengths && options.lengths.length > 0 ? options.lengths : [];
	if (lengths.length === 0) {
		const inferred = new Set();
		for (const value of values) {
			if (value !== '') {
				inferred.add(value.length);
			}
		}
		lengths = Array.from(inferred).sort((a, b) => a - b);
	}
	const anchors = new Set(values.filter((value) => value !== ''));
	const groups = new Map();
	for (let i = 0; i < rows.length; i++) {
		const value = values[i];
		if (value === '') {
			continue;
		}
		const seenPrefixes = new Set();
		for (const length of lengths) {
			if (value.length < length) {
				continue;
			}
			const prefix = value.slice(0, length);
			if (!anchors.has(prefix) || seenPrefixes.has(prefix)) {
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
 * @param {boolean} [ignoreCase]
 */
function computeGroupFolds(rows, columnIndices, ignoreCase = false) {
	const folds = [];
	const keyOf = (row) => JSON.stringify(columnIndices.map((index) => cellValue(row, index, ignoreCase)));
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
	if (rule.lengths !== undefined) {
		return 'prefix';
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

function resolvePathPlan(header, rule) {
	const pathIndex = resolveColumn(header, ruleNameOf(rule));
	if (pathIndex < 0) {
		return null;
	}
	return {
		pathIndex,
		separator: rule.sep,
		multiSeparator: rule.multiSep,
		separators: parseSeparators(rule.separators),
		ignoreCase: rule.ignoreCase === true,
	};
}

function applyPathRule(header, rows, rule) {
	const plan = resolvePathPlan(header, rule);
	if (!plan) {
		return null;
	}
	return computePathFolds(rows, plan.pathIndex, plan);
}

function applyPrefixRule(header, rows, rule) {
	const prefixIndex = resolveColumn(header, ruleNameOf(rule));
	if (prefixIndex < 0) {
		return null;
	}
	return computePrefixFolds(rows, prefixIndex, {
		lengths: parseLengths(rule.lengths),
		ignoreCase: rule.ignoreCase === true,
	});
}

function resolveExcludedColumns(header, spec) {
	const indices = new Set();
	for (const name of parseNameList(spec)) {
		const index = findColumn(header, [name]);
		if (index >= 0) {
			indices.add(index);
		}
	}
	return indices;
}

function refNamesOption(value) {
	const list = parseNameList(value, DEFAULT_REF_NAMES);
	return (list.length > 0 ? list : DEFAULT_REF_NAMES).map((name) => name.toLowerCase());
}

/**
 * 解析 parent 规则为可执行方案：
 * - tree：按父键建树；
 * - level：ref auto 识别失败且有 level 列时退回 level 折叠；
 * - group：ref auto 识别失败且无 level 列时退回按 parent 相邻分组。
 */
function resolveParentPlan(header, rows, rule) {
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

	const ignoreCase = rule.ignoreCase === true;
	const treeOptions = { levelStep: numberOption(rule.levelStep, DEFAULT_LEVEL_STEP) };
	const composite = parseCompositeKey(header, idSpec, parentSpec);
	if (composite) {
		return {
			kind: 'tree',
			levelIndex,
			keyFns: makeKeyFns(composite.idCols, composite.parentCols, ignoreCase),
			treeOptions,
		};
	}

	let idName = idSpec;
	if (Array.isArray(idName)) {
		idName = parseNameList(idName).join(',');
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
		const detected = detectParentRef(header, rows, parentIndex, levelIndex, idIndex, {
			names: refNamesOption(rule.refNames),
			minCoverage: numberOption(rule.refMinCoverage, DEFAULT_REF_MIN_COVERAGE),
			exclude: resolveExcludedColumns(header, rule.refExclude),
			ignoreCase,
		}).index;
		if (detected >= 0) {
			return {
				kind: 'tree',
				levelIndex,
				keyFns: makeKeyFns([detected], [parentIndex], ignoreCase),
				treeOptions,
			};
		}
		return levelIndex >= 0
			? { kind: 'level', levelIndex, parentIndex, idIndex, ignoreCase }
			: { kind: 'group', columnIndices: [parentIndex], ignoreCase };
	}
	if (refSpec === '') {
		if (idIndex < 0) {
			return null;
		}
		refIndex = idIndex;
	}
	return {
		kind: 'tree',
		levelIndex,
		keyFns: makeKeyFns([refIndex], [parentIndex], ignoreCase),
		treeOptions,
	};
}

function applyParentRule(header, rows, rule) {
	const plan = resolveParentPlan(header, rows, rule);
	if (!plan) {
		return null;
	}
	if (plan.kind === 'tree') {
		return computeTreeFolds(rows, plan.levelIndex, plan.keyFns, plan.treeOptions);
	}
	if (plan.kind === 'level') {
		return computeLevelFolds(rows, plan.levelIndex, plan.parentIndex, plan.idIndex, plan.ignoreCase);
	}
	return computeGroupFolds(rows, plan.columnIndices, plan.ignoreCase);
}

function applyLevelRule(header, rows, rule) {
	const levelIndex = resolveColumn(header, ruleNameOf(rule), ['level']);
	if (levelIndex < 0) {
		return null;
	}
	const ignoreCase = rule.ignoreCase === true;
	const parentConfigured = isConfigured(rule.parent);
	const idConfigured = isConfigured(rule.id);
	if (!parentConfigured && !idConfigured) {
		return computeLevelFolds(rows, levelIndex, -1, -1, ignoreCase);
	}
	const parentIndex = parentConfigured ? resolveColumn(header, rule.parent, ['parent']) : -1;
	const idIndex = idConfigured ? resolveColumn(header, rule.id, ['id']) : findColumn(header, ['id']);
	if ((parentConfigured && parentIndex < 0) || (idConfigured && idIndex < 0)) {
		return null;
	}
	return computeLevelFolds(rows, levelIndex, parentIndex, idIndex, ignoreCase);
}

function resolveGroupColumns(header, rule) {
	const rawColumns = rule.by !== undefined ? rule.by : rule.columns !== undefined ? rule.columns : ruleNameOf(rule);
	// 字符串按候选列名解析（取第一个存在的列）；数组表示多列共同作为分组键。
	if (Array.isArray(rawColumns)) {
		if (rawColumns.length === 0) {
			return null;
		}
		const columnIndices = rawColumns.map((name) => resolveColumn(header, name));
		return columnIndices.some((index) => index < 0) ? null : columnIndices;
	}
	const index = resolveColumn(header, rawColumns);
	return index < 0 ? null : [index];
}

function applyGroupRule(header, rows, rule) {
	const columnIndices = resolveGroupColumns(header, rule);
	if (!columnIndices) {
		return null;
	}
	return computeGroupFolds(rows, columnIndices, rule.ignoreCase === true);
}

/** auto 规则里的列名覆盖值；未提供用默认值，空字符串表示停用该角色。 */
function autoCandidateSpec(value, fallback) {
	const configured = value !== undefined ? value : fallback;
	if (!isConfigured(configured)) {
		return '';
	}
	if (Array.isArray(configured)) {
		return parseNameList(configured).join(',');
	}
	return String(configured);
}

function copyRuleOptions(source, target, keys) {
	for (const key of keys) {
		if (source[key] !== undefined) {
			target[key] = source[key];
		}
	}
}

/**
 * 把带列名覆盖的 auto 规则展开成默认规则链。
 * 可覆盖 level / parent / id / path / ref；level、parent、path、id 设为空字符串表示停用对应角色。
 * 也可带 refNames / refMinCoverage / refExclude / levelStep / separators / multiSep / ignoreCase 等规则参数。
 * 例如 level 停用后不再尝试父子建树和 level 折叠，只保留按 parent 分组和路径折叠。
 */
function expandAutoRule(rule) {
	const source = rule && typeof rule === 'object' ? rule : {};
	const level = autoCandidateSpec(source.level, 'level');
	const parent = autoCandidateSpec(source.parent, 'parent');
	const id = autoCandidateSpec(source.id, 'id');
	const path = autoCandidateSpec(source.path, 'path');
	const ref =
		source.ref !== undefined && source.ref !== null && String(source.ref).trim() !== ''
			? source.ref
			: 'auto';

	const rules = [];
	if (level !== '' && parent !== '') {
		const parentRule = { type: 'parent', id, parent, level, ref };
		copyRuleOptions(source, parentRule, [
			'refNames',
			'refMinCoverage',
			'refExclude',
			'levelStep',
			'ignoreCase',
		]);
		rules.push(parentRule);
	}
	if (level !== '') {
		if (id !== '') {
			const idLevelRule = { type: 'level', name: level, id };
			copyRuleOptions(source, idLevelRule, ['ignoreCase']);
			rules.push(idLevelRule);
		}
		const levelRule = { type: 'level', name: level };
		copyRuleOptions(source, levelRule, ['ignoreCase']);
		rules.push(levelRule);
	}
	if (parent !== '') {
		const groupRule = { type: 'group', by: parent };
		copyRuleOptions(source, groupRule, ['ignoreCase']);
		rules.push(groupRule);
	}
	if (path !== '') {
		const pathRule = { type: 'path', name: path, sep: 'auto' };
		copyRuleOptions(source, pathRule, ['separators', 'multiSep', 'ignoreCase']);
		rules.push(pathRule);
	}
	return rules;
}

/**
 * 尝试用一条规则计算折叠区间；规则无效或所需列不存在时返回 null。
 * @param {string[]} header
 * @param {{line: number, endLine: number, fields: string[]}[]} rows
 * @param {any} rule
 */
function applyRule(header, rows, rule) {
	if (!rule || typeof rule !== 'object') {
		return null;
	}
	switch (ruleTypeOf(rule)) {
		case 'path':
			return applyPathRule(header, rows, rule);
		case 'prefix':
		case 'code':
			return applyPrefixRule(header, rows, rule);
		case 'parent':
			return applyParentRule(header, rows, rule);
		case 'level':
			return applyLevelRule(header, rows, rule);
		case 'group':
			return applyGroupRule(header, rows, rule);
		case 'auto': {
			const rules = expandAutoRule(rule);
			const folds = evaluateRules(header, rows, rules);
			return folds === null ? [] : folds;
		}
		default:
			return null;
	}
}

/**
 * 按顺序尝试规则列表，返回第一条适用规则的结果；全部不适用时返回 null。
 */
function evaluateRules(header, rows, rules) {
	for (const rule of rules) {
		const candidate = applyRule(header, rows, rule);
		if (candidate !== null) {
			return candidate;
		}
	}
	return null;
}

// ---------------------------------------------------------------------------
// 文档解析与生效规则
// ---------------------------------------------------------------------------

/**
 * 解析文档为表头列与数据行，保留原始物理行位置。
 * @param {string[]} lines
 * @param {{parser?: {delimiter?: string, quote?: string}, language?: string}} [options]
 */
function parseDocument(lines, options = {}) {
	const parser = options && options.parser;
	const language = options && options.language;
	const records = parseCsvRecords(lines, parser, language);
	if (records.length === 0) {
		return { columns: [], header: [], rows: [], records: [] };
	}
	const columns = records[0].fields.map((field) => field.trim());
	const header = columns.map((field) => field.toLowerCase());
	const rows = [];
	for (let i = 1; i < records.length; i++) {
		const record = records[i];
		rows.push({ line: record.startLine, endLine: record.endLine, fields: record.fields });
	}
	return { columns, header, rows, records };
}

/**
 * 找到第一条实际生效的规则，并返回它是哪一条；auto 会展开后继续查找。
 * 与 computeFolds 的规则顺序和回退逻辑保持一致。
 */
function findEffectiveRule(header, rows, rules, fromAuto, outerIndex) {
	for (let i = 0; i < rules.length; i++) {
		const rule = rules[i];
		if (!rule || typeof rule !== 'object') {
			continue;
		}
		const type = ruleTypeOf(rule);
		if (type === 'auto') {
			const expanded = expandAutoRule(rule);
			const index = outerIndex !== undefined ? outerIndex : i;
			const nested = findEffectiveRule(header, rows, expanded, true, index);
			if (nested) {
				return nested;
			}
			return {
				rule: null,
				ruleType: null,
				folds: [],
				sourceRule: rule,
				fromAuto: true,
				blocked: true,
				ruleIndex: index,
			};
		}
		const folds = applyRule(header, rows, rule);
		if (folds !== null) {
			return {
				rule,
				ruleType: type,
				folds,
				sourceRule: rule,
				fromAuto: fromAuto === true,
				blocked: false,
				ruleIndex: outerIndex !== undefined ? outerIndex : i,
			};
		}
	}
	return null;
}

function resolveActiveRule(header, rows, rules) {
	const configured = Array.isArray(rules) ? rules : [];
	if (configured.length > 0) {
		const found = findEffectiveRule(header, rows, configured, false, undefined);
		if (found) {
			return Object.assign({}, found, { source: 'configured' });
		}
	}
	const fallback = findEffectiveRule(header, rows, DEFAULT_RULES, false, undefined);
	if (fallback) {
		return Object.assign({}, fallback, { source: 'default' });
	}
	return {
		rule: null,
		ruleType: null,
		folds: [],
		sourceRule: null,
		fromAuto: false,
		blocked: false,
		ruleIndex: -1,
		source: 'none',
	};
}

/**
 * 解析并分析文档：返回表头列、数据行、生效规则与折叠区间。
 * @param {string[]} lines
 * @param {any[]} [rules]
 * @param {{parser?: {delimiter?: string, quote?: string}, language?: string}} [options]
 */
function analyzeDocument(lines, rules, options = {}) {
	const doc = parseDocument(lines, options);
	const active =
		doc.rows.length === 0
			? {
					rule: null,
					ruleType: null,
					folds: [],
					sourceRule: null,
					fromAuto: false,
					blocked: false,
					ruleIndex: -1,
					source: 'none',
				}
			: resolveActiveRule(doc.header, doc.rows, rules);
	const folds = active.folds
		.slice()
		.sort((a, b) => a.startLine - b.startLine || b.endLine - a.endLine);
	return {
		columns: doc.columns,
		header: doc.header,
		rows: doc.rows,
		records: doc.records,
		folds,
		active: Object.assign({}, active, { folds }),
	};
}

// ---------------------------------------------------------------------------
// 按层级排序
// ---------------------------------------------------------------------------

function compareStrings(left, right) {
	return left < right ? -1 : left > right ? 1 : 0;
}

/** 按树的先序遍历得到行下标：父行在子树前，子树连续，同级保持原始相对顺序。 */
function sortTreeIndices(rows, levelIndex, keyFns, treeOptions) {
	const nodes = buildTreeNodes(rows, levelIndex, keyFns, treeOptions);
	const order = [];
	const visited = new Set();
	const visit = (root) => {
		const stack = [root];
		while (stack.length > 0) {
			const node = stack.pop();
			if (visited.has(node)) {
				continue;
			}
			visited.add(node);
			order.push(node.index);
			for (let i = node.children.length - 1; i >= 0; i--) {
				const child = node.children[i];
				if (!visited.has(child)) {
					stack.push(child);
				}
			}
		}
	};
	for (const node of nodes) {
		if (!node.parentNode) {
			visit(node);
		}
	}
	// 父指针成环或孤立的节点也要保留，按原顺序追加。
	for (const node of nodes) {
		if (!visited.has(node)) {
			visit(node);
		}
	}
	return order;
}

function pathSegmentsForSort(value, separator, multiSeparator) {
	let first = value;
	if (multiSeparator) {
		const alternatives = value
			.split(multiSeparator)
			.map((item) => item.trim())
			.filter((item) => item !== '');
		if (alternatives.length === 0) {
			return null;
		}
		first = alternatives[0];
	}
	const segments =
		separator === ''
			? [first]
			: first
					.split(separator)
					.map((segment) => segment.trim())
					.filter((segment) => segment !== '');
	return segments.length > 0 ? segments : null;
}

function compareSegments(left, right) {
	const count = Math.min(left.length, right.length);
	for (let i = 0; i < count; i++) {
		const compared = compareStrings(left[i], right[i]);
		if (compared !== 0) {
			return compared;
		}
	}
	return left.length - right.length;
}

function sortPathIndices(rows, plan) {
	const values = rows.map((row) => cellValue(row, plan.pathIndex, plan.ignoreCase));
	const separator =
		plan.separator === undefined || plan.separator === null || plan.separator === 'auto'
			? detectPathSeparator(values, plan.separators)
			: String(plan.separator);
	const multiSeparator = plan.multiSeparator ? String(plan.multiSeparator) : '';
	const keyed = rows.map((row, index) => ({
		index,
		segments:
			values[index] === '' ? null : pathSegmentsForSort(values[index], separator, multiSeparator),
	}));
	keyed.sort((a, b) => {
		if (!a.segments && !b.segments) {
			return a.index - b.index;
		}
		if (!a.segments) {
			return 1;
		}
		if (!b.segments) {
			return -1;
		}
		return compareSegments(a.segments, b.segments) || a.index - b.index;
	});
	return keyed.map((item) => item.index);
}

function sortPrefixIndices(rows, columnIndex, ignoreCase) {
	const keyed = rows.map((row, index) => ({
		index,
		value: cellValue(row, columnIndex, ignoreCase),
	}));
	keyed.sort((a, b) => {
		if (a.value === '' && b.value === '') {
			return a.index - b.index;
		}
		if (a.value === '') {
			return 1;
		}
		if (b.value === '') {
			return -1;
		}
		return compareStrings(a.value, b.value) || a.index - b.index;
	});
	return keyed.map((item) => item.index);
}

function sortGroupIndices(rows, columnIndices, ignoreCase) {
	const keyed = rows.map((row, index) => ({
		index,
		key: columnIndices.map((column) => cellValue(row, column, ignoreCase)),
	}));
	keyed.sort((a, b) => {
		for (let i = 0; i < a.key.length; i++) {
			const compared = compareStrings(a.key[i], b.key[i]);
			if (compared !== 0) {
				return compared;
			}
		}
		return a.index - b.index;
	});
	return keyed.map((item) => item.index);
}

function sortOrderForRule(header, rows, rule, ruleType) {
	const type = ruleType ? String(ruleType).toLowerCase() : ruleTypeOf(rule);
	if (type === 'parent') {
		const plan = resolveParentPlan(header, rows, rule);
		if (!plan) {
			return null;
		}
		if (plan.kind === 'tree') {
			return sortTreeIndices(rows, plan.levelIndex, plan.keyFns, plan.treeOptions);
		}
		if (plan.kind === 'group') {
			return sortGroupIndices(rows, plan.columnIndices, plan.ignoreCase);
		}
		// level 回退的层级由当前行序决定，保持顺序。
		return rows.map((_, index) => index);
	}
	if (type === 'path') {
		const plan = resolvePathPlan(header, rule);
		return plan ? sortPathIndices(rows, plan) : null;
	}
	if (type === 'prefix' || type === 'code') {
		const columnIndex = resolveColumn(header, ruleNameOf(rule));
		return columnIndex < 0 ? null : sortPrefixIndices(rows, columnIndex, rule.ignoreCase === true);
	}
	if (type === 'group') {
		const columns = resolveGroupColumns(header, rule);
		return columns ? sortGroupIndices(rows, columns, rule.ignoreCase === true) : null;
	}
	if (type === 'level') {
		return rows.map((_, index) => index);
	}
	return null;
}

/**
 * 按当前生效的层级规则重排行：返回排好序的行文本与排序信息。
 * 每行的原始文本（含引号换行）保持不变，表头始终在最前。
 */
function sortLinesByHierarchy(lines, rules, options = {}) {
	const analyzed = analyzeDocument(lines, rules, options);
	const identity = analyzed.rows.map((_, index) => index);
	const order =
		analyzed.rows.length > 0 && analyzed.active.rule
			? sortOrderForRule(
					analyzed.header,
					analyzed.rows,
					analyzed.active.rule,
					analyzed.active.ruleType,
				)
			: null;
	const finalOrder = order || identity;
	const sortedLines = [];
	if (analyzed.records.length > 0) {
		const headerRecord = analyzed.records[0];
		for (let i = headerRecord.startLine; i <= headerRecord.endLine; i++) {
			sortedLines.push(lines[i]);
		}
		for (const rowIndex of finalOrder) {
			const record = analyzed.records[rowIndex + 1];
			for (let i = record.startLine; i <= record.endLine; i++) {
				sortedLines.push(lines[i]);
			}
		}
	}
	return {
		lines: sortedLines,
		order: finalOrder,
		rowCount: analyzed.rows.length,
		columns: analyzed.columns,
		rule: analyzed.active.rule,
		ruleType: analyzed.active.ruleType,
		source: analyzed.active.source,
		ruleIndex: analyzed.active.ruleIndex,
		fromAuto: analyzed.active.fromAuto,
		blocked: analyzed.active.blocked,
		supported: analyzed.rows.length > 0 && order !== null,
		changed: finalOrder.some((value, index) => value !== index),
	};
}

// ---------------------------------------------------------------------------
// 入口
// ---------------------------------------------------------------------------

/**
 * 计算折叠区间。行号从 0 开始，首条记录视为表头。
 *
 * @param {string[]} lines 文档的每一行
 * @param {any[]} [rules] 层级检测规则（csvFold.rules）；为空时使用内置默认规则
 * @param {{parser?: {delimiter?: string, quote?: string}, language?: string}} [options] CSV 解析选项（csvFold.parser）与语言模式
 * @returns {{startLine: number, endLine: number}[]}
 */
function computeFolds(lines, rules, options = {}) {
	return analyzeDocument(lines, rules, options).folds;
}

// 同时支持 Node（require）和浏览器（docs/index.html 直接 <script> 加载）。
const api = { computeFolds, analyzeDocument, sortLinesByHierarchy, DEFAULT_CONFIG };
if (typeof module !== 'undefined' && module.exports) {
	module.exports = api;
} else if (typeof globalThis !== 'undefined') {
	globalThis.csvFold = api;
}
