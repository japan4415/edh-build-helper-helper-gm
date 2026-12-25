// ==UserScript==
// @name         EDH Build Helper - マイデッキ切り替え
// @namespace    https://umetyaduke-edh-build-helper.hf.space/userscripts/multi-deck
// @version      1.0.1
// @homepageURL  https://github.com/japan4415/edh-build-helper-helper-gm
// @updateURL    https://raw.githubusercontent.com/japan4415/edh-build-helper-helper-gm/dist/edh-multi-deck.meta.js
// @downloadURL  https://raw.githubusercontent.com/japan4415/edh-build-helper-helper-gm/dist/edh-multi-deck.user.js
// @license      Apache-2.0
// @description  マイデッキをブラウザに複数保存して、編集画面やデッキの小窓から切り替えます。
// @match        https://umetyaduke-edh-build-helper.hf.space/*
// @run-at       document-idle
// @grant        none
// @noframes
// ==/UserScript==

(() => {
  'use strict';
  if (window.top !== window.self || document.getElementById('emd-style') ||
      !document.querySelector('#commander, #deck-modal')) return;

  // 編集中の正本は常にサイトの自動保存先。別のデッキを開く直前に全項目を退避する。
  const LIVE = 'edh-deck-v2';
  const DB = 'ebh-multiple-decks-v1';
  const CURRENT = DB + ':current';
  const FIRST = 'original';
  const $ = (selector, parent = document) => parent.querySelector(selector);
  const activeId = () => localStorage.getItem(CURRENT) || FIRST;
  const blank = () => ({ commander: null, cards: {}, sideboard: {}, companion: null, meta: {} });
  const clean = s => typeof s === 'string' ? s.trim() : '';
  const commander = d => clean(d.commander?.ja) || clean(d.commander?.c?.name_ja) ||
    clean(d.commander?.name);
  const nameOf = slot => slot.name || slot.title || slot.leader || 'デッキ 1';
  const count = d => Object.values(d.cards).reduce((n, c) => n + (Number(c.n) || 1),
    d.commander ? d.commander.parts?.length || 1 : 0);
  const summary = d => ({ title: clean(d.meta?.title), leader: commander(d), count: count(d) });

  class Notice extends Error {}
  const changed = () => new Notice('別の操作でデッキが更新されました。内容を確認して、もう一度お試しください。');
  function validate(data) {
    if (!data?.cards || typeof data.cards !== 'object' || Array.isArray(data.cards) ||
        Object.values(data.cards).some(c => !c || typeof c !== 'object')) {
      throw new Notice('デッキの保存形式を確認できないため、切り替えを中止しました。');
    }
    return data;
  }
  function readLive(raw = localStorage.getItem(LIVE)) {
    if (raw === null) return blank();
    try { return validate(JSON.parse(raw)); }
    catch { throw new Notice('マイデッキを読み取れません。元のデータは変更していません。'); }
  }

  let connection;
  function database() {
    if (!connection) {
      connection = new Promise((resolve, reject) => {
        const req = indexedDB.open(DB, 1);
        req.onupgradeneeded = () => {
          // 一覧には軽い見出しだけを使い、カードの詳細は選択した時にだけ読み込む。
          req.result.createObjectStore('decks', { keyPath: 'id' });
          req.result.createObjectStore('snapshots');
        };
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          db.onversionchange = () => { db.close(); connection = null; };
          db.onclose = () => { connection = null; };
          resolve(db);
        };
      }).catch(e => { connection = null; throw e; });
    }
    return connection;
  }
  async function transaction(mode, run) {
    const db = await database();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(['decks', 'snapshots'], mode);
      tx.onabort = () => reject(tx.error || new Error('aborted'));
      let request;
      try { request = run(tx.objectStore('decks'), tx.objectStore('snapshots')); }
      catch (e) { tx.abort(); reject(e); return; }
      tx.oncomplete = () => resolve(request?.result);
    });
  }

  async function library() {
    const rows = await transaction('readonly', store => store.getAll());
    const id = activeId();
    const raw = localStorage.getItem(LIVE);
    if (raw === null && localStorage.getItem(CURRENT) !== null) {
      throw new Notice('編集中のデッキを読み取れないため、保存済みのデータを保護しています。ページを再読み込みしてください。');
    }
    let current = rows.find(row => row.id === id);
    if (!current) {
      if (id !== FIRST) throw new Notice('選択中のデッキが見つかりません。ページを再読み込みしてください。');
      current = { id, name: '', created: 0 };
      rows.push(current);
    }
    Object.assign(current, summary(readLive(raw)));
    rows.sort((a, b) => a.created - b.created || a.id.localeCompare(b.id));
    return { rows, current, raw };
  }

  function activate(previous, id, raw) {
    const oldId = localStorage.getItem(CURRENT);
    // 退避の完了後に切り替える。保存容量不足なら選択も戻す。
    localStorage.setItem(CURRENT, id);
    try { localStorage.setItem(LIVE, raw); }
    catch (e) {
      if (oldId === null) localStorage.removeItem(CURRENT);
      else localStorage.setItem(CURRENT, oldId);
      throw e;
    }
    // 別タブにはブラウザが通知する。このタブにも同じイベントを送り、サイト側で再描画する。
    window.dispatchEvent(new StorageEvent('storage', {
      key: LIVE, oldValue: previous, newValue: raw, url: location.href, storageArea: localStorage
    }));
  }

  function discard(id) {
    return transaction('readwrite', (store, snapshots) => {
      store.delete(id);
      snapshots.delete(id);
    });
  }

  async function change(action, view, value) {
    const { rows, current, raw } = await library();
    const expected = view.current.id;
    if (expected !== current.id || nameOf(view.current) !== nameOf(current)) throw changed();
    // 確認後の別タブの編集を、古い確認画面から削除しない。
    if (action === 'delete' && raw !== view.raw) {
      throw new Notice('確認中にデッキが変更されたため、削除を取りやめました。キャンセルして内容を確認してください。');
    }
    const check = () => {
      if (expected !== activeId() || raw !== localStorage.getItem(LIVE)) throw changed();
    };
    const others = rows.filter(r => r.id !== expected);
    if (['create', 'copy', 'rename'].includes(action)) {
      if (!value) throw new Notice('デッキ名を入力してください。');
      const names = action === 'rename' ? others : rows;
      if (names.some(s => nameOf(s).normalize() === value.normalize())) {
        throw new Notice('同じ名前のデッキがあります。別の名前を入力してください。');
      }
    }
    if (action === 'rename') {
      current.name = value;
      await transaction('readwrite', store => store.put(current));
      return;
    }
    const adding = action === 'create' || action === 'copy';
    const previous = raw ?? JSON.stringify(blank());
    let next, incoming;
    if (adding) {
      incoming = action === 'create' ? JSON.stringify(blank()) : previous;
      next = { id: crypto.randomUUID(), name: value, created: Date.now(), ...summary(readLive(incoming)) };
    } else {
      next = others.find(row => row.id === value);
      if (!next) throw changed();
      incoming = await transaction('readonly', (_, snapshots) => snapshots.get(next.id));
      if (typeof incoming !== 'string') throw new Notice('選択したデッキのデータが見つかりません。');
      readLive(incoming);
    }
    check();
    await transaction('readwrite', (store, snapshots) => {
      if (!current.name) current.name = nameOf(current);
      store.put(current);
      snapshots.put(previous, current.id);
      if (adding) {
        store.add(next);
        snapshots.add(incoming, next.id);
      }
    });
    try {
      check();
      activate(raw, next.id, incoming);
    } catch (e) {
      if (adding && activeId() !== next.id) await discard(next.id);
      throw e;
    }
    // 削除は切り替えが成功してから。全消去や登録デッキの操作は呼び出さない。
    if (action === 'delete') await discard(expected);
  }

  const style = document.createElement('style');
  style.id = 'emd-style';
  style.textContent = `
    .emd-bar, .emd-popup, .emd-dialog {
      color:var(--text,#f4f4f5); font:inherit; font-size:13px; line-height:1.45;
      color-scheme:dark; text-align:left; letter-spacing:normal;
    }
    .emd-bar { display:flex; align-items:center; gap:8px; margin:5px 0 12px; min-width:0 }
    .deck-modal-body .emd-bar { margin:12px 0 }
    .emd-bar *, .emd-popup *, .emd-dialog * { box-sizing:border-box }
    .emd-btn {
      display:inline-flex; align-items:center; justify-content:center; gap:6px; cursor:pointer;
      min-height:36px; margin:0; padding:7px 12px; border:1px solid var(--border);
      border-radius:8px; font:inherit; line-height:1.45; white-space:nowrap;
      background:var(--panel-2); color:var(--text); touch-action:manipulation;
    }
    .emd-btn svg { width:16px; height:16px; flex:none }
    .emd-btn:hover { background:var(--panel); border-color:var(--border-hover) }
    .emd-btn:active { background:var(--pick-bg); border-color:var(--accent) }
    .emd-btn:disabled { cursor:default; opacity:.4 }
    .emd-btn:focus-visible, .emd-dialog input:focus {
      outline:2px solid var(--accent); outline-offset:2px;
    }
    .emd-trigger { min-width:0; width:min(280px,100%); gap:10px; background:var(--panel); font-weight:600 }
    .emd-trigger:hover, .emd-trigger[aria-expanded=true] { border-color:var(--accent) }
    .emd-trigger svg:first-child, .emd-new svg { color:var(--accent) }
    .emd-trigger svg:last-child { width:14px; color:var(--text-2) }
    .emd-cut { flex:1; min-width:0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; text-align:left }
    .emd-new { flex:none }
    .emd-popup, .emd-dialog {
      box-sizing:border-box; border:1px solid var(--border-hover); border-radius:12px;
      background:var(--panel-2); color:var(--text); box-shadow:var(--shadow); padding:0;
    }
    .emd-popup {
      position:fixed; z-index:2147483646; inset:auto; margin:0; width:min(360px,100vw - 24px);
      max-height:calc(100dvh - 24px); overflow:auto; overscroll-behavior:contain;
    }
    .emd-popup[hidden] { display:none }
    .emd-head { display:flex; justify-content:space-between; align-items:center; padding:13px 16px 8px;
      font-weight:600; color:var(--text-2); font-size:12px }
    .emd-list { display:grid; grid-template-columns:minmax(0,1fr); overflow-y:auto; max-height:min(44dvh,340px);
      padding:2px 6px 6px; gap:2px; overscroll-behavior:contain }
    .emd-item { border:0; padding:10px; gap:10px; background:transparent; min-height:44px }
    .emd-item[aria-current=true] { background:var(--pick-bg); color:var(--accent-2) }
    .emd-item[aria-current=true] svg { color:var(--accent) }
    .emd-item[aria-current=false]::after { content:''; width:16px; flex:none }
    .emd-item .emd-cut { font-weight:600 }
    .emd-small { font-size:12px; color:var(--text-2); font-weight:400; font-variant-numeric:tabular-nums }
    .emd-item small { display:block; overflow:hidden; text-overflow:ellipsis; margin-top:2px }
    .emd-actions { display:flex; gap:2px; padding:5px 6px; border-top:1px solid var(--border) }
    .emd-actions .emd-btn { background:none; border:0; flex:1; padding:7px 5px; font-size:12px }
    .emd-actions .emd-btn:not(:disabled):hover { background:var(--panel) }
    .emd-actions .emd-danger { color:#fca5a5 }
    .emd-dialog { width:min(400px,100vw - 32px); max-height:calc(100dvh - 32px); padding:20px; margin:auto }
    .emd-dialog::backdrop { background:#0009 }
    .emd-dialog h2 { margin:0 0 14px; color:var(--text); font-size:17px; font-weight:700 }
    .emd-dialog p { margin:8px 0; color:var(--text-2); overflow-wrap:anywhere; line-height:1.65 }
    .emd-dialog label { display:block; font-size:12px; color:var(--text-2) }
    .emd-dialog input { width:100%; display:block; padding:9px 11px; border:1px solid var(--border-hover);
      background:var(--panel); color:var(--text); border-radius:8px; font:inherit; font-size:15px; margin-top:6px }
    .emd-dialog .emd-error { color:#fca5a5 }
    .emd-end { margin-top:20px; display:flex; gap:8px; justify-content:flex-end }
    .emd-end .emd-primary { color:#111; font-weight:700; background:var(--accent); border-color:transparent }
    .emd-end .emd-primary:hover { background:var(--accent-2) }
    .emd-end .emd-danger { background:#b91c1c; border-color:#dc2626; color:#fff }
    .emd-end .emd-danger:hover { background:#dc2626 }
    .emd-alert { position:fixed; left:50%; bottom:24px; transform:translateX(-50%); z-index:2147483647;
      width:max-content; max-width:90vw; padding:12px 16px; box-shadow:var(--shadow);
      background:var(--panel); color:var(--text); font-size:13px; border:1px solid var(--border-hover); border-radius:8px }
    @media (max-width:600px), (pointer:coarse) {
      .emd-btn { min-height:44px }
      .emd-trigger { flex:1; width:auto }
      .emd-dialog input { font-size:16px }
    }
    @media (max-width:350px) { .emd-actions svg { display:none } }
    @media (prefers-contrast:more) { .emd-btn, .emd-popup, .emd-dialog { border:1px solid currentColor } }
  `;
  document.head.append(style);

  function make(tag, cls, text) {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text !== undefined) el.textContent = text;
    return el;
  }
  function icon(key) {
    const paths = {
      decks: 'M3 7l9-4 9 4-9 4z M3 12l9 4 9-4 M3 17l9 4 9-4',
      down: 'M6 9l6 6 6-6',
      add: 'M5 12h14 M12 5v14',
      check: 'M4 12l5 5L20 6',
      rename: 'M15 5l4 4 M4 20l5-1L21 7l-4-4L5 15z',
      copy: 'M9 9h12v12H9z M15 6V3H3v12h3',
      delete: 'M3 6h18 M9 6V3h6v3 M6 6l1 15h10l1-15 M10 10v7 M14 10v7'
    };
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const path = document.createElementNS(svg.namespaceURI, 'path');
    for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
      'stroke-width': '1.8', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) {
      svg.setAttribute(k, v);
    }
    path.setAttribute('d', paths[key]);
    svg.append(path);
    return svg;
  }
  function button(label, cls, fn, symbol) {
    const el = make('button', 'emd-btn ' + cls);
    el.type = 'button';
    if (symbol) el.append(icon(symbol));
    if (label) el.append(label);
    if (fn) el.addEventListener('click', fn);
    return el;
  }

  const popup = make('div', 'emd-popup');
  popup.id = 'emd-choices';
  popup.setAttribute('role', 'group');
  popup.setAttribute('aria-label', '保存したデッキ');
  popup.hidden = true;
  const dialog = make('dialog', 'emd-dialog');
  dialog.setAttribute('aria-labelledby', 'emd-heading');
  const alertBox = make('div', 'emd-alert');
  alertBox.hidden = true;
  alertBox.setAttribute('role', 'alert');
  document.body.append(popup, dialog, alertBox);
  let timer, anchor, busy = false, refreshToken = 0;
  function message(e) {
    if (e instanceof Notice) return e.message;
    console.error('[EDH Multi Deck]', e);
    return e?.name === 'QuotaExceededError'
      ? '保存容量が不足しています。空き容量を確認してください。'
      : 'デッキを保存・読み込みできません。ブラウザのサイトデータ設定をご確認ください。';
  }
  function report(e) {
    alertBox.textContent = message(e);
    alertBox.hidden = false;
    clearTimeout(timer);
    timer = setTimeout(() => { alertBox.hidden = true; }, 6500);
  }
  function closeList(restore = false) {
    if (!anchor) return;
    const trigger = anchor;
    anchor = null;
    trigger.setAttribute('aria-expanded', 'false');
    popup.hidden = true;
    popup.replaceChildren();
    if (restore) trigger.focus({ preventScroll: true });
  }
  function place() {
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    if (!anchor.isConnected || !rect.width || rect.bottom <= 0 || rect.top >= innerHeight) {
      closeList();
      return;
    }
    const x = Math.max(12, Math.min(rect.left, document.documentElement.clientWidth - popup.offsetWidth - 12));
    const below = innerHeight - rect.bottom - 18;
    const y = below >= popup.offsetHeight || below >= rect.top - 18
      ? Math.min(rect.bottom + 6, innerHeight - popup.offsetHeight - 12)
      : rect.top - popup.offsetHeight - 6;
    popup.style.left = x + 'px';
    popup.style.top = Math.max(12, y) + 'px';
  }
  async function perform(action, view, value) {
    if (busy) return;
    busy = true;
    closeList();
    try {
      const run = () => change(action, view, value);
      if (navigator.locks) await navigator.locks.request(DB, run);
      else await run();
      if (dialog.open) dialog.close();
      await refresh();
      const bar = $('#deck-modal:not([hidden]) .emd-trigger') || $('#commander .emd-trigger');
      bar?.focus({ preventScroll: true });
    } catch (e) {
      if (dialog.open) $('.emd-error', dialog).textContent = message(e);
      else report(e);
    } finally { busy = false; }
  }

  function edit(action, view) {
    if (busy || dialog.open) return;
    const { rows, current } = view;
    closeList(true);
    const remove = action === 'delete';
    const titles = { create: '新しいデッキ', rename: 'デッキ名を変更', copy: 'デッキを複製', delete: 'デッキを削除' };
    const verbs = { create: '作成', rename: '変更', copy: '複製', delete: '削除' };
    const form = make('form');
    const heading = make('h2', '', titles[action]);
    heading.id = 'emd-heading';
    form.append(heading);
    let field, next;
    if (remove) {
      next = rows.find(s => s.id !== current.id);
      if (!next) return;
      form.append(make('p', '', '「' + nameOf(current) + '」をこのブラウザから削除します。元に戻せません。'),
        make('p', '', '削除後は「' + nameOf(next) + '」を開きます。'));
    } else {
      const label = make('label', '', 'デッキ名');
      field = make('input');
      field.type = 'text';
      field.maxLength = 60;
      field.autocomplete = 'off';
      field.placeholder = '例：ドラゴン部族';
      if (action === 'rename') field.value = nameOf(current).slice(0, 60);
      if (action === 'copy') {
        const base = nameOf(current).slice(0, 50) + '（コピー）';
        let n = 1;
        field.value = base;
        while (rows.some(r => nameOf(r) === field.value)) field.value = base + ' ' + (++n);
      }
      label.append(field);
      form.append(label, make('p', 'emd-small', '「デッキ情報」のタイトルとは別に保存します。'));
    }
    const error = make('p', 'emd-error');
    error.setAttribute('role', 'alert');
    const end = make('div', 'emd-end');
    const cancel = button('キャンセル', '', () => dialog.close());
    const submit = button(verbs[action], remove ? 'emd-danger' : 'emd-primary');
    submit.type = 'submit';
    end.append(cancel, submit);
    form.append(error, end);
    form.addEventListener('submit', async e => {
      e.preventDefault();
      if (busy) return;
      submit.disabled = true;
      await perform(action, view, remove ? next.id : field.value.trim());
      submit.disabled = false;
    });
    field?.addEventListener('input', () => { error.textContent = ''; });
    dialog.replaceChildren(form);
    dialog.showModal();
    if (field) { field.focus(); field.select(); }
    else cancel.focus();
  }

  async function list(trigger) {
    if (anchor === trigger) { closeList(true); return; }
    closeList();
    anchor = trigger;
    try {
      const lib = await library();
      if (anchor !== trigger || !trigger.isConnected) return;
      const head = make('div', 'emd-head', 'このブラウザに自動保存');
      head.append(make('span', 'emd-small', lib.rows.length + '件'));
      const options = make('div', 'emd-list');
      for (const row of lib.rows) {
        const selected = row.id === lib.current.id;
        const item = button('', 'emd-item', () => selected ? closeList(true) : perform('switch', lib, row.id));
        item.setAttribute('aria-current', String(selected));
        const name = nameOf(row), leader = row.leader;
        const title = make('span', 'emd-cut', name);
        if (leader && leader !== name) title.append(make('small', 'emd-small', leader));
        item.title = name;
        item.append(title, make('span', 'emd-small', row.count + '枚'));
        if (selected) item.append(icon('check'));
        options.append(item);
      }
      const actions = make('div', 'emd-actions');
      const remove = button('削除', 'emd-danger', () => edit('delete', lib), 'delete');
      remove.disabled = lib.rows.length === 1;
      if (remove.disabled) remove.title = 'デッキは1件以上必要です';
      actions.append(button('名前を変更', '', () => edit('rename', lib), 'rename'),
        button('複製', '', () => edit('copy', lib), 'copy'), remove);
      popup.replaceChildren(head, options, actions);
      trigger.setAttribute('aria-expanded', 'true');
      popup.hidden = false;
      place();
      const current = $('[aria-current=true]', options);
      current?.focus({ preventScroll: true });
      if (current) options.scrollTop = current.offsetTop - options.offsetTop - (options.clientHeight - current.offsetHeight) / 2;
    } catch (e) { closeList(); report(e); }
  }
  document.addEventListener('pointerdown', e => {
    if (anchor && !popup.contains(e.target) && !anchor.contains(e.target)) closeList();
  }, true);
  document.addEventListener('focusin', e => {
    if (anchor && !popup.contains(e.target) && !anchor.contains(e.target)) closeList();
  }, true);
  window.addEventListener('keydown', e => {
    if (e.key === 'Escape' && (anchor || dialog.open)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (dialog.open) dialog.close();
      else closeList(true);
      return;
    }
    if (!anchor || !popup.contains(e.target)) return;
    const items = [...popup.querySelectorAll('button:enabled')];
    if (e.key === 'Tab' && ((e.shiftKey && e.target === items[0]) || (!e.shiftKey && e.target === items.at(-1)))) {
      closeList(true);
      return;
    }
    const i = items.indexOf(e.target);
    const position = { ArrowUp: i - 1, ArrowDown: i + 1, Home: 0, End: items.length - 1 }[e.key];
    if (position !== undefined) {
      e.preventDefault();
      items[(position + items.length) % items.length].focus();
    }
  }, true);
  window.addEventListener('resize', place);
  window.addEventListener('scroll', place, true);
  dialog.addEventListener('click', e => {
    if (e.target !== dialog) return;
    const r = dialog.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dialog.close();
  });

  function toolbar() {
    const bar = make('div', 'emd-bar');
    bar.setAttribute('role', 'group');
    bar.setAttribute('aria-label', 'マイデッキの管理');
    const trigger = button('', 'emd-trigger', () => list(trigger), 'decks');
    trigger.setAttribute('aria-controls', popup.id);
    trigger.setAttribute('aria-expanded', 'false');
    trigger.append(make('span', 'emd-cut', 'デッキを選択'), icon('down'));
    const add = button('新規', 'emd-new', async () => {
      try { edit('create', await library()); } catch (e) { report(e); }
    }, 'add');
    add.title = '空のデッキを作成';
    bar.append(trigger, add);
    return bar;
  }

  let shown;
  function paint() {
    if (!shown) return;
    const name = nameOf(shown);
    for (const trigger of document.querySelectorAll('.emd-trigger')) {
      $('.emd-cut', trigger).textContent = name;
      trigger.setAttribute('aria-label', 'デッキを切り替え：' + name);
      trigger.title = name + '（このブラウザに自動保存）';
    }
  }
  async function refresh() {
    const token = ++refreshToken;
    if (!$('.emd-bar')) return;
    try {
      const id = activeId();
      const row = await transaction('readonly', store => store.get(id));
      if (token !== refreshToken) return;
      shown = row?.name ? row : { id, name: '', ...summary(readLive()) };
      paint();
    } catch (e) { report(e); }
  }
  // カード情報を取得した後もサイトが見出しを描き直す。開いている選択欄を使い回す。
  const pageBar = toolbar();
  function mount() {
    const host = $('#commander');
    const modal = $('#deck-modal:not([hidden]) .deck-modal-body');
    const isDeck = host?.querySelector('.mydeck-chip') && host.querySelector('#deckpage-import');
    let added = false;
    if (isDeck && !host.contains(pageBar)) {
      host.prepend(pageBar);
      added = true;
    }
    if (modal && !$('.emd-bar', modal)) {
      const note = $('.deck-note', modal) || $('.deck-title', modal);
      if (note) { note.after(toolbar()); added = true; }
    }
    if (anchor) place();
    if (added || modal) { paint(); refresh(); }
  }
  const observer = new MutationObserver(mount);
  const host = $('#commander'), modal = $('#deck-modal');
  if (host) observer.observe(host, { childList: true });
  if (modal) observer.observe(modal, { attributes: true, attributeFilter: ['hidden'] });
  document.addEventListener('input', e => {
    if (e.target.id === 'dm-title' && shown && !shown.name) {
      shown.title = e.target.value.trim();
      paint();
    }
  });
  window.addEventListener('storage', e => {
    if (e.key === LIVE || e.key === CURRENT || e.key === null) {
      closeList();
      refresh();
    }
  });
  window.addEventListener('pageshow', () => { mount(); refresh(); });
  window.addEventListener('focus', () => { if (!anchor) refresh(); });
  mount();
})();
