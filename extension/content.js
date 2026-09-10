// ─── Server fetch (proxied via background to bypass page CSP) ───────────────

function serverFetch(url, options = {}) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage({
      action: 'fetch',
      url,
      options: { method: options.method || 'GET', headers: options.headers, body: options.body },
    }, resp => {
      if (chrome.runtime.lastError || !resp) { reject(new Error('no response')); return; }
      if (!resp.ok) { reject(new Error(resp.status)); return; }
      resolve({ ok: resp.ok, json: () => JSON.parse(resp.body) });
    });
  });
}

// ─── Helpers ────────────────────────────────────────────────────────────────

let overlayHost = null;   // tagging overlay
let markersHost = null;   // bookmark markers overlay

function escHtml(str) {
  return String(str ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function fmt(seconds) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function platform() {
  const h = location.hostname;
  if (h.includes('youtube.com')) return 'youtube';
  if (h.includes('netflix.com')) return 'netflix';
  if (h.includes('twitch.tv')) return 'twitch';
  if (h.includes('vimeo.com')) return 'vimeo';
  return 'other';
}

function canonicalUrl() {
  const p = platform();
  if (p === 'youtube') {
    const id = new URLSearchParams(location.search).get('v');
    if (id) return `https://www.youtube.com/watch?v=${id}`;
  }
  if (p === 'netflix') {
    const m = location.pathname.match(/\/watch\/(\d+)/);
    if (m) return `https://www.netflix.com/watch/${m[1]}`;
  }
  return location.href;
}

function thumbnail() {
  if (platform() === 'youtube') {
    const id = new URLSearchParams(location.search).get('v');
    if (id) return `https://img.youtube.com/vi/${id}/mqdefault.jpg`;
  }
  const og = document.querySelector('meta[property="og:image"]');
  return og ? og.content : null;
}

// ─── Edit overlay (from marker) ──────────────────────────────────────────────

let editOverlayHost = null;

function showEditOverlay(tagId, currentNote) {
  if (editOverlayHost) return;

  const host = document.createElement('div');
  host.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none;';
  const shadow = host.attachShadow({ mode: 'closed' });

  shadow.innerHTML = `
    <style>
      *{box-sizing:border-box;margin:0;padding:0}
      .backdrop{position:fixed;inset:0;background:rgba(0,0,0,.45);pointer-events:all;display:flex;align-items:center;justify-content:center;}
      .card{background:#111;border:1px solid #2a2a2a;border-radius:14px;padding:22px 24px;width:380px;box-shadow:0 24px 80px rgba(0,0,0,.9);font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:#fff;}
      .label{font-size:11px;color:#555;letter-spacing:.6px;text-transform:uppercase;margin-bottom:14px;}
      textarea{width:100%;background:#1a1a1a;border:1px solid #2e2e2e;border-radius:8px;color:#eee;font-size:14px;padding:10px 12px;resize:none;outline:none;font-family:inherit;line-height:1.55;transition:border .15s;}
      textarea:focus{border-color:#444;}
      textarea::placeholder{color:#3a3a3a;}
      .hint{font-size:11px;color:#3a3a3a;margin-top:7px;}
      .row{display:flex;justify-content:flex-end;gap:8px;margin-top:14px;}
      button{border:none;border-radius:7px;padding:8px 18px;font-size:13px;cursor:pointer;font-family:inherit;font-weight:500;transition:background .12s;}
      .cancel{background:#1e1e1e;color:#555;}.cancel:hover{background:#252525;color:#888;}
      .save{background:#f0f0f0;color:#000;}.save:hover{background:#ddd;}.save:disabled{opacity:.4;cursor:default;}
      .err{font-size:12px;color:#e05a5a;margin-top:8px;text-align:right;min-height:16px;}
    </style>
    <div class="backdrop">
      <div class="card">
        <div class="label">Edit tag note</div>
        <textarea placeholder="Add a note… (optional)" rows="3"></textarea>
        <div class="hint">⌘↵ to save · Esc to cancel</div>
        <div class="row">
          <button class="cancel">Cancel</button>
          <button class="save">Save</button>
        </div>
        <div class="err"></div>
      </div>
    </div>
  `;

  editOverlayHost = host;
  document.body.appendChild(host);

  const textarea = shadow.querySelector('textarea');
  const saveBtn  = shadow.querySelector('.save');
  const errEl    = shadow.querySelector('.err');

  textarea.value = currentNote;
  setTimeout(() => {
    textarea.focus();
    textarea.setSelectionRange(textarea.value.length, textarea.value.length);
  }, 30);

  function close() {
    host.remove();
    editOverlayHost = null;
  }

  async function save() {
    saveBtn.disabled = true;
    saveBtn.textContent = 'Saving…';
    errEl.textContent = '';
    try {
      const res = await serverFetch(`http://localhost:3333/tags/${tagId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ note: textarea.value.trim() || null }),
      });
      if (!res.ok) throw new Error();
      close();
      loadMarkersForCurrentPage();
    } catch {
      errEl.textContent = 'Could not reach server.';
      saveBtn.disabled = false;
      saveBtn.textContent = 'Save';
    }
  }

  const trap = e => e.stopPropagation();
  host.addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'Escape') close();
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) save();
  });
  ['keyup', 'keypress', 'mousedown', 'mouseup', 'click', 'pointerdown'].forEach(t => host.addEventListener(t, trap));

  shadow.querySelector('.save').addEventListener('click', save);
  shadow.querySelector('.cancel').addEventListener('click', close);
  shadow.querySelector('.backdrop').addEventListener('click', e => {
    if (e.target === shadow.querySelector('.backdrop')) close();
  });
}

// ─── Bookmark marker overlay ─────────────────────────────────────────────────

function removeMarkers() {
  markersHost?.remove();
  markersHost = null;
}

function renderMarkers(video, tags) {
  removeMarkers();
  if (!tags.length || !video.duration) return;

  const host = document.createElement('div');
  host.id = '__vt-markers__';
  const shadow = host.attachShadow({ mode: 'closed' });

  shadow.innerHTML = `
    <style>
      :host { all: initial; }
      .strip {
        position: relative;
        width: 100%;
        height: 100%;
        pointer-events: none;
      }
      .marker {
        position: absolute;
        bottom: 0;
        transform: translateX(-50%);
        width: 3px;
        height: 14px;
        background: #f5c518;
        border-radius: 2px 2px 0 0;
        pointer-events: all;
        cursor: pointer;
        transition: height .12s, background .12s;
      }
      .marker::after {
        content: '';
        position: absolute;
        top: -4px;
        left: 50%;
        transform: translateX(-50%);
        width: 8px;
        height: 8px;
        background: #f5c518;
        border-radius: 50%;
        transition: transform .12s;
      }
      .marker:hover { height: 20px; background: #fff; }
      .marker:hover::after { background: #fff; transform: translateX(-50%) scale(1.3); }
      .tooltip {
        position: absolute;
        bottom: 26px;
        left: 50%;
        transform: translateX(-50%);
        background: rgba(0,0,0,.92);
        color: #fff;
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
        font-size: 12px;
        line-height: 1.5;
        padding: 7px 10px;
        border-radius: 7px;
        white-space: normal;
        max-width: 260px;
        width: max-content;
        min-width: 80px;
        word-break: break-word;
        pointer-events: none;
        opacity: 0;
        transition: opacity .12s;
      }
      .marker:hover .tooltip { opacity: 1; pointer-events: auto; }
      .tooltip-ts { font-weight: 600; color: #aaa; font-size: 11px; margin-bottom: 3px; }
      .tooltip-note { color: #eee; }
      .tooltip-edit {
        display: block;
        margin-top: 7px;
        width: 100%;
        padding: 3px 0;
        background: rgba(255,255,255,.1);
        border: none;
        border-radius: 4px;
        color: #bbb;
        font-size: 11px;
        font-family: inherit;
        cursor: pointer;
        text-align: center;
        transition: background .1s, color .1s;
      }
      .tooltip-edit:hover { background: rgba(255,255,255,.2); color: #fff; }
    </style>
    <div class="strip">
      ${tags.map(tag => {
        const pct = Math.min(100, Math.max(0, (tag.timestamp_seconds / video.duration) * 100));
        const noteHtml = tag.note ? `<div class="tooltip-note">${escHtml(tag.note)}</div>` : '';
        return `<div class="marker" style="left:${pct}%" data-ts="${tag.timestamp_seconds}" data-id="${tag.id}" data-note="${escHtml(tag.note || '')}">
          <div class="tooltip">
            <div class="tooltip-ts">${fmt(tag.timestamp_seconds)}</div>
            ${noteHtml}
            <button class="tooltip-edit">Edit note</button>
          </div>
        </div>`;
      }).join('')}
    </div>
  `;

  // Click marker bar to seek; Edit button opens edit overlay
  shadow.querySelectorAll('.marker').forEach(m => {
    m.addEventListener('click', e => {
      e.stopPropagation();
      video.currentTime = parseFloat(m.dataset.ts);
      if (video.paused) video.play();
    });
    m.addEventListener('mousedown', e => e.stopPropagation());
  });

  shadow.querySelectorAll('.tooltip-edit').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      e.preventDefault();
      const marker = btn.closest('.marker');
      showEditOverlay(parseInt(marker.dataset.id), marker.dataset.note);
    });
    btn.addEventListener('mousedown', e => e.stopPropagation());
  });

  // Position the host fixed over the bottom of the video
  host.style.cssText = 'position:fixed;z-index:2147483646;pointer-events:none;overflow:visible;';
  markersHost = host;

  function reposition() {
    const r = video.getBoundingClientRect();
    if (r.width === 0) return;
    host.style.left   = r.left + 'px';
    host.style.top    = (r.bottom - 16) + 'px';
    host.style.width  = r.width + 'px';
    host.style.height = '16px';
  }

  reposition();
  document.body.appendChild(host);

  // Keep position in sync with video element
  const ro = new ResizeObserver(reposition);
  ro.observe(video);
  window.addEventListener('scroll', reposition, { passive: true, capture: true });
  window.addEventListener('resize', reposition, { passive: true });
  document.addEventListener('fullscreenchange', reposition);
}

async function loadMarkersForCurrentPage() {
  removeMarkers();
  const url = canonicalUrl();
  try {
    const res = await serverFetch(`http://localhost:3333/tags?url=${encodeURIComponent(url)}`);
    if (!res.ok) return;
    const tags = await res.json();
    if (!tags.length) return;

    const video = document.querySelector('video');
    if (!video) return;

    if (video.duration) {
      renderMarkers(video, tags);
    } else {
      video.addEventListener('loadedmetadata', () => renderMarkers(video, tags), { once: true });
    }
  } catch { /* server not running */ }
}

// ─── Tagging overlay ─────────────────────────────────────────────────────────

function showOverlay(video) {
  if (overlayHost) return;

  const wasPaused = video.paused;
  video.pause();
  const currentTime = video.currentTime;

  const host = document.createElement('div');
  host.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none;';
  const shadow = host.attachShadow({ mode: 'closed' });

  shadow.innerHTML = `
    <style>
      *{box-sizing:border-box;margin:0;padding:0}
      .backdrop{position:fixed;inset:0;background:rgba(0,0,0,.45);pointer-events:all;display:flex;align-items:center;justify-content:center;}
      .card{background:#111;border:1px solid #2a2a2a;border-radius:14px;padding:22px 24px;width:380px;box-shadow:0 24px 80px rgba(0,0,0,.9);font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:#fff;}
      .ts{font-size:11px;color:#555;letter-spacing:.6px;text-transform:uppercase;margin-bottom:14px;}
      .ts b{color:#ddd;font-variant-numeric:tabular-nums;}
      textarea{width:100%;background:#1a1a1a;border:1px solid #2e2e2e;border-radius:8px;color:#eee;font-size:14px;padding:10px 12px;resize:none;outline:none;font-family:inherit;line-height:1.55;transition:border .15s;}
      textarea:focus{border-color:#444;}
      textarea::placeholder{color:#3a3a3a;}
      .hint{font-size:11px;color:#3a3a3a;margin-top:7px;}
      .row{display:flex;justify-content:flex-end;gap:8px;margin-top:14px;}
      button{border:none;border-radius:7px;padding:8px 18px;font-size:13px;cursor:pointer;font-family:inherit;font-weight:500;transition:background .12s;}
      .cancel{background:#1e1e1e;color:#555;} .cancel:hover{background:#252525;color:#888;}
      .save{background:#f0f0f0;color:#000;} .save:hover{background:#ddd;} .save:disabled{opacity:.4;cursor:default;}
      .err{font-size:12px;color:#e05a5a;margin-top:8px;text-align:right;min-height:16px;}
    </style>
    <div class="backdrop">
      <div class="card">
        <div class="ts">Tagging at <b>${fmt(currentTime)}</b></div>
        <textarea placeholder="Add a note… (optional)" rows="3"></textarea>
        <div class="hint">⌘↵ to save · Esc to cancel</div>
        <div class="row">
          <button class="cancel">Cancel</button>
          <button class="save">Save Tag</button>
        </div>
        <div class="err"></div>
      </div>
    </div>
  `;

  overlayHost = host;
  document.body.appendChild(host);

  const textarea = shadow.querySelector('textarea');
  const saveBtn  = shadow.querySelector('.save');
  const err      = shadow.querySelector('.err');

  setTimeout(() => textarea.focus(), 30);

  function close(resume) {
    host.remove();
    overlayHost = null;
    if (resume && !wasPaused) video.play();
  }

  async function save() {
    saveBtn.disabled = true;
    saveBtn.textContent = 'Saving…';
    err.textContent = '';
    try {
      const res = await serverFetch('http://localhost:3333/tags', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          video_url: canonicalUrl(),
          video_title: document.title,
          platform: platform(),
          thumbnail_url: thumbnail(),
          timestamp_seconds: currentTime,
          note: textarea.value.trim() || null,
        }),
      });
      if (!res.ok) throw new Error();
      close(true);
      // Refresh markers after saving a new tag
      loadMarkersForCurrentPage();
    } catch {
      err.textContent = 'Could not reach server. Is it running?';
      saveBtn.disabled = false;
      saveBtn.textContent = 'Save Tag';
    }
  }

  const trap = e => e.stopPropagation();
  host.addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'Escape') close(true);
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) save();
  });
  host.addEventListener('keyup', trap);
  host.addEventListener('keypress', trap);
  host.addEventListener('mousedown', trap);
  host.addEventListener('mouseup', trap);
  host.addEventListener('click', trap);
  host.addEventListener('pointerdown', trap);

  shadow.querySelector('.save').addEventListener('click', save);
  shadow.querySelector('.cancel').addEventListener('click', () => close(true));
  shadow.querySelector('.backdrop').addEventListener('click', e => {
    if (e.target === shadow.querySelector('.backdrop')) close(true);
  });
}

// ─── Text highlights ─────────────────────────────────────────────────────────

const HL_COLORS = [
  'rgba(245,197,24,0.35)',   // yellow
  'rgba(52,211,153,0.35)',   // green
  'rgba(96,165,250,0.35)',   // blue
  'rgba(244,114,182,0.35)',  // pink
  'rgba(251,146,60,0.35)',   // orange
  'rgba(167,139,250,0.35)',  // purple
];

function hlColor(id) {
  return HL_COLORS[id % HL_COLORS.length];
}

let highlightOverlayHost = null;

function showHighlightOverlay() {
  if (highlightOverlayHost) return;

  const sel = window.getSelection();
  if (!sel || !sel.rangeCount) return;
  const selectedText = sel.toString().trim();
  if (!selectedText) return;

  // Capture everything from the live selection BEFORE the overlay touches the DOM
  const range = sel.getRangeAt(0);
  const capturedRange = range.cloneRange();
  const context_before = (range.startContainer.textContent || '').slice(0, range.startOffset).slice(-80);
  const context_after  = (range.endContainer.textContent || '').slice(range.endOffset, range.endOffset + 80);
  const preview = selectedText.length > 120 ? selectedText.slice(0, 120) + '…' : selectedText;
  const pageUrl = location.origin + location.pathname + location.search;

  const host = document.createElement('div');
  host.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none;';
  const shadow = host.attachShadow({ mode: 'closed' });

  shadow.innerHTML = `
    <style>
      *{box-sizing:border-box;margin:0;padding:0}
      .backdrop{position:fixed;inset:0;background:rgba(0,0,0,.45);pointer-events:all;display:flex;align-items:center;justify-content:center;}
      .card{background:#111;border:1px solid #2a2a2a;border-radius:14px;padding:22px 24px;width:400px;box-shadow:0 24px 80px rgba(0,0,0,.9);font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:#fff;}
      .label{font-size:11px;color:#555;letter-spacing:.6px;text-transform:uppercase;margin-bottom:10px;}
      .preview{font-size:13px;color:#bbb;background:#1a1a1a;border-left:3px solid #f5c518;padding:8px 12px;border-radius:0 6px 6px 0;margin-bottom:14px;line-height:1.55;max-height:80px;overflow:hidden;word-break:break-word;}
      textarea{width:100%;background:#1a1a1a;border:1px solid #2e2e2e;border-radius:8px;color:#eee;font-size:14px;padding:10px 12px;resize:none;outline:none;font-family:inherit;line-height:1.55;transition:border .15s;}
      textarea:focus{border-color:#444;}
      textarea::placeholder{color:#3a3a3a;}
      .hint{font-size:11px;color:#3a3a3a;margin-top:7px;}
      .row{display:flex;justify-content:flex-end;gap:8px;margin-top:14px;}
      button{border:none;border-radius:7px;padding:8px 18px;font-size:13px;cursor:pointer;font-family:inherit;font-weight:500;transition:background .12s;}
      .cancel{background:#1e1e1e;color:#555;}.cancel:hover{background:#252525;color:#888;}
      .save{background:#f5c518;color:#000;}.save:hover{background:#e0b200;}.save:disabled{opacity:.4;cursor:default;}
      .err{font-size:12px;color:#e05a5a;margin-top:8px;text-align:right;min-height:16px;}
    </style>
    <div class="backdrop">
      <div class="card">
        <div class="label">Highlight</div>
        <div class="preview">${escHtml(preview)}</div>
        <textarea placeholder="Add a note… (optional)" rows="2"></textarea>
        <div class="hint">⌘↵ to save · Esc to cancel</div>
        <div class="row">
          <button class="cancel">Cancel</button>
          <button class="save">Save Highlight</button>
        </div>
        <div class="err"></div>
      </div>
    </div>
  `;

  highlightOverlayHost = host;
  document.body.appendChild(host);

  const textarea = shadow.querySelector('textarea');
  const saveBtn  = shadow.querySelector('.save');
  const errEl    = shadow.querySelector('.err');

  setTimeout(() => textarea.focus(), 30);

  function close() {
    host.remove();
    highlightOverlayHost = null;
  }

  async function save() {
    saveBtn.disabled = true;
    saveBtn.textContent = 'Saving…';
    errEl.textContent = '';
    try {
      const res = await serverFetch('http://localhost:3333/highlights', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          page_url: pageUrl,
          page_title: document.title,
          selected_text: selectedText,
          context_before,
          context_after,
          note: textarea.value.trim() || null,
        }),
      });
      if (!res.ok) throw new Error();
      const saved = await res.json();
      close();
      applyMarkWithRange(capturedRange, saved);
    } catch {
      errEl.textContent = 'Could not reach server. Is it running?';
      saveBtn.disabled = false;
      saveBtn.textContent = 'Save Highlight';
    }
  }

  const trap = e => e.stopPropagation();
  host.addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'Escape') close();
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) save();
  });
  ['keyup', 'keypress', 'mousedown', 'mouseup', 'click', 'pointerdown'].forEach(t => host.addEventListener(t, trap));

  shadow.querySelector('.save').addEventListener('click', save);
  shadow.querySelector('.cancel').addEventListener('click', close);
  shadow.querySelector('.backdrop').addEventListener('click', e => {
    if (e.target === shadow.querySelector('.backdrop')) close();
  });
}

function makeMark(h) {
  const mark = document.createElement('mark');
  mark.className = '__vt-hl__';
  mark.dataset.hlId = String(h.id);
  mark.style.cssText = `background:${hlColor(h.id)};border-radius:2px;cursor:default;padding:1px 0;`;
  if (h.note) mark.title = h.note;
  return mark;
}

function wrapRange(range, mark) {
  try {
    range.surroundContents(mark);
    return true;
  } catch {
    // Selection spans element boundaries — extract and re-insert
    try {
      const frag = range.extractContents();
      mark.appendChild(frag);
      range.insertNode(mark);
      return true;
    } catch { return false; }
  }
}

// Used immediately after saving — uses the live cloned Range, no re-search needed
function applyMarkWithRange(range, h) {
  wrapRange(range, makeMark(h));
}

// Used on page load — re-finds the text in the DOM via context matching
function applyHighlightMark(h) {
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const nodes = [];
  let flatText = '';
  let node;
  while ((node = walker.nextNode())) {
    const p = node.parentElement;
    if (!p) continue;
    const tag = p.tagName;
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT') continue;
    if (p.closest && p.closest('.__vt-hl__')) continue;
    nodes.push({ node, start: flatText.length, len: node.textContent.length });
    flatText += node.textContent;
  }

  // Try context-anchored match first, fall back to plain text search
  let selStart = -1;
  if (h.context_before) {
    const idx = flatText.indexOf(h.context_before + h.selected_text);
    if (idx !== -1) selStart = idx + h.context_before.length;
  }
  if (selStart === -1) {
    const idx = flatText.indexOf(h.selected_text);
    if (idx === -1) return;
    selStart = idx;
  }

  const absEnd = selStart + h.selected_text.length;
  let startNode, startOff, endNode, endOff;
  for (const n of nodes) {
    const nEnd = n.start + n.len;
    if (!startNode && nEnd > selStart) { startNode = n.node; startOff = selStart - n.start; }
    if (startNode && nEnd >= absEnd) { endNode = n.node; endOff = absEnd - n.start; break; }
  }
  if (!startNode || !endNode) return;

  const r = document.createRange();
  r.setStart(startNode, startOff);
  r.setEnd(endNode, endOff);
  wrapRange(r, makeMark(h));
}

async function loadHighlightsForCurrentPage() {
  const pageUrl = location.origin + location.pathname + location.search;
  try {
    const res = await serverFetch(`http://localhost:3333/highlights?url=${encodeURIComponent(pageUrl)}`);
    if (!res.ok) return;
    const highlights = await res.json();
    for (const h of highlights) applyHighlightMark(h);
  } catch { /* server not running */ }
}

// ─── Init ────────────────────────────────────────────────────────────────────

function tryOpen() {
  const video = document.querySelector('video');
  if (video) showOverlay(video);
}

// Keyboard shortcuts
document.addEventListener('keydown', e => {
  if (e.code === 'KeyS' && e.shiftKey && (e.metaKey || e.ctrlKey) && !overlayHost) {
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
    tryOpen();
  }
  if (e.code === 'KeyH' && e.shiftKey && (e.metaKey || e.ctrlKey) && !highlightOverlayHost) {
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
    showHighlightOverlay();
  }
}, true);

// Message from popup or background
chrome.runtime.onMessage.addListener(msg => {
  if (msg.action === 'openTagger') tryOpen();
});

// Load markers + highlights on page ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    loadMarkersForCurrentPage();
    loadHighlightsForCurrentPage();
  });
} else {
  loadMarkersForCurrentPage();
  loadHighlightsForCurrentPage();
}

// Re-load when URL changes (YouTube SPA navigation)
let lastUrl = location.href;
new MutationObserver(() => {
  if (location.href !== lastUrl) {
    lastUrl = location.href;
    removeMarkers();
    setTimeout(() => {
      loadMarkersForCurrentPage();
      loadHighlightsForCurrentPage();
    }, 1000);
  }
}).observe(document.body, { childList: true, subtree: true });
