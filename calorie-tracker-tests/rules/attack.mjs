// Simulated outsider attacks against the app's real firestore.rules, on a local emulator only.
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, deleteDoc, collection, getDocs, collectionGroup, query, where } from 'firebase/firestore';
import fs from 'fs';

const env = await initializeTestEnvironment({ projectId: 'demo-attack', firestore: { rules: fs.readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8085 } });
// Seed a victim account the way the app does.
await env.withSecurityRulesDisabled(async (c) => {
  const db = c.firestore();
  await setDoc(doc(db, 'users/graceUID'), { username: 'Grace', email: 'grace@example.com', cycle: { starts: ['2026-11-02'] }, photo: '' });
  await setDoc(doc(db, 'users/graceUID/months/2026-12'), { days: { '2026-12-01': { lunch: [{ name: 'Salad', kcal: 300 }] } } });
  await setDoc(doc(db, 'usernames/grace'), { uid: 'graceUID', email: 'grace@example.com' }); // old-format record
  await setDoc(doc(db, 'usernames/darrel'), { uid: 'darrelUID' }); // new-format record
});
const anon = env.unauthenticatedContext().firestore();
const atk = env.authenticatedContext('attackerUID', { email: 'evil@example.com' }).firestore();
const out = [];
const t = async (name, expect, fn) => {
  let res;
  try { await (expect === 'blocked' ? assertFails(fn()) : assertSucceeds(fn())); res = expect === 'blocked' ? 'BLOCKED' : 'ALLOWED'; }
  catch { res = expect === 'blocked' ? 'ALLOWED (!)' : 'BLOCKED (!)'; }
  out.push([res, name]);
};
const B = 'blocked', A = 'allowed';
// Reading someone else's data
await t('Signed-out visitor reads Grace\'s profile', B, () => getDoc(doc(anon, 'users/graceUID')));
await t('Attacker account reads Grace\'s profile (period data, email, photo)', B, () => getDoc(doc(atk, 'users/graceUID')));
await t('Attacker reads Grace\'s food log', B, () => getDoc(doc(atk, 'users/graceUID/months/2026-12')));
await t('Attacker lists every user', B, () => getDocs(collection(atk, 'users')));
await t('Attacker lists Grace\'s months', B, () => getDocs(collection(atk, 'users/graceUID/months')));
await t('Attacker searches all food logs at once (collection-group query)', B, () => getDocs(collectionGroup(atk, 'months')));
await t('Attacker searches users by email', B, () => getDocs(query(collection(atk, 'users'), where('email', '==', 'grace@example.com'))));
// Changing someone else's data
await t('Attacker overwrites Grace\'s profile', B, () => setDoc(doc(atk, 'users/graceUID'), { username: 'hacked' }));
await t('Attacker edits one field of Grace\'s profile', B, () => updateDoc(doc(atk, 'users/graceUID'), { 'goals.kcal': 1 }));
await t('Attacker deletes Grace\'s food log', B, () => deleteDoc(doc(atk, 'users/graceUID/months/2026-12')));
await t('Attacker adds a fake food entry to Grace\'s day', B, () => setDoc(doc(atk, 'users/graceUID/months/2026-12'), { days: {} }, { merge: true }));
await t('Signed-out visitor writes anything', B, () => setDoc(doc(anon, 'users/x'), { a: 1 }));
await t('Attacker creates a new top-level collection', B, () => setDoc(doc(atk, 'evil/doc'), { a: 1 }));
await t('Attacker writes a hidden sub-collection under own account', B, () => setDoc(doc(atk, 'users/attackerUID/secret/x'), { a: 1 }));
// Username hijacking
await t('Username lookup: anyone can check a username (needed for username sign-in)', A, () => getDoc(doc(anon, 'usernames/grace')));
const graceApp = env.authenticatedContext('graceUID', { email: 'grace@example.com' }).firestore();
await t('Grace\'s app updates her own record\'s email', A, () => setDoc(doc(graceApp, 'usernames/grace'), { uid: 'graceUID', email: 'grace@example.com' }));
await t('Signing up a new username with uid + email', A, () => setDoc(doc(atk, 'usernames/newname'), { uid: 'attackerUID', email: 'evil@example.com' }));
await t('Attacker lists all usernames', B, () => getDocs(collection(atk, 'usernames')));
await t('Attacker takes over username "grace" (point it at own account)', B, () => setDoc(doc(atk, 'usernames/grace'), { uid: 'attackerUID' }));
await t('Attacker redirects "grace" to own email (phishing sign-in)', B, () => updateDoc(doc(atk, 'usernames/grace'), { email: 'evil@example.com' }));
await t('Attacker deletes username "grace"', B, () => deleteDoc(doc(atk, 'usernames/grace')));
await t('Attacker registers a username that points at Grace\'s account', B, () => setDoc(doc(atk, 'usernames/grace2'), { uid: 'graceUID', email: 'grace@example.com' }));
await t('Attacker adds extra fields to a username record', B, () => setDoc(doc(atk, 'usernames/evil'), { uid: 'attackerUID', email: 'e@x.com', admin: true }));
// Abuse of the free quota with the attacker's own account
await t('Attacker claims many spare usernames for one account (squatting)', A, () => Promise.all(['grace_', 'gracee', 'gr4ce', 'darrel_'].map((n) => setDoc(doc(atk, 'usernames/' + n), { uid: 'attackerUID' }))));
await t('Attacker writes an ~900 KB junk document into own account', A, () => setDoc(doc(atk, 'users/attackerUID/months/2026-12'), { junk: 'x'.repeat(900_000) }));
await t('Attacker creates months with made-up names (unlimited documents)', A, () => Promise.all([...Array(20)].map((_, i) => setDoc(doc(atk, `users/attackerUID/months/junk${i}`), { junk: 'x'.repeat(10_000) }))));
await t('Attacker points own username at Grace\'s email (sign-in still needs Grace\'s password)', A, () => setDoc(doc(atk, 'usernames/evil2'), { uid: 'attackerUID', email: 'grace@example.com' }));
// Victim data still intact?
await env.withSecurityRulesDisabled(async (c) => {
  const db = c.firestore();
  const p = (await getDoc(doc(db, 'users/graceUID'))).data();
  const u = (await getDoc(doc(db, 'usernames/grace'))).data();
  out.push([p.username === 'Grace' && u.uid === 'graceUID' ? 'INTACT' : 'CHANGED (!)', 'Grace\'s profile and username after all attacks']);
});
for (const [r, n] of out) console.log(r.padEnd(12), n);
await env.cleanup();
process.exit(0);
