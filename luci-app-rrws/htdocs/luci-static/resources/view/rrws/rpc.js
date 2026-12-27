'use strict';
'require baseclass';
'require rpc';

// Transport to luci.rrws. rpc.declare wrappers for the ubus methods, plus a
// direct fetch('/ubus/') path for the calls this build's rpc.declare drops.

var XHR_RELOAD_GUARD_KEY = 'rrws:xhr-reload-at';
var XHR_RELOAD_GUARD_WINDOW_MS = 30000;

function isXhrError(e) {
	if (!e) return false;
	var s = String(e.message || e.statusText || e);
	return /XHR|timeout|network|abort/i.test(s);
}

function forceReloadAfterXhrError() {
	try {
		var last = parseInt(sessionStorage.getItem(XHR_RELOAD_GUARD_KEY) || '0', 10);
		if (Date.now() - last < XHR_RELOAD_GUARD_WINDOW_MS) return;
		sessionStorage.setItem(XHR_RELOAD_GUARD_KEY, String(Date.now()));
	} catch (e) { /* sessionStorage unavailable - reload anyway */ }
	window.location.replace(window.location.pathname + '?_rrws_xhr_reload=' + Date.now());
}

function declare(opts) {
	opts.nobatch = true;
	var fn = rpc.declare(opts);
	return function() {
		return fn.apply(null, arguments).then(function(res) { return res; },
			function(e) {
				if (isXhrError(e)) forceReloadAfterXhrError();
				throw e;
			});
	};
}

window.addEventListener('unhandledrejection', function(e) {
	if (e.reason && isXhrError(e.reason)) {
		e.preventDefault();
		forceReloadAfterXhrError();
	}
});

var __rpcSeq = 0;

function ubusCall(object, method, params) {
	var sid = (L.env && L.env.sessionid) || '';
	return fetch('/ubus/', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({
			jsonrpc: '2.0', id: ++__rpcSeq,
			method: 'call', params: [sid, object, method, params || {}]
		})
	}).then(function(res) {
		return res.json();
	}).then(function(msg) {
		// ubus wraps the payload as [rc, data]; rc 0 means success. A non-zero
		// rc carries the handler's error object, which must reach the caller
		// instead of turning every failure into the same generic message.
		if (msg && msg.result) {
			var rc = msg.result[0];
			var data = msg.result[1];
			if (rc === 0) return data;
			var detail = data && (data.error || data.message);
			if (detail) throw new Error(String(detail));
			var raw = '';
			try { raw = ' ' + JSON.stringify(data); } catch (e) {}
			throw new Error('ubus ' + object + '.' + method + ' failed (rc=' + rc + ')' + raw);
		}
		throw new Error('ubus ' + object + '.' + method + ' failed');
	});
}

// Named saveOpts, not saveSettings: LuCI already owns a `saveSettings` on the rpc
function callSaveSettings(opts) {
	return ubusCall('luci.rrws', 'saveOpts', opts);
}

var callAccountStatus = declare({ object: 'luci.rrws', method: 'accountStatus', params: {}, reject: false });
var callConfBase      = declare({ object: 'luci.rrws', method: 'confBase', params: {}, reject: false });
var callVersion       = declare({ object: 'luci.rrws', method: 'version', params: {}, reject: false });
var callGetSettings   = declare({ object: 'luci.rrws', method: 'getSettings', params: {}, reject: false });
var callScanStop      = declare({ object: 'luci.rrws', method: 'scanStop', params: {}, reject: false });
var callScanStatus    = declare({ object: 'luci.rrws', method: 'scanStatus', params: {}, reject: false });

// A new run replaces the result file while older pages may still be in flight.
// Bump this on every launch so an in-flight paged read can discard what it has
// and start over instead of stitching rows from two different scans.
var scanGeneration = 0;
var callScanStartBase = declare({ object: 'luci.rrws', method: 'scanStart', params: {}, reject: false });
var callScanStart = function() {
	scanGeneration++;
	return callScanStartBase();
};

// scanResult travels in pages: a full-pool run is ~1.5MB of JSON and the ubus
// reply path times out on replies that big. Page 1 carries the run summary;
// the endpoints of every page are stitched back together here.
var callScanResult = function() {
	var fetchAll = function(attempt) {
		var generation = scanGeneration;
		return ubusCall('luci.rrws', 'scanResult', { page: '1' }).then(function(first) {
			var pages = first.pages || 1;
			// `updated` is the result file's mtime; with the row/page count it
			// identifies one run. A later page with a different token means
			// another scan rewrote the file during this pagination.
			var token = [first.updated, first.pages, first.total_rows].join(':');
			var acc = first;
			var eps = (first.endpoints || []).slice();
			var p = 1;
			var restart = function() {
				// Bound the retries so a scanner replacing the file over and
				// over cannot keep the browser looping forever.
				if (attempt >= 2) throw new Error('scan result changed during pagination');
				return fetchAll(attempt + 1);
			};
			var next = function() {
				if (generation !== scanGeneration) return restart();
				p++;
				if (p > pages) {
					acc.endpoints = eps;
					return acc;
				}
				return ubusCall('luci.rrws', 'scanResult', { page: String(p) }).then(function(r) {
					if (generation !== scanGeneration || r.page !== p ||
					    [r.updated, r.pages, r.total_rows].join(':') !== token)
						return restart();
					eps = eps.concat(r.endpoints || []);
					return next();
				});
			};
			return next();
		});
	};
	return fetchAll(0);
};

var callScanLog       = declare({ object: 'luci.rrws', method: 'scanLog', params: {}, reject: false });
var callScanLogClear  = declare({ object: 'luci.rrws', method: 'scanLogClear', params: {}, reject: false });
var callRegister      = declare({ object: 'luci.rrws', method: 'register', params: {}, reject: false });
var callRenewAccount  = declare({ object: 'luci.rrws', method: 'renewAccount', params: {}, reject: false });
var callDeleteAccount = declare({ object: 'luci.rrws', method: 'deleteAccount', params: {}, reject: false });
var callRegisterLog   = declare({ object: 'luci.rrws', method: 'registerLog', params: {}, reject: false });
var callApplyBest     = declare({ object: 'luci.rrws', method: 'applyBest', params: { iface: 'iface', endpoint: 'endpoint' }, reject: false });
var callFindJunk      = declare({ object: 'luci.rrws', method: 'findJunk', params: {}, reject: false });
var callFindSNI       = declare({ object: 'luci.rrws', method: 'findSNI', params: {}, reject: false });
var callToolStatus    = declare({ object: 'luci.rrws', method: 'toolStatus', params: {}, reject: false });
var callToolResult    = declare({ object: 'luci.rrws', method: 'toolResult', params: {}, reject: false });
var callRenderConfig  = function(args) { return ubusCall('luci.rrws', 'renderConfig', args); };
var callStopTool      = declare({ object: 'luci.rrws', method: 'stopTool', params: {}, reject: false });
var callSocksStatus   = declare({ object: 'luci.rrws', method: 'socksStatus', params: {}, reject: false });
// These go through the direct /ubus/ path (no client-side XHR timeout): starting
// a tunnel and running an 8s test request can both outlast rpc.declare's default.
var callStartSocks    = function(args) { return ubusCall('luci.rrws', 'startSocks', args); };
var callStopSocks     = function() { return ubusCall('luci.rrws', 'stopSocks', {}); };
var callSocksTest     = function(url) { return ubusCall('luci.rrws', 'socksTest', { url: url || '' }); };

return baseclass.extend({
	declare: declare,
	ubusCall: ubusCall,
	callAccountStatus: callAccountStatus,
	callConfBase: callConfBase,
	callVersion: callVersion,
	callGetSettings: callGetSettings,
	callSaveSettings: callSaveSettings,
	callScanStart: callScanStart,
	callScanStop: callScanStop,
	callScanStatus: callScanStatus,
	callScanResult: callScanResult,
	callScanLog: callScanLog,
	callScanLogClear: callScanLogClear,
	callRegister: callRegister,
	callRenewAccount: callRenewAccount,
	callDeleteAccount: callDeleteAccount,
	callRegisterLog: callRegisterLog,
	callApplyBest: callApplyBest,
	callFindJunk: callFindJunk,
	callFindSNI: callFindSNI,
	callToolStatus: callToolStatus,
	callToolResult: callToolResult,
	callRenderConfig: callRenderConfig,
	callStopTool: callStopTool,
	callSocksStatus: callSocksStatus,
	callStartSocks: callStartSocks,
	callStopSocks: callStopSocks,
	callSocksTest: callSocksTest
});
