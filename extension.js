'use strict';

const vscode = require('vscode');
const { computeFolds } = require('./fold.js');

const cache = new Map();

const provider = {
	provideFoldingRanges(document) {
		const key = document.uri.toString();
		const cached = cache.get(key);
		if (cached && cached.version === document.version) {
			return cached.folds;
		}

		const lines = [];
		for (let i = 0; i < document.lineCount; i++) {
			lines.push(document.lineAt(i).text);
		}

		const folds = computeFolds(lines).map(
			({ startLine, endLine }) =>
				new vscode.FoldingRange(startLine, endLine, vscode.FoldingRangeKind.Region),
		);

		cache.set(key, { version: document.version, folds });
		return folds;
	},
};

function activate(context) {
	context.subscriptions.push(
		vscode.languages.registerFoldingRangeProvider({ pattern: '**/*.csv' }, provider),
		vscode.workspace.onDidCloseTextDocument((document) => {
			cache.delete(document.uri.toString());
		}),
	);
}

function deactivate() {
	cache.clear();
}

module.exports = { activate, deactivate };
