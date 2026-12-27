'use strict';
'require baseclass';

// Page CSS, injected once per browser session.

var pageCssInjected = false;

function injectPageCss() {
	if (pageCssInjected) return;
	pageCssInjected = true;
	var css = [
		// Panels sit one theme step above the page background and carry a frame.
		'html .cbi-section.rrws-panel, html .rrws-panel {',
		'  border: 1px solid var(--border-color-medium, rgba(128,128,128,.35));',
		'  border-radius: 6px;',
		'  padding: 12px 14px;',
		'  margin: 14px 0;',
		'  background: var(--background-color-medium, transparent);',
		'}',
		// On a light background the same token resolves the other way, so no
		// separate light-theme frame is needed.
		'.rrws-panel > h3:first-child {',
		'  margin-top: 0;',
		'  padding-bottom: 6px;',
		'  border-bottom: 1px solid var(--border-color-low, #e4e4e4);',
		'}',
		// The log pane and the checkbox lists sit inside a panel and need the
		// same treatment as the panel border, not the old fixed colours.
		'.rrws-panel pre {',
		'  background: var(--background-color-high, #111);',
		'  border: 1px solid var(--border-color-low, #e4e4e4);',
		'}',
		'.rrws-checklist {',
		'  border: 1px solid var(--border-color-medium, rgba(128,128,128,.5));',
		'  border-radius: 4px;',
		'}',
		// A clickable disclosure needs to look clickable: the log summary was
		// plain text and read as an empty area.
		'.rrws-disclosure > summary {',
		'  cursor: pointer;',
		'  padding: 6px 14px;',
		'  font-weight: 600;',
		'  border: 1px solid var(--border-color-medium, rgba(128,128,128,.5));',
		'  border-radius: 6px;',
		'  background: var(--background-color-low, transparent);',
		'  list-style: none;',
		// inline-flex, not flex: a block-level summary stretches to the full
		// width of the panel, so the button looked like a bar rather than a
		// button. inline-flex sizes it to its own label and triangle.
		'  display: inline-flex;',
		'  align-items: center;',
		'  gap: 8px;',
		'  user-select: none;',
		'}',
		'.rrws-disclosure > summary::-webkit-details-marker { display: none; }',
		// Triangle drawn from a border so it does not depend on a font glyph
		// being present on the router's browser.
		'.rrws-disclosure > summary::before {',
		'  content: "";',
		'  width: 0; height: 0;',
		'  border-left: 6px solid currentColor;',
		'  border-top: 5px solid transparent;',
		'  border-bottom: 5px solid transparent;',
		'  transition: transform .15s;',
		'}',
		'.rrws-disclosure[open] > summary::before { transform: rotate(90deg); }',
		'.rrws-disclosure[open] > summary { margin-bottom: 8px; }',
		'.rrws-disclosure[open] > summary { border-bottom-left-radius: 0; border-bottom-right-radius: 0; }',
		// Result cards.
		'.rrws-card {',
		// Always two rows: the endpoint data and the actions. A single row only
		// works while there are two buttons; with more, the text column shrinks
		// to a few pixels and the labels wrap under the buttons.
		'  display: flex;',
		'  flex-direction: column;',
		'  align-items: stretch;',
		'  border-left: 4px solid var(--border-color-high, #444);',
		'  border-top: 1px solid var(--border-color-medium, rgba(128,128,128,.35));',
		'  border-right: 1px solid var(--border-color-medium, rgba(128,128,128,.35));',
		'  border-bottom: 1px solid var(--border-color-medium, rgba(128,128,128,.35));',
		'  border-radius: 4px;',
		'  padding: 8px 10px;',
		'  margin: 6px 0;',
		'  background: var(--background-color-low, rgba(255,255,255,.06));',
		'}',
		'.rrws-card-best { border-left-color: #16a34a; }',
		'.rrws-card-torn { border-left-color: #b91c1c; opacity: .65; }',
		// The metadata line follows the theme so it stays legible on whatever
		'.rrws-card-meta { font-size: 13px; margin-top: 4px; color: var(--text-color-medium, #666); }',
		// Rendered config preview: use the same surface as the log pane, but
		// keep long I1 strings from stretching the card sideways.
		// Indeterminate bar for find-junk / find-sni: those commands have no
		// numeric progress file, but the moving stripe shows the search is alive.
		'.rrws-tool-bar > div {',
		'  animation: rrws-indeterminate 1.4s ease-in-out infinite;',
		'}',
		'@keyframes rrws-indeterminate {',
		'  from { margin-left: -35%; }',
		'  to { margin-left: 100%; }',
		'}',
		'.rrws-tool-log {',
		'  background: var(--background-color-high, #111);',
		'  border: 1px solid var(--border-color-low, #e4e4e4);',
		'  padding: 8px 10px;',
		'  overflow-wrap: anywhere;',
		'}',
		'.rrws-config-preview pre {',
		'  margin: 0;',
		'  padding: 8px 10px;',
		'  font-size: 12px;',
		'  overflow-wrap: anywhere;',
		'  word-break: break-all;',
		'}',
		// Actions have their own full-width row and wrap instead of squeezing
		// the endpoint values into a narrow column.
		'.rrws-card-actions {',
		'  display: flex;',
		'  align-items: center;',
		'  flex-wrap: wrap;',
		'  gap: 6px;',
		'  margin-top: 8px;',
		'}',
		// On a phone the one-row layout has no room: the text column shrinks until
		// every label wraps onto its own line, which is what the mobile screenshot
		// showed. Below this width the card stacks instead - data on top, actions
		// underneath - and the actions get their own full-width row.
		'@media (max-width: 700px) {',
		// The endpoint line and the node summary both wrap on a phone; without this
		// the badges and node codes pile up with no separation.
		'  .rrws-card-meta { line-height: 1.6; }',
		// The label column in the settings blocks shrinks to a share of the row
		// instead of a fixed 230px, so the input keeps a usable width.
		'  .rrws-field-label { width: 40% !important; }',
		'}',
		'.rrws-field-label {',
		'  display: inline-block;',
		'  width: 230px;',
		'  color: var(--text-color-medium, #bbb);',
		'  vertical-align: top;',
		'}',
		// Sort keys, sitting between the summary and the cards.
		'.rrws-sortbar {',
		'  display: flex;',
		'  align-items: center;',
		'  gap: 6px;',
		'  flex-wrap: wrap;',
		'  margin: 4px 0 10px 0;',
		'}',
		'.rrws-sortbar-label {',
		'  font-size: 12px;',
		'  color: var(--text-color-medium, #888);',
		'  margin-right: 2px;',
		'}',
		// Colour-coded SOCKS5 check report (single result and suite table).
		'.rrws-socks-report {',
		'  display: none;',
		'  margin-top: 10px;',
		'  padding: 12px 14px;',
		'  border-radius: 6px;',
		'  border: 1px solid var(--border-color-medium, rgba(128,128,128,.35));',
		'  background: var(--background-color-low, rgba(255,255,255,.05));',
		'}',
		'.rrws-socks-head {',
		'  display: flex;',
		'  align-items: center;',
		'  gap: 10px;',
		'  flex-wrap: wrap;',
		'  margin-bottom: 10px;',
		'}',
		'.rrws-socks-title { font-weight: 600; font-size: 14px; }',
		'.rrws-socks-url { font-size: 11px; color: var(--text-color-medium, #888); overflow-wrap: anywhere; }',
		'.rrws-socks-badge {',
		'  display: inline-block;',
		'  padding: 3px 9px;',
		'  border-radius: 12px;',
		'  font-size: 12px;',
		'  font-weight: 600;',
		'  color: #fff;',
		'  white-space: nowrap;',
		'}',
		'.rrws-socks-badge.rrws-ok { background: #16a34a; }',
		'.rrws-socks-badge.rrws-warn { background: #d97706; }',
		'.rrws-socks-badge.rrws-bad { background: #dc2626; }',
		'.rrws-socks-badge.rrws-info { background: #2563eb; }',
		'.rrws-text-ok { color: #22c55e; }',
		'.rrws-text-warn { color: #f59e0b; }',
		'.rrws-text-bad { color: #ef4444; }',
		'.rrws-socks-metrics {',
		'  display: flex;',
		'  gap: 10px;',
		'  flex-wrap: wrap;',
		'}',
		'.rrws-metric {',
		'  flex: 1 1 130px;',
		'  padding: 8px 10px;',
		'  border-radius: 5px;',
		'  background: var(--background-color-high, rgba(0,0,0,.25));',
		'  border: 1px solid var(--border-color-low, rgba(128,128,128,.25));',
		'}',
		'.rrws-metric-label {',
		'  font-size: 11px;',
		'  color: var(--text-color-medium, #888);',
		'  margin-bottom: 4px;',
		'}',
		'.rrws-metric-val { font-size: 18px; font-weight: 600; }',
		'.rrws-socks-exit {',
		'  margin-top: 10px;',
		'  padding: 7px 10px;',
		'  border-left: 3px solid #22c55e;',
		'  background: var(--background-color-high, rgba(0,0,0,.25));',
		'  font-size: 13px;',
		'}',
		'.rrws-socks-foot {',
		'  margin-top: 8px;',
		'  font-size: 12px;',
		'  color: var(--text-color-medium, #888);',
		'}',
		'.rrws-socks-table { width: 100%; border-collapse: collapse; font-size: 13px; }',
		'.rrws-socks-table th {',
		'  text-align: left;',
		'  font-size: 11px;',
		'  font-weight: 600;',
		'  color: var(--text-color-medium, #888);',
		'  padding: 5px 8px;',
		'  border-bottom: 1px solid var(--border-color-medium, rgba(128,128,128,.35));',
		'}',
		'.rrws-socks-table td {',
		'  padding: 7px 8px;',
		'  border-bottom: 1px solid var(--border-color-low, rgba(128,128,128,.2));',
		'  vertical-align: middle;',
		'}',
		'.rrws-socks-sub { font-size: 11px; color: var(--text-color-medium, #888); overflow-wrap: anywhere; }',
		'.rrws-socks-detail td {',
		'  font-size: 12px;',
		'  color: var(--text-color-medium, #999);',
		'  padding-top: 0;',
		'}',
	].join('\n');

	var el = document.createElement('style');
	el.type = 'text/css';
	el.appendChild(document.createTextNode(css));
	document.head.appendChild(el);
}

return baseclass.extend({
	injectPageCss: injectPageCss
});
