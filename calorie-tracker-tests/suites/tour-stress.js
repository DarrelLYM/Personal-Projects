// Tutorial stress: rapid taps, double start, held keys, offline, desktop keyboard.
const { chromium, devices } = require('playwright');
const fs = require('fs');
const S = process.argv[2];
const results = [];
const check = (name, ok, info = '') => results.push([ok ? 'PASS' : 'FAIL', name, info]);
(async () => {
  const b = await chromium.launch();
  for (const dev of ['phone', 'desktop']) {
    const ctx = await b.newContext(dev === 'phone' ? { ...devices['Pixel 7'] } : { viewport: { width: 1280, height: 900 } });
    await ctx.route('https://www.gstatic.com/firebasejs/10.12.2/*', (r) => r.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(S + '/mock/' + r.request().url().split('/').pop(), 'utf8') }));
    await ctx.route('**/firebase-config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: 'self.FIREBASE_CONFIG={apiKey:"test",projectId:"demo"};self.FIREBASE_VAPID_KEY="BTest";' }));
    const p = await ctx.newPage(); const errs = [];
    p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
    const W = (ms = 400) => p.waitForTimeout(ms);
    const tours = () => p.evaluate(() => document.querySelectorAll('.tour').length);
    const title = () => p.evaluate(() => document.querySelector('#tourT')?.textContent || null);
    await p.goto('http://localhost:8767/'); await W(500);
    await p.click('[data-auth="signup"]'); await p.fill('#sUser', 'Grace'); await p.fill('#sEmail', 'g@example.com'); await p.fill('#sPw', 'secret1');
    await p.click('#aSubmit'); await W(2000);
    // rapid Next taps
    for (let i = 0; i < 12; i++) await p.click('[data-tour="next"]', { delay: 0 });
    await W(500);
    check(`${dev}: rapid Next taps land on a real step, one tour only`, !!(await title()) && (await tours()) === 1, await title());
    // rapid Back taps past the start
    for (let i = 0; i < 20; i++) { const bb = await p.$('[data-tour="back"]'); if (!bb) break; await bb.click({ delay: 0 }); }
    await W(400);
    check(`${dev}: Back stops at the first step`, (await title()) === 'Welcome! 👋');
    // many back-button presses
    for (let i = 0; i < 5; i++) { await p.goBack().catch(() => {}); await W(150); }
    check(`${dev}: repeated phone back keeps the app open`, (await title()) === 'Welcome! 👋' && p.url().startsWith('http://localhost:8767/'));
    // held Enter (key repeat) moves at most one step per press
    await p.focus('[data-tour="next"]');
    await p.keyboard.down('Enter'); for (let i = 0; i < 5; i++) await p.keyboard.down('Enter'); await p.keyboard.up('Enter'); await W(300);
    check(`${dev}: holding Enter moves one step`, (await title()) === 'Pick a day', await title());
    await p.keyboard.press('Space'); await W(300);
    check(`${dev}: Space on the focused button moves one step`, (await title()) === 'Calendar', await title());
    // offline: end, then come back online — "done" still saved
    await ctx.setOffline(true);
    await p.keyboard.press('Escape'); await W(600);
    check(`${dev}: ends while offline`, (await tours()) === 0 && await p.evaluate(() => !document.querySelector('[inert]')));
    await ctx.setOffline(false); await W(500);
    // double-tap Start the tutorial
    await p.click('#profileBtn'); await W(500);
    await p.evaluate(() => { const b = document.querySelector('#tourStart'); b.click(); b.click(); b.click(); });
    await W(1200);
    check(`${dev}: triple-tapping Start opens one tour`, (await tours()) === 1 && (await title()) === 'Welcome! 👋');
    // jump into a panel step then End: home, nothing open, back still works normally after
    for (let i = 0; i < 16; i++) { await p.click('[data-tour="next"]'); await W(120); }
    await W(400);
    await p.click('[data-tour="end"]'); await W(800);
    check(`${dev}: End from inside a panel closes everything`, (await tours()) === 0 && !(await p.evaluate(() => document.querySelector('#sheet').classList.contains('open'))));
    await p.click('#profileBtn'); await W(500); await p.click('[data-act="notifications"]'); await W(400);
    await p.goBack(); await W(400);
    const t1 = await p.innerText('#sheetTitle');
    await p.goBack(); await W(400);
    check(`${dev}: back button steps through panels normally afterwards`, t1 === 'Profile' && !(await p.evaluate(() => document.querySelector('#sheet').classList.contains('open'))) && p.url().startsWith('http://localhost:8767/'), t1);
    const prof = await p.evaluate(() => { const d = JSON.parse(localStorage.getItem('mock.fs')); return d[Object.keys(d).find((k) => /^users\/[^/]+$/.test(k))]; });
    check(`${dev}: tutorial marked done`, prof.tourDone === true);
    check(`${dev}: no script errors`, errs.length === 0, errs.slice(0, 3).join(' | '));
    await ctx.close();
  }
  await b.close();
  for (const [s, n, i] of results) console.log(s, '|', n, i ? '| ' + i : '');
  console.log(`\n${results.filter((r) => r[0] === 'PASS').length} passed, ${results.filter((r) => r[0] === 'FAIL').length} failed`);
})();
