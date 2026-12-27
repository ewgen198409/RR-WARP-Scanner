'use strict';
'require baseclass';

var stack = null;

function getStack() {
	if (stack && stack.isConnected) return stack;

	stack = document.createElement('div');
	stack.setAttribute('aria-live', 'polite');
	stack.setAttribute('aria-relevant', 'additions');
	stack.style.cssText = [
		'position:fixed', 'z-index:10000', 'top:12px', 'right:12px',
		'display:flex', 'flex-direction:column', 'gap:8px',
		'width:min(440px,calc(100vw - 24px))', 'pointer-events:none'
	].join(';');
	document.body.appendChild(stack);
	return stack;
}

function show(content, level) {
	var kind = level === 'error' ? 'error' : level === 'success' ? 'success' : 'info';
	var colors = {
		error: 'var(--error-color, #dc2626)',
		success: 'var(--success-color, #16a34a)',
		info: 'var(--primary-color, #2563eb)'
	};
	var card = document.createElement('div');
	card.setAttribute('role', kind === 'error' ? 'alert' : 'status');
	card.style.cssText = [
		'pointer-events:auto', 'display:flex', 'align-items:flex-start',
		'gap:12px', 'padding:12px 14px',
		'border:1px solid var(--border-color-medium, rgba(128,128,128,.45))',
		'border-left:4px solid ' + colors[kind], 'border-radius:6px',
		'background:var(--background-color-high, #fff)',
		'color:var(--text-color-high, #222)',
		'box-shadow:0 4px 18px rgba(0,0,0,.24)',
		'font-size:14px', 'line-height:1.45', 'overflow-wrap:anywhere'
	].join(';');

	var body = document.createElement('div');
	body.style.cssText = 'flex:1;min-width:0';
	if (typeof content === 'string') body.textContent = content;
	else if (content) body.appendChild(content);
	card.appendChild(body);

	var close = document.createElement('button');
	close.type = 'button';
	close.setAttribute('aria-label', 'Закрыть уведомление');
	close.textContent = '×';
	close.style.cssText = [
		'border:0', 'padding:0 2px', 'background:transparent',
		'color:inherit', 'font-size:20px', 'line-height:1',
		'cursor:pointer', 'opacity:.72'
	].join(';');
	card.appendChild(close);

	var host = getStack();
	var timer;
	var dismiss = function() {
		window.clearTimeout(timer);
		if (card.parentNode) card.parentNode.removeChild(card);
		if (!host.childElementCount && host.parentNode) {
			host.parentNode.removeChild(host);
			stack = null;
		}
	};
	close.addEventListener('click', dismiss);
	host.appendChild(card);
	timer = window.setTimeout(dismiss, kind === 'error' ? 12000 : 7000);

	while (host.childElementCount > 4)
		host.removeChild(host.firstElementChild);
}

return baseclass.extend({ show: show });
