// Account deletion and period reset must only touch the account doing it.
const { chromium, devices } = require('playwright');
const fs = require('fs');
const S = process.argv[2];
const results = [];
const check = (name, ok, info = '') => results.push([ok ? 'PASS' : 'FAIL', name, info]);
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['iPhone 13'] });
  await ctx.route('https://www.gstatic.com/firebasejs/10.12.2/*', (r) => r.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(S + '/mock/' + r.request().url().split('/').pop(), 'utf8') }));
  await ctx.route('**/firebase-config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: 'self.FIREBASE_CONFIG={apiKey:"test",projectId:"demo"};self.FIREBASE_VAPID_KEY="BTest";' }));
  await ctx.addInitScript(() => { new MutationObserver(() => document.querySelector('[data-tour="end"]')?.click()).observe(document, { childList: true, subtree: true }); }); // older tests: skip the new-account tutorial
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  const W = (ms = 400) => p.waitForTimeout(ms);
  const db = () => p.evaluate(() => JSON.parse(localStorage.getItem('mock.fs')));
  const auth = () => p.evaluate(() => JSON.parse(localStorage.getItem('mock.auth')));
  const uidOf = async (email) => Object.entries((await auth()).users).find(([, u]) => u.email === email)?.[0];
  const keysOf = async (uid) => Object.keys(await db()).filter((k) => k === `users/${uid}` || k.startsWith(`users/${uid}/`));

  async function makeAccount(user, email, food) {
    await p.goto('http://localhost:8767/'); await W(600);
    if (await p.isVisible('#appScreen')) { await p.click('#profileBtn'); await W(); await p.click('#signOutBtn'); await W(800); }
    await p.click('[data-auth="signup"]'); await p.fill('#sUser', user); await p.fill('#sEmail', email); await p.fill('#sPw', 'secret1');
    await p.click('#aSubmit'); await W(900);
    await p.click('[data-add="lunch"]'); await W(); await p.click('[data-act="quick"]'); await W();
    await p.fill('#qaKcal', '500'); await p.fill('#qaName', food); await p.fill('#qaPrice', '6'); await p.click('#qaAdd'); await W(600);
    await p.click('[data-act-main=weight]'); await W(); await p.fill('#wAm', user === 'Grace' ? '55.5' : '70.5'); await p.click('#wSave'); await W(500);
    const uid = await uidOf(email);
    // periods, a daily period log and an older month of food (so there are several month and summary docs)
    await p.evaluate(({ uid, food }) => {
      const d = JSON.parse(localStorage.getItem('mock.fs'));
      d[`users/${uid}`].cycle = { starts: ['2026-10-05', '2026-11-02'], ends: { '2026-10-05': '2026-10-09' } };
      d[`users/${uid}/months/2026-10`] = { month: '2026-10', days: { '2026-10-06': { breakfast: [{ id: 'x' + uid, name: food + ' (Oct)', kcal: 300, qty: 1 }], lunch: [], dinner: [], supper: [], cy: { f: 'heavy', s: ['cramps'], m: [] } } } };
      localStorage.setItem('mock.fs', JSON.stringify(d));
    }, { uid, food });
    await p.reload(); await W(1500); // summaries get built for the older month too
    return uid;
  }

  const grace = await makeAccount('Grace', 'grace@example.com', 'Grace salad');
  const darrel = await makeAccount('Darrel', 'darrel@example.com', 'Darrel burger');
  const graceBefore = JSON.stringify(Object.fromEntries((await keysOf(grace)).map((k) => [k, null])));
  const graceDocs = Object.fromEntries(Object.entries(await db()).filter(([k]) => k === `users/${grace}` || k.startsWith(`users/${grace}/`)));
  check('Both accounts have their own data', (await keysOf(grace)).length >= 4 && (await keysOf(darrel)).length >= 4, `Grace ${(await keysOf(grace)).length} docs, Darrel ${(await keysOf(darrel)).length} docs`);

  // ---- Darrel resets his period tracker ----
  await p.click('#profileBtn'); await W(); await p.click('#cyResetAll'); await W(); await p.click('#rsSend'); await W(500);
  let link = await p.evaluate(() => window.__signInLink);
  check('Reset link goes to Darrel\'s own email', link.email === 'darrel@example.com', link.email);
  await p.goto(link.url + '&oobCode=r'); await W(900); await p.click('#rfGo'); await W(900);
  await p.click('#rcGo'); await W(400); await p.click('[data-cf="yes"]'); await W(1500);
  let d = await db();
  check('Reset cleared Darrel\'s period data', JSON.stringify(d[`users/${darrel}`].cycle) === '{}' && !JSON.stringify(d[`users/${darrel}/months/2026-10`]).includes('"cy"'));
  check('Reset kept Darrel\'s food and weight', JSON.stringify(d[`users/${darrel}/months/2026-10`]).includes('Darrel burger (Oct)') && JSON.stringify(d[`users/${darrel}/months/2026-12`]).includes('70.5'));
  check('Reset did not touch Grace at all', JSON.stringify(d[`users/${grace}`].cycle) === JSON.stringify(graceDocs[`users/${grace}`].cycle) && JSON.stringify(d[`users/${grace}/months/2026-10`]) === JSON.stringify(graceDocs[`users/${grace}/months/2026-10`]));
  await p.click('#rcDone'); await W(1200);

  // ---- Darrel deletes his account ----
  await p.click('#profileBtn'); await W(); await p.click('[data-act="delete-account"]'); await W(); await p.click('#delSend'); await W(500);
  link = await p.evaluate(() => window.__signInLink);
  check('Delete link goes to Darrel\'s own email', link.email === 'darrel@example.com');
  // Sign in as Grace on this device, then open Darrel's link here
  await p.goto('http://localhost:8767/'); await W(800);
  await p.click('#profileBtn'); await W(); await p.click('#signOutBtn'); await W(800);
  await p.fill('#aLogin', 'grace'); await p.fill('#aPw', 'secret1'); await p.click('#aSubmit'); await W(1200);
  check('Grace is signed in on the device when Darrel\'s link is opened', /Grace/.test(await p.innerText('#title')));
  await p.goto(link.url + '&oobCode=d'); await W(900);
  await p.fill('#dfEmail', 'grace@example.com'); await p.click('#dfGo'); await W(700);
  check('Typing Grace\'s email into Darrel\'s link is refused', /doesn't match/.test(await p.innerText('#dfMsg')), await p.innerText('#dfMsg'));
  // Second layer: even if the email check were bypassed, the app's own check refuses.
  await p.evaluate(() => localStorage.setItem('mock.lenientLinks', '1'));
  await p.fill('#dfEmail', 'grace@example.com'); await p.click('#dfGo'); await W(900);
  check('App refuses a link meant for another account', /different account/.test(await p.innerText('#authCard')), (await p.innerText('#authCard')).replace(/\s+/g, ' ').slice(0, 70));
  check('Nothing of Grace\'s was deleted', JSON.stringify(Object.fromEntries(Object.entries(await db()).filter(([k]) => k === `users/${grace}` || k.startsWith(`users/${grace}/`)))) === JSON.stringify(graceDocs) && !!(await auth()).users[grace]);
  await p.evaluate(() => localStorage.removeItem('mock.lenientLinks'));
  await p.goto(link.url + '&oobCode=d2'); await W(900);
  await p.fill('#dfEmail', 'darrel@example.com'); await p.click('#dfGo'); await W(900);
  check('Delete screen names Darrel', /Delete Darrel\?/.test(await p.innerText('#authCard')));
  await p.click('#dcDelete'); await W(300); await p.click('#dcDelete'); await W(2000);
  check('Deletion finishes', /Account deleted/.test(await p.innerText('#authCard')), (await p.innerText('#authCard')).replace(/\s+/g, ' ').slice(0, 80));

  d = await db();
  const a = await auth();
  const darrelLeft = Object.keys(d).filter((k) => k.includes(darrel));
  check('Darrel\'s profile, food log, weights and summaries are all gone', darrelLeft.length === 0, darrelLeft.join(', '));
  check('Darrel\'s username is freed', !d['usernames/darrel']);
  check('Darrel\'s login is gone', !a.users[darrel]);
  const graceAfter = Object.fromEntries(Object.entries(d).filter(([k]) => k === `users/${grace}` || k.startsWith(`users/${grace}/`)));
  check('Every one of Grace\'s documents is unchanged', JSON.stringify(graceAfter) === JSON.stringify(graceDocs), `${Object.keys(graceAfter).length} vs ${Object.keys(graceDocs).length} docs`);
  check('Grace\'s username and login are intact', d['usernames/grace']?.uid === grace && !!a.users[grace]);

  // ---- Grace can still sign in and see everything ----
  await p.click('#dcDone'); await W(900);
  await p.fill('#aLogin', 'grace'); await p.fill('#aPw', 'secret1'); await p.click('#aSubmit'); await W(1200);
  check('Grace signs in with her username', await p.isVisible('#appScreen'));
  check('Grace sees her food and weight', /Grace salad/.test(await p.innerText('#meals')) && /55\.5/.test(await p.innerText('#weight')));
  await p.click('#cycleBtn'); await W(700);
  check('Grace\'s period tracker is untouched', /Day/.test(await p.innerText('#cyHead')) && !(await p.innerText('#cyHead')).includes('Log the first day'));
  await p.click('#sheetClose'); await W();
  // ---- The deleted account can't sign in, and the name can be reused ----
  await p.click('#profileBtn'); await W(); await p.click('#signOutBtn'); await W(800);
  await p.fill('#aLogin', 'darrel'); await p.fill('#aPw', 'secret1'); await p.click('#aSubmit'); await W(800);
  check('Deleted account can no longer sign in', await p.isVisible('#authScreen') && /wrong|username or password/i.test(await p.innerText('#authCard')));
  await p.click('[data-auth="signup"]'); await p.fill('#sUser', 'Darrel'); await p.fill('#sEmail', 'darrel@example.com'); await p.fill('#sPw', 'secret2'); await p.click('#aSubmit'); await W(1000);
  check('The same username and email can sign up again, starting empty', await p.isVisible('#appScreen') && (await p.$$('.swipe-row')).length === 0);
  check('No script errors', errs.length === 0, errs.slice(0, 3).join(' | '));
  await b.close();
  for (const [s, n, i] of results) console.log(s, '|', n, i ? '| ' + i : '');
  console.log(`\n${results.filter((r) => r[0] === 'PASS').length} passed, ${results.filter((r) => r[0] === 'FAIL').length} failed`);
})();
