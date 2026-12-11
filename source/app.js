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
const SHAPE_COLORS = { white: '#FFFFFF', ...NOTE_COLORS, gray: '#E4E1DA', none: 'transparent' };
const SHAPE_TYPES = { rect: 'Rectangle', round: 'Rounded rectangle', ellipse: 'Circle / ellipse', diamond: 'Diamond', triangle: 'Triangle' };
const LINE_COLORS = { ink: '#1d1b16', gray: '#8f8a7e', red: '#E5484D', blue: '#0B84E3', green: '#2F9E64', orange: '#E2690C' };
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

/* ================= rich text: **bold** stored inside plain text ================= */
const escHtml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// "a **b** c" -> [{t:'a ', b:false}, {t:'b', b:true}, {t:' c', b:false}]
function mdRuns(md) {
  const out = []; const re = /\*\*([\s\S]+?)\*\*/g; let last = 0, m;
  md = md || '';
  while ((m = re.exec(md))) {
    if (m.index > last) out.push({ t: md.slice(last, m.index), b: false });
    out.push({ t: m[1], b: true }); last = re.lastIndex;
  }
  if (last < md.length) out.push({ t: md.slice(last), b: false });
  return out;
}
const plainText = (md) => mdRuns(md).map((r) => r.t).join('');
const mdToHtml = (md) => mdRuns(md).map((r) => (r.b ? '<b>' + escHtml(r.t) + '</b>' : escHtml(r.t))).join('');
// read a contenteditable element back into "**bold**" text
function domToMd(root) {
  const runs = [];
  const add = (t, b) => { if (t) runs.push({ t, b }); };
  const isBlock = (n) => n.nodeType === 1 && /^(DIV|P|LI)$/.test(n.nodeName);
  const isBold = (n) => n.nodeType === 1 && (/^(B|STRONG)$/.test(n.nodeName) || /^(bold|[6-9]00)$/.test(n.style?.fontWeight || ''));
  const notBold = (n) => n.nodeType === 1 && /^(normal|[1-5]00)$/.test(n.style?.fontWeight || '');
  const walk = (n, bold) => {
    for (const c of n.childNodes) {
      if (c.nodeType === 3) add(c.data, bold);
      else if (c.nodeName === 'BR') { if (!(c === n.lastChild && isBlock(n) && n.childNodes.length > 1)) add('\n', false); }
      else if (c.nodeType === 1) {
        if (isBlock(c) && runs.length && !runs[runs.length - 1].t.endsWith('\n')) add('\n', false);
        walk(c, notBold(c) ? false : bold || isBold(c));
      }
    }
  };
  walk(root, false);
  let md = '';
  const merged = [];
  for (const r of runs) { const p = merged[merged.length - 1]; if (p && p.b === r.b) p.t += r.t; else merged.push({ ...r }); }
  for (const r of merged) {
    if (!r.b || !r.t.trim()) { md += r.t; continue; }
    // keep spaces and line breaks outside the markers
    const lead = r.t.match(/^\s*/)[0], trail = r.t.match(/\s*$/)[0];
    md += lead + r.t.trim().split('\n').map((line) => (line.trim() ? '**' + line + '**' : line)).join('\n') + trail;
  }
  return md.replace(/\n$/, '');
}
// word-wrap runs for canvas export: returns lines of [{t, b}]
function wrapRuns(ctx, md, maxW, fontFor2) {
  const lines = [];
  for (const para of (md || '').split('\n')) {
    const words = [];
    for (const r of mdRuns(para)) for (const w of r.t.split(/(\s+)/)) if (w) words.push({ t: w, b: r.b });
    let line = [], width = 0;
    for (const w of words) {
      ctx.font = fontFor2(w.b); const ww = ctx.measureText(w.t).width;
      if (width + ww > maxW && line.length && w.t.trim()) { lines.push(line); line = []; width = 0; if (!w.t.trim()) continue; }
      line.push(w); width += ww;
    }
    lines.push(line);
  }
  return lines;
}
function drawRuns(ctx, line, x, y, fontFor2, align) {
  let w = 0; for (const r of line) { ctx.font = fontFor2(r.b); w += ctx.measureText(r.t).width; }
  let cx = align === 'center' ? x - w / 2 : x;
  ctx.textAlign = 'start';
  for (const r of line) { ctx.font = fontFor2(r.b); ctx.fillText(r.t, cx, y); cx += ctx.measureText(r.t).width; }
}

/* ================= board ================= */
function openBoard(B, initialMeta, myName, isAdmin) {
  screen('board');
  remember(B, initialMeta.title);
  const base = `boards/${B}`;
  const R = (p) => ref(db, `${base}/${p}`);
  const S = { meta: initialMeta, notes: {}, frames: {}, shapes: {}, lines: {}, images: {}, votes: {}, presence: {} };
  const me = { name: myName, color: colorFor(uid) };
  let view = { x: 0, y: 0, z: 1 };
  try { const v = JSON.parse(LS.get('ob:view:' + B)); if (v && isFinite(v.z)) view = v; } catch {}
  let defaultColor = LS.get('ob:color') || 'yellow';
  let shapeType = LS.get('ob:shape') || 'rect';
  let tool = 'pointer', spaceHeld = false;
  const handMode = () => tool === 'hand' || spaceHeld;
  const drawTool = () => !spaceHeld && (tool === 'shape' || tool === 'line');

  /* ---------- keys & selection model ---------- */
  const K = (k, id) => k + '/' + id;
  const splitK = (key) => { const i = key.indexOf('/'); return [key.slice(0, i), key.slice(i + 1)]; };
  const obj = (k, id) => S[k] && S[k][id];
  let sel = new Set(); // keys "kind/id"
  const selKeys = () => [...sel].filter((key) => obj(...splitK(key)));
  const isSel = (k, id) => sel.has(K(k, id));
  const selIds = () => selKeys().filter((key) => key.startsWith('notes/')).map((key) => splitK(key)[1]);
  const singleKey = () => { const ks = selKeys(); return ks.length === 1 ? ks[0] : null; };
  const GK = ['notes', 'shapes', 'lines', 'images']; // kinds that can be grouped
  const groupOf = (key) => { const [k, id] = splitK(key); return GK.includes(k) ? obj(k, id)?.group || null : null; };
  function groupMembers(g) { const out = []; for (const k of GK) for (const [id, o] of Object.entries(S[k])) if (o.group === g) out.push(K(k, id)); return out; }
  function expandGroups(keys) { const set = new Set(keys); for (const key of keys) { const g = groupOf(key); if (g) groupMembers(g).forEach((m) => set.add(m)); } return [...set]; }
  let lastPointer = null; // world coords of the mouse, for paste
  let editing = null; // key of the note/shape whose text is being edited
  const active = new Set(); // keys being dragged locally
  let firstNotes = true;

  const vp = $('#viewport'), world = $('#world');
  const readOnly = () => !!S.meta.locked && !isAdmin;
  const isLocked = (k, id) => !!obj(k, id)?.locked;
  const owns = (k, id) => k === 'frames' || isAdmin || obj(k, id)?.authorUid === uid;
  const canMove = (k, id) => !readOnly() && !!obj(k, id) && !isLocked(k, id);
  const canEdit = (k, id) => canMove(k, id) && owns(k, id);
  const whyNot = (k, id) => toast(isLocked(k, id) ? 'This element is locked by the facilitator' : 'Only the author (or the facilitator) can change this');
  const notYours = () => toast('Only the author (or the facilitator) can change this');

  /* ---------- undo / redo ---------- */
  const clone = (v) => (v === undefined || v === null ? null : JSON.parse(JSON.stringify(v)));
  const hist = { undo: [], redo: [] };
  function getPath(p) { let o = S; for (const k of p.split('/')) { if (o == null || typeof o !== 'object') return null; o = o[k]; } return clone(o); }
  function setLocal(p, v) {
    const ks = p.split('/'); let o = S;
    for (const k of ks.slice(0, -1)) { if (o[k] == null || typeof o[k] !== 'object') o[k] = {}; o = o[k]; }
    const last = ks[ks.length - 1];
    if (v === null || v === undefined) delete o[last]; else o[last] = clone(v);
  }
  function write(patch) {
    if (!Object.keys(patch).length) return Promise.resolve();
    for (const [p, v] of Object.entries(patch)) setLocal(p, v);
    renderAll();
    return update(ref(db, base), patch).catch(denied);
  }
  function remember1(undoPatch, redoPatch) {
    hist.undo.push({ undo: undoPatch, redo: redoPatch });
    if (hist.undo.length > 50) hist.undo.shift();
    hist.redo = [];
  }
  function commit(patch, undoPatch) {
    const inv = undoPatch || Object.fromEntries(Object.keys(patch).map((p) => [p, getPath(p)]));
    remember1(inv, patch);
    return write(patch);
  }
  function undo() {
    const e = hist.undo.pop(); if (!e) return toast('Nothing to undo');
    hist.redo.push(e); clearGone(); write(e.undo);
  }
  function redo() {
    const e = hist.redo.pop(); if (!e) return toast('Nothing to redo');
    hist.undo.push(e); write(e.redo);
  }
  function clearGone() { setTimeout(() => { for (const key of [...sel]) if (!obj(...splitK(key))) sel.delete(key); refreshSel(); }); }

  /* ---------- subscriptions ---------- */
  onValue(R('meta'), (s) => { if (s.val()) { S.meta = s.val(); remember(B, S.meta.title); renderChrome(); renderAll(); } });
  onValue(R('notes'), (s) => {
    mergeRemote('notes', s.val() || {}); renderAll();
    if (firstNotes) { firstNotes = false; if (!LS.get('ob:view:' + B)) fit(); }
  });
  onValue(R('frames'), (s) => { mergeRemote('frames', s.val() || {}); renderAll(); });
  onValue(R('shapes'), (s) => { mergeRemote('shapes', s.val() || {}); renderAll(); });
  onValue(R('images'), (s) => { mergeRemote('images', s.val() || {}); renderAll(); });
  onValue(R('lines'), (s) => { mergeRemote('lines', s.val() || {}); renderAll(); });
  onValue(R('votes'), (s) => { S.votes = s.val() || {}; renderAll(); renderChrome(); });
  onValue(R('presence'), (s) => { S.presence = s.val() || {}; renderPresence(); });

  const GEOM = ['x', 'y', 'w', 'h', 'x1', 'y1', 'x2', 'y2'];
  function mergeRemote(kind, data) {
    const cur = S[kind];
    for (const id of Object.keys(data)) {
      const key = K(kind, id);
      if (active.has(key) && cur[id]) { // keep my live geometry, take everything else
        const keep = {}; for (const g of GEOM) if (g in cur[id]) keep[g] = cur[id][g];
        cur[id] = { ...data[id], ...keep };
      } else cur[id] = data[id];
      if (editing === key) { const tx = elOf(kind, id)?.querySelector('.ntext'); if (tx) cur[id].text = domToMd(tx); }
    }
    for (const id of Object.keys(cur)) if (!(id in data) && !active.has(K(kind, id))) delete cur[id];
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
    renderLines(); placeToolbar(); saveView();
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
    const items = [...Object.values(S.notes), ...Object.values(S.shapes), ...Object.values(S.images), ...Object.values(S.frames).map((f) => ({ ...f, y: f.y - 40, h: f.h + 40 })),
      ...Object.keys(S.lines).map((id) => { const [a, b] = endPoints(S.lines[id]); return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) }; })];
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

  /* ---------- rendering ---------- */
  const els = { notes: new Map(), shapes: new Map(), images: new Map(), frames: new Map() };
  const elOf = (k, id) => els[k]?.get(id);
  const fontFor = (t, w, hh) => { const area = (w * hh) / 40000; const n = plainText(t).length / area; return n < 30 ? 20 : n < 70 ? 17 : n < 140 ? 15 : n < 260 ? 13 : 11; };
  const votesOf = (id) => Object.keys(S.votes[id] || {}).length;
  const myVotes = () => Object.values(S.votes).filter((v) => v && v[uid]).length;
  const zIndexOf = (o) => String(Math.floor((o.z || 0) / 1000) % 2000000000);

  function renderAll() { renderFrames(); renderNotes(); renderShapes(); renderImages(); renderLines(); renderGroupBoxes(); placeToolbar(); }

  // shared pointer handling for notes and shapes
  // click/drag on an element, aware of groups: 1st click selects the whole group, a click on a selected group picks one item
  function pointerOnItem(e, k, id, onSingleClick) {
    const key = K(k, id); const g = groupOf(key);
    if (e.shiftKey) { toggleInSelection(key); return; }
    const members = g ? groupMembers(g) : null;
    const groupWasSel = !!members && members.every((m) => sel.has(m));
    const wasOnly = singleKey() === key;
    if (members && !groupWasSel) selectKeys(members);
    else if (!sel.has(key)) select(k, id);
    if (readOnly()) return;
    const keys = selKeys().filter((kk) => canMove(...splitK(kk)));
    if (!keys.length) return;
    const u = {}; let z = now();
    for (const kk of keys) { const [k2, i2] = splitK(kk); if (GK.includes(k2)) { S[k2][i2].z = z++; u[`${kk}/z`] = S[k2][i2].z; } }
    update(ref(db, base), u).catch(() => {});
    startDrag(e, keys, (ev) => {
      if (members && !groupWasSel) return; // first click: keep the whole group selected
      if (keys.length > 1) { select(k, id); return; }
      if (wasOnly && onSingleClick) onSingleClick(ev);
    });
  }
  function itemPointerDown(e, k, id) {
    if (e.button !== 0 || editing === K(k, id) || handMode() || drawTool()) return;
    e.stopPropagation();
    pointerOnItem(e, k, id, (ev) => { if (canEdit(k, id) && !ev.target.closest('.vote, .resize')) startEdit(k, id, { x: ev.clientX, y: ev.clientY }); });
  }
  function itemDblClick(e, k, id) {
    if (k === 'images') { e.stopPropagation(); return; }
    e.stopPropagation(); if (readOnly() || handMode() || drawTool() || e.target.closest('.vote, .resize')) return;
    if (!canEdit(k, id)) return whyNot(k, id);
    if (editing !== K(k, id)) startEdit(k, id, { x: e.clientX, y: e.clientY });
    selectWordAt(e.clientX, e.clientY);
  }
  function wireText(tx, k, id) {
    tx.addEventListener('input', () => saveText(k, id));
    tx.addEventListener('paste', (e) => { e.preventDefault(); e.stopPropagation(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain')); });
    tx.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) { e.preventDefault(); tx.blur(); }
      else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') { e.preventDefault(); toggleBold(); }
      e.stopPropagation();
    });
    tx.addEventListener('blur', () => endEdit(k, id));
  }
  function resizeHandle(el, k, id, minW, minH) {
    const rs = h('div', 'resize');
    rs.addEventListener('pointerdown', (e) => { if (handMode() || drawTool() || e.button !== 0 || !canEdit(k, id)) return; e.stopPropagation(); select(k, id); startResize(e, k, id, minW, minH); });
    el.append(rs);
  }
  const lockIcon = () => h('div', 'lockicon', '🔒');

  /* notes */
  function noteEl(id) {
    let el = els.notes.get(id);
    if (el) return el;
    el = h('div', 'note'); el.dataset.id = id;
    const tx = h('div', 'ntext'); tx.dataset.ph = 'Type an idea…';
    const foot = h('div', 'nfoot'); const au = h('span', 'author'); const vb = h('button', 'vote'); vb.title = 'Vote';
    vb.append(h('span')); foot.append(au, vb);
    el.append(tx, foot, lockIcon());
    resizeHandle(el, 'notes', id, 120, 100);
    vb.addEventListener('pointerdown', (e) => { if (!handMode() && !drawTool()) e.stopPropagation(); });
    vb.addEventListener('click', (e) => { e.stopPropagation(); if (!handMode() && !drawTool()) toggleVote(id); });
    el.addEventListener('pointerdown', (e) => itemPointerDown(e, 'notes', id));
    el.addEventListener('dblclick', (e) => itemDblClick(e, 'notes', id));
    wireText(tx, 'notes', id);
    $('#notes').append(el); els.notes.set(id, el);
    return el;
  }
  function renderNotes() {
    for (const [id, n] of Object.entries(S.notes)) {
      const el = noteEl(id);
      el.style.left = n.x + 'px'; el.style.top = n.y + 'px';
      el.style.width = n.w + 'px'; el.style.height = n.h + 'px';
      el.style.background = NOTE_COLORS[n.color] || NOTE_COLORS.yellow;
      el.style.zIndex = zIndexOf(n);
      const tx = el.firstChild;
      if (editing !== K('notes', id) && tx.dataset.src !== (n.text || '')) { tx.innerHTML = mdToHtml(n.text); tx.dataset.src = n.text || ''; }
      tx.style.fontSize = fontFor(n.text, n.w, n.h) + 'px';
      el.querySelector('.author').textContent = n.author || '';
      const vb = el.querySelector('.vote'); const c = votesOf(id);
      vb.lastChild.textContent = String(c);
      vb.classList.toggle('on', !!(S.votes[id] && S.votes[id][uid]));
      vb.classList.toggle('zero', c === 0);
      vb.hidden = !!S.meta.votingOff && c === 0;
      el.classList.toggle('sel', isSel('notes', id));
      el.classList.toggle('dragging', active.has(K('notes', id)));
      el.classList.toggle('locked', !canEdit('notes', id));
      el.classList.toggle('pinned', !!n.locked);
    }
    for (const [id, el] of els.notes) if (!S.notes[id]) { el.remove(); els.notes.delete(id); sel.delete(K('notes', id)); }
  }

  /* shapes */
  /* images */
  const imgData = new Map(), imgObjs = new Map(), imgWatched = new Set();
  function watchImg(src) {
    if (!src || imgWatched.has(src)) return;
    imgWatched.add(src);
    onValue(R('imgdata/' + src), (snap) => {
      const v = snap.val(); if (typeof v !== 'string' || !v.startsWith('data:image/')) return;
      imgData.set(src, v); const im = new Image(); im.src = v; imgObjs.set(src, im);
      renderImages();
    });
  }
  function imageEl(id) {
    let el = els.images.get(id);
    if (el) return el;
    el = h('div', 'image'); el.dataset.id = id;
    const im = h('img'); im.draggable = false; im.alt = '';
    el.append(im, lockIcon());
    resizeHandle(el, 'images', id, 30, 30);
    el.addEventListener('pointerdown', (e) => itemPointerDown(e, 'images', id));
    el.addEventListener('dblclick', (e) => itemDblClick(e, 'images', id));
    $('#notes').append(el); els.images.set(id, el);
    return el;
  }
  function renderImages() {
    for (const [id, o] of Object.entries(S.images)) {
      const el = imageEl(id);
      el.style.left = o.x + 'px'; el.style.top = o.y + 'px'; el.style.width = o.w + 'px'; el.style.height = o.h + 'px';
      el.style.zIndex = zIndexOf(o);
      watchImg(o.src);
      const url = imgData.get(o.src) || '';
      const im = el.firstChild; if (url && im.getAttribute('src') !== url) im.src = url;
      el.classList.toggle('loading', !url);
      el.classList.toggle('sel', isSel('images', id));
      el.classList.toggle('dragging', active.has(K('images', id)));
      el.classList.toggle('locked', !canEdit('images', id));
      el.classList.toggle('pinned', !!o.locked);
    }
    for (const [id, el] of els.images) if (!S.images[id]) { el.remove(); els.images.delete(id); sel.delete(K('images', id)); }
  }
  // shrink and compress a pasted picture so it fits comfortably in the database
  async function compressImage(file) {
    let bmp;
    try { bmp = await createImageBitmap(file); }
    catch { bmp = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file); }); }
    const W0 = bmp.width, H0 = bmp.height;
    for (const [maxSide, q] of [[1600, 0.85], [1600, 0.72], [1280, 0.7], [1024, 0.65], [800, 0.6]]) {
      const k = Math.min(1, maxSide / Math.max(W0, H0));
      const w = Math.max(1, Math.round(W0 * k)), hh = Math.max(1, Math.round(H0 * k));
      const cv = h('canvas'); cv.width = w; cv.height = hh;
      const ctx = cv.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, hh); ctx.drawImage(bmp, 0, 0, w, hh);
      let url = cv.toDataURL('image/webp', q);
      if (!url.startsWith('data:image/webp')) url = cv.toDataURL('image/jpeg', q);
      if (url.length <= 560000) return { url, w, hh, W0, H0 };
    }
    throw new Error('too big');
  }
  async function pasteImage(file) {
    if (readOnly()) return toast('The board is locked by the facilitator');
    toast('Adding image…');
    let img;
    try { img = await compressImage(file); } catch { return toast('This image is too large to add'); }
    const src = push(R('imgdata')).key;
    try { await set(R('imgdata/' + src), img.url); } catch (e) { return denied(e); }
    imgData.set(src, img.url); const im = new Image(); im.src = img.url; imgObjs.set(src, im); imgWatched.add(src);
    const dpr = window.devicePixelRatio || 1;
    let w = img.W0 / dpr, hh = img.H0 / dpr; const k = Math.min(1, 800 / w, 600 / hh); w *= k; hh *= k;
    const p = lastPointer || viewCenter();
    const id = push(R('images')).key;
    commit({ [`images/${id}`]: { x: Math.round(p.x - w / 2), y: Math.round(p.y - hh / 2), w: Math.round(w), h: Math.round(hh), src, author: me.name, authorUid: uid, z: now() } });
    select('images', id);
    toast('Image added');
  }

  const SHAPE_SVG = {
    diamond: '<polygon points="50,1 99,50 50,99 1,50"/>',
    triangle: '<polygon points="50,1 99,99 1,99"/>',
  };
  function shapeEl(id) {
    let el = els.shapes.get(id);
    if (el) return el;
    el = h('div', 'shape'); el.dataset.id = id;
    const svgBox = h('div', 'sbody');
    const tx = h('div', 'ntext stext');
    el.append(svgBox, tx, lockIcon());
    resizeHandle(el, 'shapes', id, 30, 30);
    el.addEventListener('pointerdown', (e) => itemPointerDown(e, 'shapes', id));
    el.addEventListener('dblclick', (e) => itemDblClick(e, 'shapes', id));
    wireText(tx, 'shapes', id);
    $('#notes').append(el); els.shapes.set(id, el);
    return el;
  }
  function renderShapes() {
    for (const [id, s] of Object.entries(S.shapes)) {
      const el = shapeEl(id);
      el.style.left = s.x + 'px'; el.style.top = s.y + 'px'; el.style.width = s.w + 'px'; el.style.height = s.h + 'px';
      el.style.zIndex = zIndexOf(s);
      const type = SHAPE_TYPES[s.type] ? s.type : 'rect';
      if (el.dataset.type !== type) {
        el.dataset.type = type;
        el.firstChild.innerHTML = SHAPE_SVG[type] ? `<svg viewBox="0 0 100 100" preserveAspectRatio="none">${SHAPE_SVG[type]}</svg>` : '';
      }
      const fill = SHAPE_COLORS[s.fill] ?? SHAPE_COLORS.white;
      const body = el.firstChild;
      if (SHAPE_SVG[type]) { body.style.background = 'none'; const poly = body.querySelector('polygon'); if (poly) poly.setAttribute('fill', fill); }
      else body.style.background = fill;
      const tx = el.querySelector('.ntext');
      if (editing !== K('shapes', id) && tx.dataset.src !== (s.text || '')) { tx.innerHTML = mdToHtml(s.text); tx.dataset.src = s.text || ''; }
      tx.style.fontSize = Math.min(fontFor(s.text, s.w, s.h), Math.max(11, s.h / 4)) + 'px';
      el.classList.toggle('sel', isSel('shapes', id));
      el.classList.toggle('dragging', active.has(K('shapes', id)));
      el.classList.toggle('locked', !canEdit('shapes', id));
      el.classList.toggle('pinned', !!s.locked);
    }
    for (const [id, el] of els.shapes) if (!S.shapes[id]) { el.remove(); els.shapes.delete(id); sel.delete(K('shapes', id)); }
  }

  /* frames (sections) */
  function frameEl(id) {
    let el = els.frames.get(id);
    if (el) return el;
    el = h('div', 'frame'); el.dataset.id = id;
    const head = h('div', 'fhead'); const t = h('div', 'ftitle'); const lk = h('span', 'flock', '🔒'); head.append(t, lk);
    el.append(head);
    resizeHandle(el, 'frames', id, 240, 160);
    head.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || t.isContentEditable || handMode() || drawTool()) return;
      e.stopPropagation();
      if (e.shiftKey) { select('frames', id, true); return; }
      select('frames', id);
      if (!canMove('frames', id)) return;
      startDrag(e, [K('frames', id), ...insideFrame(id)]);
    });
    head.addEventListener('dblclick', (e) => {
      e.stopPropagation(); if (readOnly() || handMode() || drawTool()) return;
      if (!canEdit('frames', id)) return whyNot('frames', id);
      t.contentEditable = 'true'; t.focus(); document.getSelection().selectAllChildren(t);
    });
    t.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); t.blur(); } });
    t.addEventListener('blur', () => {
      t.contentEditable = 'false';
      const v = t.textContent.trim().slice(0, 80) || 'Section';
      if (S.frames[id] && v !== S.frames[id].title) commit({ [`frames/${id}/title`]: v });
      t.textContent = v;
    });
    $('#frames').append(el); els.frames.set(id, el);
    return el;
  }
  function insideFrame(fid) {
    const f = S.frames[fid]; const inF = (x, y) => x > f.x && x < f.x + f.w && y > f.y && y < f.y + f.h;
    const out = [];
    for (const k of ['notes', 'shapes', 'images']) for (const [id, o] of Object.entries(S[k])) if (!o.locked && inF(o.x + o.w / 2, o.y + o.h / 2)) out.push(K(k, id));
    for (const [id, L] of Object.entries(S.lines)) { const [a, b] = endPoints(L); if (!L.locked && inF(a.x, a.y) && inF(b.x, b.y)) out.push(K('lines', id)); }
    return out;
  }
  function renderFrames() {
    for (const [id, f] of Object.entries(S.frames)) {
      const el = frameEl(id);
      el.style.left = f.x + 'px'; el.style.top = f.y + 'px'; el.style.width = f.w + 'px'; el.style.height = f.h + 'px';
      el.style.background = FRAME_COLORS[f.color] || FRAME_COLORS.sand;
      const t = el.querySelector('.ftitle');
      if (!t.isContentEditable) t.textContent = f.title || 'Section';
      el.classList.toggle('sel', isSel('frames', id));
      el.classList.toggle('locked', !canEdit('frames', id));
      el.classList.toggle('pinned', !!f.locked);
    }
    for (const [id, el] of els.frames) if (!S.frames[id]) { el.remove(); els.frames.delete(id); sel.delete(K('frames', id)); }
  }

  /* lines */
  const SVGNS = 'http://www.w3.org/2000/svg';
  const svgEl = (tag, attrs = {}) => { const e = document.createElementNS(SVGNS, tag); for (const [a, v] of Object.entries(attrs)) e.setAttribute(a, v); return e; };
  const lineLayer = $('#lineLayer');
  const lineEls = new Map();
  const rectOf = (ref0) => { if (!ref0) return null; const o = obj(ref0.k, ref0.id); if (!o || !('w' in o)) return null; return { x: o.x, y: o.y, w: o.w, h: o.h }; };
  const center = (r) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
  function clipToRect(r, toward) {
    const c = center(r); const dx = toward.x - c.x, dy = toward.y - c.y;
    if (!dx && !dy) return c;
    const tx = dx ? (r.w / 2) / Math.abs(dx) : Infinity, ty = dy ? (r.h / 2) / Math.abs(dy) : Infinity;
    const t = Math.min(tx, ty, 1);
    return { x: c.x + dx * t, y: c.y + dy * t };
  }
  function endPoints(L) {
    const ra = rectOf(L.from), rb = rectOf(L.to);
    const pa = { x: L.x1, y: L.y1 }, pb = { x: L.x2, y: L.y2 };
    const ca = ra ? center(ra) : pa, cb = rb ? center(rb) : pb;
    return [ra ? clipToRect(ra, cb) : pa, rb ? clipToRect(rb, ca) : pb];
  }
  function arrowHead(tip, from, size) {
    const ang = Math.atan2(tip.y - from.y, tip.x - from.x), a1 = ang + Math.PI * 0.85, a2 = ang - Math.PI * 0.85;
    return `${tip.x},${tip.y} ${tip.x + Math.cos(a1) * size},${tip.y + Math.sin(a1) * size} ${tip.x + Math.cos(a2) * size},${tip.y + Math.sin(a2) * size}`;
  }
  function lineG(id) {
    let g = lineEls.get(id);
    if (g) return g;
    g = svgEl('g', { class: 'line', 'data-id': id });
    const hit = svgEl('path', { class: 'lhit' }); const vis = svgEl('path', { class: 'lvis' });
    const h1 = svgEl('polygon', { class: 'lhead h1' }); const h2 = svgEl('polygon', { class: 'lhead h2' });
    const e1 = svgEl('circle', { class: 'lend e1', r: 6 }); const e2 = svgEl('circle', { class: 'lend e2', r: 6 });
    const lk = svgEl('text', { class: 'llock' }); lk.textContent = '🔒';
    g.append(hit, vis, h1, h2, lk, e1, e2);
    hit.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || handMode() || drawTool()) return;
      e.stopPropagation();
      pointerOnItem(e, 'lines', id, null);
    });
    for (const [end, c] of [['1', e1], ['2', e2]]) c.addEventListener('pointerdown', (e) => { if (e.button !== 0 || handMode() || drawTool()) return; e.stopPropagation(); dragEnd(e, id, end); });
    lineLayer.append(g); lineEls.set(id, g);
    return g;
  }
  function renderLines() {
    const zk = 1 / view.z;
    for (const [id, L] of Object.entries(S.lines)) {
      const g = lineG(id);
      const [a, b] = endPoints(L);
      const d = `M${a.x},${a.y}L${b.x},${b.y}`;
      const color = LINE_COLORS[L.color] || LINE_COLORS.ink;
      g.querySelector('.lhit').setAttribute('d', d);
      g.querySelector('.lhit').setAttribute('stroke-width', Math.max(14, 14 * zk));
      const vis = g.querySelector('.lvis'); vis.setAttribute('d', d); vis.setAttribute('stroke', color);
      vis.setAttribute('stroke-dasharray', L.dash ? '8 6' : '');
      const arrow = L.arrow || 'end';
      const h1 = g.querySelector('.h1'), h2 = g.querySelector('.h2');
      h2.style.display = arrow === 'none' ? 'none' : ''; h1.style.display = arrow === 'both' ? '' : 'none';
      h2.setAttribute('points', arrowHead(b, a, 12)); h1.setAttribute('points', arrowHead(a, b, 12));
      h1.setAttribute('fill', color); h2.setAttribute('fill', color);
      const one = singleKey() === K('lines', id) && canEdit('lines', id);
      for (const [cls, p] of [['.e1', a], ['.e2', b]]) { const c = g.querySelector(cls); c.setAttribute('cx', p.x); c.setAttribute('cy', p.y); c.setAttribute('r', 6 * zk); c.style.display = one ? '' : 'none'; c.setAttribute('stroke-width', 2 * zk); }
      const lk = g.querySelector('.llock'); lk.style.display = L.locked ? '' : 'none'; lk.setAttribute('x', (a.x + b.x) / 2); lk.setAttribute('y', (a.y + b.y) / 2 - 6); lk.setAttribute('font-size', 14);
      g.classList.toggle('sel', isSel('lines', id));
    }
    for (const [id, g] of lineEls) if (!S.lines[id]) { g.remove(); lineEls.delete(id); sel.delete(K('lines', id)); }
  }
  // what is under a world point (for attaching line ends)
  function hitTarget(p, skipKey) {
    let best = null;
    for (const k of ['notes', 'shapes', 'images']) for (const [id, o] of Object.entries(S[k])) {
      if (K(k, id) === skipKey) continue;
      if (p.x >= o.x && p.x <= o.x + o.w && p.y >= o.y && p.y <= o.y + o.h && (!best || (o.z || 0) > (best.z || 0))) best = { k, id, z: o.z };
    }
    if (best) return { k: best.k, id: best.id };
    const edge = 18 / view.z;
    for (const [id, f] of Object.entries(S.frames)) {
      const inside = p.x >= f.x - edge && p.x <= f.x + f.w + edge && p.y >= f.y - 40 && p.y <= f.y + f.h + edge;
      const nearEdge = Math.min(Math.abs(p.x - f.x), Math.abs(p.x - f.x - f.w), Math.abs(p.y - f.y), Math.abs(p.y - f.y - f.h)) < edge || (p.y < f.y && p.y >= f.y - 40);
      if (inside && nearEdge) return { k: 'frames', id };
    }
    return null;
  }
  function dragEnd(e, id, end) {
    if (!canEdit('lines', id)) return whyNot('lines', id);
    const L = S.lines[id]; const key = K('lines', id);
    const before = { [`${key}/x${end}`]: L['x' + end], [`${key}/y${end}`]: L['y' + end], [`${key}/${end === '1' ? 'from' : 'to'}`]: clone(L[end === '1' ? 'from' : 'to']) };
    active.add(key);
    const move = (ev) => {
      const p = toWorld(ev.clientX, ev.clientY);
      L['x' + end] = Math.round(p.x); L['y' + end] = Math.round(p.y); delete L[end === '1' ? 'from' : 'to'];
      showDropTarget(hitTarget(p));
      renderLines();
    };
    const up = (ev) => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
      showDropTarget(null); active.delete(key);
      const p = toWorld(ev.clientX, ev.clientY); const t = hitTarget(p);
      const after = { [`${key}/x${end}`]: Math.round(p.x), [`${key}/y${end}`]: Math.round(p.y), [`${key}/${end === '1' ? 'from' : 'to'}`]: t ? { k: t.k, id: t.id } : null };
      commit(after, before);
    };
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  }
  function showDropTarget(t) {
    document.querySelectorAll('.droptarget').forEach((e) => e.classList.remove('droptarget'));
    if (t) elOf(t.k, t.id)?.classList.add('droptarget');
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
    for (const b of ['#addNote', '#addFrame', '#toolShape', '#toolLine']) $(b).disabled = readOnly();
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

  // default color swatches (for new notes)
  function renderSwatches() {
    for (const box of [$('#defaultColors'), $('#palettePop')]) {
      box.textContent = '';
      for (const [k, c] of Object.entries(NOTE_COLORS)) {
        const b = h('button', 'sw' + (k === defaultColor ? ' on' : '')); b.style.background = c; b.title = k;
        b.onclick = () => { defaultColor = k; LS.set('ob:color', k); $('#palettePop').hidden = true; renderSwatches(); if (selKeys().length) recolor(selKeys(), k); };
        box.append(b);
      }
    }
    $('#colorBtn').style.background = NOTE_COLORS[defaultColor] || NOTE_COLORS.yellow;
  }
  renderSwatches();
  function popAbove(pop, btn) {
    const r = btn.getBoundingClientRect(); const below = r.top < innerHeight / 2;
    pop.style.left = clamp(r.left + r.width / 2 - pop.offsetWidth / 2, 8, innerWidth - pop.offsetWidth - 8) + 'px';
    pop.style.top = (below ? r.bottom + 10 : r.top - pop.offsetHeight - 10) + 'px';
  }
  $('#colorBtn').onclick = (e) => { e.stopPropagation(); const pop = $('#palettePop'); pop.hidden = !pop.hidden; if (!pop.hidden) popAbove(pop, $('#colorBtn')); };
  addEventListener('pointerdown', (e) => {
    if (!e.target.closest('#palettePop, #colorBtn')) $('#palettePop').hidden = true;
    if (!e.target.closest('#shapePop, #toolShape')) $('#shapePop').hidden = true;
  });

  /* ---------- selection & toolbar ---------- */
  function select(k, id, toggle = false) {
    if (!k) sel.clear();
    else { const key = K(k, id); if (toggle) { sel.has(key) ? sel.delete(key) : sel.add(key); } else { sel.clear(); sel.add(key); } }
    refreshSel();
  }
  function selectKeys(keys) { sel = new Set(keys); refreshSel(); }
  function toggleInSelection(key) {
    const g = groupOf(key); const ks = g ? groupMembers(g) : [key];
    const on = ks.every((m) => sel.has(m));
    for (const m of ks) on ? sel.delete(m) : sel.add(m);
    refreshSel();
  }
  const selectNotes = (ids) => selectKeys(ids.map((i) => K('notes', i)));
  function renderGroupBoxes() {
    const box = $('#groupBoxes'); box.textContent = '';
    const seen = new Set();
    for (const key of sel) {
      const g = groupOf(key); if (!g || seen.has(g)) continue; seen.add(g);
      const ms = groupMembers(g); if (ms.length < 2 || !ms.every((m) => sel.has(m))) continue;
      let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
      for (const m of ms) {
        const [k, id] = splitK(m); const o = obj(k, id);
        const pts = k === 'lines' ? endPoints(o) : [{ x: o.x, y: o.y }, { x: o.x + o.w, y: o.y + o.h }];
        for (const q of pts) { x1 = Math.min(x1, q.x); y1 = Math.min(y1, q.y); x2 = Math.max(x2, q.x); y2 = Math.max(y2, q.y); }
      }
      const pad = 10 / view.z; const d = h('div', 'gbox');
      Object.assign(d.style, { left: x1 - pad + 'px', top: y1 - pad + 'px', width: x2 - x1 + pad * 2 + 'px', height: y2 - y1 + pad * 2 + 'px', borderWidth: 1.5 / view.z + 'px' });
      box.append(d);
    }
  }
  function refreshSel() {
    for (const k of ['notes', 'shapes', 'images', 'frames']) els[k].forEach((el, id) => el.classList.toggle('sel', isSel(k, id)));
    renderLines(); renderGroupBoxes(); buildToolbar();
  }
  const COLOR_FIELD = { notes: 'color', shapes: 'fill', frames: 'color', lines: 'color' };
  function tbtn(label, title, fn, cls = 'ibtn') { const b = h('button', cls, label); b.title = title; b.onclick = fn; return b; }
  function swatchRow(tb, palette, cur, fn) {
    for (const [k, c] of Object.entries(palette)) {
      const b = h('button', 'sw' + (k === cur ? ' on' : '') + (k === 'none' ? ' sw-none' : '')); b.style.background = k === 'none' ? '' : c; b.title = k;
      b.onclick = () => fn(k); tb.append(b);
    }
  }
  function buildToolbar() {
    const tb = $('#ntb'); tb.textContent = '';
    const keys = selKeys();
    if (editing) {
      const b = tbtn('B', 'Bold (Ctrl/⌘ + B)', toggleBold, 'ibtn boldbtn' + (document.queryCommandState('bold') ? ' on' : ''));
      b.addEventListener('pointerdown', (e) => e.preventDefault()); b.addEventListener('mousedown', (e) => e.preventDefault());
      tb.append(b); tb.hidden = false; placeToolbar(); return;
    }
    if (!keys.length) { tb.hidden = true; return; }
    const kinds = new Set(keys.map((key) => splitK(key)[0]));
    const editable = readOnly() ? [] : keys.filter((key) => canEdit(...splitK(key)));
    const locked = keys.filter((key) => isLocked(...splitK(key)));
    const only = kinds.size === 1 ? [...kinds][0] : null;
    if (keys.length > 1) { const c = h('span', 'chip', keys.length + ' selected'); c.style.fontWeight = '500'; tb.append(c); }
    if (editable.length) {
      const first = obj(...splitK(editable[0]));
      if (only === 'lines') {
        const arrow = first.arrow || 'end';
        tb.append(tbtn(arrow === 'none' ? '—' : arrow === 'both' ? '↔' : '→', 'Arrow: none / end / both', () => setField(editable, 'arrow', arrow === 'end' ? 'both' : arrow === 'both' ? 'none' : 'end')));
        tb.append(tbtn(first.dash ? '┄' : '─', 'Solid or dashed', () => setField(editable, 'dash', first.dash ? null : true)));
        tb.append(h('div', 'sep'));
        swatchRow(tb, LINE_COLORS, editable.length === 1 ? first.color || 'ink' : null, (c) => setField(editable, 'color', c));
      } else if (only === 'frames') {
        swatchRow(tb, FRAME_COLORS, editable.length === 1 ? first.color : null, (c) => recolor(editable, c));
      } else if (only === 'shapes') {
        swatchRow(tb, SHAPE_COLORS, editable.length === 1 ? first.fill || 'white' : null, (c) => recolor(editable, c));
      } else if (!kinds.has('lines') && !kinds.has('frames') && only !== 'images') {
        swatchRow(tb, NOTE_COLORS, editable.length === 1 ? first.color : null, (c) => recolor(editable, c));
      }
      if (tb.childElementCount && tb.lastChild.className !== 'chip') tb.append(h('div', 'sep'));
    } else if (keys.length === 1 && locked.length && !isAdmin) {
      tb.append(h('span', 'chip', '🔒 Locked by facilitator'));
    } else if (keys.length === 1 && only === 'notes') {
      const who = h('span', 'chip', 'by ' + (obj(...splitK(keys[0])).author || 'someone')); who.style.fontWeight = '500'; tb.append(who);
    }
    if (isAdmin && selIds().length >= 3) tb.append(tbtn('✦ Cluster', 'Group the selected notes by similar ideas (AI)', openCluster, 'ibtn cl-btn'));
    if (!readOnly() && !locked.length) {
      const gk = keys.filter((key) => GK.includes(splitK(key)[0]));
      const groups = new Set(gk.map(groupOf));
      const oneGroup = groups.size === 1 && !groups.has(null);
      if (gk.length >= 2 && !oneGroup) tb.append(tbtn('Group', 'Group (Ctrl/⌘ + G)', groupSelection, 'ibtn txtbtn'));
      if (gk.some((key) => groupOf(key))) tb.append(tbtn('Ungroup', 'Ungroup (Ctrl/⌘ + Shift + G)', ungroupSelection, 'ibtn txtbtn'));
    }
    if (!readOnly() && !kinds.has('frames')) tb.append(tbtn('⧉', 'Duplicate (Ctrl/⌘ + D)', duplicateSelected));
    if (isAdmin) {
      const allLocked = locked.length === keys.length;
      tb.append(tbtn(allLocked ? '🔓' : '🔒', allLocked ? 'Unlock (Ctrl/⌘ + Shift + L)' : 'Lock so nobody can move or change it (Ctrl/⌘ + Shift + L)', toggleLock));
    }
    if (editable.length) tb.append(tbtn('🗑', 'Delete (Del)', deleteSelected));
    if (!tb.childElementCount) { tb.hidden = true; return; }
    tb.hidden = false; placeToolbar();
  }
  function screenRectOf(key) {
    const [k, id] = splitK(key);
    if (k === 'lines') {
      const [a, b] = endPoints(S.lines[id]); const r = vp.getBoundingClientRect();
      const sx = (p) => r.left + view.x + p.x * view.z, sy = (p) => r.top + view.y + p.y * view.z;
      return { left: Math.min(sx(a), sx(b)), right: Math.max(sx(a), sx(b)), top: Math.min(sy(a), sy(b)) };
    }
    const el = elOf(k, id); if (!el) return null;
    const b = el.getBoundingClientRect();
    return k === 'frames' ? { left: b.left, right: b.right, top: b.top - 40 * view.z } : b;
  }
  function placeToolbar() {
    const tb = $('#ntb');
    if (tb.hidden) return;
    const rects = (editing ? [editing] : selKeys()).map(screenRectOf).filter(Boolean);
    if (!rects.length) { tb.hidden = true; return; }
    let l = Infinity, r = -Infinity, t = Infinity;
    for (const b of rects) { l = Math.min(l, b.left); r = Math.max(r, b.right); t = Math.min(t, b.top); }
    const half = Math.min(tb.offsetWidth, innerWidth - 16) / 2;
    tb.style.left = clamp((l + r) / 2, half + 8, innerWidth - half - 8) + 'px'; tb.style.top = Math.max(innerWidth <= 820 ? 70 : 110, t - 8) + 'px';
  }

  /* ---------- actions ---------- */
  function denied(e) {
    console.warn(e);
    if (/permission/i.test(String(e && (e.code || e.message)))) toast(S.meta.locked ? 'The board is locked by the facilitator' : 'Not allowed (the element may be locked or belong to someone else)');
  }
  function createNote(x, y) {
    if (readOnly()) return;
    const id = push(R('notes')).key;
    const n = { x: Math.round(x - 100), y: Math.round(y - 100), w: 200, h: 200, text: '', color: defaultColor, author: me.name, authorUid: uid, z: now() };
    commit({ [`notes/${id}`]: n });
    select('notes', id);
    startEdit('notes', id);
    return id;
  }
  function createShape(x, y, w, hh, type) {
    const id = push(R('shapes')).key;
    const s = { type, x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(hh), text: '', fill: 'white', author: me.name, authorUid: uid, z: now() };
    commit({ [`shapes/${id}`]: s }); select('shapes', id);
    return id;
  }
  function createLine(a, b, from, to) {
    const id = push(R('lines')).key;
    const L = { x1: Math.round(a.x), y1: Math.round(a.y), x2: Math.round(b.x), y2: Math.round(b.y), arrow: 'end', color: 'ink', author: me.name, authorUid: uid, z: now() };
    if (from) L.from = from; if (to) L.to = to;
    commit({ [`lines/${id}`]: L }); select('lines', id);
    return id;
  }
  function recolor(keys, c) {
    const mine = keys.filter((key) => canEdit(...splitK(key)));
    const p = {};
    for (const key of mine) {
      const [k] = splitK(key);
      if (k === 'lines' || k === 'images') continue;
      if (k === 'frames' && !FRAME_COLORS[c]) continue;
      if (k === 'notes' && !NOTE_COLORS[c]) continue;
      if (k === 'shapes' && !(c in SHAPE_COLORS)) continue;
      p[`${key}/${COLOR_FIELD[k]}`] = c;
    }
    if (!Object.keys(p).length) return keys.length ? notYours() : null;
    commit(p); buildToolbar();
    if (mine.length < keys.length) toast(`Changed ${mine.length} of ${keys.length}: the others are locked or belong to other people`);
  }
  function setField(keys, field, v) {
    const p = {}; for (const key of keys) if (canEdit(...splitK(key))) p[`${key}/${field}`] = v;
    commit(p); buildToolbar();
  }
  function deleteSelected() {
    if (readOnly()) return;
    const keys = selKeys(); if (!keys.length) return;
    const mine = keys.filter((key) => canEdit(...splitK(key)));
    if (!mine.length) return whyNot(...splitK(keys[0]));
    const p = {}, inv = {};
    for (const key of mine) {
      const [k, id] = splitK(key);
      p[key] = null; inv[key] = clone(obj(k, id));
      if (k === 'notes') {
        p[`votes/${id}`] = null;
        if (isAdmin) inv[`votes/${id}`] = clone(S.votes[id] || null);
        else if (S.votes[id]?.[uid]) inv[`votes/${id}/${uid}`] = true;
      }
    }
    const rest = keys.filter((key) => !mine.includes(key));
    selectKeys(rest);
    commit(p, inv);
    if (rest.length) toast(`Deleted ${mine.length}. ${rest.length} are locked or belong to other people and were kept.`);
  }
  function groupSelection() {
    if (readOnly()) return;
    const keys = selKeys().filter((key) => GK.includes(splitK(key)[0]));
    if (keys.length < 2) return toast('Select 2 or more items to group');
    if (keys.some((key) => isLocked(...splitK(key)))) return toast('Unlock the items first');
    const g = rid(8); const p = {};
    for (const key of keys) p[`${key}/group`] = g;
    commit(p); selectKeys(keys); toast(`Grouped ${keys.length} items`);
  }
  function ungroupSelection() {
    if (readOnly()) return;
    const keys = selKeys().filter((key) => groupOf(key));
    if (!keys.length) return;
    if (keys.some((key) => isLocked(...splitK(key)))) return toast('Unlock the items first');
    const p = {}; for (const key of keys) p[`${key}/group`] = null;
    commit(p); refreshSel(); toast('Ungrouped');
  }
  function toggleLock() {
    if (!isAdmin) return;
    const keys = selKeys(); if (!keys.length) return;
    const lockIt = !keys.every((key) => isLocked(...splitK(key)));
    const p = {}; for (const key of keys) p[`${key}/locked`] = lockIt ? true : null;
    commit(p); buildToolbar();
    toast(lockIt ? (keys.length === 1 ? 'Locked: nobody can move or change it' : `${keys.length} elements locked`) : 'Unlocked');
  }

  /* ---------- copy & paste ---------- */
  const clipText = (keys) => keys.map((key) => plainText(obj(...splitK(key))?.text || '').trim()).filter(Boolean).join('\n\n');
  function clipFrom(keys) {
    const items = keys.map((key) => [key, ...splitK(key)]).filter(([, k, id]) => obj(k, id) && k !== 'frames');
    const pts = [];
    for (const [, k, id] of items) {
      const o = obj(k, id);
      if (k === 'lines') { const [a, b] = endPoints(o); pts.push(a, b); } else pts.push({ x: o.x, y: o.y });
    }
    const x0 = Math.min(...pts.map((p) => p.x)), y0 = Math.min(...pts.map((p) => p.y));
    const keySet = new Set(items.map(([key]) => key));
    const out = items.map(([key, k, id]) => {
      const o = clone(obj(k, id)); delete o.locked; delete o.authorUid; delete o.author; delete o.z;
      if (k === 'lines') {
        const [a, b] = endPoints(o);
        o.x1 = a.x - x0; o.y1 = a.y - y0; o.x2 = b.x - x0; o.y2 = b.y - y0;
        if (o.from && !keySet.has(K(o.from.k, o.from.id))) delete o.from; else if (o.from) o.from = K(o.from.k, o.from.id);
        if (o.to && !keySet.has(K(o.to.k, o.to.id))) delete o.to; else if (o.to) o.to = K(o.to.k, o.to.id);
      } else { o.x -= x0; o.y -= y0; }
      return { key, k, o };
    });
    return { text: clipText(keys), items: out };
  }
  function clipSize(clip) {
    let w = 0, hh = 0;
    for (const { k, o } of clip.items) {
      if (k === 'lines') { w = Math.max(w, o.x1, o.x2); hh = Math.max(hh, o.y1, o.y2); } else { w = Math.max(w, o.x + o.w); hh = Math.max(hh, o.y + o.h); }
    }
    return { w, hh };
  }
  function pasteClip(clip, at) {
    if (readOnly()) { toast('The board is locked by the facilitator'); return; }
    if (!clip.items?.length) return;
    const p = {}; const newKeys = []; const idMap = {}; const gMap = {}; let z = now();
    for (const { key, k } of clip.items.slice(0, 300)) { if (['notes', 'shapes', 'lines', 'images'].includes(k)) idMap[key] = K(k, push(R(k)).key); }
    for (const { key, k, o: src } of clip.items.slice(0, 300)) {
      const nk = idMap[key]; if (!nk) continue;
      const o = { ...src, author: me.name, authorUid: uid, z: z++ };
      if (src.group) o.group = gMap[src.group] || (gMap[src.group] = rid(8)); else delete o.group;
      if (k === 'lines') {
        o.x1 = Math.round(at.x + src.x1); o.y1 = Math.round(at.y + src.y1); o.x2 = Math.round(at.x + src.x2); o.y2 = Math.round(at.y + src.y2);
        for (const end of ['from', 'to']) { if (src[end] && idMap[src[end]]) { const [kk, ii] = splitK(idMap[src[end]]); o[end] = { k: kk, id: ii }; } else delete o[end]; }
      } else {
        o.x = Math.round(at.x + src.x); o.y = Math.round(at.y + src.y); o.w = clamp(src.w || 200, 30, 4000); o.h = clamp(src.h || 200, 30, 4000);
        if (k !== 'images') o.text = String(src.text || '').slice(0, 1000);
        if (k === 'notes' && !NOTE_COLORS[o.color]) o.color = defaultColor;
      }
      p[nk] = o; newKeys.push(nk);
    }
    commit(p); selectKeys(newKeys);
  }
  let pasteSpot = null, pasteCount = 0;
  function pasteOrigin(clip) {
    const p = lastPointer || viewCenter(); const { w, hh } = clipSize(clip);
    const key = Math.round(p.x) + ',' + Math.round(p.y);
    pasteCount = pasteSpot === key ? pasteCount + 1 : 0; pasteSpot = key;
    return { x: p.x - w / 2 + pasteCount * 30, y: p.y - hh / 2 + pasteCount * 30 };
  }
  function duplicateSelected() {
    const keys = selKeys().filter((key) => !key.startsWith('frames/')); if (!keys.length) return;
    const clip = clipFrom(keys);
    const pts = keys.map((key) => { const [k, id] = splitK(key); const o = obj(k, id); return k === 'lines' ? endPoints(o).reduce((m, q) => ({ x: Math.min(m.x, q.x), y: Math.min(m.y, q.y) })) : { x: o.x, y: o.y }; });
    pasteClip(clip, { x: Math.min(...pts.map((q) => q.x)) + 40, y: Math.min(...pts.map((q) => q.y)) + 40 });
  }
  const typing = (e) => editing || (e.target && e.target.closest && e.target.closest('input, textarea, select, [contenteditable=true]')) || !$('#modal').hidden || !$('#cluster').hidden;
  document.addEventListener('copy', (e) => {
    if (typing(e)) return;
    const keys = selKeys().filter((key) => !key.startsWith('frames/')); if (!keys.length) return;
    const clip = clipFrom(keys);
    e.preventDefault();
    e.clipboardData.setData('text/plain', clip.text || ' ');
    LS.set('ob:clip', JSON.stringify(clip));
    toast(clip.items.length === 1 ? 'Copied' : clip.items.length + ' elements copied');
  });
  document.addEventListener('paste', (e) => {
    if (typing(e)) return;
    e.preventDefault();
    const file = [...(e.clipboardData.items || [])].find((it) => it.kind === 'file' && it.type.startsWith('image/'))?.getAsFile();
    if (file) return pasteImage(file);
    const text = e.clipboardData.getData('text/plain') || '';
    let clip = null; try { clip = JSON.parse(LS.get('ob:clip') || 'null'); } catch {}
    if (clip && clip.items?.length && (clip.text || ' ') === (text || ' ')) return pasteClip(clip, pasteOrigin(clip));
    const lines = text.split(/\r?\n/).map((l) => l.replace(/^\s*(?:[-*•–]|\d+[.)])\s+/, '').trim()).filter(Boolean).slice(0, 50);
    if (!lines.length) return;
    const cols = Math.min(5, Math.ceil(Math.sqrt(lines.length)));
    const c = { items: lines.map((t, i) => ({ key: 'x/' + i, k: 'notes', o: { x: (i % cols) * 220, y: Math.floor(i / cols) * 220, w: 200, h: 200, text: t, color: defaultColor } })) };
    pasteClip(c, pasteOrigin(c));
  });
  function addFrame(x, y, w, hh, title, color = 'sand') {
    const id = push(R('frames')).key;
    commit({ [`frames/${id}`]: { x: Math.round(x), y: Math.round(y), w, h: hh, title, color } });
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

  /* ---------- editing text (notes & shapes) ---------- */
  const pushText = throttle((key, text) => update(ref(db, base), { [`${key}/text`]: text }).catch(denied), 250);
  let textBefore = '';
  function toggleBold() {
    if (!editing) return;
    document.execCommand('styleWithCSS', false, false);
    document.execCommand('bold');
    saveText(...splitK(editing)); syncBoldBtn();
  }
  function syncBoldBtn() { const b = $('#ntb .boldbtn'); if (b) b.classList.toggle('on', document.queryCommandState('bold')); }
  document.addEventListener('selectionchange', () => { if (editing) syncBoldBtn(); });
  function caretAt(x, y) {
    if (document.caretPositionFromPoint) { const p = document.caretPositionFromPoint(x, y); if (!p) return null; const r = document.createRange(); r.setStart(p.offsetNode, p.offset); return r; }
    return document.caretRangeFromPoint ? document.caretRangeFromPoint(x, y) : null;
  }
  function startEdit(k, id, point = null) {
    const el = elOf(k, id); if (!el) return;
    editing = K(k, id); textBefore = obj(k, id)?.text || '';
    el.classList.add('editing');
    const tx = el.querySelector('.ntext'); tx.contentEditable = 'true'; tx.focus();
    let r = point && caretAt(point.x, point.y);
    if (!r || !tx.contains(r.startContainer)) { r = document.createRange(); r.selectNodeContents(tx); r.collapse(false); }
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
    buildToolbar();
  }
  function selectWordAt(x, y) {
    const r = caretAt(x, y); const tx = editing && elOf(...splitK(editing))?.querySelector('.ntext');
    if (!r || !tx || !tx.contains(r.startContainer) || r.startContainer.nodeType !== 3) return;
    const node = r.startContainer, t = node.data, isW = (c) => /[\p{L}\p{N}_'’-]/u.test(c);
    let a = r.startOffset, b = r.startOffset;
    while (a > 0 && isW(t[a - 1])) a--;
    while (b < t.length && isW(t[b])) b++;
    if (a === b) return;
    const w = document.createRange(); w.setStart(node, a); w.setEnd(node, b);
    const s = getSelection(); s.removeAllRanges(); s.addRange(w);
  }
  function saveText(k, id, pushIt = true) {
    const el = elOf(k, id); const o = obj(k, id); if (!el || !o) return;
    let text = domToMd(el.querySelector('.ntext'));
    if (text.length > 1000) text = text.slice(0, 1000);
    o.text = text;
    if (pushIt) pushText(K(k, id), text);
  }
  function endEdit(k, id) {
    if (editing !== K(k, id)) return;
    saveText(k, id, false); pushText.cancel();
    const el = elOf(k, id);
    if (el) { el.classList.remove('editing'); const tx = el.querySelector('.ntext'); tx.contentEditable = 'false'; tx.dataset.src = '\u0000'; }
    editing = null;
    const o = obj(k, id);
    if (o) {
      update(ref(db, base), { [`${k}/${id}/text`]: o.text }).catch(denied);
      if (o.text !== textBefore) remember1({ [`${k}/${id}/text`]: textBefore }, { [`${k}/${id}/text`]: o.text });
    }
    renderAll(); buildToolbar();
  }

  /* ---------- dragging & resizing ---------- */
  function geomOf(key) {
    const [k, id] = splitK(key); const o = obj(k, id);
    if (k === 'lines') { const g = {}; if (!o.from) { g.x1 = o.x1; g.y1 = o.y1; } if (!o.to) { g.x2 = o.x2; g.y2 = o.y2; } return g; }
    return { x: o.x, y: o.y };
  }
  function startDrag(e, keys, onClick) {
    const p0 = toWorld(e.clientX, e.clientY);
    const origins = keys.filter((key) => obj(...splitK(key))).map((key) => ({ key, g: geomOf(key) }));
    let moved = false;
    const patchNow = () => { const u = {}; for (const o of origins) { const cur = obj(...splitK(o.key)); if (cur) for (const f of Object.keys(o.g)) u[`${o.key}/${f}`] = cur[f]; } return u; };
    const send = throttle(() => update(ref(db, base), patchNow()).catch(denied), 80);
    const move = (ev) => {
      const p = toWorld(ev.clientX, ev.clientY);
      const dx = p.x - p0.x, dy = p.y - p0.y;
      if (!moved && Math.hypot(dx * view.z, dy * view.z) < 3) return;
      if (!moved) { moved = true; origins.forEach((o) => active.add(o.key)); }
      for (const o of origins) {
        const cur = obj(...splitK(o.key)); if (!cur) continue;
        for (const [f, v] of Object.entries(o.g)) cur[f] = Math.round(v + (f.startsWith('x') ? dx : dy));
      }
      renderAll(); send();
    };
    const up = (ev) => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
      if (!moved) { if (onClick && ev.type === 'pointerup') onClick(ev); return; }
      send.cancel();
      const after = patchNow(); const before = {};
      for (const o of origins) for (const [f, v] of Object.entries(o.g)) before[`${o.key}/${f}`] = v;
      remember1(before, after);
      update(ref(db, base), after).catch(denied);
      setTimeout(() => { origins.forEach((o) => active.delete(o.key)); renderAll(); }, 250);
    };
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  }
  function startResize(e, k, id, minW, minH) {
    const p0 = toWorld(e.clientX, e.clientY); const it0 = obj(k, id); const w0 = it0.w, h0 = it0.h; const key = K(k, id);
    active.add(key);
    const send = throttle(() => { const it = obj(k, id); if (it) update(R(key), { w: it.w, h: it.h }).catch(denied); }, 100);
    const move = (ev) => {
      const p = toWorld(ev.clientX, ev.clientY); const it = obj(k, id); if (!it) return;
      it.w = Math.round(clamp(w0 + p.x - p0.x, minW, 4000)); it.h = Math.round(clamp(h0 + p.y - p0.y, minH, 4000));
      if (k === 'images') it.h = Math.round(Math.max(minH, it.w * h0 / w0));
      if (ev.shiftKey && k === 'shapes') it.h = it.w;
      renderAll(); send();
    };
    const up = () => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
      send.cancel();
      const it = obj(k, id);
      if (it && (it.w !== w0 || it.h !== h0)) { remember1({ [`${key}/w`]: w0, [`${key}/h`]: h0 }, { [`${key}/w`]: it.w, [`${key}/h`]: it.h }); update(R(key), { w: it.w, h: it.h }).catch(denied); }
      setTimeout(() => active.delete(key), 250);
    };
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  }

  /* ---------- drawing shapes & lines ---------- */
  function startDraw(e) {
    const p0 = toWorld(e.clientX, e.clientY);
    const temp = $('#drawTemp'); const tline = $('#lineTemp');
    const from = tool === 'line' ? hitTarget(p0) : null;
    let p1 = p0;
    const move = (ev) => {
      p1 = toWorld(ev.clientX, ev.clientY);
      if (tool === 'shape') {
        const x = Math.min(p0.x, p1.x), y = Math.min(p0.y, p1.y); let w = Math.abs(p1.x - p0.x), hh = Math.abs(p1.y - p0.y);
        if (ev.shiftKey) w = hh = Math.max(w, hh);
        Object.assign(temp.style, { display: 'block', left: x + 'px', top: y + 'px', width: w + 'px', height: hh + 'px', borderRadius: shapeType === 'ellipse' ? '50%' : shapeType === 'round' ? '14px' : '0' });
      } else {
        const t = hitTarget(p1); showDropTarget(t);
        const a = from ? clipToRect(rectOf(from), p1) : p0;
        tline.setAttribute('d', `M${a.x},${a.y}L${p1.x},${p1.y}`); tline.style.display = '';
      }
    };
    const up = (ev) => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
      temp.style.display = 'none'; tline.style.display = 'none'; showDropTarget(null);
      const small = Math.hypot((p1.x - p0.x) * view.z, (p1.y - p0.y) * view.z) < 8;
      if (tool === 'shape') {
        let x = Math.min(p0.x, p1.x), y = Math.min(p0.y, p1.y), w = Math.abs(p1.x - p0.x), hh = Math.abs(p1.y - p0.y);
        if (ev.shiftKey) w = hh = Math.max(w, hh);
        if (small) { w = shapeType === 'ellipse' || shapeType === 'diamond' ? 160 : 200; hh = shapeType === 'rect' || shapeType === 'round' ? 120 : 160; x = p0.x - w / 2; y = p0.y - hh / 2; }
        createShape(x, y, Math.max(30, w), Math.max(30, hh), shapeType);
      } else if (!small) {
        const to = hitTarget(p1);
        createLine(p0, p1, from, to && !(from && to.k === from.k && to.id === from.id) ? to : null);
      }
      setTool('pointer');
    };
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  }

  /* ---------- canvas: pan, zoom, pinch ---------- */
  const touches = new Map(); let pinch = null;
  vp.addEventListener('pointerdown', (e) => {
    if (e.button === 2 && e.target.closest('.editing')) return; // keep the normal text menu while typing
    if (editing && !e.target.closest('.editing')) document.activeElement?.blur();
    if (e.pointerType === 'touch') touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.size === 2) {
      const [a, b] = [...touches.values()];
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), z: view.z };
      return;
    }
    if (drawTool() && (e.button === 0) && !readOnly()) { e.preventDefault(); return startDraw(e); }
    const pan = handMode() || e.button === 1 || e.button === 2 || e.pointerType === 'touch';
    if (!pan && (e.button !== 0 || e.target.closest('.note, .shape, .fhead, .resize, .line'))) return;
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
    const base0 = e.shiftKey ? selKeys() : [];
    if (!e.shiftKey) select(null);
    const box = $('#marquee'); const sx = e.clientX, sy = e.clientY; let shown = false;
    const move = (ev) => {
      const x1 = Math.min(sx, ev.clientX), y1 = Math.min(sy, ev.clientY), x2 = Math.max(sx, ev.clientX), y2 = Math.max(sy, ev.clientY);
      if (!shown && x2 - x1 + y2 - y1 < 4) return;
      shown = true; box.hidden = false;
      Object.assign(box.style, { left: x1 + 'px', top: y1 + 'px', width: x2 - x1 + 'px', height: y2 - y1 + 'px' });
      const a = toWorld(x1, y1), b = toWorld(x2, y2);
      const hit = [];
      for (const k of ['notes', 'shapes', 'images']) for (const [id, o] of Object.entries(S[k])) if (!o.locked && o.x < b.x && o.x + o.w > a.x && o.y < b.y && o.y + o.h > a.y) hit.push(K(k, id));
      for (const [id, L] of Object.entries(S.lines)) {
        if (L.locked) continue; const [p, q] = endPoints(L);
        if (Math.min(p.x, q.x) < b.x && Math.max(p.x, q.x) > a.x && Math.min(p.y, q.y) < b.y && Math.max(p.y, q.y) > a.y) hit.push(K('lines', id));
      }
      sel = new Set([...base0, ...expandGroups(hit).filter((m) => !isLocked(...splitK(m)))]);
      for (const k of ['notes', 'shapes', 'images', 'frames']) els[k].forEach((el, id) => el.classList.toggle('sel', isSel(k, id)));
      renderLines();
    };
    const up = () => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
      box.hidden = true;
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
  vp.addEventListener('contextmenu', (e) => { if (!e.target.closest('.editing, [contenteditable=true]')) e.preventDefault(); });
  vp.addEventListener('dblclick', (e) => {
    if (handMode() || drawTool() || e.target.closest('.note, .shape, .fhead, .line')) return;
    const p = toWorld(e.clientX, e.clientY); createNote(p.x, p.y);
  });
  addEventListener('resize', placeToolbar);

  /* ---------- tools ---------- */
  const SHAPE_ICONS = {
    rect: '<rect x="2" y="4" width="16" height="12"/>', round: '<rect x="2" y="4" width="16" height="12" rx="4"/>',
    ellipse: '<ellipse cx="10" cy="10" rx="8" ry="6.5"/>', diamond: '<polygon points="10,2 18,10 10,18 2,10"/>', triangle: '<polygon points="10,3 18,17 2,17"/>',
  };
  const icon = (t) => `<svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6">${SHAPE_ICONS[t]}</svg>`;
  function setTool(t) {
    tool = t;
    $('#toolPointer').classList.toggle('on', t === 'pointer'); $('#toolHand').classList.toggle('on', t === 'hand');
    $('#toolShape').classList.toggle('on', t === 'shape'); $('#toolLine').classList.toggle('on', t === 'line');
    $('#toolShape').innerHTML = icon(shapeType);
    vp.classList.toggle('hand', handMode());
    vp.classList.toggle('drawing', drawTool());
  }
  function buildShapePop() {
    const pop = $('#shapePop'); pop.textContent = '';
    for (const [t, label] of Object.entries(SHAPE_TYPES)) {
      const b = h('button', 'ibtn' + (t === shapeType ? ' on' : '')); b.innerHTML = icon(t); b.title = label;
      b.onclick = () => { shapeType = t; LS.set('ob:shape', t); pop.hidden = true; setTool('shape'); };
      pop.append(b);
    }
  }
  $('#toolPointer').onclick = () => setTool('pointer');
  $('#toolHand').onclick = () => setTool('hand');
  $('#toolLine').onclick = () => setTool(tool === 'line' ? 'pointer' : 'line');
  $('#toolShape').onclick = (e) => { e.stopPropagation(); const pop = $('#shapePop'); if (!pop.hidden) { pop.hidden = true; return; } buildShapePop(); pop.hidden = false; popAbove(pop, $('#toolShape')); };
  setTool('pointer');
  addEventListener('keyup', (e) => { if (e.key === ' ' && spaceHeld) { spaceHeld = false; setTool(tool); } });
  addEventListener('blur', () => { if (spaceHeld) { spaceHeld = false; setTool(tool); } });
  addEventListener('keydown', (e) => {
    if (typing(e)) return;
    const mod = e.metaKey || e.ctrlKey; const key = e.key.toLowerCase();
    if (e.key === ' ') { e.preventDefault(); if (!spaceHeld) { spaceHeld = true; setTool(tool); } return; }
    if (mod && key === 'z' && !e.shiftKey) { e.preventDefault(); undo(); return; }
    if (mod && ((key === 'z' && e.shiftKey) || key === 'y')) { e.preventDefault(); redo(); return; }
    if (mod && e.shiftKey && key === 'l') { e.preventDefault(); toggleLock(); return; }
    if (mod && key === 'g') { e.preventDefault(); e.shiftKey ? ungroupSelection() : groupSelection(); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && sel.size) { e.preventDefault(); deleteSelected(); }
    else if (e.key === 'Escape') { select(null); setTool('pointer'); $('#menu').hidden = true; $('#shapePop').hidden = true; }
    else if (mod && key === 'a') {
      e.preventDefault();
      const all = []; for (const k of ['notes', 'shapes', 'images', 'lines']) for (const [id, o] of Object.entries(S[k])) if (!o.locked) all.push(K(k, id));
      selectKeys(all);
    }
    else if (mod && key === 'd') { e.preventDefault(); duplicateSelected(); }
    else if (mod) return;
    else if (key === 'v') setTool('pointer');
    else if (key === 'h') setTool('hand');
    else if (key === 'l' && !readOnly()) setTool('line');
    else if (key === 's' && !readOnly()) setTool('shape');
    else if (key === 'n') { e.preventDefault(); const c = viewCenter(); createNote(c.x + (Math.random() - 0.5) * 60, c.y + (Math.random() - 0.5) * 60); }
    else if (e.key === 'Enter' && singleKey() && /^(notes|shapes)\//.test(singleKey()) && canEdit(...splitK(singleKey()))) { e.preventDefault(); startEdit(...splitK(singleKey())); }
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
    m.append(h('h4', '', 'Edit'), item('Undo', 'Ctrl/⌘ + Z', undo), item('Redo', 'Ctrl/⌘ + Shift + Z', redo), h('hr'));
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
    const p = {};
    [['Ideas', 'sand'], ['Questions', 'sky'], ['Next steps', 'mint']].forEach(([t, col], i) => { p[`frames/${push(R('frames')).key}`] = { x: Math.round(x0 + i * (w + gap)), y: Math.round(c.y - hh / 2), w, h: hh, title: t, color: col }; });
    commit(p);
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
      .map(([id, n]) => [sectionOf(n), plainText(n.text), votesOf(id), n.author, n.color])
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
    const items = [...Object.entries(S.notes).map(([id, o]) => ['notes', id, o]), ...Object.entries(S.shapes).map(([id, o]) => ['shapes', id, o]), ...Object.entries(S.images).map(([id, o]) => ['images', id, o])].sort((a, c) => (a[2].z || 0) - (c[2].z || 0));
    for (const [kind, id, n] of items) {
      if (kind === 'images') {
        const im = imgObjs.get(n.src);
        if (im && im.complete && im.naturalWidth) ctx.drawImage(im, n.x, n.y, n.w, n.h);
        else { ctx.fillStyle = '#eee8dc'; ctx.fillRect(n.x, n.y, n.w, n.h); }
        continue;
      }
      if (kind === 'shapes') {
        ctx.save(); ctx.beginPath();
        if (n.type === 'ellipse') ctx.ellipse(n.x + n.w / 2, n.y + n.h / 2, n.w / 2, n.h / 2, 0, 0, Math.PI * 2);
        else if (n.type === 'diamond') { ctx.moveTo(n.x + n.w / 2, n.y); ctx.lineTo(n.x + n.w, n.y + n.h / 2); ctx.lineTo(n.x + n.w / 2, n.y + n.h); ctx.lineTo(n.x, n.y + n.h / 2); ctx.closePath(); }
        else if (n.type === 'triangle') { ctx.moveTo(n.x + n.w / 2, n.y); ctx.lineTo(n.x + n.w, n.y + n.h); ctx.lineTo(n.x, n.y + n.h); ctx.closePath(); }
        else ctx.roundRect(n.x, n.y, n.w, n.h, n.type === 'round' ? 14 : 0);
        if (n.fill !== 'none') { ctx.fillStyle = SHAPE_COLORS[n.fill] || SHAPE_COLORS.white; ctx.fill(); }
        ctx.strokeStyle = '#3d3a33'; ctx.lineWidth = 1.5; ctx.stroke(); ctx.restore();
        const fs = Math.min(fontFor(n.text, n.w, n.h), Math.max(11, n.h / 4)); ctx.fillStyle = '#1d1b16';
        const ff = (b) => `${b ? 'bold ' : ''}${fs}px ${font}`;
        const lines = wrapRuns(ctx, n.text, n.w * (n.type === 'diamond' || n.type === 'triangle' ? 0.55 : 0.85), ff); const lh = fs * 1.3;
        const y0 = n.y + n.h / 2 - (lines.length * lh) / 2 + fs * 0.9 + (n.type === 'triangle' ? n.h * 0.15 : 0);
        lines.forEach((l, i) => drawRuns(ctx, l, n.x + n.w / 2, y0 + i * lh, ff, 'center'));
        continue;
      }
      ctx.save(); ctx.shadowColor = 'rgba(60,40,0,.18)'; ctx.shadowBlur = 10; ctx.shadowOffsetY = 3;
      ctx.fillStyle = NOTE_COLORS[n.color] || NOTE_COLORS.yellow; ctx.fillRect(n.x, n.y, n.w, n.h); ctx.restore();
      const fs = fontFor(n.text, n.w, n.h); ctx.fillStyle = '#1d1b16';
      const ff = (b) => `${b ? 'bold ' : ''}${fs}px ${font}`;
      const lines = wrapRuns(ctx, n.text, n.w - 28, ff); const lh = fs * 1.3; const maxLines = Math.floor((n.h - 50) / lh);
      lines.slice(0, maxLines).forEach((l, i) => drawRuns(ctx, l, n.x + 14, n.y + 14 + fs + i * lh, ff));
      ctx.fillStyle = 'rgba(0,0,0,.45)'; ctx.font = `11px ${font}`; ctx.fillText(n.author || '', n.x + 14, n.y + n.h - 14);
      const v = votesOf(id);
      if (v) { ctx.fillStyle = '#1d1b16'; ctx.beginPath(); ctx.roundRect(n.x + n.w - 44, n.y + n.h - 30, 34, 20, 10); ctx.fill(); ctx.fillStyle = '#fff'; ctx.font = `bold 12px ${font}`; ctx.fillText('● ' + v, n.x + n.w - 38, n.y + n.h - 16); }
    }
    for (const L of Object.values(S.lines)) {
      const [a, c] = endPoints(L); const color = LINE_COLORS[L.color] || LINE_COLORS.ink;
      ctx.save(); ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = 2; ctx.setLineDash(L.dash ? [8, 6] : []);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(c.x, c.y); ctx.stroke(); ctx.setLineDash([]);
      const head = (pts) => { const q = pts.split(' ').map((s) => s.split(',').map(Number)); ctx.beginPath(); ctx.moveTo(...q[0]); ctx.lineTo(...q[1]); ctx.lineTo(...q[2]); ctx.closePath(); ctx.fill(); };
      const arrow = L.arrow || 'end';
      if (arrow !== 'none') head(arrowHead(c, a, 12));
      if (arrow === 'both') head(arrowHead(a, c, 12));
      ctx.restore();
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
    const ids = selIds().filter((i) => plainText(S.notes[i].text).trim() && !S.notes[i].locked);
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
    const list = CL.ids.map((id, i) => `n${i + 1}: ${plainText(S.notes[id].text).trim().replace(/\s+/g, ' ').slice(0, 400)}`).join('\n');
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
      row.append(h('div', 'cl-prev', c.notes.slice(0, 3).map((id) => '“' + plainText(S.notes[id]?.text).trim().slice(0, 50) + '”').join('  ·  ') + (c.notes.length > 3 ? '  …' : '')));
      box.append(row);
    });
    const sk = cl$('.cl-skipped');
    sk.hidden = !CL.skipped.length;
    sk.textContent = CL.skipped.length ? `Left in place (restates the question): ${CL.skipped.map((id) => '“' + plainText(S.notes[id]?.text).trim().slice(0, 40) + '”').join(', ')}` : '';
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
      u[`frames/${fid}`] = f;
      c.notes.forEach((id, k) => {
        u[`notes/${id}/x`] = Math.round(fx + pad + (k % cols) * cell); u[`notes/${id}/y`] = Math.round(fy + pad + Math.floor(k / cols) * cell);
      });
      fx += fw + gap; rowH = Math.max(rowH, fh);
    });
    closeCluster(); select(null);
    commit(u);
    toast(`Grouped ${all.length} notes into ${clusters.length} clusters`, 'Undo', undo, 20000);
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
  window.__board = { S, fit, createNote, addTemplate, select, undo, redo, hist }; // handy for debugging
}
