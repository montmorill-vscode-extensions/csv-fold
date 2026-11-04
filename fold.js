'use strict';

/**
 * 按行拆 CSV，支持双引号包裹与 "" 转义。
 * @param {string} line
 * @returns {string[]}
 */
function splitCsvLine(line) {
	const fields = [];
	let field = '';
	let inQuotes = false;

	for (let i = 0; i < line.length; i++) {
		const ch = line[i];
		if (inQuotes) {
			if (ch === '"') {
				if (line[i + 1] === '"') {
					field += '"';
					i += 1;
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

	fields.push(field);
	return fields;
}

const DEFAULT_FIELDS = {
	level: ['level'],
	parent: ['parent'],
	id: ['id'],
};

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
 * 计算折叠区间。行号从 0 开始，首行视为表头。
 *
 * - 有 level 列：按 level 的严格嵌套关系折叠，父行保持可见，子行折叠。
 * - 无 level 但有 parent 列：把相邻且 parent 相同的行视为一组折叠。
 *
 * 列按 fieldNames 中的候选名依次匹配表头，第一个命中的生效。
 *
 * @param {string[]} lines 文档的每一行
 * @param {{level?: string|string[], parent?: string|string[], id?: string|string[]}} [fieldNames] 各角色的候选字段名，可用逗号分隔字符串
 * @returns {{startLine: number, endLine: number}[]}
 */
function computeFolds(lines, fieldNames) {
	const rows = [];
	let header = null;

	for (let i = 0; i < lines.length; i++) {
		const text = lines[i];
		if (text.trim() === '') {
			continue;
		}
		const fields = splitCsvLine(text);
		if (header === null) {
			header = fields.map((field) => field.trim().toLowerCase());
			continue;
		}
		rows.push({ line: i, fields });
	}

	if (rows.length === 0) {
		return [];
	}

	const names = {
		level: parseFieldList(fieldNames && fieldNames.level, DEFAULT_FIELDS.level),
		parent: parseFieldList(fieldNames && fieldNames.parent, DEFAULT_FIELDS.parent),
		id: parseFieldList(fieldNames && fieldNames.id, DEFAULT_FIELDS.id),
	};

	const folds = [];
	const levelIndex = findColumn(header, names.level);
	const parentIndex = findColumn(header, names.parent);
	const idIndex = findColumn(header, names.id);

	const idOf = (row) => (idIndex >= 0 ? (row.fields[idIndex] || '').trim() : '');

	// 校验 row 是否真的属于 ancestor：有 parent 时必须精确指向祖先的标识，
	// 且标识应以祖先标识开头；缺 parent 时退化为只比较标识前缀。
	const attachesTo = (row, ancestor) => {
		if (!ancestor.id) {
			return true;
		}
		const id = idOf(row);
		const parent = parentIndex >= 0 ? (row.fields[parentIndex] || '').trim() : '';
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

	if (levelIndex >= 0) {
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
				closeAt(stack.pop(), rows[i - 1].line);
			}

			while (stack.length > 0 && !attachesTo(row, stack[stack.length - 1])) {
				closeAt(stack.pop(), rows[i - 1].line);
			}

			stack.push({ level, line: row.line, id: idOf(row) });
		}

		const lastLine = rows[rows.length - 1].line;
		while (stack.length > 0) {
			closeAt(stack.pop(), lastLine);
		}

		// 同一 parent 的连续行，即使文件里没有这一父行（父级在上层文件或根本未收录），
		// 也作为一个单元折叠，否则这些兄弟行没有任何可折叠的区间。
		if (parentIndex >= 0 && idIndex >= 0) {
			const codes = new Set(rows.map(idOf).filter((id) => id !== ''));
			const parentOf = (row) => (row.fields[parentIndex] || '').trim();
			let start = 0;
			for (let i = 1; i <= rows.length; i++) {
				if (i === rows.length || parentOf(rows[i]) !== parentOf(rows[start])) {
					const parent = parentOf(rows[start]);
					if (parent !== '' && !codes.has(parent)) {
						addFold(rows[start].line, rows[i - 1].line);
					}
					start = i;
				}
			}
		}
	} else if (parentIndex >= 0) {
		let start = 0;
		const sameParent = (a, b) =>
			a.fields[parentIndex].trim() === b.fields[parentIndex].trim();

		for (let i = 1; i <= rows.length; i++) {
			if (i === rows.length || !sameParent(rows[start], rows[i])) {
				if (i - 1 > start) {
					folds.push({ startLine: rows[start].line, endLine: rows[i - 1].line });
				}
				start = i;
			}
		}
	}

	return folds;
}

module.exports = { computeFolds, splitCsvLine, findColumn, parseFieldList, DEFAULT_FIELDS };
