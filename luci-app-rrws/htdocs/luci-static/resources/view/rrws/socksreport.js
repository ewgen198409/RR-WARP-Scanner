'use strict';
'require baseclass';

// Human-readable, colour-coded presentation of SOCKS5 proxy checks.
// Replaces the raw curl log with verdicts, access time and throughput.

function secText(v) {
	var n = parseFloat(v);
	if (!isFinite(n) || n < 0) return '—';
	return n < 1 ? (Math.round(n * 1000) + ' мс') : (n.toFixed(2).replace('.', ',') + ' с');
}

function numText(v) {
	var n = parseFloat(v);
	if (!isFinite(n) || n <= 0) return '—';
	return n.toFixed(2).replace('.', ',');
}

function badge(text, tone) {
	return E('span', { 'class': 'rrws-socks-badge rrws-' + tone }, text);
}

function metric(label, value, tone) {
	var box = E('div', { 'class': 'rrws-metric' });
	box.appendChild(E('div', { 'class': 'rrws-metric-label' }, label));
	box.appendChild(E('div', { 'class': 'rrws-metric-val' + (tone ? ' rrws-text-' + tone : '') }, value));
	return box;
}

function latencyTone(v) {
	var n = parseFloat(v);
	if (!isFinite(n) || n <= 0) return 'bad';
	if (n < 0.4) return 'ok';
	if (n < 1.2) return 'warn';
	return 'bad';
}

function speedTone(v) {
	var n = parseFloat(v);
	if (!isFinite(n) || n <= 0) return '';
	if (n >= 10) return 'ok';
	if (n >= 3) return 'warn';
	return 'bad';
}

// HTTP 404 from api.telegram.org/getMe without a bot token is proof the API
// is reachable, not a failure; 302 on t.me likewise means Telegram answered.
function verdict(code, isError) {
	if (isError) return { text: 'Нет доступа', tone: 'bad' };
	var c = parseInt(code, 10);
	if (c === 200 || c === 204) return { text: 'Работает', tone: 'ok' };
	if (c === 302 || c === 404) return { text: 'Ответил', tone: 'warn' };
	if (c === 403) return { text: 'Заблокирован', tone: 'bad' };
	return { text: c ? 'Ошибка HTTP ' + c : 'Нет ответа', tone: 'bad' };
}

function testLabel(url) {
	if (url.indexOf('__down') >= 0) return 'Скорость: Cloudflare (1 МБ)';
	if (url.indexOf('youtube.com/results') >= 0) return 'Скорость: YouTube';
	if (url.indexOf('t.me/s/') >= 0) return 'Скорость: Telegram';
	if (url.indexOf('cdn-cgi/trace') >= 0) return 'Выход, узел и страна';
	if (url.indexOf('youtube.com/generate_204') >= 0) return 'YouTube (быстрый тест)';
	if (url.indexOf('youtube.com') >= 0) return 'YouTube (главная)';
	if (url.indexOf('api.telegram.org') >= 0) return 'Telegram API';
	if (url.indexOf('t.me') >= 0) return 'Telegram (веб)';
	if (url.indexOf('ipinfo.io') >= 0) return 'IP и геолокация';
	if (url.indexOf('ipify.org') >= 0) return 'Внешний IP';
	if (url.indexOf('generate_204') >= 0) return 'Google (быстрый тест)';
	if (url.indexOf('/meta') >= 0) return 'Данные Cloudflare';
	return url.replace(/^https?:\/\//, '');
}

// Pull the few facts an ordinary user cares about out of a trace or ipinfo body.
function exitSummary(r) {
	var out = (r && r.output) || '';
	var m = {};
	var i, line, kv, p;
	var lines = out.split('\n');
	for (i = 0; i < lines.length; i++) {
		line = lines[i].trim();
		if (line.indexOf('=') > 0) {
			kv = line.split('=');
			m[kv[0]] = kv.slice(1).join('=');
		}
	}
	if (m.warp) {
		p = [];
		p.push('WARP: ' + (m.warp === 'on' ? 'включён' : 'выключен'));
		if (m.colo) p.push('узел ' + m.colo);
		if (m.loc) p.push('страна ' + m.loc);
		if (m.ip) p.push('IP ' + m.ip);
		return p.join(' · ');
	}
	if (out.indexOf('"ip"') >= 0) {
		var tryJson = function() {
			var start = out.indexOf('{');
			if (start < 0) return null;
			return JSON.parse(out.slice(start, out.lastIndexOf('}') + 1));
		};
		try {
			var j = tryJson();
			if (j && j.ip) {
				p = ['IP ' + j.ip];
				if (j.city) p.push(j.city);
				if (j.country) p.push('страна ' + j.country);
				if (j.org) p.push(j.org);
				return p.join(' · ');
			}
		} catch (e) { /* not JSON - fall through */ }
	}
	return '';
}

function showPending(container, text) {
	while (container.firstChild) container.removeChild(container.firstChild);
	container.style.display = 'block';
	var row = E('div', { 'class': 'rrws-socks-head' });
	row.appendChild(badge('Проверка…', 'info'));
	row.appendChild(E('span', { style: 'font-size:13px' }, text));
	container.appendChild(row);
}

function showError(container, err) {
	while (container.firstChild) container.removeChild(container.firstChild);
	container.style.display = 'block';
	var row = E('div', { 'class': 'rrws-socks-head' });
	row.appendChild(badge('Ошибка', 'bad'));
	container.appendChild(row);
	container.appendChild(E('div', { 'class': 'rrws-socks-exit' }, String(err || 'Нет ответа от прокси')));
}

function single(container, r, url) {
	while (container.firstChild) container.removeChild(container.firstChild);
	container.style.display = 'block';
	if (!r || r.error) return showError(container, r && r.error);
	var v = verdict(r.http_code, false);
	var head = E('div', { 'class': 'rrws-socks-head' });
	head.appendChild(badge(v.text, v.tone));
	head.appendChild(E('span', { 'class': 'rrws-socks-title' }, testLabel(url)));
	head.appendChild(E('code', { 'class': 'rrws-socks-url' }, url));
	container.appendChild(head);

	var speed = parseFloat(r.speed_mbps) || 0;
	var metrics = E('div', { 'class': 'rrws-socks-metrics' });
	metrics.appendChild(metric('Время доступа', secText(r.ttfb_s), latencyTone(r.ttfb_s)));
	metrics.appendChild(metric('Скорость', speed > 0 ? (numText(speed) + ' Мбит/с') : '—',
		speed > 0 ? speedTone(speed) : ''));
	metrics.appendChild(metric('Всего', secText(r.total_s)));
	metrics.appendChild(metric('HTTP', String(r.http_code || '—'), v.tone));
	container.appendChild(metrics);

	var exit = exitSummary(r);
	if (exit) container.appendChild(E('div', { 'class': 'rrws-socks-exit' }, exit));

	var foot = E('div', { 'class': 'rrws-socks-foot' });
	foot.appendChild(E('span', {}, 'Размер: ' + (r.size_bytes || 0) + ' Б' +
		(speed > 0 ? '' : ' · для замера скорости выберите тест на 1 МБ или главную YouTube')));
	container.appendChild(foot);
}

function suite(container, items) {
	while (container.firstChild) container.removeChild(container.firstChild);
	container.style.display = 'block';
	var okCount = 0;
	items.forEach(function(it) {
		if (it.r && !it.r.error) {
			var c = parseInt(it.r.http_code, 10);
			if (c === 200 || c === 204) okCount++;
		}
	});
	var head = E('div', { 'class': 'rrws-socks-head' });
	head.appendChild(badge(okCount === items.length ? 'Все тесты прошли'
		: (okCount + ' из ' + items.length + ' прошли'), okCount === items.length ? 'ok' : 'warn'));
	head.appendChild(E('span', { 'class': 'rrws-socks-title' }, 'Комплексная проверка туннеля'));
	container.appendChild(head);

	var tbl = E('table', { 'class': 'rrws-socks-table' });
	var thead = E('thead', {});
	var htr = E('tr', {});
	['Тест', 'Статус', 'Доступ', 'Скорость'].forEach(function(t) {
		htr.appendChild(E('th', {}, t));
	});
	thead.appendChild(htr);
	tbl.appendChild(thead);

	var tbody = E('tbody', {});
	items.forEach(function(it) {
		var r = it.r;
		var tr = E('tr', {});
		var name = E('td', {});
		name.appendChild(E('div', {}, testLabel(it.url)));
		name.appendChild(E('div', { 'class': 'rrws-socks-sub' }, it.url.replace(/^https?:\/\//, '')));
		tr.appendChild(name);

		var v = (r && r.error) ? { text: 'Нет доступа', tone: 'bad' } : verdict(r && r.http_code, false);
		var st = E('td', {});
		st.appendChild(badge(v.text, v.tone));
		tr.appendChild(st);

		tr.appendChild(E('td', { 'class': 'rrws-text-' + latencyTone(r && r.ttfb_s) },
			(r && r.error) ? '—' : secText(r && r.ttfb_s)));
		var speed = (r && parseFloat(r.speed_mbps)) || 0;
		tr.appendChild(E('td', { 'class': 'rrws-text-' + (speed > 0 ? speedTone(speed) : '') },
			speed > 0 ? (numText(speed) + ' Мбит/с') : '—'));
		tbody.appendChild(tr);

		var exit = (r && !r.error) ? exitSummary(r) : '';
		if (exit || (r && String(r.http_code) === '404')) {
			var dtr = E('tr', { 'class': 'rrws-socks-detail' });
			var td = E('td', { colspan: '4' }, exit ||
				'HTTP 404 без токена: сервер Telegram ответил, значит API доступен');
			dtr.appendChild(td);
			tbody.appendChild(dtr);
		}
	});
	tbl.appendChild(tbody);
	container.appendChild(tbl);
}

return baseclass.extend({
	showPending: showPending,
	showError: showError,
	single: single,
	suite: suite
});
