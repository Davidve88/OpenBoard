// Test-only stand-in for Firebase: shares one tree across tabs via localStorage.
const KEY = 'mockdb';
let tree = JSON.parse(localStorage.getItem(KEY) || '{}');
const listeners = new Set();
const parts = (p) => p.split('/').filter(Boolean);
const clone = (v) => (v === undefined ? null : JSON.parse(JSON.stringify(v)));

function getAt(path) {
  let n = tree;
  for (const p of parts(path)) { if (n == null || typeof n !== 'object') return null; n = n[p]; }
  return n === undefined ? null : n;
}
function setAt(path, val) {
  const ps = parts(path);
  if (!ps.length) { tree = val || {}; return; }
  let n = tree; const chain = [];
  for (const p of ps.slice(0, -1)) {
    if (typeof n[p] !== 'object' || n[p] === null) n[p] = {};
    chain.push([n, p]); n = n[p];
  }
  const last = ps[ps.length - 1];
  if (val === null || val === undefined) {
    delete n[last];
    for (let i = chain.length - 1; i >= 0; i--) {
      const [parent, k] = chain[i];
      if (Object.keys(parent[k]).length === 0) delete parent[k]; else break;
    }
  } else n[last] = clone(val);
}
function notify() {
  for (const l of [...listeners]) {
    const v = JSON.stringify(getAt(l.path));
    if (v !== l.last) { l.last = v; l.cb(snap(l.path, JSON.parse(v))); }
  }
}
function commit() { localStorage.setItem(KEY, JSON.stringify(tree)); notify(); }
window.addEventListener('storage', (e) => {
  if (e.key === KEY) { tree = JSON.parse(e.newValue || '{}'); notify(); }
});
const snap = (path, v) => ({ val: () => clone(v), exists: () => v !== null, key: parts(path).pop() });

export const initializeApp = (cfg) => ({ cfg });
export const getAuth = () => ({});
export async function signInAnonymously() {
  let uid = sessionStorage.getItem('mockuid');
  if (!uid) { uid = 'u' + Math.random().toString(36).slice(2, 10); sessionStorage.setItem('mockuid', uid); }
  return { user: { uid } };
}
export const getDatabase = () => ({});
export const ref = (db, path = '') => ({ path, key: parts(path).pop() || null });
export function onValue(r, cb) {
  if (r.path.startsWith('.info')) { setTimeout(() => cb(snap(r.path, 0))); return () => {}; }
  const l = { path: r.path, cb, last: undefined };
  listeners.add(l);
  setTimeout(() => { if (listeners.has(l)) { l.last = JSON.stringify(getAt(l.path)); cb(snap(l.path, getAt(l.path))); } });
  return () => listeners.delete(l);
}
export async function set(r, v) { setAt(r.path, v); commit(); }
export async function update(r, obj) {
  for (const [k, v] of Object.entries(obj)) setAt(r.path + '/' + k, v);
  commit();
}
export async function remove(r) { setAt(r.path, null); commit(); }
export function push(r) {
  const key = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  return ref(null, r.path + '/' + key);
}
const onLeave = [];
window.addEventListener('pagehide', () => { onLeave.forEach((f) => f()); commit(); });
export function onDisconnect(r) {
  return { remove: async () => { onLeave.push(() => setAt(r.path, null)); } };
}
export const serverTimestamp = () => Date.now();
