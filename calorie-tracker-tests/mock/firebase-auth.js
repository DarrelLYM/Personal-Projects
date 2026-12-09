const KEY = "mock.auth";
const load = () => JSON.parse(localStorage.getItem(KEY) || '{"users":{},"current":null}');
const save = (s) => localStorage.setItem(KEY, JSON.stringify(s));
const listeners = new Set();
const auth = { currentUser: null };
const emit = () => listeners.forEach((l) => l(auth.currentUser));
export function getAuth() { const s = load(); auth.currentUser = s.current ? { uid: s.current, email: s.users[s.current]?.email } : null; return auth; }
export function onAuthStateChanged(a, cb) { listeners.add(cb); setTimeout(() => cb(auth.currentUser), 0); return () => listeners.delete(cb); }
const err = (code) => Object.assign(new Error(code), { code });
export async function createUserWithEmailAndPassword(a, email, pw) {
  const s = load();
  if (Object.values(s.users).some((u) => u.email === email)) throw err("auth/email-already-in-use");
  if (pw.length < 6) throw err("auth/weak-password");
  const uid = "u" + Math.random().toString(36).slice(2, 10);
  s.users[uid] = { email, pw }; s.current = uid; save(s);
  auth.currentUser = { uid, email }; emit();
  return { user: auth.currentUser };
}
export async function signInWithEmailAndPassword(a, email, pw) {
  const s = load();
  const uid = Object.keys(s.users).find((k) => s.users[k].email === email && s.users[k].pw === pw);
  if (!uid) throw err("auth/invalid-credential");
  s.current = uid; save(s); auth.currentUser = { uid, email }; emit();
  return { user: auth.currentUser };
}
export async function signOut() { const s = load(); s.current = null; save(s); auth.currentUser = null; emit(); }
export async function sendPasswordResetEmail(a, email, settings) { window.__resetSent = (window.__resetSent || []).concat([email]); }
export const EmailAuthProvider = { credential: (email, pw) => ({ email, pw }) };
export async function reauthenticateWithCredential(user, cred) {
  const s = load();
  if (s.users[user.uid]?.pw !== cred.pw) throw err("auth/invalid-credential");
  return { user };
}
export async function verifyBeforeUpdateEmail(user, newEmail, settings) { window.__emailChange = { uid: user.uid, newEmail, url: settings?.url }; }
// test helper: apply the pending email change as if the link was clicked
window.__applyEmailChange = () => { const s = load(); const c = window.__emailChange; s.users[c.uid].email = c.newEmail; s.current = null; save(s); };
export async function sendSignInLinkToEmail(a, email, settings) { window.__signInLink = { email, url: settings.url, inApp: settings.handleCodeInApp }; localStorage.setItem("mock.linkEmail", email); }
export function isSignInWithEmailLink(a, href) { return href.includes("oobCode="); }
export async function signInWithEmailLink(a, email, href) {
  const s = load();
  // Like Firebase: a link only works with the email it was sent to (tests can switch this off with mock.lenientLinks).
  if (!localStorage.getItem("mock.lenientLinks") && localStorage.getItem("mock.linkEmail") && localStorage.getItem("mock.linkEmail") !== email) throw err("auth/invalid-email");
  const uid = Object.keys(s.users).find((k) => s.users[k].email === email);
  if (!uid) throw err("auth/invalid-email");
  s.current = uid; save(s); auth.currentUser = { uid, email }; emit();
  return { user: auth.currentUser };
}
export async function deleteUser(user) { const s = load(); delete s.users[user.uid]; s.current = null; save(s); auth.currentUser = null; emit(); }
