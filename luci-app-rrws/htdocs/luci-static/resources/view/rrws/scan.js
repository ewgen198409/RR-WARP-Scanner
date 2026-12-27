'use strict';
'require view';
'require view.rrws.rpc as rrwsRpc';
'require view.rrws.notify as rrwsNotify';
'require view.rrws.format as fmt';
'require view.rrws.widgets as wdg';
'require view.rrws.css as rrwsCss';
'require view.rrws.results as resultsView';
'require view.rrws.socksreport as socksReport';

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
var callSocksStatus   = rrwsRpc.callSocksStatus;
var callStartSocks    = rrwsRpc.callStartSocks;
var callStopSocks     = rrwsRpc.callStopSocks;
var callSocksTest     = rrwsRpc.callSocksTest;
var notify            = rrwsNotify.show;

var mkCheckList     = wdg.mkCheckList;
var checkListValues = wdg.checkListValues;
var chkLabel        = wdg.chkLabel;
var copyText        = fmt.copyText;

var versionText = '?';

// [url, human label]: speed presets use bodies large enough (>8 KB) for curl's
// throughput number to be meaningful, quick checks use lightweight 204/404s.
var SOCKS_URLS = [
	['https://www.cloudflare.com/cdn-cgi/trace', 'Выход, узел и страна (Cloudflare)'],
	['https://speed.cloudflare.com/__down?bytes=1000000', 'Скорость: Cloudflare (1 МБ)'],
	['https://www.youtube.com/results?search_query=cloudflare', 'Скорость: YouTube (~1,8 МБ)'],
	['https://t.me/s/telegram', 'Скорость: Telegram (~125 КБ)'],
	['https://www.youtube.com/generate_204', 'YouTube: доступ (204)'],
	['https://www.youtube.com', 'YouTube: главная (~0,9 МБ)'],
	['https://api.telegram.org/getMe', 'Telegram API: доступ (404 без токена)'],
	['https://t.me', 'Telegram: веб (302)'],
	['https://ipinfo.io/json', 'IP и геолокация'],
	['https://www.google.com/generate_204', 'Google: доступ (204)'],
	['https://api.ipify.org', 'Внешний IP'],
	['https://speed.cloudflare.com/meta', 'Данные Cloudflare (иногда 403)']
];
var SOCKS_DEFAULT_URL = SOCKS_URLS[0][0];

// Covers exit/geo, real throughput on three services, and quick YouTube /
// Telegram reachability. Each URL is a separate bounded call (8s max).
var SOCKS_SUITE = [
	SOCKS_URLS[0][0], SOCKS_URLS[1][0], SOCKS_URLS[2][0],
	SOCKS_URLS[3][0], SOCKS_URLS[4][0], SOCKS_URLS[6][0]
];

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
					notify(E('p', {}, r.error), 'error');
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
		// A numeric/text field with REAL validation. min/max alone are only a
		// browser hint: we block the launch while any field is invalid.
		var invalidFields = [];
		var updateActions = function() {
			// Hidden fields (AWG31 inputs under a non-AWG31 protocol) must not
			// block a run on values that are not used by it.
			var bad = invalidFields.some(function(inp) { return inp.offsetParent !== null; });
			if (self.startBtn) self.startBtn.disabled = bad;
			if (self.findJunkBtn) self.findJunkBtn.disabled = bad;
			if (self.findSniBtn) self.findSniBtn.disabled = bad;
			if (self.syncSocksUi) self.syncSocksUi();
		};
		var setFieldError = function(inp, err, msg) {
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
			updateActions();
		};
		var watchField = function(inp, err, check) {
			var run = function() { setFieldError(inp, err, check(String(inp.value).trim())); };
			// 'input' so the error clears as soon as the value becomes valid, and
			// so a user typing "999" sees the problem before pressing anything.
			inp.addEventListener('input', run);
			inp.addEventListener('change', run);
			window.setTimeout(run, 0);
			return run;
		};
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

			watchField(inp, err, function(raw) {
				if (raw === '') return 'Укажите значение (' + min + '–' + max + ').';
				if (!/^-?\d+$/.test(raw)) return 'Только целое число.';
				var n = parseInt(raw, 10);
				if (n < min && !(allowZero && n === 0)) return 'Минимум ' + min + '.';
				if (n > max) return 'Максимум ' + max + '.';
				return '';
			});
			return row;
		};
		// Validators shared with the engine's flag checks (flags.go / pools.go).
		var isIPv4 = function(v) {
			var m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(v);
			if (!m) return false;
			for (var i = 1; i <= 4; i++) if (parseInt(m[i], 10) > 255) return false;
			return true;
		};
		var isIPv6 = function(v) {
			return v.indexOf(':') >= 0 && /^[0-9a-fA-F:.]+$/.test(v) &&
				(v.match(/:/g) || []).length >= 2;
		};
		var isIP = function(v) { return isIPv4(v) || isIPv6(v); };
		var checkDNS = function(raw) {
			if (!raw) return '';
			var items = raw.split(',');
			for (var i = 0; i < items.length; i++) {
				var v = items[i].trim();
				if (!isIP(v)) return 'DNS: только IP-адреса через запятую (не домены).';
			}
			return '';
		};
		var checkTarget = function(raw) {
			if (!raw) return '';
			var items = raw.split(','), family = '';
			for (var i = 0; i < items.length; i++) {
				var v = items[i].trim();
				var slash = v.indexOf('/');
				var addr = slash < 0 ? v : v.slice(0, slash);
				var v4 = isIPv4(addr), v6 = isIPv6(addr);
				if (!v4 && !v6) return 'Цель: IP или CIDR, через запятую.';
				var f = v4 ? '4' : '6';
				if (family && family !== f) return 'Цель: не смешивайте IPv4 и IPv6 в одном скане.';
				family = f;
				if (slash >= 0) {
					var bits = v.slice(slash + 1);
					if (!/^\d+$/.test(bits)) return 'Цель: неверная маска CIDR.';
					if (v4 && parseInt(bits, 10) < 20) return 'Цель IPv4: маска /20 или уже.';
					if (parseInt(bits, 10) > (v4 ? 32 : 128)) return 'Цель: маска CIDR слишком большая.';
				}
			}
			return '';
		};
		var checkPingTarget = function(raw) {
			if (!raw) return '';
			if (isIP(raw)) return '';
			if (/^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$/.test(raw)) return '';
			return 'Цель пинга: IP-адрес или hostname.';
		};
		var checkRange = function(raw) {
			if (!raw) return '';
			var m = /^(\d+)(?:-(\d+))?$/.exec(raw);
			if (!m) return 'Нужно число N или диапазон MIN-MAX.';
			if (m[2] != null && parseInt(m[1], 10) > parseInt(m[2], 10))
				return 'MIN не должен быть больше MAX.';
			return '';
		};
		var textVal = function(name, val, w, hint, check, placeholder) {
			var row = E('div', { style: 'display:inline-block;vertical-align:top' });
			var inp = E('input', {
				type: 'text', name: name, value: val == null ? '' : val,
				style: 'width:' + (w || 220) + 'px;max-width:100%',
				placeholder: placeholder || ''
			});
			var err = E('div', {
				style: 'color:#e05a5a;font-size:11px;margin-top:2px;display:none;max-width:320px'
			});
			row.appendChild(inp);
			if (hint) row.appendChild(E('div', { style: 'color:#777;font-size:11px;margin-top:2px' }, hint));
			row.appendChild(err);
			watchField(inp, err, check);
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
			// The engine turns -P on whenever -ping-target is set; mirror that
			// so the checkbox never claims "off" while the run measures it.
			var targetEl = sec.querySelector('[name="ping_target"]');
			setVal('tun_ping', id !== 'standard' || !!(targetEl && targetEl.value.trim()));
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
		 ['masque', 'MASQUE (QUIC / H3, -p masque)'],
		 ['masque-h2', 'MASQUE H2 (TCP / H2, -p masque-h2)']].forEach(function(o) {
			var opt = E('option', { value: o[0] }, o[1]);
			if (s.proto === o[0]) opt.selected = true;
			protoSel.appendChild(opt);
		});
		sec.appendChild(f('Протокол', protoSel));
		var wgWarn = E('div', {
			style: 'display:none;color:#e05a5a;font-size:12px;margin:-6px 0 10px 230px'
		}, 'Чистый WireGuard часто блокируется DPI: фаза 1 может не найти ни одного порта. ' +
		   'Для этой сети используйте AmneziaWG 3.1 (или AmneziaWG).');
		sec.appendChild(wgWarn);
		// find-sni discovers the MASQUE transport and saves it on the router.
		// Carry it in a hidden field so a later generic save does not reset a
		// discovered H2 SNI back to the base MASQUE (QUIC / H3) transport.
		self.masqueProto = s.masque_proto === 'masque-h2' ? 'masque-h2' : 'masque';
		sec.appendChild(E('input', { type: 'hidden', name: 'masque_proto', value: self.masqueProto }));
		// MASQUE SNI and its retry count are only meaningful for a MASQUE run.
		// Keep them in the DOM (find-sni writes its result here), just hidden
		// for WG/AWG so the form does not suggest unrelated settings.
		var masqueFields = E('div');
		masqueFields.appendChild(f('MASQUE SNI', E('input', {
			type: 'text', name: 'masque_sni', value: s.masque_sni || 'www.apple.com', style: 'width:220px' })));
		masqueFields.appendChild(f('Попытки MASQUE', num('masque_attempts', s.masque_attempts || 3, 1, 20, 70)));
		var syncMasqueFields = function() {
			masqueFields.style.display = (protoSel.value || '').indexOf('masque') === 0 ? '' : 'none';
			wgWarn.style.display = protoSel.value === 'wg' ? '' : 'none';
		};
		protoSel.addEventListener('change', syncMasqueFields);
		syncMasqueFields();
		sec.appendChild(masqueFields);
		sec.appendChild(f('Целевой адрес / CIDR (опционально)',
			textVal('custom_target', s.custom_target || '', 320,
				'IP или CIDR, через запятую; IPv4 от /20, одна адресная семья', checkTarget,
				'например 188.114.96.0/24')));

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
		var pingTargetRow = f('Цель пинга внутри туннеля',
			textVal('ping_target', s.ping_target || '1.1.1.1', 220,
				'по умолчанию 1.1.1.1; IP или hostname для проверки TUN PING',
				checkPingTarget));
		sec.appendChild(pingTargetRow);
		var autoI1 = E('input', { type: 'checkbox', name: 'auto_i1' });
		autoI1.checked = !!s.auto_i1;
		sec.appendChild(f('', chkLabel(autoI1, ' Авто-перебор I1 (только init packet)')));
		var i1ModeNote = E('div', { 'class': 'text-muted', style: 'font-size:12px;margin:-4px 0 10px 230px' },
			'Перебирает только первый пакет. Jc/Jmin/Jmax и SNI не подбирает — для этого есть инструменты ниже.');
		sec.appendChild(i1ModeNote);

		// The echo count and ping target are only used with the probe; without it
		// build_scan_args does not pass --ping-target (the engine rejects it alone).
		// Keep the target's value visible but disabled so the form always shows the
		// address TUN PING will use once enabled.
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
		tpChk.addEventListener('change', function() { syncTpUi(); self.persist(); });
		// Android's resolver turns on the burst and raises it to 10 echoes when
		// the ping target is filled. Without that the value was simply dropped.
		var targetInput = pingTargetRow.querySelector('input');
		if (targetInput) targetInput.addEventListener('change', function() {
			var countInput = tpCountRow.querySelector('input');
			var count = countInput ? parseInt(countInput.value, 10) : 0;
			if (this.value.trim()) {
				tpChk.checked = true;
				if (countInput && (!(count > 0) || count < 10)) countInput.value = '10';
				if (self.scanPreset === 'standard') {
					self.scanPreset = 'custom';
					preset = 'custom';
					paintPreset();
				}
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

		// Filters only apply to the WG/AWG endpoint pools. For MASQUE they are
		// hidden and skipped by the backend without discarding saved choices.
		var filterSections = [];
		var addSection = function(title, hint, selected, choices, placeholder, items, key) {
			var wrap = E('div', { class: 'cbi-section rrws-panel' });
			filterSections.push(wrap);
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
		filterSections.push(countryBox);
		sec.appendChild(countryBox);

		addSection('Исключить узлы', 'Эндпоинты на отмеченных узлах будут убраны из результата. Код узла — IATA-код города, где стоит сервер Cloudflare: ARN — Стокгольм, FRA — Франкфурт, AMS — Амстердам, DME — Москва.',
			s.exclude_nodes || [], mkChoices(s.nodes || []), 'Исключить узлы...', 4, 'excludeNodes');

		addSection('Только узлы', 'Оставить только эндпоинты на отмеченных узлах. Пусто — без ограничения.',
			s.include_nodes || [], mkChoices(s.nodes || []), 'Только узлы...', 4, 'includeNodes');

		var filterNote = E('div', { 'class': 'text-muted', style: 'font-size:12px;margin:0 0 10px' },
			'Фильтры узлов и стран работают только для WG/AWG; для MASQUE они скрыты и не применяются.');
		sec.appendChild(filterNote);
		var syncFilterUi = function() {
			var masque = (protoSel.value || '').indexOf('masque') === 0;
			for (var i = 0; i < filterSections.length; i++)
				filterSections[i].style.display = masque ? 'none' : '';
			filterNote.style.display = masque ? '' : 'none';
		};
		protoSel.addEventListener('change', syncFilterUi);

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
		var genI1Hint = E('div', {
			'class': 'text-muted', style: 'font-size:12px;margin:-4px 0 8px 230px'
		});
		var genI1Enable = E('button', {
			type: 'button', 'class': 'btn cbi-button',
			style: 'margin-left:6px;font-size:12px;padding:1px 6px'
		}, 'Снять «Авто-перебор I1»');
		genI1Enable.addEventListener('click', function() {
			autoI1.checked = false;
			syncAWGFields();
			self.persist();
		});
		advBody.appendChild(genI1Hint);
		// max-width alongside width: on a phone a fixed 280/380px input is wider
		// than the screen and gave the whole page a horizontal scrollbar. The
		// max-width lets it shrink and the width in px keeps the desktop look.
		advBody.appendChild(f('I1-sni (хост для маскировки)',
			textVal('i1_sni', s.i1_sni || '', 280,
				'применяется только вместе с генерацией I1', function() { return ''; })));
		advBody.appendChild(f('Свой I1',
			textVal('i1', s.i1 || '', 380,
				'<...> или none без I1; отключает авто-перебор и генерацию',
				function(raw) {
					if (!raw || raw === 'none') return '';
					return /^[^\s"']*$/.test(raw) ? '' : 'I1: без пробелов и кавычек.';
				}, '(по умолчанию — встроенный)')));
		// Exact defaults from amneziawg-go/v3 (engine/warp.go awg31Ranges).
		// Shown in placeholders and written into every exported config.
		var awg31Defaults = {
			padding: '16-128', rekey_after: '120', rekey_timeout: '5',
			reject_after: '180', keepalive_timeout: '10', max_handshakes: '18'
		};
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
		awg31Box.appendChild(E('div', { 'class': 'text-muted', style: 'font-size:12px;margin:2px 0 8px' },
			'Поля заполнены значениями по умолчанию движка (секунды / число попыток); ' +
			'они же попадают в экспортируемый конфиг. Пустое поле — снова значение по умолчанию. ' +
			'Формат: число N или диапазон MIN-MAX.'));
		awg31Fields.forEach(function(p) {
			// Show the effective engine default rather than an empty field, so
			// the form matches the scanned and exported parameters.
			var value = s['awg31_' + p[0]] || awg31Defaults[p[0]];
			awg31Box.appendChild(f(p[1],
				textVal('awg31_' + p[0], value, 120, '', checkRange,
					'по умолчанию: ' + awg31Defaults[p[0]])));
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
			updateActions();
		};
		protoSel.addEventListener('change', updateAwg31);
		updateAwg31();
		advBody.appendChild(awg31Box);

		var i1Input = sec.querySelector('[name="i1"]');
		var i1SniInput = sec.querySelector('[name="i1_sni"]');
		// Our I1 has three mutually exclusive modes, matching build_scan_args:
		//   explicit -i1  >  -auto-i1  >  -gen-i1  >  engine default.
		// Disable whichever controls lost, and show which mode will actually run,
		// so a user cannot set all three and wonder which one won.
		var syncAWGFields = function() {
			var on = protoSel.value === 'awg' || protoSel.value === 'awg31';
			junkRow.style.opacity = on ? '1' : '.5';
			junkRow.querySelectorAll('input').forEach(function(input) { input.disabled = !on; });
			var customI1 = !!(i1Input && i1Input.value.trim());
			var autoOn = !customI1 && autoI1.checked;
			var genOn = !customI1 && !autoOn && !!i1Sel.value;
			i1Sel.disabled = !on || customI1 || autoOn;
			autoI1.disabled = !on || customI1 || genOn;
			if (i1Input) i1Input.disabled = !on || autoOn || genOn;
			if (i1SniInput) i1SniInput.disabled = !on || !genOn;
			if (i1ModeNote) {
				if (!on) i1ModeNote.style.display = 'none';
				else {
					i1ModeNote.style.display = '';
					i1ModeNote.textContent = customI1
						? 'Используется свой I1 — авто-перебор и генерация отключены.'
						: autoOn
							? 'Авто-перебор I1: перебираются встроенные профили (только первый пакет). Чтобы выбрать «Генерировать I1», снимите эту галочку.'
							: genOn
								? 'Генерация I1: ' + i1Sel.value + (i1SniInput.value.trim() ? ', SNI ' + i1SniInput.value.trim() : '') + '.'
								: 'Используется встроенный I1 движка (профиль Android по умолчанию).';
				}
			}
			while (genI1Hint.firstChild) genI1Hint.removeChild(genI1Hint.firstChild);
			if (!on) genI1Hint.textContent = 'Доступно для AWG и AWG 3.1.';
			else if (customI1) genI1Hint.textContent = 'Неактивно: задан свой I1 — очистите поле «Свой I1».';
			else if (autoOn) {
				genI1Hint.appendChild(document.createTextNode('Неактивно: включён «Авто-перебор I1».'));
				genI1Hint.appendChild(genI1Enable);
			}
			genI1Hint.style.display = genI1Hint.textContent ? '' : 'none';
			updateActions();
		};
		protoSel.addEventListener('change', syncAWGFields);
		autoI1.addEventListener('change', syncAWGFields);
		i1Sel.addEventListener('change', syncAWGFields);
		if (i1Input) i1Input.addEventListener('input', syncAWGFields);
		if (i1SniInput) i1SniInput.addEventListener('input', syncAWGFields);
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

		// --- speed, interface and ranking --------------------------------
		var spSection = E('div', { 'class': 'cbi-section rrws-panel' });
		spSection.appendChild(E('h3', {}, 'Скорость, MTU и DNS'));
		spSection.appendChild(E('p', { 'class': 'text-muted', style: 'margin:2px 0 8px 0' },
			'MTU и DNS используются при проверке туннелей и попадают в экспортируемый конфиг; ' +
			'замер скорости идёт по одному эндпоинту за раз, как в Android.'));

		var speedChk = E('input', { type: 'checkbox', name: 'speed' });
		speedChk.checked = !!s.speed || (s.best_by || 'ping') === 'speed';
		spSection.appendChild(f('', chkLabel(speedChk, ' Измерять скорость внутри туннеля')));

		var speedAllChk = E('input', { type: 'checkbox', name: 'speed_all' });
		speedAllChk.checked = !!s.speed_all;
		spSection.appendChild(f('', chkLabel(speedAllChk, ' Замерять скорость всех')));
		var speedAllWarn = E('div', {
			'class': 'text-muted',
			style: 'margin:-4px 0 8px 20px;font-size:12px'
		}, 'Внимание: каждый найденный туннель измеряется отдельно — это очень долго.');
		spSection.appendChild(speedAllWarn);

		spSection.appendChild(f('MTU', num('mtu', s.mtu == null ? 1280 : s.mtu, 576, 1500, 80,
			'1280 — рекомендуемое; 0 — не указывать MTU в конфиге', true)));
		spSection.appendChild(f('DNS (через запятую)',
			textVal('dns', s.dns || '', 280,
				'только IP-адреса; для экспорта AmneziaVPN — 1–2 IPv4', checkDNS,
				'по умолчанию Cloudflare')));
		var bestBySel = E('select', { name: 'best_by' });
		[['ping', 'Пинг'], ['speed', 'Скорость']].forEach(function(o) {
			var opt = E('option', { value: o[0] }, o[1]);
			opt.selected = (s.best_by || 'ping') === o[0];
			bestBySel.appendChild(opt);
		});
		spSection.appendChild(f('Выбирать лучший по', bestBySel));
		// Required by the ranking choice: the switch is checked and locked,
		// exactly like the Android screen's speedTest when bestBy == speed.
		// "All" only has meaning while speed measurement is on: disable and
		// clear it when the measurement is switched off, so the form cannot
		// show an active option that is never sent to the engine.
		var syncSpeed = function() {
			if (bestBySel.value === 'speed') speedChk.checked = true;
			speedChk.disabled = bestBySel.value === 'speed';
			var measuring = speedChk.checked || bestBySel.value === 'speed';
			speedAllChk.disabled = !measuring;
			if (!measuring) speedAllChk.checked = false;
			speedAllWarn.style.color = (measuring && speedAllChk.checked) ? '#c2410c' : '';
			speedAllWarn.style.fontWeight = (measuring && speedAllChk.checked) ? '600' : '';
		};
		speedChk.addEventListener('change', syncSpeed);
		bestBySel.addEventListener('change', syncSpeed);
		syncSpeed();

		sec.appendChild(spSection);

		// --- buttons ------------------------------------------------------
		var startBtn = E('button', { 'class': 'btn cbi-button cbi-button-apply' }, 'Найти тоннели');
		var stopBtn = E('button', { 'class': 'btn cbi-button cbi-button-reset', style: 'margin-left:8px' }, 'Остановить');
		stopBtn.disabled = true;

		startBtn.addEventListener('click', function() {
			callSocksStatus().then(function(socks) {
				if (socks && socks.running) {
					notify('Сначала остановите SOCKS5-прокси, затем запустите поиск туннелей.', 'error');
					return;
				}
				return self.collectAndSave().then(function() {
					startBtn.disabled = true;
					stopBtn.disabled = false;
					self.setAccountActionsEnabled(false);
					callScanStart().then(function(r) {
						if (r && r.error) {
							notify(r.error, 'error');
							startBtn.disabled = false;
							stopBtn.disabled = true;
							self.setAccountActionsEnabled(true);
							return;
						}
						self.pollScan();
					}, function(e) {
						startBtn.disabled = false;
						stopBtn.disabled = true;
						// No poll starts on a rejected launch, but the account buttons
						// were already locked above - unlock them here as well.
						self.setAccountActionsEnabled(true);
						notify('Не удалось запустить поиск: ' + (e && e.message ? e.message : e), 'error');
					});
				}, function(e) {
					notify('Не удалось сохранить настройки: ' + (e && e.message ? e.message : e), 'error');
				});
			}, function(e) {
				notify('Не удалось проверить состояние SOCKS5: ' +
					(e && e.message ? e.message : e), 'error');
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

		// Both tools stay available regardless of the scan protocol:
		// find-junk is always AWG, find-sni uses the saved MASQUE transport
		// (shown in the hint below), not the current protocol selector.
		var toolsBox = E('div', { 'class': 'cbi-section rrws-panel', style: 'margin:14px 0' });
		toolsBox.appendChild(E('h3', {}, 'Инструменты подбора обфускации'));
		toolsBox.appendChild(E('p', { 'class': 'text-muted', style: 'font-size:13px;margin:4px 0 6px' },
			'Доступны всегда, независимо от выбранного протокола. Подбирают параметры, которые проходят через сеть, ' +
			'и сохраняют результат в форму; обычный скан после этого запускается вручную.'));
		var toolsHintEl = E('div', { 'class': 'text-muted', style: 'font-size:12px;margin:0 0 10px' }, '');
		toolsBox.appendChild(toolsHintEl);
		self.toolsHintEl = toolsHintEl;
		var toolsRow = E('div', { style: 'display:flex;gap:8px;flex-wrap:wrap' });
		var junkBtn = E('button', { 'class': 'btn cbi-button' }, 'Найти AWG-параметры');
		junkBtn.title = 'Подбор Jc/Jmin/Jmax и I1 для AmneziaWG (аналог find-junk)';
		junkBtn.addEventListener('click', function() {
			self.collectAndSave().then(function() {
				callFindJunk().then(function(r) {
					if (r && r.error) notify(r.error, 'error');
					else self.pollTool('find-junk');
				});
			});
		});
		toolsRow.appendChild(junkBtn);
		var sniBtn = E('button', { 'class': 'btn cbi-button' }, 'Найти MASQUE SNI');
		sniBtn.title = 'Подбор SNI для MASQUE (QUIC/H3) и MASQUE H2 (TCP) — аналог find-sni';
		sniBtn.addEventListener('click', function() {
			self.collectAndSave().then(function() {
				callFindSNI().then(function(r) {
					if (r && r.error) notify(r.error, 'error');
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
		// SOCKS5 comes right after the tools; buttons, progress, live list and
		// results all follow below it.

		// --- progress -----------------------------------------------------
		var bar = E('div', { style: 'height:8px;background:#333;border-radius:4px;overflow:hidden;display:none' },
			E('div', { style: 'height:100%;width:0%;background:#4a8;transition:width .3s' }));
		var barInner = bar.firstChild;
		var statusLine = E('div', { style: 'margin:8px 0;color:#bbb' }, 'Готово.');
		this.barEl = bar;
		this.barInner = barInner;
		this.statusEl = statusLine;
		this.startBtn = startBtn;
		this.findJunkBtn = junkBtn;
		this.findSniBtn = sniBtn;
		this.stopBtn = stopBtn;

		// --- live tunnels (while the scan runs) ---------------------------
		var liveBox = E('div', { 'class': 'cbi-section rrws-panel', style: 'display:none;margin:10px 0' });
		liveBox.appendChild(E('h3', {}, 'Найденные туннели (во время скана)'));
		var liveList = E('div', { style: 'font-size:12px' });
		liveBox.appendChild(liveList);
		this.liveBoxEl = liveBox;
		this.liveListEl = liveList;

		// --- SOCKS5 proxy -------------------------------------------------
		// Above the results: one tunnel from the last scan exposed as a local
		// SOCKS5 proxy for live checks (curl / browser / geo lookup).
		// The whole section is only active when a scan produced working rows.
		var socksBox = E('details', {
			'class': 'cbi-section rrws-panel rrws-disclosure',
			style: 'margin:10px 0'
		});
		var socksTitle = E('summary', {}, 'SOCKS5-прокси (тест туннеля)');
		socksBox.appendChild(socksTitle);
		socksBox.appendChild(E('div', { 'class': 'text-muted', style: 'font-size:12px;margin:2px 0 10px' },
			'Поднимает один туннель к выбранному эндпоинту с параметрами последнего скана и отдаёт его как локальный SOCKS5. ' +
			'Только для проверки: без reconnect и failover, при обрыве DPI прокси перестаёт работать; ' +
			'для постоянного использования скачайте конфиг.'));

		var socksEpSel = E('select', { name: 'socks_endpoint', style: 'max-width:100%' });
		socksEpSel.appendChild(E('option', { value: '' }, '— выберите рабочий туннель —'));
		socksBox.appendChild(f('Эндпоинт из результата (пинг / скорость)', socksEpSel));
		var socksEpManual = E('input', {
			type: 'text', name: 'socks_endpoint_manual',
			placeholder: 'или введите IP:PORT вручную',
			style: 'width:240px;max-width:100%'
		});
		socksBox.appendChild(f('Свой эндпоинт', socksEpManual));

		var socksPort = E('input', {
			type: 'number', name: 'socks_port', min: '1', max: '65535',
			value: s.socks_port || 1090, style: 'width:90px'
		});
		var socksListen = E('select', { name: 'socks_listen' });
		[['127.0.0.1', '127.0.0.1 (только с роутера)'],
		 ['0.0.0.0', '0.0.0.0 (доступно из LAN)']].forEach(function(o) {
			var opt = E('option', { value: o[0] }, o[1]);
			opt.selected = (s.socks_listen || '127.0.0.1') === o[0];
			socksListen.appendChild(opt);
		});
		var socksNetRow = E('span', {});
		socksNetRow.appendChild(socksPort);
		socksNetRow.appendChild(document.createTextNode(' '));
		socksNetRow.appendChild(socksListen);
		socksBox.appendChild(f('Порт / адрес прослушивания', socksNetRow));
		var socksIdle = E('select', { name: 'socks_idle_minutes' });
		[[0, 'Не останавливать автоматически'],
		 [1, '1 минута'], [5, '5 минут'], [10, '10 минут'],
		 [15, '15 минут'], [30, '30 минут'], [60, '60 минут']].forEach(function(o) {
			var opt = E('option', { value: o[0] }, o[1]);
			opt.selected = parseInt(s.socks_idle_minutes, 10) === o[0];
			socksIdle.appendChild(opt);
		});
		socksBox.appendChild(f('Автоостановка после простоя', socksIdle));
		socksBox.appendChild(E('div', { 'class': 'text-muted',
			style: 'font-size:12px;margin:-5px 0 8px' },
			'Отсчёт начинается при запуске и сбрасывается после каждой проверки через эту панель.'));
		var socksListenWarn = E('div', {
			style: 'display:none;color:#e05a5a;font-size:12px;margin:-4px 0 8px 230px'
		}, 'Внимание: 0.0.0.0 открывает SOCKS5 без пароля для всех устройств в локальной сети.');
		socksBox.appendChild(socksListenWarn);

		var socksUrlSel = E('select', { name: 'socks_url_preset', style: 'width:320px;max-width:100%' });
		var knownUrls = SOCKS_URLS.map(function(u) { return u[0]; });
		SOCKS_URLS.forEach(function(u) {
			var opt = E('option', { value: u[0] }, u[1]);
			if ((s.socks_url || SOCKS_DEFAULT_URL) === u[0]) opt.selected = true;
			socksUrlSel.appendChild(opt);
		});
		var customSel = E('option', { value: 'custom' }, 'Свой URL...');
		if (s.socks_url && knownUrls.indexOf(s.socks_url) < 0) customSel.selected = true;
		socksUrlSel.appendChild(customSel);
		var socksUrl = E('input', {
			type: 'text', name: 'socks_url', value: s.socks_url || SOCKS_DEFAULT_URL,
			placeholder: 'https://...', style: 'width:320px;max-width:100%'
		});
		var socksUrlRow = E('span', {});
		socksUrlRow.appendChild(socksUrlSel);
		socksUrlRow.appendChild(document.createTextNode(' '));
		socksUrlRow.appendChild(socksUrl);
		socksBox.appendChild(f('Тестовый URL', socksUrlRow));
		socksUrlSel.addEventListener('change', function() {
			if (this.value !== 'custom') socksUrl.value = this.value;
			self.persist();
		});
		socksListen.addEventListener('change', function() {
			socksListenWarn.style.display = this.value === '0.0.0.0' ? '' : 'none';
		});
		socksListenWarn.style.display = socksListen.value === '0.0.0.0' ? '' : 'none';

		var socksRow = E('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;align-items:center' });
		var socksStartBtn = E('button', { 'class': 'btn cbi-button cbi-button-apply' }, 'Запустить SOCKS5');
		var socksStopBtn = E('button', { 'class': 'btn cbi-button cbi-button-reset' }, 'Остановить');
		var socksTestBtn = E('button', { 'class': 'btn cbi-button' }, 'Проверить через прокси');
		var socksSuiteBtn = E('button', { 'class': 'btn cbi-button',
			title: 'YouTube, Telegram, Cloudflare trace и скорость 1 МБ' }, 'Проверить набор');
		socksRow.appendChild(socksStartBtn);
		socksRow.appendChild(socksStopBtn);
		socksRow.appendChild(socksTestBtn);
		socksRow.appendChild(socksSuiteBtn);
		socksBox.appendChild(socksRow);

		var socksStatusEl = E('div', { style: 'margin-top:8px;font-size:13px' }, 'SOCKS5 не запущен.');
		var socksCmdRow = E('div', { style: 'display:none;margin-top:6px;align-items:center;gap:8px;flex-wrap:wrap' });
		var socksCmdEl = E('code', { style: 'font-size:12px' }, '');
		var socksCopyBtn = E('button', { 'class': 'btn cbi-button', style: 'font-size:12px;padding:1px 6px' }, 'Копировать');
		socksCmdRow.appendChild(socksCmdEl);
		socksCmdRow.appendChild(socksCopyBtn);
		socksBox.appendChild(socksStatusEl);
		socksBox.appendChild(socksCmdRow);
		var socksOutEl = E('div', { 'class': 'rrws-socks-report' });
		socksBox.appendChild(socksOutEl);

		this.socksEpSel = socksEpSel;
		this.socksEpManual = socksEpManual;
		this.socksPort = socksPort;
		this.socksListen = socksListen;
		this.socksIdle = socksIdle;
		this.socksUrlSel = socksUrlSel;
		this.socksUrl = socksUrl;
		this.socksStartBtn = socksStartBtn;
		this.socksStopBtn = socksStopBtn;
		this.socksTestBtn = socksTestBtn;
		this.socksSuiteBtn = socksSuiteBtn;
		this.socksStatusEl = socksStatusEl;
		this.socksCmdRow = socksCmdRow;
		this.socksCmdEl = socksCmdEl;
		this.socksOutEl = socksOutEl;
		this.socksBoxEl = socksBox;
		this.socksTitleEl = socksTitle;
		this.socksEndpoints = [];
		this.socksHasResults = false;
		this.socksStatus = { running: false };
		this.socksPollFn = null;

		socksStartBtn.addEventListener('click', function() { self.startSocks(); });
		socksStopBtn.addEventListener('click', function() { self.stopSocks(); });
		socksTestBtn.addEventListener('click', function() { self.testSocks(); });
		socksSuiteBtn.addEventListener('click', function() { self.runSocksSuite(); });
		socksCopyBtn.addEventListener('click', function() { copyText(socksCmdEl.textContent, socksCopyBtn); });
		[socksEpSel, socksEpManual, socksPort, socksListen, socksIdle, socksUrl].forEach(function(inp) {
			inp.addEventListener('change', function() { self.syncSocksUi(); });
			inp.addEventListener('input', function() { self.syncSocksUi(); });
		});
		sec.appendChild(socksBox);
		sec.appendChild(btnRow);
		sec.appendChild(bar);
		sec.appendChild(statusLine);
		sec.appendChild(liveBox);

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
			    t.name === 'tun_ping_count' || t.name === 'full') {
				self.scanPreset = 'custom';
				paintPreset();
			}
			self.persist();
		});
		sec.addEventListener('blur', function(ev) {
			var t = ev.target;
			if (t && t.name && t.tagName === 'INPUT') self.persist();
		}, true);

		paintPreset();
		syncTpUi();
		syncFilterUi();
		updateActions();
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
					if (data && data.error) notify(data.error, 'error');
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
							notify('Найдены AWG-параметры: Jc=' + junk.jc + ', Jmin=' +
								junk.jmin + ', Jmax=' + junk.jmax + '. Они сохранены.', 'info');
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
							var protoLabel = data.sni.protocol === 'masque-h2'
								? 'masque-h2, TCP/H2' : 'masque, QUIC/H3';
							notify('MASQUE SNI: ' + data.sni.sni + ' (' +
								protoLabel + '). Параметр сохранён.', 'info');
						})();
					// A successful search already has a short notification above.
					// Dumping the whole engine log as a second popup added nothing
					// but noise. Only a crashed run (no JSON at all) needs the
					// tail of the log to explain what went wrong.
					if (!data && r && r.log && r.log.trim()) {
						var tail = r.log.slice(-1200);
						notify(E('pre', { style: 'max-height:200px;overflow:auto;margin:0;white-space:pre-wrap' }, tail), 'error');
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
			masque_sni: g('masque_sni') || 'www.apple.com',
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
			socks_port: parseInt(g('socks_port'), 10) || 1090,
			socks_listen: g('socks_listen') || '127.0.0.1',
			socks_url: g('socks_url') || SOCKS_DEFAULT_URL,
			socks_idle_minutes: parseInt(g('socks_idle_minutes'), 10) || 0,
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
			speed_all: c('speed_all') && (c('speed') || (g('best_by') || 'ping') === 'speed'),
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

		// Keep exactly one I1 mode, in the same priority as build_scan_args:
		// explicit i1 > auto_i1 > gen_i1 > engine default. Disabled inputs still
		// hold their old value, so without this a hidden stale i1 would override
		// the mode the form shows (and leak into find-junk).
		var customI1 = payload.i1;
		if (customI1) { payload.auto_i1 = false; payload.gen_i1 = ''; }
		else if (payload.auto_i1) { payload.gen_i1 = ''; }
		else if (payload.gen_i1) { payload.auto_i1 = false; }
		payload.i1_sni = payload.gen_i1 ? payload.i1_sni : '';

		if (self.toolsHintEl) {
			var junkI1 = payload.i1 ? 'свой I1' : 'встроенные профили I1';
			var sniTransport = payload.masque_proto === 'masque-h2'
				? 'masque-h2 (TCP/H2)' : 'masque (QUIC/H3)';
			self.toolsHintEl.textContent = 'find-junk: ' + junkI1 +
				'; find-sni: ' + sniTransport + '.';
		}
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

	// Only stable working rows from the last scan appear in the picker, with
	// their ping and measured speed (when -speed ran) right in the label.
	refreshSocksEndpoints: function(res) {
		if (!this.socksEpSel) return;
		var all = (res && res.endpoints) || [];
		var list = [];
		all.forEach(function(r) {
			if (r.probed && !r.torn && r.endpoint) list.push(r);
		});
		var key = list.map(function(r) {
			return r.endpoint + ':' + (r.ping_ms || '') + ':' +
				(r.speed_measured ? (r.speed_mbps || 0).toFixed(1) : '');
		}).join(',');
		if (this.socksEpKey === key) { this.syncSocksUi(); return; }
		this.socksEpKey = key;
		this.socksEndpoints = list;
		this.socksHasResults = list.length > 0;
		var prev = this.socksEpSel.value;
		while (this.socksEpSel.firstChild) this.socksEpSel.removeChild(this.socksEpSel.firstChild);
		this.socksEpSel.appendChild(E('option', { value: '' },
			this.socksHasResults ? '— выберите рабочий туннель —' : '— нет результатов поиска —'));
		list.forEach(function(r) {
			var label = r.endpoint +
				(r.node ? ' · ' + r.node : '') +
				(r.ping_ms ? ' · ' + fmt.pingText(r.ping_ms) : '') +
				(r.speed_measured ? ' · ' + (r.speed_mbps || 0).toFixed(1) + ' Мбит/с' : '');
			this.socksEpSel.appendChild(E('option', { value: r.endpoint }, label));
		}, this);
		this.socksEpSel.value = list.some(function(r) { return r.endpoint === prev; })
			? prev : (list.length ? list[0].endpoint : '');
		this.syncSocksUi();
	},

	socksEndpoint: function() {
		var manual = this.socksEpManual ? this.socksEpManual.value.trim() : '';
		return manual || (this.socksEpSel ? this.socksEpSel.value : '');
	},

	socksPortValue: function() {
		var n = parseInt(this.socksPort ? this.socksPort.value : '1090', 10);
		return (n >= 1 && n <= 65535) ? n : 0;
	},

	// One source of truth for which SOCKS controls are active: while the proxy
	// runs, its endpoint/port/listen cannot be edited without restarting first.
	syncSocksUi: function(st) {
		if (!this.socksStartBtn) return;
		if (st) this.socksStatus = st;
		var cur = this.socksStatus || { running: false };
		var running = !!cur.running;
		// Keep the live proxy status, controls and test output visible while it
		// is active, even though the section starts collapsed on page load.
		if (running && this.socksBoxEl) this.socksBoxEl.open = true;
		// The section is inert until a search has produced stable working rows
		// (from the final result or the live feed), except for stopping a proxy
		// that is still running. An ongoing scan must NOT lock SOCKS5: testing a
		// tunnel live is exactly what this section is for.
		var noResults = !this.socksHasResults && !running;
		var busy = !!(this.stopToolBtn && !this.stopToolBtn.disabled);
		var port = this.socksPortValue();
		var ep = this.socksEndpoint();
		this.socksTitleEl.textContent = 'SOCKS5-прокси (тест туннеля)' +
			(noResults ? ' — нет результатов поиска' : '');
		this.socksStartBtn.disabled = running || busy || noResults || !ep || !port;
		this.socksStopBtn.disabled = !running;
		this.socksTestBtn.disabled = !running || !!this.socksTesting || !!this.socksSuiteRunning;
		if (this.socksSuiteBtn)
			this.socksSuiteBtn.disabled = !running || !!this.socksTesting || !!this.socksSuiteRunning;
		[this.socksEpSel, this.socksEpManual, this.socksPort, this.socksListen, this.socksIdle].forEach(function(inp) {
			if (inp) inp.disabled = running || busy || noResults;
		});
		if (running) {
			var listen = cur.listen || '127.0.0.1';
			var p = cur.port || port;
			var remaining = parseInt(cur.remaining_seconds, 10) || 0;
			var idleText = parseInt(cur.idle_minutes, 10) > 0
				? ' · автостоп через ' + Math.floor(remaining / 60) + ':' +
					('0' + (remaining % 60)).slice(-2)
				: ' · автостоп выключен';
			this.socksStatusEl.textContent = 'Активен: socks5h://' + listen + ':' + p +
				' → ' + (cur.endpoint || ep) + ' (' + (cur.proto || '') + ')' + idleText;
			this.socksCmdEl.textContent = 'curl --socks5h ' + listen + ':' + p + ' ' +
				(this.socksUrl ? this.socksUrl.value.trim() : SOCKS_DEFAULT_URL);
			this.socksCmdRow.style.display = 'flex';
		} else {
			this.socksStatusEl.textContent = noResults
				? 'SOCKS5 не запущен: сначала найдите рабочие туннели.'
				: 'SOCKS5 не запущен.';
			this.socksCmdRow.style.display = 'none';
		}
	},

	pollSocksStatus: function() {
		var self = this;
		if (this.socksPollFn) { L.Poll.remove(this.socksPollFn); this.socksPollFn = null; }
		var tick = function() {
			return callSocksStatus().then(function(st) {
				self.syncSocksUi(st);
				if (!st || !st.running) {
					L.Poll.remove(tick);
					if (self.socksPollFn === tick) self.socksPollFn = null;
				}
			}, function() {});
		};
		this.socksPollFn = tick;
		L.Poll.add(2, tick);
	},

	startSocks: function() {
		var self = this;
		var ep = this.socksEndpoint(), port = this.socksPortValue();
		if (!ep || !port) return;
		this.socksStartBtn.disabled = true;
		// Refresh conf_base so the obfuscation matches the settings the scan
		// saved, even if this page was opened before those settings changed.
		this.collectAndSave().then(function() { return self.refreshConf(); }).then(function() {
			var args = fmt.socksArgs(ep, port, self.socksListen.value);
			return callStartSocks(args).then(function(r) {
				if (r && r.error) {
					notify('SOCKS5: ' + r.error, 'error');
					self.syncSocksUi({ running: false });
					return;
				}
				self.syncSocksUi({
					running: true, endpoint: ep, proto: args.proto,
					port: port, listen: args.listen, pid: '', log: ''
				});
				self.pollSocksStatus();
			}, function(e) {
				notify('SOCKS5: ' + (e && e.message ? e.message : e), 'error');
				self.syncSocksUi({ running: false });
			});
		}, function(e) {
			notify('SOCKS5: ' + e.message, 'error');
			self.syncSocksUi({ running: false });
		});
	},

	stopSocks: function() {
		var self = this;
		callStopSocks().then(function() {
			if (self.socksPollFn) { L.Poll.remove(self.socksPollFn); self.socksPollFn = null; }
			self.syncSocksUi({ running: false });
		}, function(e) {
			notify('SOCKS5: ' + e.message, 'error');
		});
	},

	testSocks: function() {
		var self = this;
		var url = this.socksUrl ? this.socksUrl.value.trim() : '';
		if (!url) return;
		this.socksTesting = true;
		this.syncSocksUi();
		socksReport.showPending(this.socksOutEl, url);
		callSocksTest(url).then(function(r) {
			self.socksTesting = false;
			self.syncSocksUi();
			if (r && r.error) socksReport.showError(self.socksOutEl, r.error);
			else socksReport.single(self.socksOutEl, r, url);
		}, function(e) {
			self.socksTesting = false;
			self.syncSocksUi();
			socksReport.showError(self.socksOutEl, e.message);
		});
	},

	// One click for the checks that matter most: exit/geo, real throughput,
	// YouTube and Telegram. Each URL is a separate bounded RPC so a slow site
	// cannot eat the whole rpcd timeout.
	runSocksSuite: function() {
		var self = this;
		this.socksSuiteRunning = true;
		this.syncSocksUi();
		socksReport.showPending(this.socksOutEl, 'комплексная проверка: ' + SOCKS_SUITE.length + ' теста');
		var items = [];
		var chain = Promise.resolve();
		SOCKS_SUITE.forEach(function(url) {
			chain = chain.then(function() {
				return callSocksTest(url).then(function(r) {
					items.push({ url: url, r: r });
					socksReport.suite(self.socksOutEl, items);
				}, function(e) {
					items.push({ url: url, r: { error: e.message } });
					socksReport.suite(self.socksOutEl, items);
				});
			});
		});
		chain.then(function() {
			self.socksSuiteRunning = false;
			self.syncSocksUi();
		});
	},

	resumeScan: function() {
		var self = this;
		callSocksStatus().then(function(st) {
			self.syncSocksUi(st);
			if (st && st.running) self.pollSocksStatus();
		});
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
				if (st.running) self.showLive(st.live || []);

				if (st.running) sawRunning = true;

				var graceOver = (Date.now() - startedAt) > GRACE_MS;
				if (st.running || (!sawRunning && !graceOver)) return;

				L.Poll.remove(tick);
				if (self.scanPollFn === tick) self.scanPollFn = null;
				self.showLive([]);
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

	// Live feed of working tunnels from the engine's -live JSONL file. Shows the
	// newest 20 first so a new tunnel is visible immediately without growing the
	// DOM on a full-pool scan.
	showLive: function(list) {
		if (!this.liveBoxEl || !this.liveListEl) return;
		while (this.liveListEl.firstChild) this.liveListEl.removeChild(this.liveListEl.firstChild);
		if (!list || !list.length) {
			this.liveBoxEl.style.display = 'none';
			if (this.socksHasResults) this.refreshSocksEndpoints(null);
			return;
		}
		// The live rows are stable working tunnels, so let the SOCKS5 picker use
		// them immediately instead of waiting for the final result file.
		this.refreshSocksEndpoints({ endpoints: list });
		this.liveBoxEl.style.display = '';
		var shown = list.slice(-20).reverse();
		shown.forEach(function(e) {
			var line = E('div', {
				style: 'padding:2px 0;border-bottom:1px solid rgba(128,128,128,.2);display:flex;gap:8px;align-items:center;flex-wrap:wrap'
			});
			line.appendChild(E('code', {}, e.endpoint));
			line.appendChild(E('span', { style: 'color:' + fmt.NODE_COLOR },
				(e.node || '?') + (e.country ? ' / ' + e.country : '')));
			line.appendChild(document.createTextNode(fmt.pingText(e.ping_ms)));
			line.appendChild(fmt.tgBadge(e));
			this.liveListEl.appendChild(line);
		}, this);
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
		var out = resultsView.renderResults(this, res);
		this.refreshSocksEndpoints(res);
		return out;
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
