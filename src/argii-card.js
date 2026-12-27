/* ARGII upload card for TikTok Studio.
   UI layer only: the card visually replaces TikTok's upload zone and forwards
   the pick to TikTok's own button/input. File handling is NOT intercepted here -
   the internal upload engine (src/content.js + src/hook.js) keeps full control of the
   video (hq intercept / standard bypass / native fallback). */
if (typeof chrome === 'undefined' && typeof browser !== 'undefined') { try { globalThis.chrome = browser; } catch (e) {} }
(() => {
  'use strict';
  if (window.__argiiCardLoaded) return;
  window.__argiiCardLoaded = true;

  const FALLBACK = {
    en: { card_ready: 'READY', card_busy: 'BUSY', card_prompt: 'DROP VIDEO IN HERE', card_pick: 'SELECT VIDEO', card_sub: 'ARGII METHOD', card_note: 'High quality upload runs automatically after selecting a video.', card_offline: 'OFFLINE' },
    id: { card_ready: 'SIAP', card_busy: 'PROSES', card_prompt: 'MASUKKAN VIDEO DI SINI', card_pick: 'PILIH VIDEO', card_sub: 'ARGII METHOD', card_note: 'Upload kualitas tinggi berjalan otomatis setelah video dipilih.', card_offline: 'OFFLINE' }
  };
  let lang = /^id/i.test(navigator.language || '') ? 'id' : 'en';
  let enabled = null; // null = not loaded yet
  let serverOffline = false; // update.status.offline dari worker

  /* ---------- ambient background video (visual only, never touches the engine) ---------- */
  const BG_URL = (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.getURL)
    ? chrome.runtime.getURL('assets/media/bg.mp4') : '';

  function mountBgVideo(ov) {
    if (!BG_URL) return;
    const v = document.createElement('video');
    v.className = 'argii-bg';
    v.src = BG_URL;
    v.muted = true;
    v.loop = true;
    v.autoplay = true;
    v.playsInline = true;
    v.setAttribute('playsinline', '');
    v.setAttribute('muted', '');
    v.setAttribute('loop', '');
    v.setAttribute('autoplay', '');
    v.preload = 'auto';
    v.disablePictureInPicture = true;
    v.setAttribute('disablepictureinpicture', '');
    v.setAttribute('aria-hidden', 'true');
    v.tabIndex = -1;
    const dim = document.createElement('div');
    dim.className = 'argii-dim';
    dim.setAttribute('aria-hidden', 'true');
    const tryPlay = () => { const p = v.play(); if (p && p.catch) p.catch(() => {}); };
    // if the direct chrome-extension:// URL is blocked by the page CSP, retry as blob URL
    v.addEventListener('error', () => {
      if (v.dataset.blobRetry) { cleanup(); return; }
      v.dataset.blobRetry = '1';
      fetch(BG_URL).then((r) => r.ok ? r.blob() : Promise.reject(new Error(String(r.status))))
        .then((b) => { if (!v.isConnected) return; v.src = URL.createObjectURL(b); tryPlay(); })
        .catch(cleanup);
    }, { once: true });
    function cleanup() {
      try { v.remove(); } catch (e) {}
      try { dim.remove(); } catch (e) {}
    }
    v.addEventListener('canplay', tryPlay, { once: true });
    ov.insertBefore(dim, ov.firstChild);
    ov.insertBefore(v, dim);
    tryPlay();
  }

  const S = (k) => {
    const t = (window.i18n && window.i18n.t && window.i18n.t(k)) || '';
    return (t && t !== k) ? t : (FALLBACK[lang] && FALLBACK[lang][k] || FALLBACK.en[k] || k);
  };

  const isUploadPage = () => {
    const h = window.location.href;
    return h.includes('/upload') || h.includes('/creator-center') || h.includes('/tiktokstudio');
  };
  const isEditorPage = () => !!document.querySelector('.public-DraftEditor-content, [data-contents="true"], [contenteditable="true"][role="combobox"], [class*="caption-editor" i]');

  /* ---------- shared settings (popup language + method switch) ---------- */
  const store = (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) || null;
  if (store) {
    try {
      store.get({ argii_lang: null, upload_enabled: true, 'update.status': null }, (r) => {
        if (r && r.argii_lang && FALLBACK[r.argii_lang]) lang = r.argii_lang;
        enabled = r.upload_enabled !== false;
        serverOffline = !!(r && r['update.status'] && r['update.status'].offline === true);
        schedule();
      });
      chrome.storage.onChanged.addListener((ch, area) => {
        if (area !== 'local') return;
        if (ch.argii_lang && ch.argii_lang.newValue && FALLBACK[ch.argii_lang.newValue]) {
          lang = ch.argii_lang.newValue;
          applyLang();
        }
        if (ch['update.status']) {
          const ns = ch['update.status'].newValue;
          const off = !!(ns && ns.offline === true);
          if (off !== serverOffline) { serverOffline = off; schedule(); }
        }
        if (ch.upload_enabled) {
          enabled = ch.upload_enabled.newValue !== false;
          schedule();
        }
      });
    } catch (_) {}
  } else {
    enabled = true;
  }

  /* ---------- TikTok DOM discovery (same heuristics as the reference UI) ---------- */
  const isVideoInput = (el) => el && el.tagName === 'INPUT' && el.type === 'file' &&
    (!el.accept || /video|mp4|mov/i.test(el.accept));
  const findInput = () => Array.from(document.querySelectorAll('input[type="file"]')).find(isVideoInput) || null;

  function dashed(el) {
    try {
      const s = getComputedStyle(el);
      return ['Top', 'Right', 'Bottom', 'Left'].some(k => s['border' + k + 'Style'] === 'dashed');
    } catch (_) { return false; }
  }
  function findZone(start) {
    let cur = start, fallback = null;
    for (let i = 0; i < 14 && cur && cur !== document.body; i++, cur = cur.parentElement) {
      if (dashed(cur)) return cur;
      const r = cur.getBoundingClientRect();
      if (r.width >= 240 && r.height >= 140 && r.height < 900 &&
        !cur.querySelector('header, nav, [role="tablist"]') && !fallback) fallback = cur;
    }
    return fallback;
  }

  /* ---------- card helpers (all null-safe) ---------- */
  const q = (card, s) => card.querySelector(s);
  function applyLang() {
    const card = document.querySelector('.argii-card');
    if (!card) return;
    q(card, '.argii-state').textContent = stateLabel(card);
    q(card, '.argii-prompt').textContent = S('card_prompt');
    q(card, '.argii-btn').textContent = S(card.dataset.btn || 'card_pick');
    const note = q(card, '.argii-note');
    if (note) note.textContent = S('card_note');
  }
  function stateLabel(card) {
    const st = card.dataset.state || 'card_ready';
    // saat server offline, badge READY diganti OFFLINE supaya jelas penyebabnya
    if (serverOffline && st === 'card_ready') return S('card_offline');
    return S(st);
  }
  function markBusy(card, busy) {
    if (!card) return;
    card.dataset.state = busy ? 'card_busy' : 'card_ready';
    card.classList.toggle('is-offline', serverOffline && !busy);
    q(card, '.argii-state').textContent = stateLabel(card);
    q(card, '.argii-btn').classList.toggle('busy', !!busy);
  }

  function openPicker() {
    const card = document.querySelector('.argii-card');
    markBusy(card, true);
    setTimeout(() => markBusy(card, false), 1200);
    // use TikTok's own button when possible so its internal state is set up normally
    const btn = Array.from(document.querySelectorAll('button')).find(b =>
      /pilih video|select video|choose video|unggah video|upload video/i.test((b.textContent || '').trim()));
    if (btn && btn.isConnected) { btn.click(); return; }
    const i = findInput();
    if (i) i.click();
  }

  function removeOverlay() {
    document.querySelectorAll('.argii-overlay').forEach(n => n.remove());
    document.querySelectorAll('.argii-zone').forEach(n => n.classList.remove('argii-zone', 'argii-drag'));
  }

  function decorate() {
    if (!enabled || !isUploadPage() || isEditorPage()) { removeOverlay(); return; }
    if (document.querySelector('.argii-overlay')) return;
    const input = findInput();
    const btn = Array.from(document.querySelectorAll('button')).find(b =>
      /pilih video|select video|choose video|unggah video|upload video/i.test((b.textContent || '').trim()));
    const start = (btn && btn.parentElement) || (input && input.parentElement);
    if (!start) return;
    const zone = findZone(start) || start;
    if (!zone || !zone.isConnected) return;
    if (getComputedStyle(zone).position === 'static') zone.style.position = 'relative';
    zone.classList.add('argii-zone');

    const ov = document.createElement('div');
    ov.className = 'argii-overlay';
    ov.innerHTML = `
      <div class="argii-card" data-state="card_ready" data-btn="card_pick">
        <div class="argii-head"><b>ARGII METHOD</b><span class="argii-state"></span></div>
        <div class="argii-chips">
          <i class="on">H.264/AVC</i><i>H.265/HEVC</i><i class="on">MP4</i><i>MOV</i>
        </div>
        <div class="argii-prompt"></div>
        <button type="button" class="argii-btn"></button>
        <div class="argii-note"></div>
      </div>`;
    mountBgVideo(ov);
    // our click must not also reach TikTok's own zone handlers (would open twice)
    ov.addEventListener('click', (e) => { e.stopPropagation(); e.preventDefault(); openPicker(); });
    // drag visuals only - never preventDefault/stopPropagation, drop must reach TikTok + engine
    ov.addEventListener('dragenter', () => zone.classList.add('argii-drag'));
    ov.addEventListener('dragleave', (e) => { if (!ov.contains(e.relatedTarget)) zone.classList.remove('argii-drag'); });
    ov.addEventListener('drop', () => zone.classList.remove('argii-drag'));
    zone.appendChild(ov);
    applyLang();
  }

  let timer = null;
  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(() => { try { decorate(); } catch (_) {} }, 200);
  }
  if (typeof MutationObserver !== 'undefined') {
    new MutationObserver(schedule).observe(document, { childList: true, subtree: true });
  }
  schedule();
})();
