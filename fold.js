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

	if (levelIndex >= 0) {
		// 数据按 code 排序后，每个父行的子树是连续的，用栈即可得到嵌套区间。
		const stack = [];

		for (let i = 0; i < rows.length; i++) {
			const row = rows[i];
			const level = Number.parseInt(row.fields[levelIndex], 10);
			if (!Number.isFinite(level)) {
				continue;
			}

			while (stack.length > 0 && stack[stack.length - 1].level >= level) {
				const open = stack.pop();
				const endLine = rows[i - 1].line;
				if (endLine > open.line) {
					folds.push({ startLine: open.line, endLine });
				}
			}

			stack.push({ level, line: row.line });
		}

		const lastLine = rows[rows.length - 1].line;
		while (stack.length > 0) {
			const open = stack.pop();
			if (lastLine > open.line) {
				folds.push({ startLine: open.line, endLine: lastLine });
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

module.exports = { computeFolds, splitCsvLine };
