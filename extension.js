'use strict';

const vscode = require('vscode');
const { computeFolds, analyzeDocument, sortLinesByHierarchy, DEFAULT_CONFIG } = require('./fold.js');

// 与 package.json 的 activationEvents / configurationDefaults 保持一致。
// tsv、ssv、csv (pipe) 等语言模式通常由 Rainbow CSV 等扩展注册。
const SUPPORTED_LANGUAGES = [
	'csv',
	'tsv',
	'ssv',
	'psv',
	'csv (pipe)',
	'csv (semicolon)',
	'csv (whitespace)',
	'dynamic csv',
];

const RULE_TYPE_ITEMS = [
	{ label: 'parent', description: '父子指针', detail: '按 id / parent / level 建树折叠', value: 'parent' },
	{ label: 'level', description: '层级数字', detail: '按 level 列嵌套折叠', value: 'level' },
	{ label: 'path', description: '路径', detail: '按路径列的前缀分级折叠', value: 'path' },
	{ label: 'prefix', description: '编号前缀', detail: '按编号前缀折叠（行政区划代码等）', value: 'prefix' },
	{ label: 'group', description: '分组', detail: '相邻行在指定列取值相同则分组折叠', value: 'group' },
	{ label: 'auto', description: '自动策略 / 覆盖列名', detail: '用指定列名展开内置默认规则链', value: 'auto' },
];

const cache = new Map();
let outputChannel = null;

function getConfig(document) {
	const config = vscode.workspace.getConfiguration(DEFAULT_CONFIG.section, document.uri);
	const rules = config.get('rules', []);
	const parser = config.get('parser', {});
	return {
		rules: Array.isArray(rules) ? rules : [],
		parser: parser && typeof parser === 'object' ? parser : {},
	};
}

function getDocumentLines(document) {
	const lines = [];
	for (let i = 0; i < document.lineCount; i++) {
		lines.push(document.lineAt(i).text);
	}
	return lines;
}

function isSupportedLanguage(languageId) {
	const id = typeof languageId === 'string' ? languageId.toLowerCase() : '';
	for (const language of SUPPORTED_LANGUAGES) {
		if (language.toLowerCase() === id) {
			return true;
		}
	}
	return false;
}

const provider = {
	provideFoldingRanges(document) {
		const { rules, parser } = getConfig(document);
		const language = document.languageId;
		const signature = JSON.stringify({ rules, parser, language });
		const key = document.uri.toString();
		const cached = cache.get(key);
		if (cached && cached.version === document.version && cached.signature === signature) {
			return cached.folds;
		}

		const lines = getDocumentLines(document);
		const folds = computeFolds(lines, rules, { parser, language }).map(
			({ startLine, endLine }) =>
				new vscode.FoldingRange(startLine, endLine, vscode.FoldingRangeKind.Region),
		);

		cache.set(key, { version: document.version, signature, folds });
		return folds;
	},
};

// ---------------------------------------------------------------------------
// 命令辅助
// ---------------------------------------------------------------------------

function activeSupportedDocument() {
	const editor = vscode.window.activeTextEditor;
	if (editor && isSupportedLanguage(editor.document.languageId)) {
		return editor.document;
	}
	return null;
}

function getActiveCsvDocument() {
	const document = activeSupportedDocument();
	if (!document) {
		const editor = vscode.window.activeTextEditor;
		const mode = editor ? editor.document.languageId : '无';
		vscode.window.showWarningMessage('CSV Fold：请先激活一个 CSV 文件再执行此命令（当前语言模式：' + mode + '）。');
		return null;
	}
	return document;
}

function getOutputChannel() {
	if (!outputChannel) {
		outputChannel = vscode.window.createOutputChannel('CSV Fold');
	}
	return outputChannel;
}

function configTarget() {
	if (vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders.length > 0) {
		return vscode.ConfigurationTarget.Workspace;
	}
	return vscode.ConfigurationTarget.Global;
}

function targetLabel(target) {
	return target === vscode.ConfigurationTarget.Workspace ? '工作区设置' : '用户设置';
}

function updateRules(document, rules) {
	const config = vscode.workspace.getConfiguration(
		DEFAULT_CONFIG.section,
		document ? document.uri : undefined,
	);
	const target = configTarget();
	return Promise.resolve(config.update('rules', rules, target)).then(function () {
		cache.clear();
		return target;
	});
}

function activeRuleLabel(active) {
	if (active.source === 'configured') {
		const index = active.ruleIndex >= 0 ? active.ruleIndex + 1 : 1;
		if (active.blocked) {
			return '自定义第 ' + index + ' 条 auto 规则展开后无适用项';
		}
		if (active.fromAuto) {
			return '自定义第 ' + index + ' 条 auto 规则 → ' + active.ruleType;
		}
		return '自定义第 ' + index + ' 条 ' + active.ruleType + ' 规则';
	}
	if (active.source === 'default') {
		const index = active.ruleIndex >= 0 ? active.ruleIndex + 1 : 1;
		return '内置默认规则第 ' + index + ' 条（' + active.ruleType + '）';
	}
	return '没有适用的规则';
}

// ---------------------------------------------------------------------------
// 命令：按层级排序行
// ---------------------------------------------------------------------------

async function sortByHierarchyCommand() {
	const document = getActiveCsvDocument();
	if (!document) {
		return;
	}
	const { rules, parser } = getConfig(document);
	const text = document.getText();
	const eol = text.indexOf('\r\n') >= 0 ? '\r\n' : '\n';
	const lines = getDocumentLines(document);
	const result = sortLinesByHierarchy(lines, rules, { parser, language: document.languageId });

	if (!result.supported) {
		let reason = '没有找到适用的层级规则。';
		if (result.rowCount === 0) {
			reason = '文件里没有数据行。';
		} else if (result.blocked) {
			reason = 'auto 规则展开后没有适用的子规则。';
		}
		vscode.window.showWarningMessage('CSV Fold：无法按层级排序，' + reason);
		return;
	}
	if (!result.changed) {
		const detail =
			result.ruleType === 'level'
				? 'level 规则的层级由当前行顺序决定，无需重排。'
				: '当前行顺序已经是层级顺序（' + result.ruleType + ' 规则），无需调整。';
		vscode.window.showInformationMessage('CSV Fold：' + detail);
		return;
	}

	const newText = result.lines.join(eol) + (/\r?\n$/.test(text) ? eol : '');
	const edit = new vscode.WorkspaceEdit();
	const fullRange = new vscode.Range(document.positionAt(0), document.positionAt(text.length));
	edit.replace(document.uri, fullRange, newText);
	const applied = await vscode.workspace.applyEdit(edit);
	if (!applied) {
		vscode.window.showErrorMessage('CSV Fold：排序修改未能写入编辑器。');
		return;
	}
	vscode.window.showInformationMessage(
		'CSV Fold：已按层级排序 ' + result.rowCount + ' 行（' + result.ruleType + ' 规则），可撤销（Ctrl+Z）。',
	);
}

// ---------------------------------------------------------------------------
// 命令：显示当前生效规则
// ---------------------------------------------------------------------------

function showActiveRuleCommand() {
	const document = getActiveCsvDocument();
	if (!document) {
		return;
	}
	const { rules, parser } = getConfig(document);
	const analyzed = analyzeDocument(getDocumentLines(document), rules, {
		parser,
		language: document.languageId,
	});
	const active = analyzed.active;
	const channel = getOutputChannel();

	channel.appendLine(
		'[' + new Date().toLocaleString() + '] ' + (document.fileName || document.uri.toString()),
	);
	channel.appendLine('  语言模式：' + document.languageId);
	channel.appendLine(
		'  表头列（' + analyzed.columns.length + '）：' + (analyzed.columns.join(', ') || '（无）'),
	);
	channel.appendLine('  数据行：' + analyzed.rows.length);
	channel.appendLine('  自定义规则：' + rules.length + ' 条');
	channel.appendLine('  规则来源：' + activeRuleLabel(active));
	if (active.sourceRule && active.fromAuto) {
		channel.appendLine('  auto 规则：' + JSON.stringify(active.sourceRule));
	}
	channel.appendLine('  生效规则：' + (active.rule ? JSON.stringify(active.rule) : '（无）'));
	channel.appendLine('  折叠区间：' + analyzed.folds.length);
	if (analyzed.folds.length > 0) {
		const preview = analyzed.folds
			.slice(0, 12)
			.map(function (fold) {
				return fold.startLine + 1 + '-' + (fold.endLine + 1);
			})
			.join(', ');
		channel.appendLine('  区间预览（1-based）：' + preview + (analyzed.folds.length > 12 ? ' …' : ''));
	}
	channel.appendLine('');
	channel.show(true);

	vscode.window.showInformationMessage(
		'CSV Fold：' + activeRuleLabel(active) + '，' + analyzed.folds.length + ' 个折叠区间。',
	);
}

// ---------------------------------------------------------------------------
// 命令：快速编辑规则
// ---------------------------------------------------------------------------

async function openRulesJsonCommand() {
	try {
		if (vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders.length > 0) {
			await vscode.commands.executeCommand('workbench.action.openWorkspaceSettingsFile');
		} else {
			await vscode.commands.executeCommand('workbench.action.openSettingsJson');
		}
	} catch (error) {
		try {
			await vscode.commands.executeCommand('workbench.action.openSettings', 'csvFold.rules');
		} catch (fallbackError) {
			vscode.window.showErrorMessage('CSV Fold：无法打开设置：' + fallbackError.message);
		}
	}
}

async function clearRulesCommand() {
	const document = activeSupportedDocument();
	const config = vscode.workspace.getConfiguration(
		DEFAULT_CONFIG.section,
		document ? document.uri : undefined,
	);
	const current = config.get('rules', []);
	if (!Array.isArray(current) || current.length === 0) {
		vscode.window.showInformationMessage('CSV Fold：当前没有自定义规则，已经在使用内置默认规则。');
		return;
	}
	const answer = await vscode.window.showWarningMessage(
		'确定清空 csvFold.rules 中的 ' + current.length + ' 条自定义规则并恢复内置默认规则吗？',
		{ modal: true },
		'清空',
	);
	if (answer !== '清空') {
		return;
	}
	const target = await updateRules(document, []);
	vscode.window.showInformationMessage('CSV Fold：已清空自定义规则（写入' + targetLabel(target) + '）。');
}

function orderedColumnItems(columns, preferred) {
	const preferredLower = (preferred || []).map(function (name) {
		return name.toLowerCase();
	});
	const scored = columns.map(function (column, index) {
		return {
			column: column,
			index: index,
			preferredIndex: preferredLower.indexOf(column.toLowerCase()),
		};
	});
	scored.sort(function (a, b) {
		const aScore = a.preferredIndex < 0 ? 999 : a.preferredIndex;
		const bScore = b.preferredIndex < 0 ? 999 : b.preferredIndex;
		return aScore - bScore || a.index - b.index;
	});
	return scored.map(function (item) {
		return {
			label: item.column,
			description: item.preferredIndex >= 0 ? '推荐' : '',
			column: item.column,
		};
	});
}

async function pickColumn(columns, placeHolder, options) {
	const opts = options || {};
	const items = orderedColumnItems(columns, opts.preferred);
	if (opts.optional) {
		items.push({
			label: opts.optionalLabel || '（不指定）',
			description: opts.optionalDescription || '',
			column: null,
		});
	}
	const picked = await vscode.window.showQuickPick(items, {
		placeHolder: placeHolder,
		ignoreFocusOut: true,
	});
	if (!picked) {
		return undefined;
	}
	return picked.column;
}

function validateLengthsInput(value) {
	const text = String(value || '').trim();
	if (text === '') {
		return null;
	}
	const parts = text.split(/[,，\s]+/).filter(function (part) {
		return part !== '';
	});
	for (const part of parts) {
		const number = Number(part);
		if (!Number.isInteger(number) || number <= 0) {
			return '请输入正整数，用逗号分隔（例如 2,4,6）';
		}
	}
	return null;
}

function parseLengthsInput(value) {
	return String(value || '')
		.split(/[,，\s]+/)
		.filter(function (part) {
			return part !== '';
		})
		.map(function (part) {
			return Number(part);
		});
}

async function pickAutoRole(role, defaultName, columns, preferred) {
	const items = [
		{
			label: '（默认 ' + defaultName + '）',
			description: '不覆盖这一项',
			kind: 'default',
			value: undefined,
		},
		{
			label: '（停用）',
			description: '设为空字符串',
			kind: 'disable',
			value: '',
		},
	].concat(
		orderedColumnItems(columns, preferred).map(function (item) {
			return { label: item.label, description: item.description, kind: 'column', value: item.column };
		}),
	);
	return vscode.window.showQuickPick(items, {
		placeHolder: 'auto.' + role + '：选择列名',
		ignoreFocusOut: true,
	});
}

async function buildRuleInteractive(columns) {
	const typeItem = await vscode.window.showQuickPick(RULE_TYPE_ITEMS, {
		placeHolder: '选择规则类型',
		ignoreFocusOut: true,
	});
	if (!typeItem) {
		return undefined;
	}

	if (typeItem.value === 'parent') {
		const parentCol = await pickColumn(columns, '选择父指针列（如 parent / pid / 上级）', {
			preferred: ['parent', 'pid', '上级', '父级'],
		});
		if (parentCol === undefined) {
			return undefined;
		}
		const idCol = await pickColumn(columns, '选择节点标识列（如 id / code / 标识）', {
			preferred: ['id', 'code', '标识', '编号'],
		});
		if (idCol === undefined) {
			return undefined;
		}
		const levelCol = await pickColumn(columns, '选择层级列（可选，用于重复标识消歧）', {
			preferred: ['level', '层级'],
			optional: true,
			optionalLabel: '（不使用 level）',
		});
		if (levelCol === undefined) {
			return undefined;
		}
		const refItems = [
			{ label: 'auto', description: '自动识别 parent 指向哪一列（推荐）', ref: 'auto' },
		].concat(
			orderedColumnItems(columns, [idCol]).map(function (item) {
				return { label: item.label, description: '固定指向 ' + item.label, ref: item.column };
			}),
		);
		const refPick = await vscode.window.showQuickPick(refItems, {
			placeHolder: 'parent 指向哪一列？',
			ignoreFocusOut: true,
		});
		if (!refPick) {
			return undefined;
		}
		const rule = { type: 'parent', id: idCol, parent: parentCol };
		if (levelCol) {
			rule.level = levelCol;
		}
		rule.ref = refPick.ref;
		return rule;
	}

	if (typeItem.value === 'level') {
		const levelCol = await pickColumn(columns, '选择 level 列（如 level / 层级）', {
			preferred: ['level', '层级'],
		});
		if (levelCol === undefined) {
			return undefined;
		}
		const mode = await vscode.window.showQuickPick(
			[
				{ label: '只按 level 嵌套', description: '不做归属校验', validate: false },
				{
					label: '用 parent / id 做归属校验',
					description: '避免不同分支的行被错误折叠',
					validate: true,
				},
			],
			{ placeHolder: '需要归属校验吗？', ignoreFocusOut: true },
		);
		if (!mode) {
			return undefined;
		}
		const rule = { type: 'level', name: levelCol };
		if (mode.validate) {
			const parentCol = await pickColumn(columns, '选择 parent 列（可跳过）', {
				preferred: ['parent', 'pid', '上级', '父级'],
				optional: true,
				optionalLabel: '（不指定 parent）',
			});
			if (parentCol === undefined) {
				return undefined;
			}
			const idCol = await pickColumn(columns, '选择 id 列（可跳过）', {
				preferred: ['id', 'code', '标识'],
				optional: true,
				optionalLabel: '（不指定 id）',
			});
			if (idCol === undefined) {
				return undefined;
			}
			if (parentCol) {
				rule.parent = parentCol;
			}
			if (idCol) {
				rule.id = idCol;
			}
		}
		return rule;
	}

	if (typeItem.value === 'path') {
		const nameCol = await pickColumn(columns, '选择路径列（如 path / fullname / 路径）', {
			preferred: ['path', 'fullname', '路径', '目录'],
		});
		if (nameCol === undefined) {
			return undefined;
		}
		const sep = await vscode.window.showInputBox({
			prompt: '路径分隔符 sep（留空或 auto 表示自动识别）',
			value: 'auto',
			placeHolder: 'auto 或 /',
		});
		if (sep === undefined) {
			return undefined;
		}
		const multiSep = await vscode.window.showInputBox({
			prompt: '多条路径之间的分隔符 multiSep（可留空）',
			value: '',
			placeHolder: '例如 ；',
		});
		if (multiSep === undefined) {
			return undefined;
		}
		const rule = { type: 'path', name: nameCol };
		const sepTrimmed = sep.trim();
		if (sepTrimmed !== '' && sepTrimmed.toLowerCase() !== 'auto') {
			rule.sep = sepTrimmed;
		}
		if (multiSep !== '') {
			rule.multiSep = multiSep;
		}
		return rule;
	}

	if (typeItem.value === 'prefix') {
		const nameCol = await pickColumn(columns, '选择编号列（如 code / ppath / 编号）', {
			preferred: ['code', 'ppath', '编号', '编码', '代码'],
		});
		if (nameCol === undefined) {
			return undefined;
		}
		const lengths = await vscode.window.showInputBox({
			prompt: '前缀长度 lengths（逗号分隔；留空自动取该列取值长度）',
			value: '',
			placeHolder: '例如 2,4,6',
			validateInput: validateLengthsInput,
		});
		if (lengths === undefined) {
			return undefined;
		}
		const rule = { type: 'prefix', name: nameCol };
		if (lengths.trim() !== '') {
			rule.lengths = parseLengthsInput(lengths);
		}
		return rule;
	}

	if (typeItem.value === 'group') {
		const picked = await vscode.window.showQuickPick(orderedColumnItems(columns, []), {
			placeHolder: '选择分组依据列（可多选）',
			canPickMany: true,
			ignoreFocusOut: true,
		});
		if (!picked || picked.length === 0) {
			return undefined;
		}
		return {
			type: 'group',
			by: picked.map(function (item) {
				return item.column;
			}),
		};
	}

	if (typeItem.value === 'auto') {
		const rule = { type: 'auto' };
		const roles = [
			{ role: 'level', fallback: 'level', preferred: ['level', '层级'] },
			{ role: 'parent', fallback: 'parent', preferred: ['parent', 'pid', '上级', '父级'] },
			{ role: 'id', fallback: 'id', preferred: ['id', 'code', '标识'] },
			{ role: 'path', fallback: 'path', preferred: ['path', 'fullname', '路径'] },
		];
		for (const spec of roles) {
			const picked = await pickAutoRole(spec.role, spec.fallback, columns, spec.preferred);
			if (!picked) {
				return undefined;
			}
			if (picked.kind === 'column') {
				rule[spec.role] = picked.value;
			} else if (picked.kind === 'disable') {
				rule[spec.role] = '';
			}
		}
		return rule;
	}

	return undefined;
}

async function addRuleInteractive(document, columns) {
	if (!columns || columns.length === 0) {
		vscode.window.showWarningMessage('CSV Fold：当前文件没有解析出表头列，无法通过问答生成规则。');
		return;
	}
	const rule = await buildRuleInteractive(columns);
	if (!rule) {
		return;
	}
	const existing = getConfig(document).rules;
	let nextRules;
	if (existing.length === 0) {
		nextRules = [rule];
	} else {
		const action = await vscode.window.showQuickPick(
			[
				{ label: '追加到现有规则末尾', action: 'append' },
				{ label: '插入到现有规则最前面', action: 'prepend' },
				{ label: '替换全部现有规则', action: 'replace' },
			],
			{
				placeHolder: '已有 ' + existing.length + ' 条规则，如何加入新规则？',
				ignoreFocusOut: true,
			},
		);
		if (!action) {
			return;
		}
		if (action.action === 'prepend') {
			nextRules = [rule].concat(existing);
		} else if (action.action === 'replace') {
			nextRules = [rule];
		} else {
			nextRules = existing.concat(rule);
		}
	}
	const target = await updateRules(document, nextRules);
	vscode.window.showInformationMessage(
		'CSV Fold：已写入' + targetLabel(target) + '：' + JSON.stringify(rule),
	);
}

async function quickEditRulesCommand() {
	const document = getActiveCsvDocument();
	if (!document) {
		return;
	}
	const { rules, parser } = getConfig(document);
	const analyzed = analyzeDocument(getDocumentLines(document), rules, {
		parser,
		language: document.languageId,
	});
	const picked = await vscode.window.showQuickPick(
		[
			{ label: '添加规则…', description: '通过问答生成一条规则并写入设置', action: 'add' },
			{ label: '打开规则 JSON', description: '编辑 settings.json 中的 csvFold.rules', action: 'json' },
			{ label: '显示当前生效规则', description: '查看当前文件命中了哪条规则', action: 'inspect' },
			{ label: '清空自定义规则', description: '恢复内置默认规则', action: 'clear' },
		],
		{ placeHolder: 'CSV Fold：选择操作', ignoreFocusOut: true },
	);
	if (!picked) {
		return;
	}
	if (picked.action === 'add') {
		await addRuleInteractive(document, analyzed.columns);
	} else if (picked.action === 'json') {
		await openRulesJsonCommand();
	} else if (picked.action === 'inspect') {
		showActiveRuleCommand();
	} else if (picked.action === 'clear') {
		await clearRulesCommand();
	}
}

// ---------------------------------------------------------------------------
// 激活
// ---------------------------------------------------------------------------

function activate(context) {
	outputChannel = vscode.window.createOutputChannel('CSV Fold');
	context.subscriptions.push(
		outputChannel,
		vscode.languages.registerFoldingRangeProvider(
			SUPPORTED_LANGUAGES.map((language) => ({ language })),
			provider,
		),
		vscode.workspace.onDidCloseTextDocument((document) => {
			cache.delete(document.uri.toString());
		}),
		vscode.workspace.onDidChangeConfiguration(() => {
			cache.clear();
		}),
		vscode.commands.registerCommand('csvFold.sortByHierarchy', sortByHierarchyCommand),
		vscode.commands.registerCommand('csvFold.quickEditRules', quickEditRulesCommand),
		vscode.commands.registerCommand('csvFold.openRulesJson', openRulesJsonCommand),
		vscode.commands.registerCommand('csvFold.clearRules', clearRulesCommand),
		vscode.commands.registerCommand('csvFold.showActiveRule', showActiveRuleCommand),
	);
}

function deactivate() {
	cache.clear();
}

module.exports = { activate, deactivate };
