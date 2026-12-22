'use strict';

const vscode = require('vscode');
const { computeFolds, DEFAULT_CONFIG } = require('./fold.js');

const cache = new Map();

function getConfig(document) {
	const config = vscode.workspace.getConfiguration(DEFAULT_CONFIG.section, document.uri);
	const rules = config.get('rules', []);
	const parser = config.get('parser', {});
	return {
		rules: Array.isArray(rules) ? rules : [],
		parser: parser && typeof parser === 'object' ? parser : {},
	};
}

const provider = {
	provideFoldingRanges(document) {
		const { rules, parser } = getConfig(document);
		const signature = JSON.stringify({ rules, parser });
		const key = document.uri.toString();
		const cached = cache.get(key);
		if (cached && cached.version === document.version && cached.signature === signature) {
			return cached.folds;
		}

		const lines = [];
		for (let i = 0; i < document.lineCount; i++) {
			lines.push(document.lineAt(i).text);
		}

		const folds = computeFolds(lines, rules, { parser }).map(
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
