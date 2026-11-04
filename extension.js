'use strict';

const vscode = require('vscode');
const { computeFolds } = require('./fold.js');

const cache = new Map();

const DEFAULT_FIELDS = { level: 'level', parent: 'parent', id: 'id' };

function stringOr(value, fallback) {
	return typeof value === 'string' ? value : fallback;
}

function getFieldNames(document) {
	const config = vscode.workspace.getConfiguration('csvHierarchyFold', document.uri);
	const fields = config.get('fields', {}) || {};
	return {
		level: stringOr(fields.level, DEFAULT_FIELDS.level),
		parent: stringOr(fields.parent, DEFAULT_FIELDS.parent),
		id: stringOr(fields.id, DEFAULT_FIELDS.id),
	};
}

const provider = {
	provideFoldingRanges(document) {
		const fieldNames = getFieldNames(document);
		const signature = JSON.stringify(fieldNames);
		const key = document.uri.toString();
		const cached = cache.get(key);
		if (cached && cached.version === document.version && cached.signature === signature) {
			return cached.folds;
		}

		const lines = [];
		for (let i = 0; i < document.lineCount; i++) {
			lines.push(document.lineAt(i).text);
		}

		const folds = computeFolds(lines, fieldNames).map(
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
