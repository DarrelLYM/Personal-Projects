// Random rapid food logging actions, then checks the screen matches storage and totals add up.
const { chromium, devices } = require('playwright');
const fs = require('fs');
const S = process.argv[2];
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['iPhone 13'] });
  await ctx.route('https://www.gstatic.com/firebasejs/10.12.2/*', (r) => r.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(S + '/mock/' + r.request().url().split('/').pop(), 'utf8') }));
  await ctx.route('**/firebase-config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: 'self.FIREBASE_CONFIG={apiKey:"test",projectId:"demo"};self.FIREBASE_VAPID_KEY="BTest";' }));
  await ctx.addInitScript(() => { new MutationObserver(() => document.querySelector('[data-tour="end"]')?.click()).observe(document, { childList: true, subtree: true }); }); // older tests: skip the new-account tutorial
  const p = await ctx.newPage(); const errs = [];
  p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await p.goto('http://localhost:8767/'); await p.waitForTimeout(500);
  await p.click('[data-auth="signup"]'); await p.fill('#sUser', 'Grace'); await p.fill('#sEmail', 'g@example.com'); await p.fill('#sPw', 'secret1');
  await p.click('#aSubmit'); await p.waitForTimeout(900);
  const cdp = await ctx.newCDPSession(p);
  let seed = 11; const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  const meals = ['breakfast', 'lunch', 'dinner', 'supper'];
  const close = async () => { if (await p.evaluate(() => document.querySelector('#sheet').classList.contains('open'))) { await p.click('#sheetClose', { timeout: 1500 }); } };
  let actions = 0;
  for (let i = 0; i < 160; i++) {
    const r = rnd(12);
    try {
      await close();
      if (r < 4) { // quick add
        await p.click(`[data-add="${meals[rnd(4)]}"]`, { timeout: 1500 }); await p.click('[data-act="quick"]', { timeout: 1500 });
        await p.fill('#qaKcal', String(50 + rnd(900))); await p.fill('#qaName', 'Item ' + i); if (rnd(2)) await p.fill('#qaPrice', String(rnd(20))); await p.click('#qaAdd', { timeout: 1500 });
      } else if (r < 6) { // search add
        await p.click(`[data-add="${meals[rnd(4)]}"]`, { timeout: 1500 }); await p.fill('#q', ['rice', 'kopi', 'mcspicy', 'burrito', 'milo'][rnd(5)]); await p.waitForTimeout(250);
        await p.click('[data-pick="0"]', { timeout: 1500 }); await p.click('#addBtn', { timeout: 1500 });
      } else if (r < 8) { // swipe delete, maybe undo
        const rows = await p.$$('.swipe-row'); if (!rows.length) continue;
        const row = rows[rnd(rows.length)]; await row.scrollIntoViewIfNeeded(); const bx = await row.boundingBox();
        const y = bx.y + bx.height / 2, x0 = bx.x + bx.width - 20;
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y }] });
        for (let k = 1; k <= 6; k++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 - bx.width * 0.7 * k / 6, y }] });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await p.waitForTimeout(250);
        if (rnd(2)) await p.click('#toast button', { timeout: 800 }).catch(() => {});
      } else if (r === 8) { // edit
        const rows = await p.$$('.swipe-row .e-edit'); if (!rows.length) continue;
        await rows[rnd(rows.length)].click({ timeout: 1500 }); await p.fill('#eKcal', String(rnd(1000))); if (rnd(2)) await p.click(`[data-meal="${meals[rnd(4)]}"]`); await p.click('#eSave', { timeout: 1500 });
      } else if (r === 9) { // change day
        await p.click(rnd(2) ? '#prevWeek' : '#nextWeek', { timeout: 1500 }); const days = await p.$$('.day'); await days[rnd(7)].click();
      } else if (r === 10) { // back to today, copy yesterday if offered
        const pill = await p.$('#todayPill:not([hidden])'); if (pill) await pill.click(); const cp = await p.$('[data-copyday]'); if (cp) await cp.click();
      } else { // weight
        await p.click('[data-act-main=weight]', { timeout: 1500 }); await p.fill('#wAm', String(50 + rnd(30))); await p.click('#wSave', { timeout: 1500 });
      }
      actions++;
    } catch (e) { /* a missing element just skips this action */ }
  }
  await p.waitForTimeout(1500);
  // compare every day's entries on screen vs storage, for days in this week window
  const shown = await p.evaluate(() => ({ date: document.querySelector('.day.sel')?.dataset.date, names: [...document.querySelectorAll('.swipe-row .e-name')].map((e) => e.textContent).sort(), kcal: document.querySelector('#bars .bar .lbl b')?.parentElement.textContent }));
  const stored = await p.evaluate((date) => { const d = JSON.parse(localStorage.getItem('mock.fs')); const k = Object.keys(d).find((x) => x.endsWith('/months/' + date.slice(0, 7))); const day = d[k]?.days?.[date] || {}; const all = ['breakfast', 'lunch', 'dinner', 'supper'].flatMap((m) => day[m] || []); return { names: all.map((e) => e.name).sort(), kcal: Math.round(all.reduce((s, e) => s + (e.kcal || 0) * (e.qty || 1), 0)), ids: all.map((e) => e.id) }; }, shown.date);
  console.log('actions done:', actions, '| selected day', shown.date);
  console.log('screen = storage:', JSON.stringify(shown.names) === JSON.stringify(stored.names), `(${shown.names.length} items)`);
  console.log('calorie bar matches stored total:', shown.kcal.replace(/\D/g, '') === String(stored.kcal), shown.kcal, stored.kcal);
  console.log('duplicate entry ids:', stored.ids.length - new Set(stored.ids).size);
  await p.reload(); await p.waitForTimeout(1200);
  await p.click(`[data-date="${shown.date}"]`).catch(() => {}); await p.waitForTimeout(400);
  const after = await p.$$eval('.swipe-row .e-name', (e) => e.map((x) => x.textContent).sort());
  console.log('same after reload:', JSON.stringify(after) === JSON.stringify(shown.names));
  // summaries match raw months
  const sums = await p.evaluate(() => { const d = JSON.parse(localStorage.getItem('mock.fs')); const out = []; for (const [k, v] of Object.entries(d)) { const m = k.match(/\/months\/(\d{4}-\d{2})$/); if (!m) continue; const s = d[k.replace(/months\/(\d{4}-\d{2})$/, 'months/_s-$1')]; let days = 0; for (const day of Object.values(v.days || {})) if (['breakfast', 'lunch', 'dinner', 'supper'].some((x) => (day[x] || []).length)) days++; out.push([m[1], days, s ? s.days : 'none']); } return out; });
  console.log('monthly summaries (month, real logged days, summary days):', JSON.stringify(sums));
  console.log('errors:', errs.length, errs.slice(0, 5));
  await b.close();
})();
