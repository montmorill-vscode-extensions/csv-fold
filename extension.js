'use strict';

const vscode = require('vscode');
const { computeFolds, DEFAULT_CONFIG } = require('./fold.js');

const cache = new Map();

function valueOr(value, fallback) {
	return value === undefined || value === null ? fallback : value;
}

function getFieldNames(document) {
	const config = vscode.workspace.getConfiguration(DEFAULT_CONFIG.section, document.uri);
	const fields = config.get('fields', {}) || {};
	const defaults = DEFAULT_CONFIG.fields;
	return {
		level: valueOr(fields.level, defaults.level),
		parent: valueOr(fields.parent, defaults.parent),
		id: valueOr(fields.id, defaults.id),
		ref: valueOr(fields.ref, defaults.ref),
		path: valueOr(fields.path, defaults.path),
	};
}

function getRules(document) {
	const config = vscode.workspace.getConfiguration(DEFAULT_CONFIG.section, document.uri);
	const rules = config.get('rules', DEFAULT_CONFIG.rules);
	return Array.isArray(rules) ? rules : [];
}

function getHints(document) {
	const config = vscode.workspace.getConfiguration(DEFAULT_CONFIG.section, document.uri);
	const hints = config.get('hints', {});
	return hints && typeof hints === 'object' ? hints : {};
}

const provider = {
	provideFoldingRanges(document) {
		const fieldNames = getFieldNames(document);
		const rules = getRules(document);
		const hints = getHints(document);
		const signature = JSON.stringify({ fieldNames, rules, hints });
		const key = document.uri.toString();
		const cached = cache.get(key);
		if (cached && cached.version === document.version && cached.signature === signature) {
			return cached.folds;
		}

		const lines = [];
		for (let i = 0; i < document.lineCount; i++) {
			lines.push(document.lineAt(i).text);
		}

		const folds = computeFolds(lines, fieldNames, rules, hints).map(
			({ startLine, endLine }) =>
				new vscode.FoldingRange(startLine, endLine, vscode.FoldingRangeKind.Region),
		);

		cache.set(key, { version: document.version, signature, folds });
		return folds;
	},
};

function activate(context) {
	context.subscriptions.push(
		vscode.languages.registerFoldingRangeProvider({ pattern: '**/*.csv' }, provider),
		vscode.workspace.onDidCloseTextDocument((document) => {
			cache.delete(document.uri.toString());
		}),
		vscode.workspace.onDidChangeConfiguration(() => {
			cache.clear();
		}),
	);
}

function deactivate() {
	cache.clear();
}

module.exports = { activate, deactivate };
