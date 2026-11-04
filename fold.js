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

/**
 * 计算折叠区间。行号从 0 开始，首行视为表头。
 *
 * - 有 level 列：按 level 的严格嵌套关系折叠，父行保持可见，子行折叠。
 * - 无 level 但有 parent 列：把相邻且 parent 相同的行视为一组折叠。
 *
 * @param {string[]} lines 文档的每一行
 * @returns {{startLine: number, endLine: number}[]}
 */
function computeFolds(lines) {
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

	const folds = [];
	const levelIndex = header.indexOf('level');
	const parentIndex = header.indexOf('parent');
	const codeIndex = header.indexOf('code');

	const codeOf = (row) =>
		codeIndex >= 0 ? (row.fields[codeIndex] || '').trim() : '';

	// 校验 row 是否真的属于 ancestor：有 parent 时必须精确指向祖先的 code，
	// 且 code 应以祖先 code 开头；缺 parent 时退化为 code 前缀判断。
	const attachesTo = (row, ancestor) => {
		if (!ancestor.code) {
			return true;
		}
		const code = codeOf(row);
		const parent = parentIndex >= 0 ? (row.fields[parentIndex] || '').trim() : '';
		if (parent) {
			return parent === ancestor.code && (!code || code.startsWith(ancestor.code));
		}
		return !code || code.startsWith(ancestor.code);
	};

	const closeAt = (open, endLine) => {
		if (endLine > open.line) {
			folds.push({ startLine: open.line, endLine });
		}
	};

	if (levelIndex >= 0) {
		// 数据按 code 排序后，每个父行的子树是连续的，用栈即可得到嵌套区间。
		// 但排序相邻不代表同一分支，所以还要用 parent/code 校验归属，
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

			stack.push({ level, line: row.line, code: codeOf(row) });
		}

		const lastLine = rows[rows.length - 1].line;
		while (stack.length > 0) {
			closeAt(stack.pop(), lastLine);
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

module.exports = { computeFolds, splitCsvLine };
