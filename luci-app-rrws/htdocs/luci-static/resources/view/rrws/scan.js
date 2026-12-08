'use strict';
'require view';
'require ui';
'require view.rrws.rpc as rrwsRpc';
'require view.rrws.format as fmt';
'require view.rrws.widgets as wdg';
'require view.rrws.css as rrwsCss';
'require view.rrws.results as resultsView';

// WARP-Scout_OpenWRT - LuCI front end for the /usr/bin/rrws engine. The page is
// split into sibling modules: rpc (transport), format (conf, badges, colours),
// widgets (checklists), css (page styles), results (result panel).

var callAccountStatus = rrwsRpc.callAccountStatus;
var callConfBase      = rrwsRpc.callConfBase;
var callVersion       = rrwsRpc.callVersion;
var callGetSettings   = rrwsRpc.callGetSettings;
var callSaveSettings  = rrwsRpc.callSaveSettings;
var callScanStart     = rrwsRpc.callScanStart;
var callScanStop      = rrwsRpc.callScanStop;
var callScanStatus    = rrwsRpc.callScanStatus;
var callScanResult    = rrwsRpc.callScanResult;
var callScanLog       = rrwsRpc.callScanLog;
var callScanLogClear  = rrwsRpc.callScanLogClear;
var callRegister      = rrwsRpc.callRegister;
var callRenewAccount  = rrwsRpc.callRenewAccount;
var callDeleteAccount = rrwsRpc.callDeleteAccount;
var callRegisterLog   = rrwsRpc.callRegisterLog;
var callApplyBest     = rrwsRpc.callApplyBest;
var callFindJunk      = rrwsRpc.callFindJunk;
var callFindSNI       = rrwsRpc.callFindSNI;
var callStopTool      = rrwsRpc.callStopTool;
var callToolStatus    = rrwsRpc.callToolStatus;
var callToolResult    = rrwsRpc.callToolResult;
var callRenderConfig  = rrwsRpc.callRenderConfig;

var mkCheckList     = wdg.mkCheckList;
var checkListValues = wdg.checkListValues;
var chkLabel        = wdg.chkLabel;
var copyText        = fmt.copyText;

var versionText = '?';

// Rendered dropdown handles, keyed by purpose ('subnets', 'excludeNodes',
// 'includeNodes'). Filled in renderScan(), read in collectAndSave().
var dropdowns = {};
// -------------------------------------------------------------- the view ----

return view.extend({
	load: function() {
		return Promise.all([
			callAccountStatus(),
			callConfBase(),
			callVersion(),
			callGetSettings(),
			callScanResult(),
		]);
	},

	render: function(data) {
		var acct = data[0] || {};
		var self = this;

		rrwsCss.injectPageCss();

		fmt.setConf(data[1] || {});
		var cs = data[2] || {};
		versionText = cs.version || '?';

		var s = data[3] || {};
		var res0 = data[4] || {};

		var wrap = E('div', { 'class': 'cbi-map' });

		// --- header -------------------------------------------------------
		// Title and version only; the account status badge lives in the
		// account panel itself, where "Аккаунт WARP" is named once.
		var headerEl = E('div', { style: 'margin-bottom:14px' });
		var appVerEl = E('code', { style: 'font-size:12px' }, versionText);

		headerEl.appendChild(E('h2', {}, 'WARP-Scout_OpenWRT'));
		var descr = E('div', { 'class': 'cbi-map-descr' },
			'Поиск рабочих Cloudflare WARP-эндпоинтов через userspace-движок AmneziaWG. Версия: ');
		descr.appendChild(appVerEl);
		headerEl.appendChild(descr);

		wrap.appendChild(headerEl);

		// --- account ------------------------------------------------------
		var headerRow = E('div', { style: 'display:flex;align-items:stretch;gap:14px;margin-bottom:14px;flex-wrap:wrap' });
		wrap.appendChild(headerRow);
		headerRow.appendChild(this.renderAccount(acct));

		// --- scan ---------------------------------------------------------
		wrap.appendChild(this.renderScan(s, res0));

		// Router diagnostics are useful here: logread is not reachable from the
		// browser, so keep the merged log pane on the page.
		wrap.appendChild(this.renderLog());
		self.startLogAutoRefresh();
		self.resumeScan();

		return wrap;
	},

	renderAccount: function(acct) {
		var self = this;
		// flex:1 so the block fills the row next to the vendor banner (which is
		// hidden on supported hardware, leaving this full width). min-width:0
		// stops long keys from forcing the row wider than the viewport.
		var sec = E('div', { 'class': 'cbi-section rrws-panel', style: 'flex:1 1 auto;min-width:0' });
		// The panel's CSS draws its underline on a direct-child h3; this head
		// keeps the same border on the row itself so the line stays and the
		// status badge can sit at the right edge, level with the title.
		var titleRow = E('div', {
			style: 'display:flex;align-items:center;justify-content:space-between;gap:10px;' +
				'margin:0 0 6px;padding-bottom:6px;' +
				'border-bottom:1px solid var(--border-color-low, #e4e4e4)'
		});
		titleRow.appendChild(E('h3', { style: 'margin:0' }, 'Аккаунт WARP'));
		titleRow.appendChild(E('span', {
			'class': 'label',
			style: acct.registered
				? 'background:#16a34a;color:#fff;padding:2px 8px;border-radius:3px;font-weight:600'
				: 'background:#b91c1c;color:#fff;padding:2px 8px;border-radius:3px;font-weight:600'
		}, acct.registered ? 'ЗАРЕГИСТРИРОВАН' : 'НЕ ЗАРЕГИСТРИРОВАН'));
		sec.appendChild(titleRow);

		if (acct.registered) {
			// Each cell is appended explicitly: E('tr', {}, td1, td2) silently
			var cell = function(label, value, copy, shown) {
				var tr = E('tr', {});
				tr.appendChild(E('td', { style: 'width:140px;color:#888;vertical-align:top' }, label));
				var td = E('td', {});
				var code = E('code', { style: 'word-break:break-all' }, shown != null ? shown : value);
				if (copy && value) {
					var wrap = E('span', { style: 'display:inline-flex;align-items:center;gap:6px;max-width:100%' });
					wrap.appendChild(code);
					var btn = E('button', {
						'class': 'btn cbi-button',
						style: 'font-size:11px;padding:1px 6px;white-space:nowrap',
						title: 'Скопировать ' + label
					}, 'Копировать');
					btn.addEventListener('click', function() { copyText(value, btn); });
					wrap.appendChild(btn);
					td.appendChild(wrap);
				} else {
					td.appendChild(code);
				}
				tr.appendChild(td);
				return tr;
			};
			var tbl = E('table', { 'class': 'table' });
			tbl.appendChild(cell('ID', acct.id || '', true));
			tbl.appendChild(cell('Address', acct.address || '', false));
			var key = acct.private_key || '';
			tbl.appendChild(cell('PrivateKey', key, true,
				key.length > 12 ? key.slice(0, 6) + '…' + key.slice(-6) : key));
			sec.appendChild(tbl);
		}

		var btns = E('div', { style: 'margin-top:10px' });
		var regBtn = E('button', { 'class': 'btn cbi-button cbi-button-action' },
			acct.registered ? 'Перерегистрировать' : 'Зарегистрировать WARP');
		regBtn.addEventListener('click', function() {
			regBtn.disabled = true;
			regBtn.textContent = 'Регистрация...';
			// Clear the previous run's pane before the backend truncates its log,
			// so a stale failure from an earlier attempt is not read as this one.
			self.setRegLog('');
			if (self.regStatusEl) self.regStatusEl.textContent = 'Регистрация...';
			var p = acct.registered ? callRenewAccount() : callRegister();
			p.then(function(r) {
				if (r && r.error) {
					ui.addNotification(null, E('p', {}, r.error), 'error');
					regBtn.disabled = false;
					regBtn.textContent = acct.registered ? 'Перерегистрировать' : 'Зарегистрировать WARP';
					return;
				}
				self.pollRegistration(regBtn);
			}, function() {
				regBtn.disabled = false;
				regBtn.textContent = acct.registered ? 'Перерегистрировать' : 'Зарегистрировать WARP';
			});
		});
		btns.appendChild(regBtn);
		this.regBtn = regBtn;

		if (acct.registered) {
			var delBtn = E('button', { 'class': 'btn cbi-button cbi-button-remove', style: 'margin-left:8px' }, 'Удалить аккаунт');
			delBtn.addEventListener('click', function() {
				if (!confirm('Удалить аккаунт WARP? Скан без него работать не будет.')) return;
				callDeleteAccount().then(function() { window.location.reload(); });
			});
			btns.appendChild(delBtn);
			this.delBtn = delBtn;
		}
		sec.appendChild(btns);

		var regStatus = E('div', { style: 'margin-top:8px;color:var(--text-color-medium, #888)' });
		sec.appendChild(regStatus);
		this.regStatusEl = regStatus;

		// Registration takes up to three minutes and walks a chain: direct API,
		// then a relay, then an AmneziaWG tunnel. Without this pane the user
		// watched a seconds counter and, on failure, got nothing but "did not
		// finish" - no way to tell a blocked API from a dead tunnel.
		var regLogWrap = E('div', { style: 'margin-top:8px;display:none' });
		var regLogHead = E('div', { style: 'font-size:12px;color:var(--text-color-medium, #888);margin-bottom:4px' },
			'Ход регистрации:');
		var regLogPre = E('pre', {
			style: 'white-space:pre-wrap;word-break:break-word;max-height:220px;overflow:auto;' +
				'font-size:11px;line-height:1.45;margin:0;padding:8px 10px'
		}, '');
		regLogWrap.appendChild(regLogHead);
		regLogWrap.appendChild(regLogPre);
		sec.appendChild(regLogWrap);
		this.regLogWrap = regLogWrap;
		this.regLogPre = regLogPre;
		return sec;
	},

	// Show the registration pane and keep it filled from the backend. Called on
	// start (so the wait has a reason) and on failure (so it has a cause).
	setRegLog: function(text) {
		if (!this.regLogWrap) return;
		if (text == null || !text.length) {
			this.regLogWrap.style.display = 'none';
			return;
		}
		this.regLogWrap.style.display = '';
		if (this.regLogPre) this.regLogPre.textContent = text;
	},

	// Fetch and display the current registration log. Returns the text so the
	// caller can decide whether it already contains a failure.
	refreshRegLog: function() {
		var self = this;
		return callRegisterLog().then(function(r) {
			self.setRegLog(r && r.log ? r.log : '');
			return (r && r.log) || '';
		}, function() { return ''; });
	},

	pollRegistration: function(btn) {
		var self = this;
		var tries = 0;
		var label = btn.textContent;

		// Runs as a task in LuCI's poll queue. L.Poll.add() only answers
		// true/false and remove() takes the callback FUNCTION - removing a
		// "handle" throws a TypeError that kills the success transition.
		var finish = function() { L.Poll.remove(tick); };
		var tick = function() {
			// The backend ladder is bounded (~5.5 min worst case); 8 minutes is
			// only a last-resort cap. The real verdict arrives through
			// accountStatus: registered=true, or registering=false on failure.
			if (++tries > 240) {
				// A timeout is not a cause: pull the log and show what the engine
				// actually said last, instead of hiding the reason behind a
				// generic message.
				finish();
				self.refreshRegLog().then(function(text) {
					if (self.regStatusEl) {
						self.regStatusEl.textContent = text && text.length
							? 'Регистрация не завершилась — подробности ниже.'
							: 'Регистрация не завершилась, лог пуст.';
					}
					btn.disabled = false;
					btn.textContent = label;
				});
				return;
			}
			return callAccountStatus().then(function(a) {
				if (a && a.registered && !a.registering) {
					finish();
					if (self.regStatusEl) self.regStatusEl.textContent = 'Аккаунт готов.';
					window.location.reload();
					return;
				}
				// A registration can end without producing an account - the engine
				// exits non-zero and never writes one. accountStatus cannot tell
				// that apart from "still working", so the pidfile is the signal:
				// once nothing is running and no account appeared, it failed.
				self.refreshRegLog().then(function(text) {
					if (!a || !a.registering) {
						finish();
						if (self.regStatusEl) {
							self.regStatusEl.textContent = text && text.length
								? 'Регистрация не удалась — причина в логе ниже.'
								: 'Регистрация не удалась, лог пуст.';
						}
						btn.disabled = false;
						btn.textContent = label;
						return;
					}
					if (self.regStatusEl) self.regStatusEl.textContent = 'Регистрация... (' + (tries * 2) + ' с)';
				});
			}, function() { /* a failed round is retried on the next one */ });
		};
		L.Poll.add(tick, 2);
	},

	renderScan: function(s, res0) {
		var self = this;
		var sec = E('div', { 'class': 'cbi-section rrws-panel' });
		sec.appendChild(E('h3', {}, 'Сканирование эндпоинтов'));

		var f = function(label, node) {
			// LuCI's E() honours only ONE child argument; any extra arguments are
			var row = E('div', { style: 'margin-bottom:8px' });
			row.appendChild(E('label', { 'class': 'rrws-field-label' }, label));
			if (node) row.appendChild(node);
			return row;
		};
		// A numeric field with REAL validation. min/max alone are only a browser
		var invalidFields = [];
		var num = function(name, val, min, max, w, hint, allowZero) {
			var row = E('div', { style: 'display:inline-block;vertical-align:top' });
			var inp = E('input', {
				type: 'number', name: name, value: val == null ? '' : val,
				min: min, max: max, step: 1,
				style: 'width:' + (w || 90) + 'px'
			});
			var err = E('div', {
				style: 'color:#e05a5a;font-size:11px;margin-top:2px;display:none;max-width:280px'
			});
			var note = E('div', { style: 'color:#777;font-size:11px;margin-top:2px' },
				hint || (min + '–' + max));
			row.appendChild(inp);
			row.appendChild(note);
			row.appendChild(err);

			var check = function() {
				var raw = String(inp.value).trim();
				var msg = '';
				if (raw === '') {
					msg = 'Укажите значение (' + min + '–' + max + ').';
				} else if (!/^-?\d+$/.test(raw)) {
					msg = 'Только целое число.';
				} else {
					var n = parseInt(raw, 10);
					if (n < min && !(allowZero && n === 0)) msg = 'Минимум ' + min + '.';
					else if (n > max) msg = 'Максимум ' + max + '.';
				}
				if (msg) {
					inp.style.borderColor = '#e05a5a';
					inp.style.boxShadow = '0 0 0 1px #e05a5a';
					err.textContent = msg;
					err.style.display = 'block';
				} else {
					inp.style.borderColor = '';
					inp.style.boxShadow = '';
					err.style.display = 'none';
				}
				var i = invalidFields.indexOf(inp);
				if (msg && i < 0) invalidFields.push(inp);
				else if (!msg && i >= 0) invalidFields.splice(i, 1);
				if (self.startBtn) self.startBtn.disabled = invalidFields.length > 0;
			};
			// 'input' so the error clears as soon as the value becomes valid, and
			// so a user typing "999" sees the problem before pressing anything.
			inp.addEventListener('input', check);
			inp.addEventListener('change', check);
			window.setTimeout(check, 0);
			return row;
		};

		// --- core params --------------------------------------------------
		// Android's three scan types are a segmented control, not a free-form
		// preset: each one owns the sample/durability/full-pool fields below.
		var PRESETS = [
			{ id: 'standard', label: 'Standard',
			  desc: 'Быстрый скан: по 5 адресов на подсеть, без проверки обрывов внутри туннеля.' },
			{ id: 'durable', label: 'Durable',
			  desc: 'Те же 5 адресов, но 10 эхо-пакетов в туннеле — ловит DPI-обрывы после handshake.' },
			{ id: 'full', label: 'Full',
			  desc: 'Все 256 адресов каждой подсети с проверкой обрывов. Самый долгий скан.' },
			{ id: 'custom', label: 'Свой',
			  desc: 'Используются значения полей ниже без изменений.' }
		];
		var preset = (s.preset === 'standard' || s.preset === 'durable' ||
		              s.preset === 'full' || s.preset === 'custom') ? s.preset : 'standard';
		self.scanPreset = preset;
		var presetBox = E('div', { style: 'display:flex;gap:6px;flex-wrap:wrap' });
		var presetDesc = E('div', { 'class': 'text-muted', style: 'font-size:12px;margin:4px 0 10px' });
		var presetBtns = {};
		var paintPreset = function() {
			PRESETS.forEach(function(p) {
				presetBtns[p.id].className = 'btn cbi-button' + (p.id === preset ? ' cbi-button-action' : '');
			});
			PRESETS.forEach(function(p) {
				if (p.id === preset) presetDesc.textContent = p.desc;
			});
			var sample = sec.querySelector('[name="sample"]');
			if (sample) sample.disabled = preset === 'full';
			var pings = sec.querySelector('[name="tun_ping_count"]');
			if (pings) pings.disabled = preset === 'durable';
			var fullChk = sec.querySelector('[name="full"]');
			if (fullChk) fullChk.disabled = (preset !== 'full' && preset !== 'custom');
		};
		var setVal = function(name, value) {
			var el = sec.querySelector('[name="' + name + '"]');
			if (!el) return;
			if (el.type === 'checkbox') el.checked = !!value;
			else el.value = value;
		};
		var applyPreset = function(id) {
			preset = id;
			self.scanPreset = id;
			if (id === 'custom') {
				paintPreset();
				syncTpUi();
				self.persist();
				return;
			}
			// Standard: small sample, no durability. Durable: 10 echoes.
			// Full: every address; the engine ignores -n, keep the field valid.
			setVal('sample', id === 'full' ? 1 : 5);
			setVal('full', id === 'full');
			setVal('tun_ping', id !== 'standard');
			setVal('tun_ping_count', 10);
			paintPreset();
			// The probe checkbox just changed: bring the fields it owns in line.
			// syncTpUi also keeps Durable's fixed count disabled.
			syncTpUi();
			self.persist();
		};
		PRESETS.forEach(function(p) {
			var b = E('button', { 'class': 'btn cbi-button', style: 'font-size:12px' }, p.label);
			b.addEventListener('click', function() { applyPreset(p.id); });
			presetBox.appendChild(b);
			presetBtns[p.id] = b;
		});
		sec.appendChild(f('Тип сканирования', presetBox));
		sec.appendChild(presetDesc);
		sec.appendChild(f('Хостов на подсеть', num('sample', s.sample, 1, 256, 90, 'адресов на каждую подсеть, 1–256; всего подсетей 14')));
		sec.appendChild(f('Таймаут (сек)', num('timeout', s.timeout, 1, 30, 70, 'ожидание handshake, 1–30')));
		sec.appendChild(f('Потоков', num('jobs', s.jobs, 1, 64, 70, 'параллельных туннелей, 1–64')));

		var protoSel = E('select', { name: 'proto' });
		[['awg', 'AmneziaWG (обфусцированный)'],
		 ['awg31', 'AmneziaWG 3.1 (расширенная обфускация)'],
		 ['wg', 'WireGuard (чистый, часто режется DPI)'],
		 ['masque', 'MASQUE H3'],
		 ['masque-h2', 'MASQUE H2']].forEach(function(o) {
			var opt = E('option', { value: o[0] }, o[1]);
			if (s.proto === o[0]) opt.selected = true;
			protoSel.appendChild(opt);
		});
		sec.appendChild(f('Протокол', protoSel));
		// find-sni discovers the MASQUE transport and saves it on the router.
		// Carry it in a hidden field so a later generic save does not reset a
		// discovered H2 SNI back to plain MASQUE H3.
		self.masqueProto = s.masque_proto === 'masque-h2' ? 'masque-h2' : 'masque';
		sec.appendChild(E('input', { type: 'hidden', name: 'masque_proto', value: self.masqueProto }));
		// MASQUE SNI and its retry count are only meaningful for a MASQUE run.
		// Keep them in the DOM (find-sni writes its result here), just hidden
		// for WG/AWG so the form does not suggest unrelated settings.
		var masqueFields = E('div');
		masqueFields.appendChild(f('MASQUE SNI', E('input', {
			type: 'text', name: 'masque_sni', value: s.masque_sni || '', style: 'width:220px' })));
		masqueFields.appendChild(f('Попытки MASQUE', num('masque_attempts', s.masque_attempts || 3, 1, 20, 70)));
		var syncMasqueFields = function() {
			masqueFields.style.display = (protoSel.value || '').indexOf('masque') === 0 ? '' : 'none';
		};
		protoSel.addEventListener('change', syncMasqueFields);
		syncMasqueFields();
		sec.appendChild(masqueFields);
		sec.appendChild(f('Целевой адрес / CIDR (опционально)',
			E('input', { type: 'text', name: 'custom_target', value: s.custom_target || '', placeholder: 'IP или CIDR, через запятую' })));

		var tgChk = E('input', { type: 'checkbox', name: 'tg' });
		if (s.tg) tgChk.checked = true;
		sec.appendChild(f('', chkLabel(tgChk, ' Проверять Telegram (MTProto по всем 5 ДЦ)')));

		var tpChk = E('input', { type: 'checkbox', name: 'tun_ping' });
		if (s.tun_ping) tpChk.checked = true;
		sec.appendChild(f('', chkLabel(tpChk, ' Измерять задержку и потери внутри туннеля (TUN PING / LOSS)')));

		// Burst length for the durability check. The engine sends this many echoes
		// 200 ms apart and calls a tunnel torn if the answer stops mid-burst, so a
		// longer burst catches a DPI cut that happens seconds in - at two seconds
		// per ten echoes, per endpoint.
		var tpCountRow = num('tun_ping_count', s.tun_ping_count == null ? 10 : s.tun_ping_count,
			5, 60, 70, 'echoes в серии, 5–60: больше ловит поздние обрывы, но дольше');
		sec.appendChild(f('Эхо-пакетов (TUN PING)', tpCountRow));
		var pingTargetRow = f('Цель пинга внутри туннеля', E('input', {
			type: 'text', name: 'ping_target', value: s.ping_target || '', placeholder: 'IP или hostname'
		}));
		sec.appendChild(pingTargetRow);
		var autoI1 = E('input', { type: 'checkbox', name: 'auto_i1' });
		autoI1.checked = !!s.auto_i1;
		sec.appendChild(f('', chkLabel(autoI1, ' Авто-перебор I1 (только init packet)')));
		sec.appendChild(E('div', { 'class': 'text-muted', style: 'font-size:12px;margin:-4px 0 10px 230px' },
			'Перебирает только первый пакет. Jc/Jmin/Jmax и SNI не подбирает — для этого есть инструменты ниже.'));

		// The echo count and ping target are meaningless without the probe, and
		// the engine rejects --ping-target on its own.
		var syncTpUi = function() {
			var on = tpChk.checked;
			var inp = tpCountRow.querySelector('input');
			// Durable fixes the burst at 10 echoes, so its count stays disabled
			// even when the probe itself is on (paintPreset sets the same state).
			if (inp) inp.disabled = !on || preset === 'durable';
			tpCountRow.style.opacity = on ? '1' : '.5';
			var target = pingTargetRow.querySelector('input');
			if (target) target.disabled = !on;
			pingTargetRow.style.opacity = on ? '1' : '.5';
		};
		tpChk.addEventListener('change', syncTpUi);
		// Android's resolver turns on the burst and raises it to 10 echoes when
		// the ping target is filled. Without that the value was simply dropped.
		var targetInput = pingTargetRow.querySelector('input');
		if (targetInput) targetInput.addEventListener('change', function() {
			var countInput = tpCountRow.querySelector('input');
			var count = countInput ? parseInt(countInput.value, 10) : 0;
			if (this.value.trim()) {
				tpChk.checked = true;
				if (countInput && (!(count > 0) || count < 10)) countInput.value = '10';
				if (self.scanPreset === 'standard') self.scanPreset = 'custom';
			}
			syncTpUi();
		});
		syncTpUi();

		// --- exclusions: checkbox dropdowns, not free-text IATA entry -------
		var mkChoices = function(list) {
			var c = {};
			for (var i = 0; i < list.length; i++) c[list[i]] = list[i];
			return c;
		};

		var addSection = function(title, hint, selected, choices, placeholder, items, key) {
			var wrap = E('div', { class: 'cbi-section rrws-panel' });
			wrap.appendChild(E('h3', {}, title));
			wrap.appendChild(E('p', { class: 'text-muted', style: 'margin:2px 0 8px 0' }, hint));
			var dd = mkCheckList(selected, choices, placeholder);
			if (dd) {
				wrap.appendChild(dd.node);
				// Bind ON THE WIDGET NODE, not on the wrapper: this LuCI build fires
				// cbi-dropdown-change without bubbles, so a listener on an ancestor
				// never sees it. A listener on the node itself always does.
				dd.node.addEventListener('change', function() { self.persist(); });
				dropdowns[key] = dd;
			}
			sec.appendChild(wrap);
		};

		// Android exposes country filters but not subnet exclusion: a custom
		// target covers that need without silently overriding it.
		var countryBox = E('div', { 'class': 'cbi-section rrws-panel' });
		countryBox.appendChild(E('h3', {}, 'Фильтр по странам'));
		var countryRow = E('span', {});
		countryRow.appendChild(E('input', { type: 'text', name: 'include_countries',
			value: (s.include_countries || []).join(', '), style: 'width:150px;max-width:100%', placeholder: 'только: DE, NL' }));
		countryRow.appendChild(document.createTextNode('   '));
		countryRow.appendChild(E('input', { type: 'text', name: 'exclude_countries',
			value: (s.exclude_countries || []).join(', '), style: 'width:150px;max-width:100%', placeholder: 'исключить: RU, US' }));
		countryBox.appendChild(f('Коды стран', countryRow));
		sec.appendChild(countryBox);

		addSection('Исключить узлы', 'Эндпоинты на отмеченных узлах будут убраны из результата. Код узла — IATA-код города, где стоит сервер Cloudflare: ARN — Стокгольм, FRA — Франкфурт, AMS — Амстердам, DME — Москва.',
			s.exclude_nodes || [], mkChoices(s.nodes || []), 'Исключить узлы...', 4, 'excludeNodes');

		addSection('Только узлы', 'Оставить только эндпоинты на отмеченных узлах. Пусто — без ограничения.',
			s.include_nodes || [], mkChoices(s.nodes || []), 'Только узлы...', 4, 'includeNodes');

		// --- advanced: obfuscation ---------------------------------------
		var adv = E('div', { 'class': 'cbi-section rrws-panel' });
		adv.appendChild(E('h3', {}, 'Дополнительно: обфускация, порт, IPv6, полный перебор'));
		var advBody = E('div', {});

		// Three inputs in one row, appended one by one: E('span', {}, a, b, c)
		// keeps only `a`.
		var junkRow = E('span', {});
		junkRow.appendChild(num('jc', s.jc, 1, 128, 60));
		junkRow.appendChild(document.createTextNode(' '));
		junkRow.appendChild(num('jmin', s.jmin, 1, 1280, 70));
		junkRow.appendChild(document.createTextNode(' '));
		junkRow.appendChild(num('jmax', s.jmax, 1, 1280, 70));
		advBody.appendChild(f('Jc / Jmin / Jmax', junkRow));

		var i1Sel = E('select', { name: 'gen_i1' });
		[['', '(не генерировать)'], ['quic', 'QUIC'], ['dns', 'DNS'], ['sip', 'SIP'],
		 ['stun', 'STUN'], ['random', 'случайный']].forEach(function(o) {
			var opt = E('option', { value: o[0] }, o[1]);
			if ((s.gen_i1 || '') === o[0]) opt.selected = true;
			i1Sel.appendChild(opt);
		});
		advBody.appendChild(f('Генерировать I1', i1Sel));
		// max-width alongside width: on a phone a fixed 280/380px input is wider
		// than the screen and gave the whole page a horizontal scrollbar. The
		// max-width lets it shrink and the width in px keeps the desktop look.
		advBody.appendChild(f('I1-sni (хост для маскировки)',
			E('input', { type: 'text', name: 'i1_sni', style: 'width:280px;max-width:100%', value: s.i1_sni || '' })));
		advBody.appendChild(f('Свой I1',
			E('input', { type: 'text', name: 'i1', style: 'width:380px;max-width:100%', value: s.i1 || '', placeholder: '(по умолчанию — встроенный)' })));
		var awg31Fields = [
			['padding', 'ContentPaddingAddition', '--padding'],
			['rekey_after', 'RekeyAfterTime', '--rekey-after'],
			['rekey_timeout', 'RekeyTimeout', '--rekey-timeout'],
			['reject_after', 'RejectAfterTime', '--reject-after'],
			['keepalive_timeout', 'KeepaliveTimeout', '--keepalive-timeout'],
			['max_handshakes', 'MaxHandshakeAttempts', '--max-handshakes']
		];
		var awg31Box = E('div', {});
		awg31Box.appendChild(E('h4', {}, 'Параметры AmneziaWG 3.1'));
		awg31Fields.forEach(function(p) {
			// Padding always has an effective value (the engine default), so
			// show it instead of an empty field that contradicts the export.
			var value = s['awg31_' + p[0]] || (p[0] === 'padding' ? '16-128' : '');
			awg31Box.appendChild(f(p[1], E('input', {
				type: 'text', name: 'awg31_' + p[0],
				value: value,
				placeholder: 'по умолчанию движка'
			})));
		});
		var disableCookiesChk = E('input', { type: 'checkbox', name: 'awg31_disable_cookies' });
		disableCookiesChk.checked = !!s.awg31_disable_cookies;
		awg31Box.appendChild(f('', chkLabel(disableCookiesChk, ' Отключить cookie-ответы')));
		var randomTrailersChk = E('input', { type: 'checkbox', name: 'awg31_random_trailers' });
		randomTrailersChk.checked = s.awg31_random_trailers == null ? true : !!s.awg31_random_trailers;
		awg31Box.appendChild(f('', chkLabel(randomTrailersChk, ' Случайные trailers')));
		var updateAwg31 = function() {
			var on = protoSel.value === 'awg31';
			awg31Box.style.display = on ? '' : 'none';
			randomTrailersChk.disabled = !on;
			disableCookiesChk.disabled = !on;
		};
		protoSel.addEventListener('change', updateAwg31);
		updateAwg31();
		advBody.appendChild(awg31Box);
		var syncAWGFields = function() {
			var on = protoSel.value === 'awg' || protoSel.value === 'awg31';
			junkRow.style.opacity = on ? '1' : '.5';
			junkRow.querySelectorAll('input').forEach(function(input) { input.disabled = !on; });
			i1Sel.disabled = !on;
			var i1Input = sec.querySelector('[name="i1"]');
			var i1SniInput = sec.querySelector('[name="i1_sni"]');
			var autoI1Input = sec.querySelector('[name="auto_i1"]');
			if (i1Input) i1Input.disabled = !on;
			if (i1SniInput) i1SniInput.disabled = !on;
			if (autoI1Input) autoI1Input.disabled = !on;
		};
		protoSel.addEventListener('change', syncAWGFields);
		syncAWGFields();
		var portRow = f('Только порт', num('port', s.port, 0, 65535, 90, '0 — искать автоматически; иначе 1–65535'));
		var portInput = portRow.querySelector('input');
		var sweepSel = E('select', { name: 'sweep_ports' });
		[['', 'Без перебора портов'], ['open', 'Все доступные порты'], ['all', 'Все известные порты (медленно)']].forEach(function(o) {
			var opt = E('option', { value: o[0] }, o[1]);
			opt.selected = (s.sweep_ports || '') === o[0];
			sweepSel.appendChild(opt);
		});
		var sweepRow = f('Перебор портов', sweepSel);
		advBody.appendChild(portRow);
		advBody.appendChild(sweepRow);
		// Android clears the fixed port when a sweep is chosen and hides both
		// controls for MASQUE. Keep the same invariants here: a stale value in
		// the settings must not silently change the search.
		var syncPortFields = function() {
			var masque = (protoSel.value || '').indexOf('masque') === 0;
			if (masque) {
				sweepSel.value = '';
				if (portInput) portInput.value = '0';
			} else if (sweepSel.value && portInput) {
				portInput.value = '0';
			}
			sweepRow.style.display = masque ? 'none' : '';
			portRow.style.display = (masque || sweepSel.value) ? 'none' : '';
		};
		protoSel.addEventListener('change', syncPortFields);
		sweepSel.addEventListener('change', syncPortFields);
		syncPortFields();

		var fullChk = E('input', { type: 'checkbox', name: 'full' });
		if (s.full) fullChk.checked = true;
		advBody.appendChild(f('', chkLabel(fullChk, ' Полный перебор (все 256 адресов на подсеть — очень долго)')));

		var ipv6Chk = E('input', { type: 'checkbox', name: 'ipv6' });
		if (s.ipv6) ipv6Chk.checked = true;
		advBody.appendChild(f('', chkLabel(ipv6Chk, ' Использовать IPv6-пул')));

		adv.appendChild(advBody);
		sec.appendChild(adv);

		// --- speed test section -------------------------------------------
		var spSection = E('div', { 'class': 'cbi-section rrws-panel' });
		spSection.appendChild(E('h3', {}, 'Тест скорости'));
		spSection.appendChild(E('p', { 'class': 'text-muted', style: 'margin:2px 0 8px 0' },
			'Замер download внутри туннеля, по одному эндпоинту за раз. Как в Android: отдельный ' +
			'переключатель плюс автоматический запуск при выборе «Лучший по скорости».'));

		var speedChk = E('input', { type: 'checkbox', name: 'speed' });
		speedChk.checked = !!s.speed || (s.best_by || 'ping') === 'speed';
		spSection.appendChild(f('', chkLabel(speedChk, ' Измерять скорость внутри туннеля')));

		spSection.appendChild(f('MTU', num('mtu', s.mtu == null ? 1280 : s.mtu, 576, 1500, 80,
			'1280 — рекомендуемое; 0 — не указывать MTU в конфиге', true)));
		spSection.appendChild(f('DNS (через запятую)', E('input', {
			type: 'text', name: 'dns', value: s.dns || '', placeholder: 'по умолчанию Cloudflare'
		})));
		var bestBySel = E('select', { name: 'best_by' });
		[['ping', 'Пинг'], ['speed', 'Скорость']].forEach(function(o) {
			var opt = E('option', { value: o[0] }, o[1]);
			opt.selected = (s.best_by || 'ping') === o[0];
			bestBySel.appendChild(opt);
		});
		spSection.appendChild(f('Выбирать лучший по', bestBySel));
		// Required by the ranking choice: the switch is checked and locked,
		// exactly like the Android screen's speedTest when bestBy == speed.
		var syncSpeed = function() {
			if (bestBySel.value === 'speed') speedChk.checked = true;
			speedChk.disabled = bestBySel.value === 'speed';
		};
		bestBySel.addEventListener('change', syncSpeed);
		syncSpeed();

		sec.appendChild(spSection);

		// --- buttons ------------------------------------------------------
		var startBtn = E('button', { 'class': 'btn cbi-button cbi-button-apply' }, 'Найти тоннели');
		var stopBtn = E('button', { 'class': 'btn cbi-button cbi-button-reset', style: 'margin-left:8px' }, 'Остановить');
		stopBtn.disabled = true;

		startBtn.addEventListener('click', function() {
			self.collectAndSave().then(function() {
				startBtn.disabled = true;
				stopBtn.disabled = false;
				self.setAccountActionsEnabled(false);
				callScanStart().then(function(r) {
					if (r && r.error) {
						ui.addNotification(null, E('p', {}, r.error), 'error');
						startBtn.disabled = false;
						stopBtn.disabled = true;
						self.setAccountActionsEnabled(true);
						return;
					}
					self.pollScan();
				}, function() {
					startBtn.disabled = false;
					stopBtn.disabled = true;
					// No poll starts on a rejected launch, but the account buttons
					// were already locked above - unlock them here as well.
					self.setAccountActionsEnabled(true);
				});
			});
		});

		stopBtn.addEventListener('click', function() {
			callScanStop().then(function() { self.pollScan(); });
		});

		var btnRow = E('div', { style: 'margin:14px 0' });
		btnRow.appendChild(startBtn);
		btnRow.appendChild(stopBtn);
		// The scan actions go below the settings and tools, as in the Android
		// form, instead of sitting above everything they control.

		// These are the Android app's Tools functions and stay available all
		// the time: neither command depends on the protocol chosen for the
		// ordinary scan (find-junk is always AWG, find-sni takes its MASQUE
		// transport from "Протокол" above), so disabling them was wrong.
		var toolsBox = E('div', { 'class': 'cbi-section rrws-panel', style: 'margin:14px 0' });
		toolsBox.appendChild(E('h3', {}, 'Инструменты подбора обфускации'));
		toolsBox.appendChild(E('p', { 'class': 'text-muted', style: 'font-size:13px;margin:4px 0 10px' },
			'Доступны всегда, независимо от выбранного протокола. Подбирают параметры, которые проходят через сеть, ' +
			'и сохраняют результат в форму; обычный скан после этого запускается вручную.'));
		var toolsRow = E('div', { style: 'display:flex;gap:8px;flex-wrap:wrap' });
		var junkBtn = E('button', { 'class': 'btn cbi-button' }, 'Найти AWG-параметры');
		junkBtn.title = 'Подбор Jc/Jmin/Jmax и I1 для AmneziaWG (аналог find-junk)';
		junkBtn.addEventListener('click', function() {
			self.collectAndSave().then(function() {
				callFindJunk().then(function(r) {
					if (r && r.error) ui.addNotification(null, E('p', {}, r.error), 'error');
					else self.pollTool('find-junk');
				});
			});
		});
		toolsRow.appendChild(junkBtn);
		var sniBtn = E('button', { 'class': 'btn cbi-button' }, 'Найти MASQUE SNI');
		sniBtn.title = 'Подбор SNI для MASQUE H3/H2 (аналог find-sni)';
		sniBtn.addEventListener('click', function() {
			self.collectAndSave().then(function() {
				callFindSNI().then(function(r) {
					if (r && r.error) ui.addNotification(null, E('p', {}, r.error), 'error');
					else self.pollTool('find-sni');
				});
			});
		});
		toolsRow.appendChild(sniBtn);
		var stopToolBtn = E('button', { 'class': 'btn cbi-button cbi-button-reset' }, 'Остановить подбор');
		stopToolBtn.disabled = true;
		stopToolBtn.addEventListener('click', function() {
			callStopTool().then(function() { stopToolBtn.disabled = true; });
		});
		toolsRow.appendChild(stopToolBtn);
		this.stopToolBtn = stopToolBtn;
		// The row was built separately; without this append the panel showed
		// only its heading and description, with no buttons at all.
		toolsBox.appendChild(toolsRow);

		// Live view of the running search: status, indeterminate bar and the
		// engine's own lines (attempt number, SNI, x/y probes).
		var toolStatusEl = E('div', { style: 'margin-top:10px;font-size:13px;color:#bbb;display:none' });
		var toolBar = E('div', { 'class': 'rrws-tool-bar',
			style: 'height:6px;background:#333;border-radius:4px;overflow:hidden;margin-top:6px;display:none' },
			E('div', { style: 'height:100%;width:35%;background:#4a8' }));
		var toolLog = E('pre', { 'class': 'rrws-tool-log',
			style: 'display:none;max-height:170px;overflow:auto;font-size:12px;margin:8px 0 0' });
		toolsBox.appendChild(toolStatusEl);
		toolsBox.appendChild(toolBar);
		toolsBox.appendChild(toolLog);
		this.toolStatusEl = toolStatusEl;
		this.toolBarEl = toolBar;
		this.toolLogEl = toolLog;
		this.toolsWrap = null;
		sec.appendChild(toolsBox);
		sec.appendChild(btnRow);

		// --- progress -----------------------------------------------------
		var bar = E('div', { style: 'height:8px;background:#333;border-radius:4px;overflow:hidden;display:none' },
			E('div', { style: 'height:100%;width:0%;background:#4a8;transition:width .3s' }));
		var barInner = bar.firstChild;
		var statusLine = E('div', { style: 'margin:8px 0;color:#bbb' }, 'Готово.');
		sec.appendChild(bar);
		sec.appendChild(statusLine);
		this.barEl = bar;
		this.barInner = barInner;
		this.statusEl = statusLine;
		this.startBtn = startBtn;
		this.findJunkBtn = junkBtn;
		this.findSniBtn = sniBtn;
		this.stopBtn = stopBtn;

		// --- results ------------------------------------------------------
		var resBox = E('div', { id: 'rrws-results' });
		sec.appendChild(resBox);
		this.resultsEl = resBox;
		this.renderResults(res0);

		// Persist on ANY field change, not only on the exclusion lists. Without
		sec.addEventListener('change', function(ev) {
			var t = ev.target;
			if (!t || !t.name) return;                    // dropdown rows have no name
			// Editing a field owned by a scan type turns it into a custom run,
			// so the stored preset cannot claim settings it no longer describes.
			if (t.name === 'sample' || t.name === 'tun_ping' ||
			    t.name === 'tun_ping_count' || t.name === 'full')
				self.scanPreset = 'custom';
			self.persist();
		});
		sec.addEventListener('blur', function(ev) {
			var t = ev.target;
			if (t && t.name && t.tagName === 'INPUT') self.persist();
		}, true);

		paintPreset();
		syncTpUi();
		return sec;
	},

	pollTool: function(kind) {
		var self = this;
		// A running search has to be visible even if the block was collapsed.
		if (this.toolsWrap) this.toolsWrap.open = true;
		if (this.stopToolBtn) this.stopToolBtn.disabled = false;
		var label = kind === 'find-junk' ? 'Поиск AWG-параметров' : 'Поиск MASQUE SNI';
		var showTool = function(st) {
			if (self.toolStatusEl) {
				self.toolStatusEl.style.display = '';
				self.toolStatusEl.textContent = label + (st && st.running ? ' — идёт поиск…' : ' — завершение…');
			}
			if (self.toolBarEl) self.toolBarEl.style.display = '';
			if (self.toolLogEl && st && st.log) {
				self.toolLogEl.style.display = '';
				// The full log lives on the router. Show only the last few lines
				// here — the current attempt and probe count are what matters.
				var lines = st.log.split('\n');
				self.toolLogEl.textContent = lines.slice(-10).join('\n');
			}
		};
		var hideTool = function() {
			if (self.toolStatusEl) self.toolStatusEl.style.display = 'none';
			if (self.toolBarEl) self.toolBarEl.style.display = 'none';
			if (self.toolLogEl) self.toolLogEl.style.display = 'none';
		};
		showTool({ running: true });
		// setsid has not written the pidfile yet when the first tick lands, so a
		// fresh tool can look "not running" and be mistaken for a finished one.
		var sawRunning = false;
		var startedAt = Date.now();
		var GRACE_MS = 15000;
		var tick = function() {
			return callToolStatus().then(function(st) {
				showTool(st);
				if (st && st.running) {
					sawRunning = true;
					return;
				}
				if (!sawRunning && (Date.now() - startedAt) <= GRACE_MS) return;
				L.Poll.remove(tick);
				hideTool();
				if (self.stopToolBtn) self.stopToolBtn.disabled = true;
				callToolResult().then(function(r) {
					var data = r && r.result;
					if (data && data.error) ui.addNotification(null, E('p', {}, data.error), 'error');
					else if (data && kind === 'find-junk' && data.junk)
						(function() {
							var root = document.querySelector('.cbi-map');
							var junk = data.junk;
							[['jc', junk.jc], ['jmin', junk.jmin], ['jmax', junk.jmax], ['i1', junk.i1 || '']].forEach(function(p) {
								var input = root && root.querySelector('[name="' + p[0] + '"]');
								if (input) input.value = p[1];
							});
							// The result is a concrete init packet: drop the generator
							// and auto-I1, otherwise the next scan sends -gen-i1 and
							// -i1 together and the engine refuses to start.
							var gen = root && root.querySelector('[name="gen_i1"]');
							if (gen) gen.value = '';
							var auto = root && root.querySelector('[name="auto_i1"]');
							if (auto) auto.checked = false;
							callSaveSettings({ jc: junk.jc, jmin: junk.jmin, jmax: junk.jmax,
								i1: junk.i1 || '', gen_i1: '', auto_i1: false });
							ui.addNotification(null, E('p', {}, 'Найдены AWG-параметры: Jc=' + junk.jc + ', Jmin=' +
								junk.jmin + ', Jmax=' + junk.jmax + '. Они сохранены.'), 'info');
						})();
					else if (data && kind === 'find-sni' && data.sni)
						(function() {
							var root = document.querySelector('.cbi-map');
							var sniInput = root && root.querySelector('[name="masque_sni"]');
							var protoInput = root && root.querySelector('[name="masque_proto"]');
							if (sniInput) sniInput.value = data.sni.sni || '';
							// Remember the discovered transport for subsequent saves,
							// including ones made while scanning with another protocol.
							self.masqueProto = data.sni.protocol === 'masque-h2' ? 'masque-h2' : 'masque';
							if (protoInput) protoInput.value = self.masqueProto;
							callSaveSettings({ masque_sni: data.sni.sni || '', masque_proto: self.masqueProto });
							ui.addNotification(null, E('p', {}, 'MASQUE SNI: ' + data.sni.sni + ' (' +
								data.sni.protocol + '). Параметр сохранён.'), 'info');
						})();
					// A successful search already has a short notification above.
					// Dumping the whole engine log as a second popup added nothing
					// but noise. Only a crashed run (no JSON at all) needs the
					// tail of the log to explain what went wrong.
					if (!data && r && r.log && r.log.trim()) {
						var tail = r.log.slice(-1200);
						ui.addNotification(null, E('pre', { style: 'max-height:200px;overflow:auto' }, tail), 'error');
					}
				});
			});
		};
		L.Poll.add(tick, 2);
	},

	// Read the form, persist it, and keep the exclusion checkboxes in sync.
	collectAndSave: function() {
		var self = this;
		var root = document.querySelector('.cbi-map');
		if (!root) return Promise.resolve();
		var g = function(n) { var e = root.querySelector('[name="' + n + '"]'); return e ? e.value : null; };
		var c = function(n) { var e = root.querySelector('[name="' + n + '"]'); return e ? e.checked : false; };
		var countries = function(name) {
			return (g(name) || '').split(',').map(function(s) { return s.trim().toUpperCase(); })
				.filter(function(s) { return s.length > 0; });
		};

		var payload = {
			preset: self.scanPreset || 'standard',
			sample: parseInt(g('sample'), 10) || 0,
			timeout: parseInt(g('timeout'), 10) || 3,
			jobs: parseInt(g('jobs'), 10) || 8,
			port: parseInt(g('port'), 10) || 0,
			jc: parseInt(g('jc'), 10) || 0,
			jmin: parseInt(g('jmin'), 10) || 0,
			jmax: parseInt(g('jmax'), 10) || 0,
			proto: g('proto') || 'awg',
			// Only the main protocol selector is an explicit transport change;
			// otherwise keep the value find-sni discovered (H2 included).
			masque_proto: (g('proto') || '').indexOf('masque') === 0
				? g('proto') : (g('masque_proto') || self.masqueProto || 'masque'),
			masque_sni: g('masque_sni') || '',
			masque_attempts: parseInt(g('masque_attempts'), 10) || 3,
			custom_target: g('custom_target') || '',
			auto_i1: c('auto_i1'),
			awg31_disable_cookies: c('awg31_disable_cookies'),
			awg31_random_trailers: c('awg31_random_trailers'),
			mtu: parseInt(g('mtu'), 10) || 0,
			dns: g('dns') || '',
			best_by: g('best_by') || 'ping',
			sweep_ports: g('sweep_ports') || '',
			ping_target: g('ping_target') || '',
			awg31_padding: g('awg31_padding') || '',
			awg31_rekey_after: g('awg31_rekey_after') || '',
			awg31_rekey_timeout: g('awg31_rekey_timeout') || '',
			awg31_reject_after: g('awg31_reject_after') || '',
			awg31_keepalive_timeout: g('awg31_keepalive_timeout') || '',
			awg31_max_handshakes: g('awg31_max_handshakes') || '',
			gen_i1: g('gen_i1') || '',
			i1: g('i1') || '',
			i1_sni: g('i1_sni') || '',
			tg: c('tg'),
			tun_ping: c('tun_ping'),
			tun_ping_count: parseInt(g('tun_ping_count'), 10) || 10,
			full: c('full'), ipv6: c('ipv6'),
			// An explicit switch, or the ranking choice that requires it.
			speed: c('speed') || (g('best_by') || 'ping') === 'speed',
			exclude_nodes: checkListValues(dropdowns.excludeNodes),
			include_nodes: checkListValues(dropdowns.includeNodes),
			include_countries: countries('include_countries'),
			exclude_countries: countries('exclude_countries'),
		};
		// A silently-empty payload here means the widget registry was not filled:
		// log it so a future regression is visible instead of looking like a
		// successful save.
		// Empty exclusion lists are a perfectly valid user choice. Only warn
		// when the dropdown widgets were never registered at all.
		if (window.console && (!dropdowns.excludeNodes || !dropdowns.includeNodes))
			console.warn('rrws: saving before the node widgets were created', payload);
		return callSaveSettings(payload);
	},

	persist: function() {
		// Surface failures: a rejection here used to vanish silently, leaving the
		// UI showing a selection that was never saved.
		var self = this;
		try {
			var p = this.collectAndSave();
			if (p && p.then) p.then(null, function(e) {
				if (window.console) console.error('rrws persist failed:', e);
			});
		} catch (e) {
			if (window.console) console.error('rrws persist threw:', e);
		}
	},

	resumeScan: function() {
		var self = this;
		callScanStatus().then(function(st) {
			if (st && st.running) {
				if (self.startBtn) self.startBtn.disabled = true;
				if (self.stopBtn) self.stopBtn.disabled = false;
				self.setAccountActionsEnabled(false);
				self.pollScan();
			} else if (st && st.phase === 'done') {
				self.refreshConf().then(function() {
					callScanResult().then(function(r) { self.renderResults(r); });
				});
			}
		});
	},

	// The .conf builder keeps its account data in a module global. A scan can
	// finish long after the page loaded, with a different protocol and freshly
	// generated I1/junk parameters, so refresh it before rendering the result:
	// otherwise "Скачать .conf" describes the previous run.
	refreshConf: function() {
		return callConfBase().then(function(c) {
			if (c) fmt.setConf(c);
		}, function() {});
	},

	pollScan: function() {
		var self = this;
		// Start, stop and resume all call this. The queue keeps the old task
		// alive after a second Poll.add, so cancel it first: otherwise two
		// ticks race and only the newer one can ever be removed.
		if (self.scanPollFn) {
			L.Poll.remove(self.scanPollFn);
			self.scanPollFn = null;
		}
		// A scan that has just been launched has not written its pidfile yet, so
		var sawRunning = false;
		var startedAt = Date.now();
		var GRACE_MS = 15000;

		// One task in LuCI's poll queue, removed when the run is over. remove()
		// takes the callback function, not a handle (add() only answers bool).
		var tick = function() {
			return callScanStatus().then(function(st) {
				if (!st) return;
				self.showStatus(st);

				if (st.running) sawRunning = true;

				var graceOver = (Date.now() - startedAt) > GRACE_MS;
				if (st.running || (!sawRunning && !graceOver)) return;

				L.Poll.remove(tick);
				if (self.scanPollFn === tick) self.scanPollFn = null;
				if (self.startBtn) self.startBtn.disabled = false;
				if (self.stopBtn) self.stopBtn.disabled = true;
				self.refreshConf().then(function() {
					callScanResult().then(function(r) { self.renderResults(r); });
				});
			}, function() { /* a failed round is retried on the next one */ });
		};
		this.scanPollFn = tick;
		L.Poll.add(tick, 2);
	},

	showStatus: function(st) {
		if (!this.barEl) return;
		var phaseName = {
			starting: 'Запуск...', phase1: 'Фаза 1: поиск доступных портов',
			phase2: 'Фаза 2: проверка туннелей',
			speed: 'Тест скорости', done: 'Готово', idle: 'Ожидание'
		}[st.phase] || st.phase;

		if (st.running) {
			this.barEl.style.display = 'block';
			this.barInner.style.width = (st.percent || 0) + '%';
			var extra = '';
			if (st.total > 0) extra = ' ' + st.done + ' из ' + st.total;
			// While a scan is live the engine has not written its result file yet,
			// so "рабочих: 0" was not a count of anything - it was missing data,
			// shown beside a result list still displaying the PREVIOUS run. Report
			// only what is actually known: how far the run has got.
			this.statusEl.textContent = phaseName + extra;
		} else {
			this.barEl.style.display = 'none';
			// Without this the line kept the last in-flight text ("Фаза 2 … 69 из
			// 70") after the run had finished, so a completed scan still looked
			// like it was mid-phase.
			this.statusEl.textContent = 'Готово.';
		}

		// Account actions are locked while a scan runs: registering or deleting
		// the account mid-scan swaps the keys the running engine is using, and
		// deleting it removes the file an in-flight run reads.
		this.setAccountActionsEnabled(!st.running);
	},

	// Enable/disable the account buttons, leaving a re-registration that is
	// already in progress alone (pollRegistration owns that state).
	setAccountActionsEnabled: function(on) {
		var btn = this.regBtn;
		if (btn && btn.textContent !== 'Регистрация...') {
			btn.disabled = !on;
			btn.style.opacity = on ? '' : '.5';
		}
		if (this.delBtn) {
			this.delBtn.disabled = !on;
			this.delBtn.style.opacity = on ? '' : '.5';
		}
	},

	renderResults: function(res) {
		// Rendering lives in view/rrws/results.js; this delegates with the view
		// itself so the module can reach the container and re-render.
		return resultsView.renderResults(this, res);
	},

	renderLog: function() {
		var self = this;
		var sec = E('div', { 'class': 'cbi-section rrws-panel' });
		var det = E('details', { 'class': 'rrws-disclosure' });
		det.appendChild(E('summary', {}, 'Логи'));

		// One merged log, in chronological order, like a chat: the backend
		var logWrap = E('div', { style: 'margin-top:8px' });
		var pre = E('pre', {
			style: 'height:320px;overflow:auto;font-size:11px;white-space:pre-wrap;padding:8px;margin:0;border-radius:3px'
		}, '...');
		logWrap.appendChild(pre);
		det.appendChild(logWrap);

		var controls = E('div', { style: 'margin-top:8px;display:flex;align-items:center;gap:14px;flex-wrap:wrap' });

		// Auto-refresh and auto-scroll are separate on purpose: reading back
		// through a long log while it keeps jumping to the bottom is impossible,
		// so turning the first off must not force the second.
		var autoRefreshChk = E('input', { type: 'checkbox' });
		if (self.logAutoRefresh !== false) autoRefreshChk.checked = true;
		// chkLabel, not E('label', {}, box, text): LuCI's E() keeps only its first
		// child, which rendered both switches without their captions.
		controls.appendChild(chkLabel(autoRefreshChk, 'Автообновление'));
		controls.lastChild.style.display = 'flex';
		controls.lastChild.style.alignItems = 'center';
		controls.lastChild.style.gap = '6px';
		controls.lastChild.style.cursor = 'pointer';

		var autoScrollChk = E('input', { type: 'checkbox' });
		if (self.logAutoScroll !== false) autoScrollChk.checked = true;
		controls.appendChild(chkLabel(autoScrollChk, 'Автопрокрутка'));
		controls.lastChild.style.display = 'flex';
		controls.lastChild.style.alignItems = 'center';
		controls.lastChild.style.gap = '6px';
		controls.lastChild.style.cursor = 'pointer';

		var clearBtn = E('button', { 'class': 'btn cbi-button', style: 'margin-left:auto' }, 'Очистить');
		clearBtn.addEventListener('click', function() {
			callScanLogClear().then(function() {
				pre.textContent = '';
				self.logSeen = '';
			});
		});
		controls.appendChild(clearBtn);
		det.appendChild(controls);

		sec.appendChild(det);
		this.logPane = pre;
		this.logAutoRefreshChk = autoRefreshChk;
		this.logAutoScrollChk = autoScrollChk;
		this.logSeen = '';
		return sec;
	},

	// The merged log is rebuilt server-side in timestamp order, so a line can
	updateLog: function(el, text) {
		if (text === this.logSeen) return;
		this.logSeen = text;
		var atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 30;
		var keep = el.scrollTop;
		el.textContent = text;
		if (this.logAutoScrollChk && this.logAutoScrollChk.checked && atBottom) {
			el.scrollTop = el.scrollHeight;
		} else {
			// Not following: keep the reader where they were.
			el.scrollTop = keep;
		}
	},

	startLogAutoRefresh: function() {
		var self = this;
		// A permanent task in LuCI's poll queue; the gates decide per tick, so
		// the switches keep working without re-registering anything. remove()
		// takes the callback function, not a handle.
		var tick = function() {
			// Only while visible and only when asked: a background tab polling a
			// 2-core router every 3s is wasted work.
			if (document.visibilityState === 'visible' &&
			    self.logAutoRefreshChk && self.logAutoRefreshChk.checked) {
				return callScanLog().then(function(l) {
					if (!l || !self.logPane) return;
					self.updateLog(self.logPane, l.merged || '');
				});
			}
		};
		if (this.logPollFn) L.Poll.remove(this.logPollFn);
		this.logPollFn = tick;
		L.Poll.add(tick, 3);
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
