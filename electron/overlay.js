const root = document.getElementById('root');
let state = { kind: 'none' };
let closing = false;
let closingKind = null;
let hideTimer = null;
let showTimer = null;
let pending = null;
let captured = {};

const CLOSE_MS = {
  menu: 150, dropdown: 150, panel: 150, select: 150, tooltip: 140, preview: 150,
  modal: 160, tabsearch: 160, sidepanel: 170, toast: 160, address: 150, addmenu: 180, addedtoast: 180,
};

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Placement: keep every card inside the window, next to its anchor.
// `anchor` is the hovered element's real rect (left/top/right/bottom).
// Cards flip above/left when there is no room below/right, and are
// clamped so they never leave the window or drift to the middle.
const EDGE_PAD = 8;
function clampToWindow(left, top, w, h) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const x = Math.max(EDGE_PAD, Math.min(left, Math.max(EDGE_PAD, vw - w - EDGE_PAD)));
  const y = Math.max(EDGE_PAD, Math.min(top, Math.max(EDGE_PAD, vh - h - EDGE_PAD)));
  return { left: x, top: y };
}
// Decide a card box from an anchor rect + desired side. Width/height come
// from the caller (known CSS sizes or measured after render).
function placeFromAnchor(anchor, w, h, prefer) {
  if (!anchor) return null;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  let left;
  let top;
  if (prefer === 'above') { top = anchor.top - h - 6; left = anchor.left; }
  else if (prefer === 'left') { left = anchor.left - w - 6; top = anchor.top; }
  else if (prefer === 'right') { left = anchor.right + 6; top = anchor.top; }
  else { top = anchor.bottom + 6; left = anchor.left; }
  // Flip to the other side when the preferred side has no room.
  if (prefer === 'below' || prefer === 'above') {
    const belowRoom = vh - anchor.bottom;
    const aboveRoom = anchor.top;
    if (prefer === 'below' && belowRoom < h + 12 && aboveRoom > belowRoom) top = anchor.top - h - 6;
    if (prefer === 'above' && aboveRoom < h + 12 && belowRoom > aboveRoom) top = anchor.bottom + 6;
  }
  if (prefer === 'left' || prefer === 'right') {
    const rightRoom = vw - anchor.right;
    const leftRoom = anchor.left;
    if (prefer === 'right' && rightRoom < w + 12 && leftRoom > rightRoom) left = anchor.left - w - 6;
    if (prefer === 'left' && leftRoom < w + 12 && rightRoom > leftRoom) left = anchor.right + 6;
  }
  return clampToWindow(Math.round(left), Math.round(top), w, h);
}
// After render: measure the card and clamp/flip it inside the window.
function confineCard(el, anchor, prefer) {
  if (!el) return;
  const w = el.offsetWidth;
  const h = el.offsetHeight;
  if (!w || !h) return;
  let box = null;
  if (anchor) box = placeFromAnchor(anchor, w, h, prefer);
  if (!box) {
    const r = el.getBoundingClientRect();
    box = clampToWindow(r.left, r.top, w, h);
  }
  el.style.left = `${box.left}px`;
  el.style.top = `${box.top}px`;
  el.style.right = 'auto';
  if (el.classList.contains('app-tooltip')) el.style.transform = 'translateX(-50%)';
}

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && state.kind !== 'none' && state.kind !== 'tooltip' && state.kind !== 'preview' && state.kind !== 'toast') {
    event.preventDefault();
    requestClose();
  }
});

window.addEventListener('blur', () => { releasePointerState(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) releasePointerState(); });

function releasePointerState() {
  try { if (document.hasPointerCapture && document.activeElement && document.activeElement.releasePointerCapture) { /* no-op guard */ } } catch {}
  try {
    const active = document.activeElement;
    if (active && active.releasePointerCapture) active.releasePointerCapture(0);
  } catch {}
}

function requestClose() {
  if (state.kind === 'none' || closing) return;
  closing = true;
  releasePointerState();
  // Report the close to main at once. Main re-arms click-through
  // now, so the app can never sit dead during the close animation.
  try { window.duskOverlay.invoke('overlay:request-hide').catch(() => {}); } catch {}
  closingKind = state.kind;
  render();
  const ms = CLOSE_MS[state.kind] || 150;
  // Do not let a later re-render cancel this timer (the state handler
  // clears hideTimer). The timer only fires for the kind it closed,
  // and only once; a fresh show of the same kind clears it there.
  const closedKind = closingKind;
  if (hideTimer) clearTimeout(hideTimer);
  hideTimer = setTimeout(() => {
    hideTimer = null;
    if (state.kind !== closedKind) return;
    const kind = state.kind;
    state = { kind: 'none' };
    root.innerHTML = '';
    root.dataset.kind = 'none';
    window.duskOverlay.invoke('overlay:request-hide').catch(() => {});
    if (kind === 'sidepanel') window.duskOverlay.invoke('overlay:panel-closed').catch(() => {});
    closing = false;
    closingKind = null;
    if (pending) applyPending();
  }, ms);
}

function applyPending() {
  if (!pending) return;
  const next = pending;
  pending = null;
  state = next;
  closing = false;
  closingKind = null;
  render();
}

function menuItemsHtml(items) {
  const list = Array.isArray(items) ? items : (items && Array.isArray(items.items) ? items.items : []);
  return (list || []).map((item) => {
    if (item.separator) return '<div class="menu-separator"></div>';
    const icon = item.icon ? `<span class="suggestion-icon" data-icon="${esc(item.icon)}"></span>` : '';
    const dot = item.color ? `<span class="menu-color-dot" style="background:${esc(item.color)}"></span>` : '';
    const hint = item.hint ? `<kbd>${esc(item.hint)}</kbd>` : '';
    const check = item.checked ? '<span class="menu-check">✓</span>' : '';
    return `<button type="button" class="menu-item ${item.danger ? 'is-danger' : ''}" data-action="${esc(item.action || '')}" ${item.disabled ? 'disabled' : ''} data-icon-right="${esc(item.iconRight || '')}">${dot}${icon}<span>${esc(item.label)}</span>${hint}${check}</button>`;
  }).join('');
}

function iconsHtml() {
  return (items) => items;
}

function modalHtml(s) {
  const footer = (s.footerButtons || []).map((b) =>
    `<button type="button" class="btn ${esc(b.kind || '')}" data-action="${esc(b.action || '')}" ${b.disabled ? 'disabled' : ''}>${b.icon ? `<span class="suggestion-icon" data-icon="${esc(b.icon)}"></span>` : ''}<span>${esc(b.label)}</span></button>`,
  ).join('<span class="modal-foot-spacer"></span>');
  const body = (s.fields || []).map((f) => {
    if (f.type === 'textarea') {
      return `<label><span class="field-label">${esc(f.label)}</span><textarea class="field-input" data-field="${esc(f.key)}" rows="4" ${f.autofocus ? 'autofocus' : ''}>${esc(f.value || '')}</textarea>${f.hint ? `<span class="field-hint">${esc(f.hint)}</span>` : ''}</label>`;
    }
    return `<label><span class="field-label">${esc(f.label)}</span><input class="field-input" data-field="${esc(f.key)}" type="text" value="${esc(f.value || '')}" ${f.autofocus ? 'autofocus' : ''} />${f.hint ? `<span class="field-hint">${esc(f.hint)}</span>` : ''}</label>`;
  }).join('');
  const bodyHtml = s.bodyText ? `<p style="margin:0;font-size:15px;line-height:1.45">${esc(s.bodyText)}</p>` : `<div class="form-stack">${body}</div>`;
  return `<div class="dim ${closing && closingKind === 'modal' ? 'is-closing' : ''}" data-action="__backdrop"></div>
    <div class="modal-card ${closing && closingKind === 'modal' ? 'is-closing' : ''}" style="width:${esc(s.width || 480)}px" role="dialog" aria-label="${esc(s.title || '')}">
      <h2 class="modal-title">${esc(s.title || '')}</h2>
      ${s.subtitle ? `<p class="modal-subtitle">${esc(s.subtitle)}</p>` : ''}
      <div class="modal-body">${bodyHtml}</div>
      ${footer ? `<div class="modal-foot">${footer}</div>` : ''}
    </div>`;
}

let hoverSent = null;
function reportHover() {
  if (state.kind === 'none') {
    if (hoverSent !== false) { hoverSent = false; try { window.duskOverlay.invoke('overlay:hover', { hovered: false }).catch(() => {}); } catch {} }
    return;
  }
  // Pointer position over the dim/backdrop or over a card means the
  // overlay window must capture clicks; empty transparent areas must
  // pass clicks through to the page below.
  const el = document.elementFromPoint(lastX, lastY);
  const over = Boolean(el && el.closest && el.closest('.dim, .card, .modal-card, .tab-search-panel, .sidepanel, .address-popover, .tab-preview, .app-tooltip, .toast, .add-menu-card, .added-toast'));
  if (hoverSent !== over) {
    hoverSent = over;
    window.duskOverlay.invoke('overlay:hover', { hovered: over }).catch(() => {});
  }
}
let lastX = 0; let lastY = 0;
document.addEventListener('mousemove', (e) => { lastX = e.clientX; lastY = e.clientY; reportHover(); }, true);
document.addEventListener('mouseout', (e) => {
  if (!e.relatedTarget) {
    if (hoverSent !== false) { hoverSent = false; window.duskOverlay.invoke('overlay:hover', { hovered: false }).catch(() => {}); }
  }
}, true);

function render() {
  const s = state;
  root.dataset.kind = s.kind;
  let html = '<div class="overlay-root">';
  const cls = (kind) => (closing && closingKind === kind ? ' is-closing' : '');

  if (s.kind === 'menu') {
    const groups = (s.groups || []).map((g) => `<div class="menu-group">${menuItemsHtml(Array.isArray(g) ? g : (g.items || []))}</div>`).join('');
    html += `<div class="card menu-card${cls('menu')}" style="right:${esc(s.right || 12)}px;top:${esc(s.top || 8)}px;width:${esc(s.width || 300)}px">
      <div class="menu-heading"><span class="menu-title"><img class="menu-mark-img" src="data:image/png;base64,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" width="22" height="22" alt="" />Dusk Browser</span>
      <button type="button" class="menu-close" data-action="__close" aria-label="Close menu">${iconSvg('x', 14)}</button></div>
      ${groups}
      <div class="menu-foot">${iconSvg('clock', 12)}<span>Local-first. No Dusk account. No browsing-history upload.</span></div>
    </div>`;
  } else if (s.kind === 'dropdown') {
    html += `<div class="card${cls('dropdown')}" style="left:${esc(s.left || 8)}px;top:${esc(s.top || 8)}px;min-width:${esc(s.minWidth || 210)}px">${menuItemsHtml(s.items)}</div>`;
  } else if (s.kind === 'panel') {
    const header = s.header || {};
    const avatarImg = header.picture ? `<img class="panel-avatar-img" src="${esc(header.picture)}" alt="" />` : `<span class="panel-avatar-letter" style="background:${esc(header.color || '#B9A3FF')}">${esc(header.letter || '?')}</span>`;
    const headerHtml = header.name ? `<div class="panel-head"><span class="panel-avatar">${avatarImg}</span><div class="panel-head-copy"><strong>${esc(header.name)}</strong><span>${esc(header.sub || '')}</span></div></div>` : (s.title ? `<div class="panel-title-bar"><strong>${esc(s.title)}</strong><span>${esc(s.subtitle || '')}</span></div>` : '');
    const rows = (s.rows || []).map((row) => {
      if (row.separator) return '<div class="panel-separator"></div>';
      const leftIcon = row.icon ? `<span class="panel-row-icon" data-icon="${esc(row.icon)}"></span>` : '';
      const avatar = row.picture ? `<img class="panel-avatar-img panel-row-avatar" src="${esc(row.picture)}" alt="" />` : row.color ? `<span class="panel-row-letter" style="background:${esc(row.color)}">${esc(row.letter || (row.label || '?').slice(0, 1))}</span>` : '';
  const right = row.rightLabel ? `<button type="button" class="panel-right-button" data-action="__right__:${esc(row.action || '')}" ${row.disabled ? 'disabled' : ''}>${esc(row.rightLabel)}</button>` : row.hint ? `<span class="panel-hint">${esc(row.hint)}</span>` : '';
      return `<div class="panel-row ${row.danger ? 'is-danger' : ''}"><button type="button" class="panel-row-main" data-action="${esc(row.action || '')}" ${row.disabled ? 'disabled' : ''}>${avatar}${leftIcon}<span class="panel-row-label">${esc(row.label || '')}</span></button>${right}</div>`;
    }).join('');
    html += `<div class="card panel-card${cls('panel')}" style="left:${esc(s.left || 8)}px;top:${esc(s.top || 8)}px;width:${esc(s.width || 340)}px;max-height:${esc(s.maxHeight || 520)}px">${headerHtml}${rows}${s.foot ? `<div class="panel-foot">${esc(s.foot)}</div>` : ''}</div>`;
  } else if (s.kind === 'select') {
    const opts = (s.options || []).map((o, i) =>
      `<button type="button" class="select-option ${i === (s.activeIndex || 0) ? 'is-active' : ''}" data-action="${esc(o.value)}">${esc(o.label)}${o.value === s.value ? '<span class="menu-check">✓</span>' : ''}</button>`,
    ).join('');
    html += `<div class="card select-list${cls('select')}" style="left:${esc(s.left || 8)}px;top:${esc(s.top || 8)}px;width:${esc(s.width || 200)}px">${opts}</div>`;
  } else if (s.kind === 'tooltip') {
    html += `<div class="app-tooltip ${s.above ? 'is-above' : ''}${cls('tooltip')}" style="left:${esc(s.x || 0)}px;top:${esc(s.y || 0)}px" role="tooltip">${esc(s.text || '')}</div>`;
  } else if (s.kind === 'preview') {
    const img = captured[s.tabId]
      ? `<img src="${captured[s.tabId]}" alt="" />`
      : `<div class="tab-preview-image"><div style="display:grid;place-items:center;height:100%"><img src="data:image/png;base64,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" width="38" height="38" alt="" style="width:38px;height:38px;object-fit:contain" /></div></div>`;
    const anchor = s.anchor || { left: s.left || 12, top: Math.max(0, (s.top || 51) - 48), right: (s.left || 12) + 200, bottom: (s.top || 51) - 6 };
    const box = placeFromAnchor(anchor, 272, 210, 'below') || clampToWindow(s.left || 12, s.top || 51, 272, 210);
    html += `<div class="tab-preview${cls('preview')}" style="left:${box.left}px;top:${box.top}px">
      <div class="tab-preview-image">${img}</div>
      <div class="tab-preview-copy"><strong>${esc(s.title || '')}</strong><span>${esc(s.subtitle || '')}</span></div>
    </div>`;
  } else if (s.kind === 'address') {
    const rows = (s.rows || []).map((r, i) =>
      `<button type="button" class="suggestion-row ${i === (s.selected || 0) ? 'is-selected' : ''}" data-action="${i}">
        <span class="suggestion-icon" data-icon="${esc(r.icon || 'search')}"></span>
        <span class="suggestion-copy"><strong>${esc(r.title)}</strong>${r.subtitle ? `<small>${esc(r.subtitle)}</small>` : ''}</span>
        ${r.tag ? `<span class="suggestion-tag">${esc(r.tag)}</span>` : ''}
        ${r.kind === 'search' ? '<span class="suggestion-hint">↵</span>' : ''}
      </button>`,
    ).join('');
    html += `<div class="address-popover${cls('address')}" style="left:${esc(s.left || 12)}px;top:${esc(s.top || 100)}px;width:${esc(s.width || 420)}px">
      ${rows}
      ${s.foot ? `<div class="suggestion-foot">${iconSvg('shield', 12)}<span>${esc(s.foot)}</span></div>` : ''}
    </div>`;
  } else if (s.kind === 'modal') {
    html += modalHtml(s);
  } else if (s.kind === 'tabsearch') {
    const rows = (s.rows || []).map((r, i) =>
      `<button type="button" class="tab-search-row ${i === (s.selected || 0) ? 'is-selected' : ''}" data-action="${i}">
        <span class="suggestion-icon" data-icon="${esc(r.icon || 'globe')}"></span>
        <span class="suggestion-copy"><strong>${esc(r.title)}</strong><small>${esc(r.subtitle || '')}</small></span>
      </button>`,
    ).join('');
    html += `<div class="dim ${closing && closingKind === 'tabsearch' ? 'is-closing' : ''}" data-action="__backdrop"></div>
      <div class="tab-search-panel${cls('tabsearch')}" role="dialog" aria-label="Search tabs">
        <div class="tab-search-input">${iconSvg('search', 18)}
          <input id="tabsearch-input" type="text" value="${esc(s.query || '')}" placeholder="Search open tabs" autocomplete="off" />
          <button type="button" class="tab-search-close" data-action="__close" aria-label="Close">${iconSvg('x', 15)}</button>
        </div>
        ${rows}
      </div>`;
  } else if (s.kind === 'sidepanel') {
    const links = (s.links || []).map((l) =>
      `<button type="button" class="sidepanel-link" data-action="${esc(l.action || '')}"><span class="suggestion-icon" data-icon="${esc(l.icon || 'globe')}"></span><span>${esc(l.label)}${l.sub ? `<small>${esc(l.sub)}</small>` : ''}</span></button>`,
    ).join('');
    const paras = (s.lines || []).map((l) =>
      l.hint ? `<p class="hint">${esc(l.text)}</p>` : `<p>${esc(l.text)}</p>`,
    ).join('');
    html += `<div class="dim ${closing && closingKind === 'sidepanel' ? 'is-closing' : ''}" data-action="__backdrop"></div>
      <div class="sidepanel${cls('sidepanel')}" role="dialog" aria-label="${esc(s.title || '')}">
        <div class="sidepanel-head"><strong>${esc(s.title || '')}</strong>
          <button type="button" class="menu-close" data-action="__close" aria-label="Close">${iconSvg('x', 16)}</button>
        </div>
        <div class="sidepanel-body">${paras}${links}</div>
      </div>`;
  } else if (s.kind === 'addmenu') {
    const items = (s.items || []).map((item) => {
      if (item.separator) return '<div class="menu-separator"></div>';
      const icon = item.icon ? `<span class="suggestion-icon" data-icon="${esc(item.icon)}"></span>` : '';
      const hint = item.hint ? `<span class="add-menu-hint">${esc(item.hint)}</span>` : '';
      const check = item.checked ? '<span class="menu-check">✓</span>' : '';
      return `<button type="button" class="menu-item add-menu-item ${item.danger ? 'is-danger' : ''}" data-action="${esc(item.action || '')}" ${item.disabled ? 'disabled' : ''}>${icon}<span class="panel-row-label">${esc(item.label || '')}</span>${hint}${check}</button>`;
    }).join('');
    html += `<div class="card add-menu-card${cls('addmenu')}" style="left:${esc(s.left || 8)}px;top:${esc(s.top || 8)}px" role="dialog" aria-label="Add to playlist">
      <div class="add-menu-head"><strong>Add to playlist</strong></div>${items}
    </div>`;
  } else if (s.kind === 'addedtoast') {
    html += `<div class="added-toast${cls('addedtoast')}" style="left:${esc(s.left || 8)}px;top:${esc(s.top || 8)}px" role="status">
      <span class="added-toast-text">${esc(s.message || '')}</span><button type="button" class="added-toast-change" data-action="__change">Change</button>
    </div>`;
  } else if (s.kind === 'toast') {
    html += `<div class="toast toast-${esc(s.tone || 'default')}${cls('toast')}" role="status"><span>${esc(s.message || '')}</span></div>`;
  }

  html += '</div>';
  root.innerHTML = html;
  // Confine the card to the window (flip or clamp) using its real size.
  if (s.kind === 'preview') confineCard(root.querySelector('.tab-preview'), s.anchor, s.above ? 'above' : 'below');
  else if (s.kind === 'tooltip') {
    const el = root.querySelector('.app-tooltip');
    if (el) {
      if (s.anchor) {
        const w = el.offsetWidth || 120; const h = el.offsetHeight || 32;
        let above = Boolean(s.above);
        if (!above && s.anchor.bottom + 6 + h > window.innerHeight - EDGE_PAD && s.anchor.top - 6 - h >= EDGE_PAD) above = true;
        if (above && s.anchor.top - 6 - h < EDGE_PAD && s.anchor.bottom + 6 + h <= window.innerHeight - EDGE_PAD) above = false;
        const cx = Math.max(w / 2 + EDGE_PAD, Math.min((s.anchor.left + s.anchor.right) / 2, window.innerWidth - w / 2 - EDGE_PAD));
        el.style.left = `${Math.round(cx)}px`;
        el.style.top = `${Math.round(above ? s.anchor.top - 6 : s.anchor.bottom + 6)}px`;
        el.classList.toggle('is-above', above);
      } else confineCard(el, null, 'below');
    }
  } else if (s.kind === 'menu') {
    const el = root.querySelector('.card');
    if (el) {
      const r = el.getBoundingClientRect();
      const box = clampToWindow(r.left, r.top, r.width, r.height);
      el.style.left = `${box.left}px`; el.style.top = `${box.top}px`; el.style.right = 'auto';
    }
  } else if (s.kind === 'addmenu' || s.kind === 'addedtoast') {
    const el = root.querySelector('.add-menu-card') || root.querySelector('.added-toast');
    if (el) confineCard(el, s.anchor, (s.anchor && s.anchor.left > window.innerWidth / 2) ? 'left' : 'right');
  } else if (s.kind === 'dropdown' || s.kind === 'panel' || s.kind === 'select' || s.kind === 'address') {
    const el = root.querySelector('.address-popover') || root.querySelector('.select-list') || root.querySelector('.card');
    if (el) confineCard(el, s.anchor, 'below');
  }
  paintIcons();
  reportHover();
  if (s.kind === 'modal') {
    const first = root.querySelector('[autofocus], .field-input');
    if (first) {
      try { first.focus(); } catch {}
      // Select the existing text in the first field so typing
      // replaces the name instead of appending to it.
      if (first === root.querySelector('[autofocus], .field-input')) {
        try { first.select(); } catch {}
      }
    }
  }
  if (s.kind === 'tabsearch') {
    const input = document.getElementById('tabsearch-input');
    if (input) {
      input.focus();
      const pos = input.value.length;
      try { input.setSelectionRange(pos, pos); } catch {}
      input.addEventListener('input', () => {
        window.duskOverlay.invoke('overlay:field-change', { kind: 'tabsearch', field: 'query', value: input.value }).catch(() => {});
      });
      input.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter') {
          e.preventDefault();
          window.duskOverlay.invoke('overlay:address-key', { kind: 'tabsearch', key: e.key }).catch(() => {});
        }
      });
    }
  }
}

function iconSvg(name, size) {
  const s = size || 15;
  const paths = {
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
    shield: '<path d="M12 22s8-3.6 8-10V5l-8-3-8 3v7c0 6.4 8 10 8 10z"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  };
  const p = paths[name] || paths.search;
  return `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
}

const ICON_PATHS = {
  plus: '<path d="M5 12h14M12 5v14"/>',
  video: '<path d="m22 8-6 4 6 4V8Z"/><rect x="2" y="6" width="14" height="12" rx="2"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/>',
  heart: '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>',
  music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
  play: '<polygon points="6 3 20 12 6 21 6 3"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  layers: '<path d="m12 2 9 5-9 5-9-5 9-5z"/><path d="m3 12 9 5 9-5"/><path d="m3 17 9 5 9-5"/>',
  bookmark: '<path d="M19 21l-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/>',
  puzzle: '<path d="M14 7V4a2 2 0 1 0-4 0v3H7a2 2 0 0 0-2 2v3H2a2 2 0 1 0 0 4h3v3a2 2 0 1 0 4 0v-3h3a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3z"/>',
  book: '<path d="M2 4h6a4 4 0 0 1 4 4v12a3 3 0 0 0-3-3H2z"/><path d="M22 4h-6a4 4 0 0 0-4 4v12a3 3 0 0 1 3-3h7z"/>',
  terminal: '<path d="m4 17 6-6-6-6"/><path d="M12 19h8"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
  shield: '<path d="M12 22s8-3.6 8-10V5l-8-3-8 3v7c0 6.4 8 10 8 10z"/>',
  keyboard: '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M6 14h.01M18 14h.01M9 14h6"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>',
  pin: '<path d="M12 17v5"/><path d="M9 3h6l1 7 3 3H5l3-3 1-7z"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  volume: '<path d="M11 5 6 9H2v6h4l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/>',
  volumex: '<path d="M11 5 6 9H2v6h4l5 4V5z"/><path d="m22 9-6 6"/><path d="m16 9 6 6"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a15 15 0 0 1 0 18 15 15 0 0 1 0-18z"/>',
  external: '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  pencil: '<path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/>',
  trash: '<path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
  palette: '<circle cx="13.5" cy="6.5" r="1" fill="currentColor"/><circle cx="17.5" cy="10.5" r="1" fill="currentColor"/><circle cx="8.5" cy="7.5" r="1" fill="currentColor"/><circle cx="6.5" cy="12.5" r="1" fill="currentColor"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.524c3.843 0 6.837-3.063 6.837-6.844C22.5 6.53 17.5 2 12 2z"/>',
  user: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 1 4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a2 2 0 0 1 0 3.75"/>',
  key: '<circle cx="7.5" cy="15.5" r="4.5"/><path d="m10.8 12.2 8.5-8.5"/><path d="m16 4 3 3"/><path d="m19 7 3-3"/>',
  guest: '<circle cx="12" cy="8" r="4"/><path d="M4 21v-1a7 7 0 0 1 14 0v1"/>',
  logout2: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>',
  cookie: '<path d="M12 2a10 10 0 1 0 10 10 4 4 0 0 1-5-5 4 4 0 0 1-5-5"/><path d="M8.5 8.5v.01M16 15.5v.01M12 12v.01M11 17v.01M7 14v.01"/>',
  gauge: '<path d="m12 14 4-4"/><path d="M3.34 19a10 10 0 1 1 17.32 0"/>',
  key: '<circle cx="7.5" cy="15.5" r="4.5"/><path d="m10.8 12.2 8.5-8.5"/><path d="m16 4 3 3"/><path d="m19 7 3-3"/>',
  database: '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14a9 3 0 0 0 18 0V5"/><path d="M3 12a9 3 0 0 0 18 0"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0 4-4 4 4 0 0 1 4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a2 2 0 0 1 0 3.75"/>',
  monitor: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>',
  moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41 1.41M17.66 17.66l1.41 1.41"/>',
  sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3"/><path d="M1 14h6M9 8h6M17 16h6"/>',
  blocks: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/>',
};

function paintIcons() {
  document.querySelectorAll('[data-icon]').forEach((el) => {
    const name = el.getAttribute('data-icon');
    const p = ICON_PATHS[name] || ICON_PATHS.globe;
    el.innerHTML = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
  });
}

root.addEventListener('click', (event) => {
  const btn = event.target.closest('[data-action]');
  if (!btn) return;
  const action = btn.getAttribute('data-action');
  if (action === '__close' || action === '__backdrop') { requestClose(); return; }
  if (action && action.startsWith('__right__:')) {
    window.duskOverlay.invoke('overlay:action', { kind: state.kind, action, payload: { right: true } }).catch(() => {});
    if (state.kind === 'panel') requestClose();
    return;
  }
  if (state.kind === 'modal') {
    collectFields();
    window.duskOverlay.invoke('overlay:action', { kind: 'modal', action, fields: currentFields() }).catch(() => {});
    return;
  }
  if (state.kind === 'sidepanel') {
    window.duskOverlay.invoke('overlay:action', { kind: 'sidepanel', action }).catch(() => {});
    requestClose();
    return;
  }
  if (state.kind === 'addmenu') {
    window.duskOverlay.invoke('overlay:action', { kind: 'addmenu', action }).catch(() => {});
    // Let the action round-trip land first, so a following
    // addedtoast (or a modal) can replace this menu. A fast close
    // here set `closing`, and the toast then sat in `pending`
    // unseen (applyPending is never called for these kinds).
    setTimeout(() => { if (state.kind === 'addmenu') requestClose(); }, 60);
    return;
  }
  if (state.kind === 'addedtoast') {
    window.duskOverlay.invoke('overlay:action', { kind: 'addedtoast', action }).catch(() => {});
    setTimeout(() => { if (state.kind === 'addedtoast') requestClose(); }, 60);
    return;
  }
  if (state.kind === 'tabsearch') {
    window.duskOverlay.invoke('overlay:action', { kind: 'tabsearch', action }).catch(() => {});
    requestClose();
    return;
  }
  window.duskOverlay.invoke('overlay:action', { kind: state.kind, action }).catch(() => {});
  if (state.kind === 'menu' || state.kind === 'dropdown' || state.kind === 'panel' || state.kind === 'select' || state.kind === 'address') requestClose();
});

root.addEventListener('input', (event) => {
  const el = event.target.closest('[data-field]');
  if (!el) return;
  window.duskOverlay.invoke('overlay:field-change', { kind: state.kind, field: el.getAttribute('data-field'), value: el.value }).catch(() => {});
});

function currentFields() {
  const out = {};
  document.querySelectorAll('[data-field]').forEach((el) => { out[el.getAttribute('data-field')] = el.value; });
  return out;
}
function collectFields() {}

window.duskOverlay.onEvent((msg) => {
  if (!msg || typeof msg !== 'object') return;
  if (msg.type === 'state') {
    // A close animation is running: keep its timer. Only a show of a
    // different kind (or none) replaces it immediately.
    if (hideTimer && !closing) { clearTimeout(hideTimer); hideTimer = null; }
    if (closing) {
      if ((msg.state && msg.state.kind === closingKind) || !msg.state || msg.state.kind === 'none') {
        // Same kind being re-sent (or being hidden): finish the close.
        return;
      }
      pending = msg.state; return;
    }
    const next = msg.state || { kind: 'none' };
    // Avoid replaying the open animation when the same state is sent again.
    if (!closing && JSON.stringify(state) === JSON.stringify(next)) return;
    state = next;
    render();
  } else if (msg.type === 'capture') {
    if (msg.tabId && msg.image && msg.image.length < 600000) {
      captured[msg.tabId] = msg.image;
      const keys = Object.keys(captured);
      if (keys.length > 40) delete captured[keys[0]];
    }
    if (state.kind === 'preview' && msg.tabId === state.tabId) render();
  } else if (msg.type === 'focus-main') {
    window.duskOverlay.invoke('overlay:focus-main').catch(() => {});
  }
});

document.addEventListener('keydown', (event) => {
  if (state.kind === 'select' || state.kind === 'address' || state.kind === 'tabsearch') {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Enter') {
      event.preventDefault();
      window.duskOverlay.invoke('overlay:address-key', { kind: state.kind, key: event.key }).catch(() => {});
    }
  }
});

root.dataset.kind = 'none';
