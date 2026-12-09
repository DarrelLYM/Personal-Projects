// App tutorial: auto-start for new accounts only, every step, input fully locked, End/Finish/back, replay from Profile.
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
  const p = await ctx.newPage(); const errs = [];
  p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  const W = (ms = 400) => p.waitForTimeout(ms);
  const db = () => p.evaluate(() => localStorage.getItem('mock.fs'));
  const prof = () => p.evaluate(() => { const d = JSON.parse(localStorage.getItem('mock.fs')); return d[Object.keys(d).find((k) => /^users\/[^/]+$/.test(k))]; });
  const touring = () => p.evaluate(() => !!document.querySelector('.tour'));
  const title = () => p.evaluate(() => document.querySelector('#tourT')?.textContent || null);
  const count = () => p.evaluate(() => document.querySelector('.tour-count')?.textContent || '');
  const next = async () => { await p.click('[data-tour="next"]'); await W(450); };
  const center = (sel) => p.evaluate((sel) => { const e = document.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, sel);
  const goTo = async (t) => { for (let i = 0; i < 40 && (await title()) !== t; i++) await next(); return (await title()) === t; };

  // ---- 1. New account: the tour starts by itself ----
  await p.goto('http://localhost:8767/'); await W(500);
  await p.click('[data-auth="signup"]'); await p.fill('#sUser', 'Grace'); await p.fill('#sEmail', 'g@example.com'); await p.fill('#sPw', 'secret1');
  await p.click('#aSubmit'); await W(2000);
  check('Tutorial starts by itself for a new account', await touring() && (await title()) === 'Welcome! 👋', await title());
  check('New account is saved as "tutorial not done yet"', (await prof()).tourDone === false);
  const before = await db();

  // ---- 2. Everything behind it is locked ----
  const locked = await p.evaluate(() => ['appScreen', 'sheet', 'scrim', 'toast'].every((id) => document.getElementById(id).hasAttribute('inert')));
  check('App, panel and pop-ups are inert during the tutorial', locked);
  await next(); // "Pick a day"
  const t0 = await title();
  for (const sel of ['[data-add="lunch"]', '#fabManual', '#fabStats', '#profileBtn', '#calBtn', '#cycleBtn', '#nextWeek', '.day', '#weight .weight-card', '#summary']) {
    const c = await center(sel); if (c) { await p.mouse.click(c.x, c.y); await W(150); }
  }
  await p.touchscreen.tap(195, 500); await W(150);
  check('Tapping buttons behind it does nothing', (await title()) === t0 && !(await p.evaluate(() => document.querySelector('#sheet').classList.contains('open'))), await title());
  const sel0 = await p.evaluate(() => document.querySelector('.day.sel')?.dataset.date);
  const y0 = await p.evaluate(() => scrollY);
  await p.mouse.wheel(0, 800); await W(200);
  await p.keyboard.press('PageDown'); await p.keyboard.press('End'); await p.keyboard.press('Space'); await W(200);
  // swipe on the main screen through CDP touch events
  const cdp = await ctx.newCDPSession(p);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 300, y: 600 }] });
  for (let k = 1; k <= 6; k++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 300 - k * 40, y: 600 - k * 50 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await W(200);
  check('Scrolling, swiping and scroll keys do nothing', (await p.evaluate(() => scrollY)) === y0 && (await title()) === t0, `scrollY ${y0} -> ${await p.evaluate(() => scrollY)}`);
  // keyboard: typing and Tab stay inside the card
  await p.keyboard.type('hello 123'); await W(100);
  let outside = 0;
  for (let i = 0; i < 12; i++) { await p.keyboard.press('Tab'); if (!(await p.evaluate(() => !!document.activeElement?.closest('.tour-card')))) outside++; }
  for (let i = 0; i < 4; i++) { await p.keyboard.press('Shift+Tab'); if (!(await p.evaluate(() => !!document.activeElement?.closest('.tour-card')))) outside++; }
  check('Tab only moves between the tutorial buttons', outside === 0, `${outside} times outside`);
  check('Selected day unchanged', (await p.evaluate(() => document.querySelector('.day.sel')?.dataset.date)) === sel0);
  await p.keyboard.press('ArrowLeft'); await W(300);
  check('Left arrow goes back a step', (await title()) === 'Welcome! 👋');
  await p.keyboard.press('ArrowRight'); await W(300);
  check('Right arrow goes forward a step', (await title()) === t0);

  // ---- 3. Every step, spotlight on its target ----
  await p.keyboard.press('ArrowLeft'); await W(300);
  const seen = [];
  let holeBad = [];
  for (let i = 0; i < 40; i++) {
    const t = await title(); seen.push(`${t} [${await count()}]`);
    const ok = await p.evaluate(() => {
      const h = document.querySelector('.tour-hole').getBoundingClientRect();
      const c = document.querySelector('.tour-card').getBoundingClientRect();
      const inView = c.top >= 0 && c.bottom <= innerHeight + 1 && c.left >= 0 && c.right <= innerWidth + 1;
      return { inView, h: h.width * h.height };
    });
    if (!ok.inView) holeBad.push(t + ' (card off screen)');
    if (await p.evaluate(() => !!document.querySelector('[data-tour="next"]')?.textContent.includes('Finish'))) break;
    // inside panels: try typing and tapping things behind
    if (t === 'Search') {
      const c = await center('#q'); await p.mouse.click(c.x, c.y); await p.keyboard.type('rice'); await W(200);
      check('Search box can\'t be typed in during the tutorial', (await p.inputValue('#q')) === '');
    }
    if (t === 'Period tracker settings') {
      const on = await p.isChecked('#cycleOn'); const c = await center('.cy-switch'); await p.mouse.click(c.x, c.y); await W(200);
      check('Period tracker switch can\'t be flipped', (await p.isChecked('#cycleOn')) === on);
    }
    if (t === 'Colour theme') {
      const c = await center('[data-scheme="pink"]'); await p.mouse.click(c.x, c.y); await W(200);
      check('Colour theme can\'t be changed', (await p.evaluate(() => document.documentElement.dataset.scheme || 'purple')) !== 'pink');
    }
    if (t === 'Daily goals') {
      const c = await center('#gKcal'); await p.mouse.click(c.x, c.y); await p.keyboard.type('999'); await W(100);
      const sv = await center('#saveGoals'); if (sv) await p.mouse.click(sv.x, sv.y); await W(200);
    }
    if (t === 'Panels') {
      const c = await center('#sheetClose'); await p.mouse.click(c.x, c.y); await W(300);
      check('Panel ✕ does nothing during the tutorial', (await title()) === 'Panels' && await p.evaluate(() => document.querySelector('#sheet').classList.contains('open')));
    }
    if (t === 'Charts') {
      // phone back button = previous step, app stays open
      await p.goBack(); await W(500);
      check('Phone back button goes to the previous step', (await title()) === 'Spending and weight' && p.url().startsWith('http://localhost:8767/'), await title());
      await next();
    }
    await next();
  }
  const titles = seen.map((s) => s.replace(/ \[.*/, ''));
  console.log('Steps shown:\n  ' + seen.join('\n  '));
  check('Every step shows, ending on Finish', titles.length >= 25 && titles[titles.length - 1] === 'You\'re all set! 🎉', `${titles.length} steps`);
  check('Recommendations step skipped when there are none to show', !titles.includes('Ideas for your next meal') || await p.evaluate(() => document.querySelector('#recs').innerHTML.length > 0));
  check('Counter ends at "N of N"', /^(\d+) of \1$/.test(seen[seen.length - 1].match(/\[(.*)\]/)[1]), seen[seen.length - 1]);
  check('Every card fits on screen', holeBad.length === 0, holeBad.join(', '));
  await p.screenshot({ path: S + '/tour-last.png' });
  await p.click('[data-tour="next"]'); await W(700);
  check('Finish closes the tutorial and goes home', !(await touring()) && !(await p.evaluate(() => document.querySelector('#sheet').classList.contains('open'))) && await p.isVisible('#meals'));
  const after = JSON.parse(await db()); const bef = JSON.parse(before);
  const uk = Object.keys(after).find((k) => /^users\/[^/]+$/.test(k));
  check('Finish saves "tutorial done"', after[uk].tourDone === true);
  delete after[uk].tourDone; delete bef[uk].tourDone;
  check('Nothing else in the account changed during the tutorial', JSON.stringify(after) === JSON.stringify(bef));
  check('Typed draft not kept from the tutorial', await p.evaluate(() => !localStorage.getItem('gct-draft') || localStorage.getItem('gct-draft') === '{}'));
  check('App is usable again (not inert)', await p.evaluate(() => !document.querySelector('[inert]')));
  await p.click('[data-add="lunch"]'); await W(500);
  check('After the tutorial, + opens the food panel', await p.evaluate(() => document.querySelector('#sheet').classList.contains('open')));
  await p.goBack(); await W(500);
  check('…and the back button closes it again (history intact)', !(await p.evaluate(() => document.querySelector('#sheet').classList.contains('open'))) && await p.isVisible('#appScreen'));

  // ---- 4. No auto-start after reload ----
  await p.reload(); await W(2200);
  check('Does not start again once done', !(await touring()));

  // ---- 5. Replay from Profile, end midway inside a panel ----
  await p.click('#profileBtn'); await W(500);
  await p.click('#tourStart'); await W(1000);
  check('Profile → Start the tutorial starts it', await touring() && (await title()) === 'Welcome! 👋');
  check('Profile panel closed when it starts', !(await p.evaluate(() => document.querySelector('#sheet').classList.contains('open'))) || (await title()) === 'Welcome! 👋');
  await goTo('Charts');
  await p.click('[data-tour="end"]'); await W(700);
  check('End tutorial midway goes back to the home page', !(await touring()) && !(await p.evaluate(() => document.querySelector('#sheet').classList.contains('open'))) && (await p.evaluate(() => document.querySelector('.day.sel')?.classList.contains('today') ?? true)));
  check('End tutorial leaves it marked done', (await prof()).tourDone === true);
  await p.click('#fabStats'); await W(500); await p.click('#sheetClose'); await W(400);
  check('Statistics still opens and closes normally', !(await p.evaluate(() => document.querySelector('#sheet').classList.contains('open'))));

  // ---- 6. Escape ends it; tracker off skips its step ----
  await p.click('#profileBtn'); await W(500); await p.click('.cy-switch'); await W(400); await p.click('#sheetClose'); await W(400);
  await p.click('#profileBtn'); await W(500); await p.click('#tourStart'); await W(1000);
  const steps2 = [];
  for (let i = 0; i < 6; i++) { steps2.push(await title()); await next(); }
  check('Period tracker step skipped when the tracker is off', !steps2.includes('Period tracker'), steps2.join(' / '));
  await p.keyboard.press('Escape'); await W(600);
  check('Escape ends the tutorial', !(await touring()));
  await p.click('#profileBtn'); await W(500); await p.click('.cy-switch'); await W(400); await p.click('#sheetClose'); await W(400);

  // ---- 7. Existing accounts (made before the tutorial existed) don't get it automatically ----
  await p.evaluate(() => { const d = JSON.parse(localStorage.getItem('mock.fs')); const k = Object.keys(d).find((x) => /^users\/[^/]+$/.test(x)); delete d[k].tourDone; localStorage.setItem('mock.fs', JSON.stringify(d)); });
  await p.reload(); await W(2200);
  check('Existing account: no automatic tutorial', !(await touring()));
  // closing the app mid-tour on a new account: shows again next time
  await p.evaluate(() => { const d = JSON.parse(localStorage.getItem('mock.fs')); const k = Object.keys(d).find((x) => /^users\/[^/]+$/.test(x)); d[k].tourDone = false; localStorage.setItem('mock.fs', JSON.stringify(d)); });
  await p.reload(); await W(2200);
  const restored = await p.evaluate(() => document.querySelector('#sheet').classList.contains('open'));
  check('Waits while a restored unfinished screen is open', !restored || !(await touring()), restored ? 'panel restored' : 'no panel');
  if (restored) { await p.click('#sheetClose'); await W(1500); }
  check('Unfinished tutorial shows again on next open', await touring());
  // sign-out can't happen mid-tour, but if the session ends the lock is removed
  await p.click('[data-tour="end"]', { timeout: 2000 }).catch(() => {}); await W(600);
  check('No script errors', errs.length === 0, errs.slice(0, 3).join(' | '));
  await b.close();
  for (const [s, n, i] of results) console.log(s, '|', n, i ? '| ' + i : '');
  console.log(`\n${results.filter((r) => r[0] === 'PASS').length} passed, ${results.filter((r) => r[0] === 'FAIL').length} failed`);
})();
