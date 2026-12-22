/* CSV Fold 交互式教程：页面逻辑。
 * 依赖同目录 lessons.js、上级目录 fold.js，以及 CDN 上的 Monaco Editor。
 */
(function () {
	'use strict';

	const lessons = Array.isArray(window.CSV_FOLD_LESSONS) ? window.CSV_FOLD_LESSONS : [];
	const EXAMPLE_FILES = {
		quickstart: '01-org-tree.csv',
		'level-only': '02-level-only.csv',
		'parent-only': '02-parent-only.csv',
		'path-default': '02-path.csv',
		rules: '03-custom-columns.csv',
		'parent-ref': '04-parent-by-name.csv',
		'parent-duplicate': '04-duplicate-id.csv',
		'ref-fix': '04-ref-auto-conflict.csv',
		composite: '05-composite.csv',
		'path-rules': '06-path-auto.csv',
		'path-multi': '06-path-multi.csv',
		'prefix-rules': '06-code-prefix.csv',
		'level-validate': '07-level-validate.csv',
		group: '07-group.csv',
		'auto-overrides': '08-auto-cn.csv',
		parser: '09-parser.csv',
	};
	const DEFAULT_PARSER = { delimiter: ',', quote: '"' };
	const MONACO_BASE = 'https://cdnjs.cloudflare.com/ajax/libs/monaco-editor/0.52.2/min';
	const STORAGE_THEME = 'csvfold-guide-theme';

	const state = {
		index: 0,
		monacoReady: false,
		fallback: false,
		loading: false,
		csvModel: null,
		settingsModel: null,
		csvEditor: null,
		settingsEditor: null,
		activeFolds: [],
		listeners: new Set(),
		provider: null,
		recomputeTimer: 0,
	};

	const el = (id) => document.getElementById(id);

	// -----------------------------------------------------------------------
	// 主题
	// -----------------------------------------------------------------------

	function currentTheme() {
		return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
	}

	function applyTheme(theme) {
		document.documentElement.dataset.theme = theme;
		if (state.monacoReady && window.monaco && window.monaco.editor) {
			window.monaco.editor.setTheme(theme === 'dark' ? 'guide-dark' : 'guide-light');
		}
		const button = el('theme-toggle');
		if (button) {
			button.textContent = theme === 'dark' ? '浅色模式' : '深色模式';
			button.setAttribute('aria-label', theme === 'dark' ? '切换到浅色主题' : '切换到深色主题');
		}
	}

	function toggleTheme() {
		const next = currentTheme() === 'dark' ? 'light' : 'dark';
		applyTheme(next);
		try {
			localStorage.setItem(STORAGE_THEME, next);
		} catch (error) {
			// 忽略隐私模式下 localStorage 不可用的情况
		}
	}

	// -----------------------------------------------------------------------
	// 配置与状态文本
	// -----------------------------------------------------------------------

	function settingsFor(lesson) {
		return JSON.stringify(
			{
				'csvFold.rules': Array.isArray(lesson.rules) ? lesson.rules : [],
				'csvFold.parser': lesson.parser || DEFAULT_PARSER,
			},
			null,
			2,
		);
	}

	function parseSettingsText(text) {
		let parsed;
		try {
			parsed = JSON.parse(text);
		} catch (error) {
			throw new Error('配置 JSON 无法解析：' + error.message);
		}
		if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
			throw new Error('配置顶层必须是 JSON 对象');
		}
		let rules = parsed['csvFold.rules'];
		if (rules === undefined) {
			rules = [];
		}
		if (!Array.isArray(rules)) {
			throw new Error('"csvFold.rules" 必须是数组');
		}
		let parser = parsed['csvFold.parser'];
		if (parser === undefined) {
			parser = {};
		}
		if (!parser || typeof parser !== 'object' || Array.isArray(parser)) {
			throw new Error('"csvFold.parser" 必须是对象');
		}
		return { rules, parser };
	}

	function describeConfig(config) {
		const ruleText =
			config.rules.length > 0 ? '自定义规则 ' + config.rules.length + ' 条' : '未配置 csvFold.rules，使用内置默认规则';
		const delimiter =
			typeof config.parser.delimiter === 'string' && config.parser.delimiter.length > 0
				? config.parser.delimiter[0]
				: ',';
		const quote =
			typeof config.parser.quote === 'string' && config.parser.quote.length > 0 ? config.parser.quote[0] : '"';
		return '当前生效：' + ruleText + ' · 分隔符 ' + JSON.stringify(delimiter) + ' · 引号 ' + JSON.stringify(quote);
	}

	function setStatus(text, isError) {
		const line = el('status-line');
		line.textContent = text;
		line.classList.toggle('error', isError === true);
	}

	// -----------------------------------------------------------------------
	// 导航与课程渲染
	// -----------------------------------------------------------------------

	function buildNav() {
		const sidebar = el('sidebar');
		const select = el('lesson-select');
		sidebar.textContent = '';
		select.textContent = '';

		const groups = [];
		const byKey = new Map();
		lessons.forEach((lesson, index) => {
			let group = byKey.get(lesson.chapter.key);
			if (!group) {
				group = { chapter: lesson.chapter, items: [] };
				byKey.set(lesson.chapter.key, group);
				groups.push(group);
			}
			group.items.push({ lesson, index });
		});

		groups.forEach((group) => {
			const navGroup = document.createElement('div');
			navGroup.className = 'nav-group';
			const label = document.createElement('div');
			label.className = 'nav-group-label';
			label.textContent = group.chapter.title;
			navGroup.appendChild(label);

			const optgroup = document.createElement('optgroup');
			optgroup.label = group.chapter.title;

			group.items.forEach(({ lesson, index }) => {
				const button = document.createElement('button');
				button.type = 'button';
				button.className = 'nav-item';
				button.dataset.index = String(index);

				const number = document.createElement('span');
				number.className = 'nav-num';
				number.textContent = String(index + 1).padStart(2, '0');
				const title = document.createElement('span');
				title.textContent = lesson.title;
				button.append(number, title);
				button.addEventListener('click', () => selectLesson(index));
				navGroup.appendChild(button);

				const option = document.createElement('option');
				option.value = String(index);
				option.textContent = index + 1 + '. ' + lesson.title;
				optgroup.appendChild(option);
			});

			sidebar.appendChild(navGroup);
			select.appendChild(optgroup);
		});

		select.addEventListener('change', () => selectLesson(Number(select.value)));
	}

	function updateNav(index) {
		document.querySelectorAll('.nav-item').forEach((button) => {
			const active = Number(button.dataset.index) === index;
			button.classList.toggle('active', active);
			if (active) {
				button.setAttribute('aria-current', 'step');
			} else {
				button.removeAttribute('aria-current');
			}
		});
		el('lesson-select').value = String(index);
	}

	function updatePager(index) {
		const previous = lessons[index - 1];
		const next = lessons[index + 1];
		const prevButton = el('btn-prev');
		const nextButton = el('btn-next');
		prevButton.disabled = !previous;
		nextButton.disabled = !next;
		el('prev-title').textContent = previous ? previous.title : '已经是第一课';
		el('next-title').textContent = next ? next.title : '已经是最后一课';
	}

	function setHash(id) {
		const target = '#' + id;
		if (location.hash === target) {
			return;
		}
		if (window.history && typeof history.replaceState === 'function') {
			history.replaceState(null, '', target);
		} else {
			location.hash = id;
		}
	}

	function selectLesson(index, options) {
		if (lessons.length === 0) {
			return;
		}
		const opts = options || {};
		index = Math.max(0, Math.min(lessons.length - 1, index));
		state.index = index;
		const lesson = lessons[index];

		el('lesson-chapter').textContent = lesson.chapter.title;
		el('lesson-count').textContent = '第 ' + (index + 1) + ' / ' + lessons.length + ' 课';
		el('chapter-link').href = lesson.chapter.file;
		el('lesson-title').textContent = lesson.title;
		el('lesson-body').innerHTML = lesson.body;
		el('try-it').innerHTML = '<strong>动手试试：</strong>' + lesson.tryIt;
		el('example-file').textContent = 'examples/' + (EXAMPLE_FILES[lesson.id] || '');
		document.title = lesson.title + ' · CSV Fold 交互式教程';

		updateNav(index);
		updatePager(index);
		setHash(lesson.id);

		if (state.monacoReady) {
			loadCurrentIntoEditors();
		} else {
			renderStaticLesson(lesson);
		}
		if (!opts.noScroll) {
			window.scrollTo({ top: 0 });
		}
	}

	// -----------------------------------------------------------------------
	// 折叠计算与展示
	// -----------------------------------------------------------------------

	function computeFoldsSafe(lines, rules, parser) {
		try {
			return window.csvFold.computeFolds(lines, rules, { parser });
		} catch (error) {
			setStatus('计算折叠时出错：' + error.message, true);
			return null;
		}
	}

	function renderFolds(lines, folds, lesson) {
		const hidden = new Set();
		folds.forEach((fold) => {
			for (let line = fold.startLine + 1; line <= fold.endLine; line++) {
				hidden.add(line);
			}
		});
		el('result-stats').textContent =
			folds.length > 0
				? folds.length + ' 个折叠区间 · 全部折叠可隐藏 ' + hidden.size + ' 行'
				: '没有折叠区间';

		const actual = folds.map((fold) => [fold.startLine + 1, fold.endLine + 1]);
		const matches = JSON.stringify(actual) === JSON.stringify(lesson.expectedFolds || []);
		const badge = el('result-badge');
		badge.className = 'badge ' + (matches ? 'ok' : 'changed');
		badge.textContent = matches ? '与示例预期一致' : '与初始示例不同';

		const list = el('fold-list');
		list.textContent = '';
		if (folds.length === 0) {
			const empty = document.createElement('div');
			empty.className = 'empty';
			empty.textContent = '没有可折叠的区间。检查表头列名是否与规则匹配，或点“恢复本课示例”重置。';
			list.appendChild(empty);
			return;
		}

		folds.forEach((fold) => {
			const button = document.createElement('button');
			button.type = 'button';
			button.className = 'fold-item';
			button.title = '点击在 CSV 编辑器中定位到起始行';

			const range = document.createElement('span');
			range.className = 'fold-range';
			range.textContent = '第 ' + (fold.startLine + 1) + '–' + (fold.endLine + 1) + ' 行';

			const count = document.createElement('span');
			count.className = 'fold-hidden';
			count.textContent = '隐藏 ' + (fold.endLine - fold.startLine) + ' 行';

			const preview = document.createElement('span');
			preview.className = 'fold-preview';
			const text = (lines[fold.startLine] || '').trim();
			preview.textContent = text || '（空行）';

			button.append(range, count, preview);
			button.addEventListener('click', () => {
				if (!state.monacoReady || !state.csvEditor) {
					return;
				}
				const line = fold.startLine + 1;
				state.csvEditor.revealLineInCenter(line);
				state.csvEditor.setPosition({ lineNumber: line, column: 1 });
				state.csvEditor.focus();
			});
			list.appendChild(button);
		});
	}

	function renderStaticLesson(lesson) {
		el('csv-static').textContent = lesson.csv;
		el('settings-static').textContent = settingsFor(lesson);
		const lines = lesson.csv.split(/\r?\n/);
		const folds = window.csvFold
			? window.csvFold.computeFolds(lines, lesson.rules, { parser: lesson.parser || DEFAULT_PARSER })
			: [];
		renderFolds(lines, folds || [], lesson);
		if (!state.monacoReady) {
			setStatus('正在加载 Monaco 编辑器……（首次打开需要联网；加载完成前先显示静态预览）');
		}
	}

	function notifyFoldingChanged() {
		state.listeners.forEach((listener) => {
			try {
				listener(state.provider);
			} catch (error) {
				// 单个监听器失败不影响其他监听器
			}
		});
	}

	function recomputeNow() {
		if (!state.monacoReady) {
			return;
		}
		const lesson = lessons[state.index];
		let config;
		try {
			config = parseSettingsText(state.settingsModel.getValue());
		} catch (error) {
			setStatus(error.message, true);
			return;
		}
		const lines = state.csvModel.getValue().split(/\r?\n/);
		const folds = computeFoldsSafe(lines, config.rules, config.parser);
		if (folds === null) {
			return;
		}
		state.activeFolds = folds.map((fold) => ({ start: fold.startLine + 1, end: fold.endLine + 1 }));
		notifyFoldingChanged();
		renderFolds(lines, folds, lesson);
		setStatus(describeConfig(config));
	}

	function scheduleRecompute() {
		clearTimeout(state.recomputeTimer);
		state.recomputeTimer = setTimeout(recomputeNow, 180);
	}

	// -----------------------------------------------------------------------
	// Monaco 初始化
	// -----------------------------------------------------------------------

	function showFallback(message) {
		if (state.monacoReady) {
			return;
		}
		state.fallback = true;
		const note = el('fallback-note');
		note.hidden = false;
		note.textContent = message + ' 当前以静态模式展示示例与折叠结果；如需交互式编辑，请联网后刷新页面。';
		el('csv-editor').hidden = true;
		el('settings-editor').hidden = true;
		el('csv-static').hidden = false;
		el('settings-static').hidden = false;
		el('btn-fold-all').disabled = true;
		el('btn-unfold-all').disabled = true;
		const lesson = lessons[state.index];
		if (lesson && window.csvFold) {
			renderStaticLesson(lesson);
			setStatus('静态预览：' + describeConfig({ rules: lesson.rules || [], parser: lesson.parser || DEFAULT_PARSER }));
		}
	}

	function initMonaco() {
		if (typeof window.require !== 'function') {
			showFallback('Monaco loader 脚本未能加载（需要联网访问 CDN）。');
			return;
		}
		try {
			window.MonacoEnvironment = {
				getWorkerUrl: function () {
					const base = JSON.stringify(MONACO_BASE + '/');
					const main = JSON.stringify(MONACO_BASE + '/vs/base/worker/workerMain.js');
					const code =
						'self.MonacoEnvironment={baseUrl:' + base + '};importScripts(' + main + ');';
					return URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
				},
			};
			window.require.config({ paths: { vs: MONACO_BASE + '/vs' } });
			window.require(
				['vs/editor/editor.main'],
				function () {
					startEditors();
				},
				function (error) {
					showFallback(
						'Monaco 编辑器模块加载失败：' + (error && error.message ? error.message : String(error)),
					);
				},
			);
		} catch (error) {
			showFallback('Monaco 初始化失败：' + error.message);
		}
	}

	function startEditors() {
		if (state.monacoReady) {
			return;
		}
		const monaco = window.monaco;
		if (!monaco || !monaco.editor || !window.csvFold) {
			showFallback('Monaco 或 fold.js 未能加载。');
			return;
		}

		// 主题：在 VS Code 默认主题上微调分隔符与字符串颜色。
		monaco.editor.defineTheme('guide-light', {
			base: 'vs',
			inherit: true,
			rules: [
				{ token: 'delimiter', foreground: '9aa4b2' },
				{ token: 'string', foreground: '0f766e' },
			],
			colors: {
				'editor.background': '#ffffff',
				'editor.lineHighlightBackground': '#f3f6fa',
			},
		});
		monaco.editor.defineTheme('guide-dark', {
			base: 'vs-dark',
			inherit: true,
			rules: [
				{ token: 'delimiter', foreground: '6b7c92' },
				{ token: 'string', foreground: '7dd3b0' },
			],
			colors: {
				'editor.background': '#151c25',
				'editor.lineHighlightBackground': '#1b2532',
			},
		});

		// CSV 语言：简单的语法着色，真正重要的是下面的折叠区间提供者。
		monaco.languages.register({ id: 'csv' });
		monaco.languages.setMonarchTokensProvider('csv', {
			tokenizer: {
				root: [
					[/"(?:[^"]|"")*"|'(?:[^']|'')*'/, 'string'],
					[/[,;]/, 'delimiter'],
				],
			},
		});
		try {
			if (monaco.languages.json && monaco.languages.json.jsonDefaults) {
				monaco.languages.json.jsonDefaults.setDiagnosticsOptions({
					validate: false,
					allowComments: false,
					schemas: [],
					enableSchemaRequest: false,
				});
			}
		} catch (error) {
			// 旧版本没有 jsonDefaults 时忽略
		}

		el('csv-static').hidden = true;
		el('settings-static').hidden = true;
		el('csv-editor').hidden = false;
		el('settings-editor').hidden = false;
		el('fallback-note').hidden = true;

		state.csvModel = monaco.editor.createModel('', 'csv');
		state.settingsModel = monaco.editor.createModel('', 'json');

		const theme = currentTheme() === 'dark' ? 'guide-dark' : 'guide-light';
		const fontFamily =
			"'Cascadia Code', ui-monospace, SFMono-Regular, Consolas, 'Liberation Mono', monospace";

		state.provider = {
			onDidChange: function (listener) {
				state.listeners.add(listener);
				return {
					dispose: function () {
						state.listeners.delete(listener);
					},
				};
			},
			provideFoldingRanges: function (model) {
				if (model !== state.csvModel) {
					return [];
				}
				return state.activeFolds;
			},
		};
		monaco.languages.registerFoldingRangeProvider('csv', state.provider);

		state.csvEditor = monaco.editor.create(el('csv-editor'), {
			model: state.csvModel,
			theme: theme,
			automaticLayout: true,
			minimap: { enabled: false },
			lineNumbersMinChars: 3,
			folding: true,
			foldingHighlight: true,
			showFoldingControls: 'always',
			scrollBeyondLastLine: false,
			fontSize: 13,
			fontFamily: fontFamily,
			padding: { top: 8, bottom: 8 },
			wordWrap: 'off',
			renderLineHighlight: 'line',
			scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10 },
			tabSize: 2,
		});

		state.settingsEditor = monaco.editor.create(el('settings-editor'), {
			model: state.settingsModel,
			theme: theme,
			automaticLayout: true,
			minimap: { enabled: false },
			lineNumbers: 'off',
			folding: false,
			glyphMargin: false,
			lineDecorationsWidth: 10,
			lineNumbersMinChars: 1,
			scrollBeyondLastLine: false,
			fontSize: 13,
			fontFamily: fontFamily,
			padding: { top: 8, bottom: 8 },
			wordWrap: 'on',
			renderLineHighlight: 'line',
			scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10 },
			tabSize: 2,
		});

		state.csvModel.onDidChangeContent(function () {
			if (!state.loading) {
				scheduleRecompute();
			}
		});
		state.settingsModel.onDidChangeContent(function () {
			if (!state.loading) {
				scheduleRecompute();
			}
		});

		state.monacoReady = true;
		state.fallback = false;
		applyTheme(currentTheme());
		loadCurrentIntoEditors();
	}

	function loadCurrentIntoEditors() {
		if (!state.monacoReady) {
			return;
		}
		const lesson = lessons[state.index];
		state.loading = true;
		state.csvModel.setValue(lesson.csv);
		state.settingsModel.setValue(settingsFor(lesson));
		state.loading = false;
		try {
			state.csvEditor.setScrollPosition({ scrollTop: 0, scrollLeft: 0 });
			state.settingsEditor.setScrollPosition({ scrollTop: 0, scrollLeft: 0 });
		} catch (error) {
			// 忽略滚动位置设置失败
		}
		recomputeNow();
	}

	// -----------------------------------------------------------------------
	// 按钮与剪贴板
	// -----------------------------------------------------------------------

	function copyText(text) {
		if (navigator.clipboard && window.isSecureContext) {
			return navigator.clipboard.writeText(text);
		}
		return new Promise(function (resolve, reject) {
			const textarea = document.createElement('textarea');
			textarea.value = text;
			textarea.setAttribute('readonly', '');
			textarea.style.position = 'fixed';
			textarea.style.top = '-1000px';
			textarea.style.opacity = '0';
			document.body.appendChild(textarea);
			textarea.select();
			let ok = false;
			try {
				ok = document.execCommand('copy');
			} catch (error) {
				ok = false;
			}
			textarea.remove();
			if (ok) {
				resolve();
			} else {
				reject(new Error('浏览器拒绝了复制操作'));
			}
		});
	}

	function bindControls() {
		el('theme-toggle').addEventListener('click', toggleTheme);

		el('btn-fold-all').addEventListener('click', function () {
			if (state.monacoReady && state.csvEditor) {
				state.csvEditor.trigger('guide', 'editor.foldAll', null);
			}
		});

		el('btn-unfold-all').addEventListener('click', function () {
			if (state.monacoReady && state.csvEditor) {
				state.csvEditor.trigger('guide', 'editor.unfoldAll', null);
			}
		});

		el('btn-reset').addEventListener('click', function () {
			if (state.monacoReady) {
				loadCurrentIntoEditors();
			} else if (window.csvFold && lessons[state.index]) {
				renderStaticLesson(lessons[state.index]);
			}
		});

		el('btn-copy').addEventListener('click', function () {
			const lesson = lessons[state.index];
			const text = state.monacoReady ? state.settingsModel.getValue() : settingsFor(lesson);
			copyText(text).then(
				function () {
					setStatus('已复制 settings.json 内容，可粘贴到 VS Code 的 .vscode/settings.json。', false);
				},
				function (error) {
					setStatus('复制失败：' + error.message, true);
				},
			);
		});

		el('btn-prev').addEventListener('click', function () {
			if (state.index > 0) {
				selectLesson(state.index - 1);
			}
		});

		el('btn-next').addEventListener('click', function () {
			if (state.index < lessons.length - 1) {
				selectLesson(state.index + 1);
			}
		});

		window.addEventListener('hashchange', function () {
			const id = decodeURIComponent((location.hash || '').slice(1));
			const index = lessons.findIndex((lesson) => lesson.id === id);
			if (index >= 0 && index !== state.index) {
				selectLesson(index, { noScroll: true });
			}
		});
	}

	// -----------------------------------------------------------------------
	// 启动
	// -----------------------------------------------------------------------

	function init() {
		applyTheme(currentTheme());
		if (lessons.length === 0) {
			setStatus('课程数据 lessons.js 未能加载。', true);
			return;
		}
		buildNav();
		bindControls();

		const hash = decodeURIComponent((location.hash || '').slice(1));
		const initial = lessons.findIndex((lesson) => lesson.id === hash);
		selectLesson(initial >= 0 ? initial : 0, { noScroll: true });

		if (!window.csvFold) {
			showFallback('未能加载 fold.js。');
			return;
		}
		if (window.__monacoLoaderFailed) {
			showFallback('Monaco 编辑器脚本加载失败（需要联网访问 CDN）。');
			return;
		}
		initMonaco();
		setTimeout(function () {
			if (!state.monacoReady && !state.fallback) {
				showFallback('Monaco 编辑器加载超时（可能是网络无法访问 CDN）。');
			}
		}, 15000);
	}

	if (document.readyState === 'loading') {
		document.addEventListener('DOMContentLoaded', init);
	} else {
		init();
	}
})();
