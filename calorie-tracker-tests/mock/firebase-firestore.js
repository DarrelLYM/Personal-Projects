const KEY = "mock.fs";
const data = JSON.parse(localStorage.getItem(KEY) || "{}");
const listeners = new Set();
const persist = () => { localStorage.setItem(KEY, JSON.stringify(data)); setTimeout(() => listeners.forEach((l) => l()), 0); };
const clone = (v) => JSON.parse(JSON.stringify(v));
const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
const DEL = "__mock_delete_field__";
export function deleteField() { return DEL; }
const merge = (a, b) => { const o = { ...a }; for (const [k, v] of Object.entries(b)) { if (v === DEL) { delete o[k]; continue; } o[k] = isObj(v) && isObj(o[k]) ? merge(o[k], v) : v; } return o; };
const snap = (path) => ({ id: path.split("/").pop(), exists: () => path in data, data: () => (path in data ? clone(data[path]) : undefined), metadata: { fromCache: false, hasPendingWrites: false } });
export const persistentLocalCache = () => ({}); export const persistentMultipleTabManager = () => ({});
export function initializeFirestore() { return {}; } export function getFirestore() { return {}; }
export function doc(db, path) { return { path }; }
export function collection(db, path) { return { path }; }
export function where(f, op, v) { return { f, op, v }; }
export function query(c, ...w) { return { path: c.path, w }; }
export async function getDoc(ref) { window.__reads = (window.__reads || 0) + 1; return snap(ref.path); }
export async function setDoc(ref, v, opts) {
  if (opts?.mergeFields) { data[ref.path] = { ...(data[ref.path] || {}) }; for (const f of opts.mergeFields) data[ref.path][f] = clone(v[f]); }
  else data[ref.path] = opts?.merge && data[ref.path] ? merge(data[ref.path], clone(v)) : clone(v);
  persist();
}
export async function deleteDoc(ref) { delete data[ref.path]; persist(); }
export async function getDocs(q) {
  const depth = q.path.split("/").length + 1;
  const docs = Object.keys(data).filter((p) => p.startsWith(q.path + "/") && p.split("/").length === depth).sort()
    .filter((p) => (q.w || []).every(({ f, op, v }) => op === ">=" ? data[p][f] >= v : op === "<=" ? data[p][f] <= v : op === "==" ? data[p][f] === v : true)).map(snap);
  window.__bytes = (window.__bytes || 0) + docs.reduce((n, d) => n + JSON.stringify(d.data()).length, 0);
  return { docs };
}
export function onSnapshot(ref, next) { const l = () => next(snap(ref.path)); listeners.add(l); setTimeout(l, 0); return () => listeners.delete(l); }
