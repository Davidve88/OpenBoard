import {
  initializeApp, getAuth, signInAnonymously,
  getDatabase, ref, onValue, set, update, remove, push, onDisconnect, serverTimestamp,
} from 'fbshim';

/* ================= helpers ================= */
const $ = (s, r = document) => r.querySelector(s);
const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const ALPH = 'abcdefghijkmnpqrstuvwxyz23456789';
const rid = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((x) => ALPH[x % ALPH.length]).join('');
const LS = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch {} },
};
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const throttle = (fn, ms) => { let t = 0, timer = null, last; const f = (...a) => { last = a; const now = Date.now(); if (now - t >= ms) { t = now; fn(...a); } else if (!timer) { timer = setTimeout(() => { timer = null; t = Date.now(); fn(...last); }, ms - (now - t)); } }; f.cancel = () => { clearTimeout(timer); timer = null; }; return f; };

const NOTE_COLORS = { yellow: '#FFE58F', pink: '#FFC6DC', blue: '#BFE3FF', green: '#CBF0C6', orange: '#FFD4AA', purple: '#DED1FF', white: '#FFFFFF' };
const FRAME_COLORS = { sand: '#EFE9DC', mint: '#E1F0EA', sky: '#E2ECF7', rose: '#F6E5EA' };
const PEOPLE = ['#E5484D', '#0B84E3', '#2F9E64', '#E2690C', '#8E4EC6', '#D6409F', '#0E9C8E', '#A86A00', '#3E63DD'];
const colorFor = (id) => { let x = 0; for (const c of id) x = (x * 31 + c.charCodeAt(0)) >>> 0; return PEOPLE[x % PEOPLE.length]; };

function screen(id) { document.querySelectorAll('.screen').forEach((s) => { s.hidden = s.id !== id; }); }
function fatal(msg) { $('#fatalmsg').textContent = msg; screen('fatal'); }
let toastT;
function toast(msg, action, fn, ms = 2200) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  if (action) { const b = h('button', 'toast-btn', action); b.onclick = () => { t.hidden = true; fn(); }; t.append(b); }
  clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, action ? ms : 2200);
}
async function copy(text, msg) {
  try { await navigator.clipboard.writeText(text); toast(msg); }
  catch { ask('Copy this link', text); }
}
function ask(title, value = '', type = 'text') {
  return new Promise((resolve) => {
    const m = $('#modal'), inp = $('#modalInput');
    $('#modalTitle').textContent = title; inp.type = type; inp.value = value; m.hidden = false;
    setTimeout(() => { inp.focus(); inp.select(); });
    const done = (v) => { m.hidden = true; $('#modalForm').onsubmit = null; $('#modalCancel').onclick = null; resolve(v); };
    $('#modalForm').onsubmit = (e) => { e.preventDefault(); done(inp.value); };
    $('#modalCancel').onclick = () => done(null);
  });
}
const once = (r) => new Promise((res, rej) => { let off; off = onValue(r, (s) => { setTimeout(() => off && off()); res(s); }, rej); });

/* ================= boot ================= */
let db, uid, offset = 0;
const tabId = rid(6);
const now = () => Date.now() + offset;

const cfg = window.FIREBASE_CONFIG;
if (!cfg || !cfg.apiKey || /PASTE|YOUR_/i.test(cfg.apiKey)) screen('setup');
else boot();

async function boot() {
  screen('loading');
  const app = initializeApp(cfg);
  db = getDatabase(app);
  try { uid = (await signInAnonymously(getAuth(app))).user.uid; }
  catch (e) { fatal('Could not connect to the database (' + (e.code || e.message) + '). In Firebase, check that Anonymous sign-in is enabled.'); return; }
  onValue(ref(db, '.info/serverTimeOffset'), (s) => { offset = s.val() || 0; });
  window.addEventListener('hashchange', () => location.reload());
  route();
}

async function route() {
  const params = new URLSearchParams(location.hash.slice(1));
  const b = params.get('b');
  if (!b || !/^[a-z0-9]{6,20}$/.test(b)) return showHome();
  const k = params.get('k');
  if (k) { LS.set('ob:key:' + b, k); history.replaceState(null, '', location.pathname + '#b=' + b); }
  let meta;
  try { meta = (await once(ref(db, `boards/${b}/meta`))).val(); }
  catch (e) { return /permission/i.test(String(e.code || e.message)) ? screen('notfound') : fatal('Could not open the board (' + (e.code || e.message) + ').'); }
  if (!meta) return screen('notfound');
  let admin = false;
  const key = LS.get('ob:key:' + b);
  if (key) { try { await set(ref(db, `admins/${b}/${uid}`), key); admin = true; } catch {} }
  const name = LS.get('ob:name');
  if (name) return openBoard(b, meta, name, admin);
  $('#joinTitle').textContent = 'Join “' + meta.title + '”';
  screen('join');
  $('#joinName').focus();
  $('#joinForm').onsubmit = (e) => {
    e.preventDefault();
    const n = $('#joinName').value.trim().slice(0, 30);
    if (!n) return;
    LS.set('ob:name', n);
    openBoard(b, meta, n, admin);
  };
}

function recent() { try { return JSON.parse(LS.get('ob:recent') || '[]'); } catch { return []; } }
function remember(id, title) {
  const list = recent().filter((r) => r.id !== id);
  list.unshift({ id, title, t: Date.now() });
  LS.set('ob:recent', JSON.stringify(list.slice(0, 8)));
}

function showHome() {
  screen('home');
  const list = recent();
  $('#recent').hidden = !list.length;
  const box = $('#recentList'); box.textContent = '';
  for (const r of list) {
    const a = h('a'); a.href = '#b=' + r.id; a.append(h('b', '', r.title), h('span', '', new Date(r.t).toLocaleDateString()));
    box.append(a);
  }
  $('#newTitle').focus();
  $('#createForm').onsubmit = async (e) => {
    e.preventDefault();
    const title = $('#newTitle').value.trim().slice(0, 80);
    if (!title) return;
    const id = rid(10), secret = rid(24);
    try {
      await set(ref(db, `secrets/${id}`), secret);
      await set(ref(db, `admins/${id}/${uid}`), secret);
      await set(ref(db, `boards/${id}/meta`), { title, createdAt: serverTimestamp(), locked: false, votingOff: false, voteLimit: 0 });
      LS.set('ob:key:' + id, secret);
      location.hash = 'b=' + id;
    } catch (err) { $('#createErr').textContent = 'Could not create the board: ' + (err.code || err.message); }
  };
}

/* ================= board ================= */
function openBoard(B, initialMeta, myName, isAdmin) {
  screen('board');
  remember(B, initialMeta.title);
  const base = `boards/${B}`;
  const R = (p) => ref(db, `${base}/${p}`);
  const S = { meta: initialMeta, notes: {}, frames: {}, votes: {}, presence: {} };
  const me = { name: myName, color: colorFor(uid) };
  let view = { x: 0, y: 0, z: 1 };
  try { const v = JSON.parse(LS.get('ob:view:' + B)); if (v && isFinite(v.z)) view = v; } catch {}
  let defaultColor = LS.get('ob:color') || 'yellow';
  let sel = null; // {kind:'notes', ids:Set} | {kind:'frames', id}
  let tool = 'pointer', spaceHeld = false;
  const handMode = () => tool === 'hand' || spaceHeld;
  const isSel = (kind, id) => !!sel && sel.kind === kind && (kind === 'notes' ? sel.ids.has(id) : sel.id === id);
  const selIds = () => (sel?.kind === 'notes' ? [...sel.ids].filter((i) => S.notes[i]) : []);
  const single = () => { const ids = selIds(); return ids.length === 1 ? ids[0] : null; };
  let lastPointer = null; // world coords of the mouse, for paste
  let editing = null; // note id
  const active = new Set(); // keys "notes/id" being dragged locally
  let firstNotes = true;

  const vp = $('#viewport'), world = $('#world');
  const readOnly = () => !!S.meta.locked && !isAdmin;
  const canEdit = (kind, id) => !readOnly() && (kind !== 'notes' || isAdmin || S.notes[id]?.authorUid === uid);
  const notYours = () => toast('Only the author (or the facilitator) can change this note');

  /* ---------- subscriptions ---------- */
  onValue(R('meta'), (s) => { if (s.val()) { S.meta = s.val(); remember(B, S.meta.title); renderChrome(); renderNotes(); } });
  onValue(R('notes'), (s) => {
    mergeRemote('notes', s.val() || {}); renderNotes();
    if (firstNotes) { firstNotes = false; if (!LS.get('ob:view:' + B)) fit(); }
  });
  onValue(R('frames'), (s) => { mergeRemote('frames', s.val() || {}); renderFrames(); });
  onValue(R('votes'), (s) => { S.votes = s.val() || {}; renderNotes(); renderChrome(); });
  onValue(R('presence'), (s) => { S.presence = s.val() || {}; renderPresence(); });

  function mergeRemote(kind, data) {
    const cur = S[kind];
    for (const id of Object.keys(data)) {
      if (active.has(kind + '/' + id) && cur[id]) { // keep my live position, take everything else
        const { x, y, w, hgt } = { x: cur[id].x, y: cur[id].y, w: cur[id].w, hgt: cur[id].h };
        cur[id] = { ...data[id], x, y, w, h: hgt };
      } else cur[id] = data[id];
      if (kind === 'notes' && editing === id) cur[id].text = noteEls.get(id)?.querySelector('.ntext').innerText ?? cur[id].text;
    }
    for (const id of Object.keys(cur)) if (!(id in data) && !active.has(kind + '/' + id)) delete cur[id];
  }

  /* ---------- presence ---------- */
  const myPres = R(`presence/${uid}/${tabId}`);
  const pres = { name: me.name, color: me.color, x: null, y: null, t: serverTimestamp() };
  set(myPres, pres).catch(() => {});
  onDisconnect(myPres).remove();
  setInterval(() => update(myPres, { t: serverTimestamp() }).catch(() => {}), 25000);
  const sendCursor = throttle((x, y) => update(myPres, { x: Math.round(x), y: Math.round(y), t: serverTimestamp() }).catch(() => {}), 60);

  /* ---------- view ---------- */
  const saveView = throttle(() => LS.set('ob:view:' + B, JSON.stringify(view)), 400);
  function applyView() {
    world.style.transform = `translate(${view.x}px,${view.y}px) scale(${view.z})`;
    const g = 24 * view.z;
    vp.style.backgroundSize = `${g}px ${g}px`;
    vp.style.backgroundPosition = `${view.x}px ${view.y}px`;
    $('#zoompct').textContent = Math.round(view.z * 100) + '%';
    document.querySelectorAll('.cursor').forEach((c) => { c.style.transform = c.dataset.t + ` scale(${1 / view.z})`; });
    placeToolbar(); saveView();
  }
  const toWorld = (cx, cy) => { const r = vp.getBoundingClientRect(); return { x: (cx - r.left - view.x) / view.z, y: (cy - r.top - view.y) / view.z }; };
  function zoomAt(cx, cy, z) {
    const r = vp.getBoundingClientRect();
    z = clamp(z, 0.1, 3);
    const wx = (cx - r.left - view.x) / view.z, wy = (cy - r.top - view.y) / view.z;
    view.z = z; view.x = cx - r.left - wx * z; view.y = cy - r.top - wy * z;
    applyView();
  }
  const zoomCenter = (f) => zoomAt(innerWidth / 2, innerHeight / 2, view.z * f);
  function bounds() {
    const items = [...Object.values(S.notes), ...Object.values(S.frames).map((f) => ({ ...f, y: f.y - 40, h: f.h + 40 }))];
    if (!items.length) return null;
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    for (const i of items) { x1 = Math.min(x1, i.x); y1 = Math.min(y1, i.y); x2 = Math.max(x2, i.x + i.w); y2 = Math.max(y2, i.y + i.h); }
    return { x1, y1, x2, y2 };
  }
  function fit() {
    const b = bounds();
    if (!b) { view = { x: innerWidth / 2, y: innerHeight / 2, z: 1 }; return applyView(); }
    const pad = 100, W = innerWidth, H = innerHeight - 80;
    const z = clamp(Math.min(W / (b.x2 - b.x1 + pad * 2), H / (b.y2 - b.y1 + pad * 2)), 0.1, 1.2);
    view = { z, x: W / 2 - ((b.x1 + b.x2) / 2) * z, y: 80 + H / 2 - ((b.y1 + b.y2) / 2) * z };
    applyView();
  }
  const viewCenter = () => toWorld(innerWidth / 2, innerHeight / 2 + 20);

  $('#zoomIn').onclick = () => zoomCenter(1.25);
  $('#zoomOut').onclick = () => zoomCenter(0.8);
  $('#zoompct').onclick = () => zoomAt(innerWidth / 2, innerHeight / 2, 1);
  $('#zoomFit').onclick = fit;

  /* ---------- rendering: notes ---------- */
  const noteEls = new Map();
  const fontFor = (t, w, hh) => { const area = (w * hh) / 40000; const n = (t || '').length / area; return n < 30 ? 20 : n < 70 ? 17 : n < 140 ? 15 : n < 260 ? 13 : 11; };
  const votesOf = (id) => Object.keys(S.votes[id] || {}).length;
  const myVotes = () => Object.values(S.votes).filter((v) => v && v[uid]).length;

  function noteEl(id) {
    let el = noteEls.get(id);
    if (el) return el;
    el = h('div', 'note'); el.dataset.id = id;
    const tx = h('div', 'ntext'); tx.dataset.ph = 'Type an idea…';
    const foot = h('div', 'nfoot'); const au = h('span', 'author'); const vb = h('button', 'vote'); vb.title = 'Vote';
    const vs = h('span'); vb.append(vs); foot.append(au, vb);
    const rs = h('div', 'resize');
    el.append(tx, foot, rs);
    vb.addEventListener('pointerdown', (e) => e.stopPropagation());
    vb.addEventListener('click', (e) => { e.stopPropagation(); toggleVote(id); });
    rs.addEventListener('pointerdown', (e) => { if (handMode() || e.button !== 0 || !canEdit('notes', id)) return; e.stopPropagation(); select('notes', id); startResize(e, 'notes', id, 120, 100); });
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || editing === id || handMode()) return;
      e.stopPropagation();
      if (e.shiftKey) { select('notes', id, true); return; }
      const wasOnlySelected = single() === id;
      if (!isSel('notes', id)) select('notes', id);
      if (readOnly()) return;
      const ids = selIds();
      const u = {}; let z = now();
      for (const i of ids) { S.notes[i].z = z++; u[`notes/${i}/z`] = S.notes[i].z; }
      update(ref(db, base), u).catch(denied);
      startDrag(e, ids.map((i) => ({ kind: 'notes', id: i })), (ev) => {
        if (ids.length > 1) { select('notes', id); return; }
        if (wasOnlySelected && canEdit('notes', id) && !ev.target.closest('.vote, .resize')) startEdit(id, { x: ev.clientX, y: ev.clientY });
      });
    });
    el.addEventListener('dblclick', (e) => {
      e.stopPropagation(); if (readOnly() || handMode() || e.target.closest('.vote, .resize')) return;
      if (!canEdit('notes', id)) return notYours();
      if (editing !== id) startEdit(id, { x: e.clientX, y: e.clientY });
      selectWordAt(e.clientX, e.clientY);
    });
    tx.addEventListener('input', () => saveText(id));
    tx.addEventListener('paste', (e) => { e.preventDefault(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain')); });
    tx.addEventListener('keydown', (e) => { if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) { e.preventDefault(); tx.blur(); } e.stopPropagation(); });
    tx.addEventListener('blur', () => endEdit(id));
    $('#notes').append(el); noteEls.set(id, el);
    return el;
  }

  function renderNotes() {
    for (const [id, n] of Object.entries(S.notes)) {
      const el = noteEl(id);
      el.style.left = n.x + 'px'; el.style.top = n.y + 'px';
      el.style.width = n.w + 'px'; el.style.height = n.h + 'px';
      el.style.background = NOTE_COLORS[n.color] || NOTE_COLORS.yellow;
      el.style.zIndex = String(Math.floor((n.z || 0) / 1000) % 2000000000);
      const tx = el.firstChild;
      if (editing !== id && tx.textContent !== (n.text || '')) tx.textContent = n.text || '';
      tx.style.fontSize = fontFor(n.text, n.w, n.h) + 'px';
      el.querySelector('.author').textContent = n.author || '';
      const vb = el.querySelector('.vote'); const c = votesOf(id);
      vb.lastChild.textContent = String(c);
      vb.classList.toggle('on', !!(S.votes[id] && S.votes[id][uid]));
      vb.classList.toggle('zero', c === 0);
      vb.hidden = !!S.meta.votingOff && c === 0;
      el.classList.toggle('sel', isSel('notes', id));
      el.classList.toggle('dragging', active.has('notes/' + id));
      el.classList.toggle('locked', !canEdit('notes', id));
    }
    for (const [id, el] of noteEls) if (!S.notes[id]) { el.remove(); noteEls.delete(id); if (sel?.kind === 'notes' && sel.ids.delete(id) && !sel.ids.size) sel = null; }
    placeToolbar();
  }

  /* ---------- rendering: frames ---------- */
  const frameEls = new Map();
  function frameEl(id) {
    let el = frameEls.get(id);
    if (el) return el;
    el = h('div', 'frame'); el.dataset.id = id;
    const head = h('div', 'fhead'); const t = h('div', 'ftitle'); head.append(t);
    const rs = h('div', 'resize');
    el.append(head, rs);
    head.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || t.isContentEditable || handMode()) return;
      e.stopPropagation(); select('frames', id);
      if (readOnly()) return;
      const f = S.frames[id];
      const inside = Object.entries(S.notes).filter(([, n]) => { const cx = n.x + n.w / 2, cy = n.y + n.h / 2; return cx > f.x && cx < f.x + f.w && cy > f.y && cy < f.y + f.h; }).map(([nid]) => ({ kind: 'notes', id: nid }));
      startDrag(e, [{ kind: 'frames', id }, ...inside]);
    });
    head.addEventListener('dblclick', (e) => {
      e.stopPropagation(); if (readOnly() || handMode()) return;
      t.contentEditable = 'true'; t.focus(); document.getSelection().selectAllChildren(t);
    });
    t.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); t.blur(); } });
    t.addEventListener('blur', () => {
      t.contentEditable = 'false';
      const v = t.textContent.trim().slice(0, 80) || 'Section';
      if (S.frames[id] && v !== S.frames[id].title) { S.frames[id].title = v; update(R('frames/' + id), { title: v }).catch(denied); }
      t.textContent = v;
    });
    rs.addEventListener('pointerdown', (e) => { if (readOnly() || handMode() || e.button !== 0) return; e.stopPropagation(); select('frames', id); startResize(e, 'frames', id, 240, 160); });
    $('#frames').append(el); frameEls.set(id, el);
    return el;
  }
  function renderFrames() {
    for (const [id, f] of Object.entries(S.frames)) {
      const el = frameEl(id);
      el.style.left = f.x + 'px'; el.style.top = f.y + 'px'; el.style.width = f.w + 'px'; el.style.height = f.h + 'px';
      el.style.background = FRAME_COLORS[f.color] || FRAME_COLORS.sand;
      const t = el.querySelector('.ftitle');
      if (!t.isContentEditable) t.textContent = f.title || 'Section';
      el.classList.toggle('sel', isSel('frames', id));
    }
    for (const [id, el] of frameEls) if (!S.frames[id]) { el.remove(); frameEls.delete(id); if (isSel('frames', id)) sel = null; }
    placeToolbar();
  }

  /* ---------- rendering: people ---------- */
  const cursorEls = new Map();
  function renderPresence() {
    const fresh = now() - 90000;
    const people = new Map(); const seen = new Set();
    for (const [u, tabs] of Object.entries(S.presence)) {
      for (const [t, p] of Object.entries(tabs || {})) {
        if (!p || (typeof p.t === 'number' && p.t < fresh)) continue;
        if (!people.has(u)) people.set(u, p);
        if (u === uid && t === tabId) continue;
        if (p.x == null) continue;
        const key = u + '/' + t; seen.add(key);
        let c = cursorEls.get(key);
        if (!c) {
          c = h('div', 'cursor');
          c.innerHTML = '<svg width="18" height="20" viewBox="0 0 18 20"><path d="M1 1l6.5 17 2.3-7.2L17 8.4z" stroke="#fff" stroke-width="1.5" stroke-linejoin="round"/></svg>';
          c.append(h('span'));
          $('#cursors').append(c); cursorEls.set(key, c);
        }
        c.querySelector('path').setAttribute('fill', p.color);
        const lab = c.querySelector('span'); lab.textContent = p.name; lab.style.background = p.color;
        c.dataset.t = `translate(${p.x}px,${p.y}px)`;
        c.style.transform = c.dataset.t + ` scale(${1 / view.z})`;
      }
    }
    for (const [k, c] of cursorEls) if (!seen.has(k)) { c.remove(); cursorEls.delete(k); }
    const box = $('#people'); box.textContent = '';
    if (!people.has(uid)) people.set(uid, me);
    const list = [[uid, people.get(uid)], ...[...people].filter(([u]) => u !== uid)];
    list.slice(0, 6).forEach(([u, p]) => {
      const a = h('div', 'av' + (u === uid ? ' me' : ''), (p.name || '?').trim().slice(0, 1).toUpperCase());
      a.style.background = p.color; a.title = u === uid ? p.name + ' (you), click to rename' : p.name;
      if (u === uid) a.onclick = rename;
      box.append(a);
    });
    if (list.length > 6) { const a = h('div', 'av', '+' + (list.length - 6)); a.style.background = '#8f8a7e'; box.append(a); }
  }
  async function rename() {
    const n = await ask('Your name', me.name);
    if (!n || !n.trim()) return;
    me.name = n.trim().slice(0, 30); LS.set('ob:name', me.name);
    update(myPres, { name: me.name }).catch(() => {});
  }

  /* ---------- chrome ---------- */
  function renderChrome() {
    const m = S.meta;
    $('#title').textContent = m.title; document.title = m.title + ' · Open Board';
    $('#title').classList.toggle('editable', isAdmin);
    $('#lockbadge').hidden = !m.locked;
    $('#lockbadge').textContent = isAdmin && m.locked ? 'Locked for participants' : 'Locked by facilitator';
    vp.classList.toggle('readonly', readOnly());
    $('#board').classList.toggle('readonly', readOnly());
    $('#addNote').disabled = $('#addFrame').disabled = readOnly();
    const vl = $('#votesLeft');
    if (m.voteLimit > 0 && !m.votingOff) { vl.hidden = false; vl.textContent = Math.max(0, m.voteLimit - myVotes()) + ' votes left'; }
    else vl.hidden = true;
    tickTimer(); buildToolbar();
  }
  $('#title').onclick = async () => {
    if (!isAdmin) return;
    const t = await ask('Board name', S.meta.title);
    if (t && t.trim()) update(R('meta'), { title: t.trim().slice(0, 80) }).catch(denied);
  };
  function tickTimer() {
    const el = $('#timer'); const end = S.meta.timerEnd;
    if (!end) { el.hidden = true; return; }
    const left = Math.round((end - now()) / 1000);
    if (left < -15) { el.hidden = true; return; }
    el.hidden = false;
    el.className = 'chip' + (left <= 0 ? ' done' : left <= 30 ? ' urgent' : '');
    el.textContent = left <= 0 ? 'Time’s up' : '⏱ ' + Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0');
    el.title = isAdmin ? 'Click to stop the timer' : '';
    el.style.cursor = isAdmin ? 'pointer' : 'default';
  }
  setInterval(tickTimer, 1000);
  $('#timer').onclick = () => { if (isAdmin) update(R('meta'), { timerEnd: null }).catch(denied); };

  // default color swatches
  function renderSwatches() {
    for (const box of [$('#defaultColors'), $('#palettePop')]) {
      box.textContent = '';
      for (const [k, c] of Object.entries(NOTE_COLORS)) {
        const b = h('button', 'sw' + (k === defaultColor ? ' on' : '')); b.style.background = c; b.title = k;
        b.onclick = () => { defaultColor = k; LS.set('ob:color', k); $('#palettePop').hidden = true; renderSwatches(); if (selIds().length) recolorMany(selIds(), k); };
        box.append(b);
      }
    }
    $('#colorBtn').style.background = NOTE_COLORS[defaultColor] || NOTE_COLORS.yellow;
  }
  renderSwatches();
  $('#colorBtn').onclick = (e) => {
    e.stopPropagation();
    const pop = $('#palettePop'); pop.hidden = !pop.hidden;
    if (!pop.hidden) { const r = $('#colorBtn').getBoundingClientRect(); pop.style.left = clamp(r.left + r.width / 2 - pop.offsetWidth / 2, 8, innerWidth - pop.offsetWidth - 8) + 'px'; pop.style.top = (r.top - pop.offsetHeight - 10) + 'px'; }
  };
  addEventListener('pointerdown', (e) => { if (!e.target.closest('#palettePop, #colorBtn')) $('#palettePop').hidden = true; });

  /* ---------- selection toolbar ---------- */
  function select(kind, id, toggle = false) {
    if (!kind) sel = null;
    else if (kind === 'notes') {
      if (toggle && sel?.kind === 'notes') { const ids = new Set(sel.ids); ids.has(id) ? ids.delete(id) : ids.add(id); sel = ids.size ? { kind, ids } : null; }
      else sel = { kind, ids: new Set([id]) };
    } else sel = { kind, id };
    refreshSel();
  }
  function selectNotes(ids) { sel = ids.length ? { kind: 'notes', ids: new Set(ids) } : null; refreshSel(); }
  function refreshSel() {
    noteEls.forEach((el, k) => el.classList.toggle('sel', isSel('notes', k)));
    frameEls.forEach((el, k) => el.classList.toggle('sel', isSel('frames', k)));
    buildToolbar();
  }
  function buildToolbar() {
    const tb = $('#ntb'); tb.textContent = '';
    if (!sel || readOnly() || editing) { tb.hidden = true; return; }
    if (sel.kind === 'frames') {
      for (const [k, c] of Object.entries(FRAME_COLORS)) {
        const b = h('button', 'sw' + (k === S.frames[sel.id]?.color ? ' on' : '')); b.style.background = c; b.title = k;
        b.onclick = () => { S.frames[sel.id].color = k; update(R('frames/' + sel.id), { color: k }).catch(denied); renderFrames(); buildToolbar(); };
        tb.append(b);
      }
      tb.append(h('div', 'sep'));
      const del = h('button', 'ibtn', '🗑'); del.title = 'Delete (Del)'; del.onclick = deleteSelected; tb.append(del);
      tb.hidden = false; placeToolbar(); return;
    }
    const ids = selIds(); if (!ids.length) { tb.hidden = true; return; }
    const mine = ids.filter((i) => canEdit('notes', i));
    if (ids.length > 1) { const c = h('span', 'chip', ids.length + ' notes'); c.style.fontWeight = '500'; tb.append(c); }
    if (mine.length) {
      const cur = ids.length === 1 ? S.notes[ids[0]].color : null;
      for (const [k, c] of Object.entries(NOTE_COLORS)) {
        const b = h('button', 'sw' + (k === cur ? ' on' : '')); b.style.background = c; b.title = k;
        b.onclick = () => recolorMany(ids, k); tb.append(b);
      }
      tb.append(h('div', 'sep'));
    } else if (ids.length === 1) { const who = h('span', 'chip', 'by ' + (S.notes[ids[0]].author || 'someone')); who.style.fontWeight = '500'; tb.append(who); }
    if (isAdmin && ids.length >= 3) { const c = h('button', 'ibtn cl-btn', '✦ Cluster'); c.title = 'Group the selected notes by similar ideas (AI)'; c.onclick = openCluster; tb.append(c); }
    const d = h('button', 'ibtn', '⧉'); d.title = 'Duplicate (Ctrl/⌘ + D)'; d.onclick = duplicateSelected; tb.append(d);
    if (mine.length) { const del = h('button', 'ibtn', '🗑'); del.title = 'Delete (Del)'; del.onclick = deleteSelected; tb.append(del); }
    tb.hidden = false; placeToolbar();
  }
  function placeToolbar() {
    const tb = $('#ntb');
    if (!sel || tb.hidden) return;
    const els = sel.kind === 'notes' ? selIds().map((i) => noteEls.get(i)).filter(Boolean) : [frameEls.get(sel.id)].filter(Boolean);
    if (!els.length) { tb.hidden = true; return; }
    let l = Infinity, r = -Infinity, t = Infinity;
    for (const el of els) { const b = el.getBoundingClientRect(); l = Math.min(l, b.left); r = Math.max(r, b.right); t = Math.min(t, b.top); }
    if (sel.kind === 'frames') t -= 40 * view.z;
    const half = Math.min(tb.offsetWidth, innerWidth - 16) / 2;
    tb.style.left = clamp((l + r) / 2, half + 8, innerWidth - half - 8) + 'px'; tb.style.top = Math.max(innerWidth <= 820 ? 70 : 110, t - 8) + 'px';
  }

  /* ---------- actions ---------- */
  function denied(e) {
    console.warn(e);
    if (/permission/i.test(String(e && (e.code || e.message)))) toast(S.meta.locked ? 'The board is locked by the facilitator' : 'Not allowed');
  }
  function createNote(x, y) {
    if (readOnly()) return;
    const id = push(R('notes')).key;
    const n = { x: Math.round(x - 100), y: Math.round(y - 100), w: 200, h: 200, text: '', color: defaultColor, author: me.name, authorUid: uid, z: now() };
    S.notes[id] = n;
    set(R('notes/' + id), n).catch(denied);
    renderNotes(); select('notes', id);
    startEdit(id);
    return id;
  }
  function recolorMany(ids, k) {
    const mine = ids.filter((i) => S.notes[i] && canEdit('notes', i));
    if (!mine.length) return notYours();
    const u = {}; for (const i of mine) { S.notes[i].color = k; u[`notes/${i}/color`] = k; }
    update(ref(db, base), u).catch(denied); renderNotes(); buildToolbar();
    if (mine.length < ids.length) toast(`Changed ${mine.length} of ${ids.length}: the others belong to other people`);
  }
  function deleteSelected() {
    if (!sel || readOnly()) return;
    if (sel.kind === 'frames') {
      const id = sel.id; select(null); delete S.frames[id];
      update(ref(db, base), { [`frames/${id}`]: null }).catch(denied); renderFrames(); return;
    }
    const ids = selIds(); const mine = ids.filter((i) => canEdit('notes', i));
    if (!mine.length) return notYours();
    const u = {}; for (const i of mine) { delete S.notes[i]; u[`notes/${i}`] = null; u[`votes/${i}`] = null; }
    const rest = ids.filter((i) => !mine.includes(i));
    selectNotes(rest);
    update(ref(db, base), u).catch(denied); renderNotes();
    if (rest.length) toast(`Deleted ${mine.length}. ${rest.length} belong to other people and were kept.`);
  }

  /* ---------- copy & paste ---------- */
  const noteText = (ids) => ids.map((i) => (S.notes[i].text || '').trim()).filter(Boolean).join('\n\n');
  function clipFrom(ids) {
    const ns = ids.map((i) => S.notes[i]).filter(Boolean);
    const x0 = Math.min(...ns.map((n) => n.x)), y0 = Math.min(...ns.map((n) => n.y));
    return { text: noteText(ids), notes: ns.map((n) => ({ dx: n.x - x0, dy: n.y - y0, w: n.w, h: n.h, text: n.text || '', color: n.color })) };
  }
  function pasteNotes(list, at) {
    if (readOnly()) { toast('The board is locked by the facilitator'); return; }
    if (!list.length) return;
    const u = {}; const ids = []; let z = now();
    for (const c of list.slice(0, 200)) {
      const id = push(R('notes')).key;
      const n = { x: Math.round(at.x + c.dx), y: Math.round(at.y + c.dy), w: clamp(c.w || 200, 50, 4000), h: clamp(c.h || 200, 50, 4000), text: String(c.text || '').slice(0, 1000), color: NOTE_COLORS[c.color] ? c.color : defaultColor, author: me.name, authorUid: uid, z: z++ };
      S.notes[id] = n; u[`notes/${id}`] = n; ids.push(id);
    }
    update(ref(db, base), u).catch(denied);
    renderNotes(); selectNotes(ids);
  }
  let pasteSpot = null, pasteCount = 0;
  function pasteOrigin(clip) {
    const p = lastPointer || viewCenter();
    const w = Math.max(...clip.notes.map((n) => n.dx + n.w)), hh = Math.max(...clip.notes.map((n) => n.dy + n.h));
    const key = Math.round(p.x) + ',' + Math.round(p.y);
    pasteCount = pasteSpot === key ? pasteCount + 1 : 0; pasteSpot = key;
    return { x: p.x - w / 2 + pasteCount * 30, y: p.y - hh / 2 + pasteCount * 30 };
  }
  function duplicateSelected() {
    const ids = selIds(); if (!ids.length) return;
    const clip = clipFrom(ids);
    const x0 = Math.min(...ids.map((i) => S.notes[i].x)), y0 = Math.min(...ids.map((i) => S.notes[i].y));
    pasteNotes(clip.notes, { x: x0 + 40, y: y0 + 40 });
  }
  const typing = (e) => editing || (e.target && e.target.closest && e.target.closest('input, textarea, [contenteditable=true]')) || !$('#modal').hidden || !$('#cluster').hidden;
  document.addEventListener('copy', (e) => {
    if (typing(e) || !selIds().length) return;
    const clip = clipFrom(selIds());
    e.preventDefault();
    e.clipboardData.setData('text/plain', clip.text || ' ');
    LS.set('ob:clip', JSON.stringify(clip));
    toast(clip.notes.length === 1 ? 'Note copied' : clip.notes.length + ' notes copied');
  });
  document.addEventListener('paste', (e) => {
    if (typing(e)) return;
    e.preventDefault();
    const text = e.clipboardData.getData('text/plain') || '';
    let clip = null; try { clip = JSON.parse(LS.get('ob:clip') || 'null'); } catch {}
    if (clip && clip.notes?.length && (clip.text || ' ') === (text || ' ')) return pasteNotes(clip.notes, pasteOrigin(clip));
    const lines = text.split(/\r?\n/).map((l) => l.replace(/^\s*(?:[-*•–]|\d+[.)])\s+/, '').trim()).filter(Boolean).slice(0, 50);
    if (!lines.length) return;
    const cols = Math.min(5, Math.ceil(Math.sqrt(lines.length)));
    const list = lines.map((t, i) => ({ dx: (i % cols) * 220, dy: Math.floor(i / cols) * 220, w: 200, h: 200, text: t, color: defaultColor }));
    pasteNotes(list, pasteOrigin({ notes: list }));
  });
  function addFrame(x, y, w, hh, title, color = 'sand') {
    const id = push(R('frames')).key;
    const f = { x: Math.round(x), y: Math.round(y), w, h: hh, title, color };
    S.frames[id] = f; set(R('frames/' + id), f).catch(denied); renderFrames();
    return id;
  }
  async function toggleVote(id) {
    if (S.meta.votingOff) return toast('Voting is closed');
    const mine = S.votes[id] && S.votes[id][uid];
    if (!mine && S.meta.voteLimit > 0 && myVotes() >= S.meta.voteLimit) return toast(`You've used all ${S.meta.voteLimit} votes. Click one of your votes to take it back.`);
    S.votes[id] = { ...(S.votes[id] || {}) };
    if (mine) delete S.votes[id][uid]; else S.votes[id][uid] = true;
    renderNotes(); renderChrome();
    try { mine ? await remove(R(`votes/${id}/${uid}`)) : await set(R(`votes/${id}/${uid}`), true); } catch (e) { denied(e); }
  }

  /* ---------- editing ---------- */
  const pushText = throttle((id, text) => update(R('notes/' + id), { text }).catch(denied), 250);
  function caretAt(x, y) { // a collapsed Range at screen point, or null
    if (document.caretPositionFromPoint) { const p = document.caretPositionFromPoint(x, y); if (!p) return null; const r = document.createRange(); r.setStart(p.offsetNode, p.offset); return r; }
    return document.caretRangeFromPoint ? document.caretRangeFromPoint(x, y) : null;
  }
  function startEdit(id, point = null) {
    const el = noteEls.get(id); if (!el) return;
    editing = id;
    el.classList.add('editing');
    const tx = el.firstChild; tx.contentEditable = 'true'; tx.focus();
    let r = point && caretAt(point.x, point.y);
    if (!r || !tx.contains(r.startContainer)) { r = document.createRange(); r.selectNodeContents(tx); r.collapse(false); }
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
    buildToolbar();
  }
  function selectWordAt(x, y) {
    const r = caretAt(x, y); const tx = editing && noteEls.get(editing)?.firstChild;
    if (!r || !tx || !tx.contains(r.startContainer) || r.startContainer.nodeType !== 3) return;
    const node = r.startContainer, t = node.data, isW = (c) => /[\p{L}\p{N}_'’-]/u.test(c);
    let a = r.startOffset, b = r.startOffset;
    while (a > 0 && isW(t[a - 1])) a--;
    while (b < t.length && isW(t[b])) b++;
    if (a === b) return;
    const w = document.createRange(); w.setStart(node, a); w.setEnd(node, b);
    const s = getSelection(); s.removeAllRanges(); s.addRange(w);
  }
  function saveText(id, push = true) {
    const el = noteEls.get(id); const n = S.notes[id]; if (!el || !n) return;
    let text = el.firstChild.innerText.replace(/\n$/, '');
    if (text.length > 1000) { text = text.slice(0, 1000); }
    n.text = text; el.firstChild.style.fontSize = fontFor(text, n.w, n.h) + 'px';
    if (push) pushText(id, text);
  }
  function endEdit(id) {
    if (editing !== id) return;
    saveText(id, false); pushText.cancel();
    const el = noteEls.get(id);
    if (el) { el.classList.remove('editing'); el.firstChild.contentEditable = 'false'; }
    editing = null;
    const n = S.notes[id];
    if (n) update(R('notes/' + id), { text: n.text }).catch(denied);
    buildToolbar();
  }

  /* ---------- dragging & resizing ---------- */
  function startDrag(e, items, onClick) {
    const p0 = toWorld(e.clientX, e.clientY);
    const origins = items.map((it) => ({ ...it, ox: S[it.kind][it.id].x, oy: S[it.kind][it.id].y }));
    let moved = false;
    const send = throttle(() => {
      const u = {};
      for (const o of origins) { const it = S[o.kind][o.id]; if (it) { u[`${o.kind}/${o.id}/x`] = it.x; u[`${o.kind}/${o.id}/y`] = it.y; } }
      update(ref(db, base), u).catch(denied);
    }, 80);
    const move = (ev) => {
      const p = toWorld(ev.clientX, ev.clientY);
      const dx = p.x - p0.x, dy = p.y - p0.y;
      if (!moved && Math.hypot(dx * view.z, dy * view.z) < 3) return;
      if (!moved) { moved = true; origins.forEach((o) => active.add(o.kind + '/' + o.id)); }
      for (const o of origins) { const it = S[o.kind][o.id]; if (it) { it.x = Math.round(o.ox + dx); it.y = Math.round(o.oy + dy); } }
      renderNotes(); renderFrames(); send();
    };
    const up = (ev) => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
      if (!moved) { if (onClick && ev.type === 'pointerup') onClick(ev); return; }
      setTimeout(() => { send(); setTimeout(() => { origins.forEach((o) => active.delete(o.kind + '/' + o.id)); renderNotes(); }, 150); }, 90);
    };
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  }
  function startResize(e, kind, id, minW, minH) {
    const p0 = toWorld(e.clientX, e.clientY); const it0 = S[kind][id]; const w0 = it0.w, h0 = it0.h;
    active.add(kind + '/' + id);
    const send = throttle(() => { const it = S[kind][id]; if (it) update(R(`${kind}/${id}`), { w: it.w, h: it.h }).catch(denied); }, 100);
    const move = (ev) => {
      const p = toWorld(ev.clientX, ev.clientY); const it = S[kind][id]; if (!it) return;
      it.w = Math.round(clamp(w0 + p.x - p0.x, minW, 4000)); it.h = Math.round(clamp(h0 + p.y - p0.y, minH, 4000));
      kind === 'notes' ? renderNotes() : renderFrames(); send();
    };
    const up = () => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
      setTimeout(() => { send(); setTimeout(() => active.delete(kind + '/' + id), 200); }, 110);
    };
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  }

  /* ---------- canvas: pan, zoom, pinch ---------- */
  const touches = new Map(); let pinch = null; let space = false;
  vp.addEventListener('pointerdown', (e) => {
    if (e.button === 2 && e.target.closest('.note.editing')) return; // keep the normal text menu while typing
    if (editing && !e.target.closest('.note.editing')) document.activeElement?.blur();
    if (e.pointerType === 'touch') touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.size === 2) {
      const [a, b] = [...touches.values()];
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), z: view.z };
      return;
    }
    const pan = handMode() || e.button === 1 || e.button === 2 || e.pointerType === 'touch';
    if (!pan && (e.button !== 0 || e.target.closest('.note, .fhead, .frame .resize'))) return;
    if (!pan) return startMarquee(e);
    e.preventDefault();
    const sx = e.clientX, sy = e.clientY, vx = view.x, vy = view.y;
    vp.classList.add('panning');
    const move = (ev) => {
      if (pinch) return;
      view.x = vx + ev.clientX - sx; view.y = vy + ev.clientY - sy; applyView();
    };
    const up = () => { vp.classList.remove('panning'); removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); };
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  });
  function startMarquee(e) {
    const base0 = e.shiftKey ? selIds() : [];
    if (!e.shiftKey) select(null);
    const box = $('#marquee'); const sx = e.clientX, sy = e.clientY; let shown = false;
    const move = (ev) => {
      const x1 = Math.min(sx, ev.clientX), y1 = Math.min(sy, ev.clientY), x2 = Math.max(sx, ev.clientX), y2 = Math.max(sy, ev.clientY);
      if (!shown && x2 - x1 + y2 - y1 < 4) return;
      shown = true; box.hidden = false;
      Object.assign(box.style, { left: x1 + 'px', top: y1 + 'px', width: x2 - x1 + 'px', height: y2 - y1 + 'px' });
      const a = toWorld(x1, y1), b = toWorld(x2, y2);
      const hit = Object.entries(S.notes).filter(([, n]) => n.x < b.x && n.x + n.w > a.x && n.y < b.y && n.y + n.h > a.y).map(([id]) => id);
      sel = { kind: 'notes', ids: new Set([...base0, ...hit]) };
      noteEls.forEach((el, k) => el.classList.toggle('sel', sel.ids.has(k)));
      frameEls.forEach((el) => el.classList.remove('sel'));
    };
    const up = () => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
      box.hidden = true;
      if (sel?.kind === 'notes' && !sel.ids.size) sel = null;
      refreshSel();
    };
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  }
  vp.addEventListener('pointermove', (e) => {
    if (touches.has(e.pointerId)) {
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && touches.size === 2) {
        const [a, b] = [...touches.values()];
        zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, pinch.z * Math.hypot(a.x - b.x, a.y - b.y) / pinch.d);
      }
    }
    if (e.pointerType !== 'touch') { const p = toWorld(e.clientX, e.clientY); lastPointer = p; sendCursor(p.x, p.y); }
  });
  const endTouch = (e) => { touches.delete(e.pointerId); if (touches.size < 2) pinch = null; };
  vp.addEventListener('pointerup', endTouch); vp.addEventListener('pointercancel', endTouch);
  vp.addEventListener('pointerleave', (e) => { if (e.pointerType !== 'touch') update(myPres, { x: null, y: null }).catch(() => {}); });
  vp.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) zoomAt(e.clientX, e.clientY, view.z * Math.exp(-e.deltaY * 0.01));
    else { view.x -= e.deltaX; view.y -= e.deltaY; applyView(); }
  }, { passive: false });
  vp.addEventListener('contextmenu', (e) => { if (!e.target.closest('.note.editing, [contenteditable=true]')) e.preventDefault(); });
  vp.addEventListener('dblclick', (e) => {
    if (handMode() || e.target.closest('.note, .fhead')) return;
    const p = toWorld(e.clientX, e.clientY); createNote(p.x, p.y);
  });
  addEventListener('resize', placeToolbar);

  function setTool(t) {
    tool = t;
    $('#toolPointer').classList.toggle('on', t === 'pointer'); $('#toolHand').classList.toggle('on', t === 'hand');
    vp.classList.toggle('hand', handMode());
  }
  $('#toolPointer').onclick = () => setTool('pointer');
  $('#toolHand').onclick = () => setTool('hand');
  addEventListener('keyup', (e) => { if (e.key === ' ' && spaceHeld) { spaceHeld = false; setTool(tool); } });
  addEventListener('blur', () => { if (spaceHeld) { spaceHeld = false; setTool(tool); } });
  addEventListener('keydown', (e) => {
    if (typing(e)) return;
    const mod = e.metaKey || e.ctrlKey;
    if (e.key === ' ') { e.preventDefault(); if (!spaceHeld) { spaceHeld = true; setTool(tool); } return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && sel) { e.preventDefault(); deleteSelected(); }
    else if (e.key === 'Escape') { select(null); $('#menu').hidden = true; }
    else if (mod && (e.key === 'a' || e.key === 'A')) { e.preventDefault(); selectNotes(Object.keys(S.notes)); }
    else if (mod && (e.key === 'd' || e.key === 'D')) { e.preventDefault(); duplicateSelected(); }
    else if (mod) return;
    else if (e.key === 'v' || e.key === 'V') setTool('pointer');
    else if (e.key === 'h' || e.key === 'H') setTool('hand');
    else if (e.key === 'n' || e.key === 'N') { e.preventDefault(); const c = viewCenter(); createNote(c.x + (Math.random() - 0.5) * 60, c.y + (Math.random() - 0.5) * 60); }
    else if (e.key === 'Enter' && single() && canEdit('notes', single())) { e.preventDefault(); startEdit(single()); }
    else if (e.key === '+' || e.key === '=') zoomCenter(1.25);
    else if (e.key === '-') zoomCenter(0.8);
  });

  /* ---------- toolbar buttons ---------- */
  $('#addNote').onclick = () => { const c = viewCenter(); createNote(c.x + (Math.random() - 0.5) * 80, c.y + (Math.random() - 0.5) * 80); };
  $('#addFrame').onclick = () => { const c = viewCenter(); const id = addFrame(c.x - 300, c.y - 200, 600, 420, 'New section'); select('frames', id); };
  $('#share').onclick = () => copy(location.origin + location.pathname + '#b=' + B, 'Board link copied. Anyone with it can join and edit.');

  /* ---------- menu ---------- */
  $('#menuBtn').onclick = (e) => { e.stopPropagation(); const m = $('#menu'); if (!m.hidden) { m.hidden = true; return; } buildMenu(); };
  addEventListener('pointerdown', (e) => { if (!e.target.closest('#menu, #menuBtn')) $('#menu').hidden = true; });
  function item(label, hint, fn) { const b = h('button'); b.append(h('span', '', label)); if (hint) b.append(h('small', '', hint)); b.onclick = () => { $('#menu').hidden = true; fn(); }; return b; }
  function buildMenu() {
    const m = $('#menu'); m.textContent = '';
    if (!readOnly()) m.append(h('h4', '', 'Add'), item('Section columns', 'Ideas · Questions · Next steps', addTemplate), h('hr'));
    m.append(h('h4', '', 'Export'), item('Download image', 'PNG', exportPNG), item('Download spreadsheet', 'CSV', exportCSV));
    m.append(h('hr'), h('h4', '', 'You'), item('Change your name', me.name, rename));
    if (isAdmin) {
      const M = S.meta;
      m.append(h('hr'), h('h4', '', 'Facilitator'));
      m.append(item(M.locked ? 'Unlock board' : 'Lock board', M.locked ? 'participants can edit again' : 'participants can only view', () => update(R('meta'), { locked: !M.locked }).catch(denied)));
      m.append(item(M.timerEnd && M.timerEnd > now() ? 'Stop timer' : 'Start timer', '', async () => {
        if (M.timerEnd && M.timerEnd > now()) return update(R('meta'), { timerEnd: null }).catch(denied);
        const v = await ask('Timer length in minutes', '5', 'number');
        const min = parseFloat(v); if (!(min > 0)) return;
        update(R('meta'), { timerEnd: now() + Math.round(min * 60000) }).catch(denied);
      }));
      m.append(item(M.votingOff ? 'Open voting' : 'Close voting', '', () => update(R('meta'), { votingOff: !M.votingOff }).catch(denied)));
      m.append(item('Votes per person', M.voteLimit > 0 ? String(M.voteLimit) : 'unlimited', async () => {
        const v = await ask('Votes per person (0 = unlimited)', String(M.voteLimit || 0), 'number');
        if (v == null) return; const n = clamp(parseInt(v, 10) || 0, 0, 99);
        update(R('meta'), { voteLimit: n }).catch(denied);
      }));
      m.append(item('Clear all votes', '', () => remove(R('votes')).catch(denied)));
      if (LS.get('ob:gemini')) m.append(item('Remove AI key', 'from this browser', () => { LS.set('ob:gemini', ''); toast('AI key removed from this browser'); }));
      m.append(item('Copy facilitator link', 'keep this private', () => copy(location.origin + location.pathname + '#b=' + B + '&k=' + LS.get('ob:key:' + B), 'Facilitator link copied. Only share it with co-facilitators.')));
    }
    const r = $('#menuBtn').getBoundingClientRect();
    m.hidden = false;
    m.style.top = (r.bottom + 8) + 'px';
    m.style.left = clamp(r.right - m.offsetWidth, 8, innerWidth - m.offsetWidth - 8) + 'px';
  }
  function addTemplate() {
    if (readOnly()) return;
    const c = viewCenter(); const w = 420, hh = 560, gap = 40;
    const x0 = c.x - (w * 3 + gap * 2) / 2;
    [['Ideas', 'sand'], ['Questions', 'sky'], ['Next steps', 'mint']].forEach(([t, col], i) => addFrame(x0 + i * (w + gap), c.y - hh / 2, w, hh, t, col));
  }

  /* ---------- export ---------- */
  function sectionOf(n) {
    const cx = n.x + n.w / 2, cy = n.y + n.h / 2;
    const f = Object.values(S.frames).find((f) => cx > f.x && cx < f.x + f.w && cy > f.y && cy < f.y + f.h);
    return f ? f.title : '';
  }
  const fileName = (ext) => (S.meta.title || 'board').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() + '.' + ext;
  function download(blob, name) { const a = h('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }
  function exportCSV() {
    const esc = (v) => '"' + String(v ?? '').replace(/"/g, '""') + '"';
    const rows = [['Section', 'Note', 'Votes', 'Author', 'Color']];
    Object.entries(S.notes)
      .map(([id, n]) => [sectionOf(n), n.text, votesOf(id), n.author, n.color])
      .sort((a, b) => a[0].localeCompare(b[0]) || b[2] - a[2])
      .forEach((r) => rows.push(r));
    download(new Blob(['﻿' + rows.map((r) => r.map(esc).join(',')).join('\r\n')], { type: 'text/csv' }), fileName('csv'));
  }
  function wrap(ctx, text, maxW) {
    const out = [];
    for (const para of String(text || '').split('\n')) {
      let line = '';
      for (const word of para.split(/\s+/)) {
        const test = line ? line + ' ' + word : word;
        if (ctx.measureText(test).width > maxW && line) { out.push(line); line = word; } else line = test;
      }
      out.push(line);
    }
    return out;
  }
  function exportPNG() {
    const b = bounds(); if (!b) return toast('The board is empty');
    const pad = 60, sc = 2;
    const W = b.x2 - b.x1 + pad * 2, H = b.y2 - b.y1 + pad * 2;
    const k = Math.min(sc, 12000 / Math.max(W, H));
    const cv = h('canvas'); cv.width = W * k; cv.height = H * k;
    const ctx = cv.getContext('2d'); ctx.scale(k, k); ctx.translate(pad - b.x1, pad - b.y1);
    ctx.fillStyle = '#f6f3ec'; ctx.fillRect(b.x1 - pad, b.y1 - pad, W, H);
    const font = getComputedStyle(document.body).fontFamily;
    for (const f of Object.values(S.frames)) {
      ctx.fillStyle = FRAME_COLORS[f.color] || FRAME_COLORS.sand;
      ctx.beginPath(); ctx.roundRect(f.x, f.y, f.w, f.h, 14); ctx.fill();
      ctx.fillStyle = '#1d1b16'; ctx.font = `600 16px ${font}`; ctx.fillText(f.title || '', f.x + 8, f.y - 12);
    }
    for (const [id, n] of Object.entries(S.notes).sort((a, b) => (a[1].z || 0) - (b[1].z || 0))) {
      ctx.save(); ctx.shadowColor = 'rgba(60,40,0,.18)'; ctx.shadowBlur = 10; ctx.shadowOffsetY = 3;
      ctx.fillStyle = NOTE_COLORS[n.color] || NOTE_COLORS.yellow; ctx.fillRect(n.x, n.y, n.w, n.h); ctx.restore();
      const fs = fontFor(n.text, n.w, n.h); ctx.fillStyle = '#1d1b16'; ctx.font = `${fs}px ${font}`;
      const lines = wrap(ctx, n.text, n.w - 28); const lh = fs * 1.3; const maxLines = Math.floor((n.h - 50) / lh);
      lines.slice(0, maxLines).forEach((l, i) => ctx.fillText(l, n.x + 14, n.y + 14 + fs + i * lh));
      ctx.fillStyle = 'rgba(0,0,0,.45)'; ctx.font = `11px ${font}`; ctx.fillText(n.author || '', n.x + 14, n.y + n.h - 14);
      const v = votesOf(id);
      if (v) { ctx.fillStyle = '#1d1b16'; ctx.beginPath(); ctx.roundRect(n.x + n.w - 44, n.y + n.h - 30, 34, 20, 10); ctx.fill(); ctx.fillStyle = '#fff'; ctx.font = `bold 12px ${font}`; ctx.fillText('● ' + v, n.x + n.w - 38, n.y + n.h - 16); }
    }
    cv.toBlob((bl) => download(bl, fileName('png')), 'image/png');
  }

  /* ---------- AI clustering (facilitator only, Gemini) ---------- */
  const GEMINI_MODELS = ['gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-3.6-flash', 'gemini-3.1-flash-lite', 'gemini-2.5-flash'];
  const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/models/';
  const CL = { ids: [], result: null, busy: false, skipped: [] };
  const cl$ = (s) => $('#cluster ' + s);

  function guessQuestion(ids) {
    // the title of the section that holds most of the selected notes
    const count = new Map();
    for (const id of ids) {
      const n = S.notes[id]; const cx = n.x + n.w / 2, cy = n.y + n.h / 2;
      const hits = Object.entries(S.frames).filter(([, f]) => cx > f.x && cx < f.x + f.w && cy > f.y && cy < f.y + f.h);
      hits.sort((a, b) => a[1].w * a[1].h - b[1].w * b[1].h); // innermost first
      for (const [fid] of hits.slice(-1)) count.set(fid, (count.get(fid) || 0) + 1); // outermost = the question area
    }
    let best = null, n = 0;
    for (const [fid, c] of count) if (c > n) { best = fid; n = c; }
    return best && n >= ids.length / 2 ? (S.frames[best].title || '') : '';
  }
  function openCluster() {
    if (!isAdmin) return;
    const ids = selIds().filter((i) => (S.notes[i].text || '').trim());
    if (ids.length < 3) return toast('Select at least 3 notes with text to cluster');
    CL.ids = ids; CL.result = null; CL.skipped = [];
    cl$('#clQ').value = guessQuestion(ids);
    $('#cluster').hidden = false;
    clusterView(LS.get('ob:gemini') ? 'setup' : 'key');
  }
  function closeCluster() { $('#cluster').hidden = true; CL.busy = false; }
  function syncMode() {
    const m = cl$('#clMode').value;
    cl$('.cl-custom').hidden = m !== 'custom';
    cl$('.cl-nwrap').hidden = m === 'duplicates';
  }
  cl$('#clMode').onchange = syncMode;
  function clusterView(v, msg = '') {
    ['key', 'setup', 'busy', 'result'].forEach((k) => { cl$('.cv-' + k).hidden = k !== v; });
    cl$('.cl-err').textContent = msg;
    cl$('.cl-count').textContent = CL.ids.length;
    if (v === 'key') { cl$('#clKey').value = ''; setTimeout(() => cl$('#clKey').focus()); }
    if (v === 'setup') syncMode();
    if (v === 'result') renderClusterResult();
  }
  async function askGemini(prompt) {
    const key = LS.get('ob:gemini');
    const saved = LS.get('ob:geminiModel');
    const order = saved ? [saved, ...GEMINI_MODELS.filter((m) => m !== saved)] : GEMINI_MODELS;
    let lastErr = '';
    for (const model of order) {
      let res;
      try {
        res = await fetch(GEMINI_URL + model + ':generateContent', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
          body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { temperature: 0.2 } }),
        });
      } catch (e) { throw new Error('Could not reach Gemini. Check your internet connection.'); }
      let body = null; try { body = await res.json(); } catch {}
      if (res.ok) {
        const text = (body?.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
        if (!text) { lastErr = 'Gemini returned an empty answer.'; continue; }
        LS.set('ob:geminiModel', model);
        return text;
      }
      const msg = body?.error?.message || res.statusText;
      if (res.status === 400 && /api key|API_KEY/i.test(msg)) { const e = new Error('Gemini did not accept this API key.'); e.badKey = true; throw e; }
      if (res.status === 403 && /api key|leaked|PERMISSION/i.test(msg)) { const e = new Error('Gemini refused this key: ' + msg); e.badKey = true; throw e; }
      lastErr = msg; // model not found / not in free tier / rate limited: try the next model
    }
    throw new Error('Gemini could not run the clustering. ' + (/quota|RESOURCE_EXHAUSTED|rate/i.test(lastErr) ? 'The free limit is used up for now; try again in a minute.' : lastErr));
  }
  function buildPrompt() {
    const mode = cl$('#clMode').value;
    const k = cl$('#clN').value;
    const question = cl$('#clQ').value.trim().slice(0, 300);
    const custom = cl$('#clCustom').value.trim().slice(0, 500);
    const list = CL.ids.map((id, i) => `n${i + 1}: ${S.notes[id].text.trim().replace(/\s+/g, ' ').slice(0, 400)}`).join('\n');
    const L = ['You are helping a workshop facilitator organize sticky notes from a brainstorm.'];
    if (question) {
      L.push(`Every note was written in response to this question or topic: "${question}".`,
        'All notes answer it, so never group them by that fact and never name a cluster after the question itself (for example "Definitions" or "Answers").',
        'If a note only restates the question or is a heading, put its id in "skip" instead of a cluster.');
    }
    if (mode === 'duplicates') {
      L.push('Task: find notes that say practically the same thing (duplicates or near-duplicates, even if worded differently or in different languages).',
        'Each group of duplicates becomes one cluster, named after the shared idea.',
        'Put all notes that have no duplicate together in one cluster whose name means "Unique ideas" in the language of the notes.');
    } else {
      L.push('Task: group the notes by the distinct ideas or themes inside them, based on meaning, not on shared words.',
        k === 'auto' ? 'Choose the number of clusters that best separates the ideas, between 2 and 8.' : `Make exactly ${k} clusters.`,
        'Rules:',
        '- Avoid generic names that would fit almost every note (such as "Definitions", "Ideas", "Tools", "General").',
        '- Prefer names that capture the idea itself (for example "Technology as an opportunity" rather than "Technology").',
        '- Avoid one very large cluster: if more than about 40% of the notes land in one cluster, split it by the different ideas inside it, unless they truly say the same thing.',
        '- A note that contradicts the others or reflects a misconception belongs in its own cluster named for what it says, not in "Other".',
        '- Use a cluster named "Other" only for notes that fit nowhere.');
    }
    if (mode === 'custom' && custom) L.push(`The facilitator's instruction for how to group, which takes priority over the rules above: ${custom}`);
    L.push('Write cluster names (1 to 5 words) and summaries in the same language as most of the notes.',
      'For each cluster, add a one-sentence summary of what unites its notes.',
      'Every note id appears exactly once, either in one cluster or in "skip".',
      'Answer with JSON only, no other text, in this exact shape:',
      '{"clusters":[{"name":"Cluster name","summary":"One sentence.","notes":["n1","n4"]}],"skip":[]}',
      '', 'Notes:', list);
    return L.join('\n');
  }
  async function runCluster() {
    if (CL.busy) return;
    if (cl$('#clMode').value === 'custom' && !cl$('#clCustom').value.trim()) { cl$('.cl-err').textContent = 'Write how you want the notes grouped, or choose another option.'; return; }
    CL.busy = true; clusterView('busy');
    try {
      const raw = await askGemini(buildPrompt());
      if (!CL.busy) return;
      CL.result = parseClusters(raw);
      CL.busy = false; clusterView('result');
    } catch (e) {
      CL.busy = false;
      if (e.badKey) { LS.set('ob:gemini', ''); clusterView('key', e.message + ' Paste a valid key.'); }
      else clusterView('setup', e.message);
    }
  }
  function parseClusters(raw) {
    const m = raw.match(/\{[\s\S]*\}/);
    let data; try { data = JSON.parse(m ? m[0] : raw); } catch { throw new Error('Gemini answered in an unexpected format. Please try again.'); }
    const byKey = new Map(CL.ids.map((id, i) => ['n' + (i + 1), id]));
    const used = new Set(); const out = [];
    CL.skipped = [];
    for (const k of data.skip || []) { const id = byKey.get(String(k).trim()); if (id && !used.has(id)) { used.add(id); CL.skipped.push(id); } }
    for (const c of data.clusters || []) {
      const notes = [];
      for (const k of c.notes || []) { const id = byKey.get(String(k).trim()); if (id && !used.has(id)) { used.add(id); notes.push(id); } }
      if (notes.length) out.push({ name: String(c.name || 'Cluster').trim().slice(0, 60) || 'Cluster', summary: String(c.summary || '').trim().slice(0, 240), notes });
    }
    const missing = CL.ids.filter((id) => !used.has(id));
    if (missing.length) {
      const other = out.find((c) => /^(other|otros?|andere|sonstiges)$/i.test(c.name));
      other ? other.notes.push(...missing) : out.push({ name: 'Other', summary: '', notes: missing });
    }
    if (!out.length) throw new Error('Gemini returned no clusters. Please try again.');
    return out;
  }
  function renderClusterResult() {
    const box = cl$('.cl-list'); box.textContent = '';
    CL.result.forEach((c, i) => {
      const row = h('div', 'cl-row');
      const name = h('input', 'field cl-name'); name.value = c.name; name.maxLength = 60;
      name.oninput = () => { CL.result[i].name = name.value; };
      const head = h('div', 'cl-head'); head.append(name, h('span', 'chip', c.notes.length + (c.notes.length === 1 ? ' note' : ' notes')));
      row.append(head);
      if (c.summary) row.append(h('div', 'cl-sum', c.summary));
      row.append(h('div', 'cl-prev', c.notes.slice(0, 3).map((id) => '“' + (S.notes[id]?.text || '').trim().slice(0, 50) + '”').join('  ·  ') + (c.notes.length > 3 ? '  …' : '')));
      box.append(row);
    });
    const sk = cl$('.cl-skipped');
    sk.hidden = !CL.skipped.length;
    sk.textContent = CL.skipped.length ? `Left in place (restates the question): ${CL.skipped.map((id) => '“' + (S.notes[id]?.text || '').trim().slice(0, 40) + '”').join(', ')}` : '';
  }
  function applyClusters() {
    const clusters = CL.result.map((c) => ({ ...c, notes: c.notes.filter((id) => S.notes[id]) })).filter((c) => c.notes.length);
    if (!clusters.length) return closeCluster();
    const all = clusters.flatMap((c) => c.notes);
    const x0 = Math.min(...all.map((i) => S.notes[i].x)), y0 = Math.min(...all.map((i) => S.notes[i].y));
    const cell = clamp(Math.max(...all.map((i) => Math.max(S.notes[i].w, S.notes[i].h))) + 20, 140, 440);
    const pad = 30, gap = 60, perRow = 4;
    const before = {}; all.forEach((i) => { before[i] = { x: S.notes[i].x, y: S.notes[i].y }; });
    const u = {}; const frameIds = [];
    let fx = x0, fy = y0 + 40, rowH = 0;
    clusters.forEach((c, ci) => {
      if (ci && ci % perRow === 0) { fx = x0; fy += rowH + gap + 40; rowH = 0; }
      const cols = Math.min(4, Math.ceil(Math.sqrt(c.notes.length))), rows = Math.ceil(c.notes.length / cols);
      const fw = pad * 2 + cols * cell - 20, fh = pad * 2 + rows * cell - 20;
      const fid = push(R('frames')).key; frameIds.push(fid);
      const f = { x: Math.round(fx), y: Math.round(fy), w: fw, h: fh, title: (c.name || 'Cluster').trim().slice(0, 80) || 'Cluster', color: Object.keys(FRAME_COLORS)[ci % 4] };
      S.frames[fid] = f; u[`frames/${fid}`] = f;
      c.notes.forEach((id, k) => {
        const n = S.notes[id];
        n.x = Math.round(fx + pad + (k % cols) * cell); n.y = Math.round(fy + pad + Math.floor(k / cols) * cell);
        u[`notes/${id}/x`] = n.x; u[`notes/${id}/y`] = n.y;
      });
      fx += fw + gap; rowH = Math.max(rowH, fh);
    });
    update(ref(db, base), u).catch(denied);
    closeCluster(); select(null); renderFrames(); renderNotes();
    toast(`Grouped ${all.length} notes into ${clusters.length} clusters`, 'Undo', () => {
      const back = {};
      for (const [id, p] of Object.entries(before)) if (S.notes[id]) { Object.assign(S.notes[id], p); back[`notes/${id}/x`] = p.x; back[`notes/${id}/y`] = p.y; }
      for (const fid of frameIds) { delete S.frames[fid]; back[`frames/${fid}`] = null; }
      update(ref(db, base), back).catch(denied); renderFrames(); renderNotes();
    }, 20000);
  }
  cl$('.cl-close').onclick = closeCluster;
  cl$('#clCancel').onclick = closeCluster;
  cl$('#clRun').onclick = runCluster;
  cl$('#clRerun').onclick = () => clusterView('setup');
  cl$('#clApply').onclick = applyClusters;
  cl$('#clStop').onclick = () => { CL.busy = false; clusterView('setup'); };
  cl$('#clKeyForm').onsubmit = (e) => {
    e.preventDefault();
    const v = cl$('#clKey').value.trim();
    if (v.length < 20) { cl$('.cl-err').textContent = 'That doesn’t look like a Gemini API key.'; return; }
    LS.set('ob:gemini', v); clusterView('setup');
  };
  cl$('#clForget').onclick = () => { LS.set('ob:gemini', ''); clusterView('key'); };
  $('#cluster').addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') closeCluster(); });
  $('#cluster').addEventListener('paste', (e) => e.stopPropagation());
  $('#cluster').addEventListener('copy', (e) => e.stopPropagation());

  applyView(); renderChrome(); renderPresence();
  window.__board = { S, fit, createNote, addTemplate, select }; // handy for debugging
}
