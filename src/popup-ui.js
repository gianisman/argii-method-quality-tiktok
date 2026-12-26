/* ARGII popup glue (UI only):
   - syncs the METHOD switch row (label AKTIF/MATI + switch style) with the real
     upload_enabled setting owned by src/index.js
   - wires the "open in new tab" row to the ARGII dashboard (app.html)
   - manages hero / compare video playback (graceful removal on error)
   No engine settings are touched here. */
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const store = (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) || null;

  const FALLBACK_LABEL = {
    en: { method_on: 'METHOD ON', method_off: 'METHOD OFF' },
    id: { method_on: 'METHOD AKTIF', method_off: 'METHOD MATI' }
  };
  function i18n(k) {
    try {
      const v = window.i18n && window.i18n.t && window.i18n.t(k);
      if (v && v !== k) return v;
    } catch (e) {}
    const id = /^id/i.test(document.documentElement.lang || '');
    return (id ? FALLBACK_LABEL.id : FALLBACK_LABEL.en)[k] || k;
  }

  /* ---- METHOD row ---- */
  const row = $('methodRow'), tgl = $('methodToggle'), txt = $('methodRowText');
  function renderRow(on) {
    if (!row) return;
    row.classList.toggle('on', !!on);
    if (txt) txt.textContent = on ? i18n('method_on') : i18n('method_off');
  }
  if (tgl) {
    tgl.addEventListener('change', () => renderRow(tgl.checked));
    // index.js applies the stored state slightly later - re-sync a few times
    [0, 250, 800].forEach(t => setTimeout(() => renderRow(tgl.checked), t));
    document.addEventListener('languagechange', () => renderRow(tgl.checked));
  }
  if (store) {
    try {
      chrome.storage.onChanged.addListener((ch, area) => {
        if (area === 'local' && ch.upload_enabled && tgl && !tgl.disabled) renderRow(ch.upload_enabled.newValue !== false);
      });
    } catch (e) {}
  }

  /* ---- OPEN IN NEW TAB -> ARGII dashboard ---- */
  const nb = $('newTabBtn');
  if (nb) {
    nb.addEventListener('click', () => {
      try { chrome.tabs.create({ url: chrome.runtime.getURL('app.html') }); } catch (e) {}
    });
  }

  /* ---- hero background video ---- */
  const bg = document.querySelector('.launch-bg');
  if (bg) {
    bg.muted = true;
    const tryPlay = () => {
      if (document.hidden) return;
      const p = bg.play();
      if (p && p.catch) p.catch(() => {});
    };
    bg.addEventListener('canplay', tryPlay, { once: true });
    bg.addEventListener('error', () => {
      const dim = document.querySelector('.launch-dim');
      bg.remove();
      if (dim) dim.remove();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) bg.pause(); else tryPlay();
    });
  }

  /* ---- compare video (app.html only) ---- */
  const cmp = document.querySelector('.cmp-vid');
  if (cmp) {
    cmp.muted = true;
    const tryPlay = () => {
      const p = cmp.play();
      if (p && p.catch) p.catch(() => {});
    };
    cmp.addEventListener('canplay', tryPlay, { once: true });
    cmp.addEventListener('error', () => cmp.remove());
  }
})();
