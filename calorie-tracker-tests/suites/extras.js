// Extras on hawker dishes: shown only for HPB dishes, numbers add up, logged entry is right.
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
  await ctx.addInitScript(() => { new MutationObserver(() => document.querySelector('[data-tour="end"]')?.click()).observe(document, { childList: true, subtree: true }); });
  const p = await ctx.newPage(); const errs = [];
  p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  const W = (ms = 400) => p.waitForTimeout(ms);
  const entries = () => p.evaluate(() => { const d = JSON.parse(localStorage.getItem('mock.fs')); const k = Object.keys(d).find((x) => /\/months\/\d{4}-\d{2}$/.test(x)); return Object.values(d[k]?.days || {}).flatMap((v) => ['breakfast', 'lunch', 'dinner', 'supper'].flatMap((m) => v[m] || [])); });
  const prof = () => p.evaluate(() => { const d = JSON.parse(localStorage.getItem('mock.fs')); return d[Object.keys(d).find((k) => /^users\/[^/]+$/.test(k))]; });
  const names = () => p.$$eval('#exBox .extras > .ex-row', (r) => r.map((x) => x.querySelector('b').textContent));
  const openFood = async (q, name) => {
    await p.click('[data-add="lunch"]'); await W(); await p.fill('#q', q); await W(700);
    for (const it of await p.$$('[data-pick]')) {
      const t = (await it.innerText()).split('\n')[0].trim();
      if (!name || t === name) { await it.click(); await W(500); return t; }
    }
    return null;
  };
  const exStep = async (id, n = 1) => { for (let i = 0; i < n; i++) { await p.click(`[data-ex="${id}"] [data-exstep="1"]`); await W(80); } };
  await p.goto('http://localhost:8767/'); await W(500);
  await p.click('[data-auth="signup"]'); await p.fill('#sUser', 'Grace'); await p.fill('#sEmail', 'g@example.com'); await p.fill('#sPw', 'secret1'); await p.click('#aSubmit'); await W(2000);

  // 1. Chicken rice: suggestions and totals
  check('Found steamed chicken rice', !!(await openFood('steamed chicken rice', 'Steamed chicken rice')));
  const sug = await names();
  check('Chicken rice suggests chicken rice, chicken and egg first', sug[0] === 'Chicken rice (rice only)' && sug.includes('Steamed chicken') && sug.includes('Fried egg'), sug.join(', '));
  check('Starts at the dish\'s own calories (475)', (await p.innerText('#dk')) === '475');
  await exStep('crice'); await exStep('schick'); await exStep('fegg', 2);
  check('Extras add HPB numbers: 475 + 190.5 + 94 + 2x91 = 942', (await p.innerText('#dk')) === '942', await p.innerText('#dk'));
  check('Header shows the extras total', /\+467 kcal per serving/.test(await p.innerText('.ex-head')), await p.innerText('.ex-head'));
  await p.click('[data-ex="fegg"] [data-exstep="-1"]'); await W(100);
  check('Minus takes one away (851)', (await p.innerText('#dk')) === '851', await p.innerText('#dk'));
  await p.click('[data-ex="crice"] [data-exstep="-1"]'); await W(80);
  check('Can\'t go below zero', await p.isDisabled('[data-ex="crice"] [data-exstep="-1"]'));
  await exStep('crice');
  await p.click('#exMore'); await W(150);
  check('More extras shows the other groups', await p.isVisible('#exAll') && /Chicken & duck/i.test(await p.innerText("#exAll")) && /Sauces & gravy/i.test(await p.innerText('#exAll')));
  await exStep('sambal');
  await p.selectOption('#portion', { label: 'Upsized / large (1½ portions)' }); await W(100);
  check('Upsized dish + extras: 475x1.5 + 443.5 = 1156', (await p.innerText('#dk')) === '1,156', await p.innerText('#dk'));
  await p.fill('#qty', '2'); await W(100);
  check('Two servings double it (2,312)', (await p.innerText('#dk')) === '2,312', await p.innerText('#dk'));
  await p.fill('#dPrice', '6.5');
  await p.click('#addBtn'); await W(700);
  let e = (await entries()).find((x) => x.name.startsWith('Steamed chicken rice'));
  check('Logged as one entry with the extras in its name', !!e && /\+ chicken rice \(rice only\), steamed chicken, fried egg, sambal chilli/.test(e.name), e?.name);
  check('Entry: 1156 kcal per serving, 2 servings, price kept', e && e.kcal === 1156 && e.qty === 2 && e.price === 6.5, JSON.stringify({ k: e?.kcal, q: e?.qty, pr: e?.price, s: e?.serving }));
  check('Entry keeps the extras list and stays Official (HPB)', e && e.extras?.length === 4 && e.tier === 'o', JSON.stringify(e?.extras));
  check('Main screen total = 2,312 kcal', /2,312/.test(await p.innerText('#bars')), (await p.innerText('#bars')).split('\n').slice(0, 2).join(' '));
  const rec = (await prof()).recents[0];
  check('Recents keeps the plain dish (no extras)', rec.name === 'Steamed chicken rice' && rec.kcal === 475, rec.name + ' ' + rec.kcal);
  await p.click('.swipe-row .e-edit'); await W(500);
  check('Edit screen lists the extras', /Extras in each serving: Chicken rice \(rice only\)/.test(await p.innerText('#sheetBody')));
  await p.click('#sheetClose'); await W();

  // 2. Without extras: exactly as before
  await openFood('nasi lemak', 'Nasi lemak (egg, ikan bilis, peanut set)');
  const nl = await names();
  check('Nasi lemak suggests rice, cutlet, wing, egg, ikan bilis, sambal', nl.join(',') === 'Nasi lemak rice,Fried chicken cutlet,Fried chicken wing,Fried egg,Ikan bilis & peanuts,Sambal chilli', nl.join(', '));
  await p.click('#exMore'); await W(150);
  const all = await p.$$eval('#exBox .ex-row', (r) => r.map((x) => x.querySelector('b').textContent));
  check('Full list has the new extras (drumstick, fried chicken, chop, nuggets, duck, siew yoke...)', ['Fried chicken drumstick (skinless)', 'Fried chicken', 'Chicken chop with sauce', 'Chicken nugget', 'Roast duck', 'Roasted pork belly (siew yoke)', 'Braised egg', 'Begedil'].every((n) => all.includes(n)) && all.length === 58, all.length + ' extras');
  await exStep('cutlet'); await exStep('fdrum');
  check('Cutlet + drumstick add HPB numbers: 632 + 273 + 155 = 1,060', (await p.innerText('#dk')) === '1,060', await p.innerText('#dk'));
  await exStep('cutlet', 0);
  await p.click('[data-ex="cutlet"] [data-exstep="-1"]'); await p.click('[data-ex="fdrum"] [data-exstep="-1"]'); await W(100);
  await p.click('#addBtn'); await W(600);
  e = (await entries()).find((x) => x.name.startsWith('Nasi lemak'));
  check('No extras: plain entry, same as before', e && e.name === 'Nasi lemak (egg, ikan bilis, peanut set)' && e.kcal === 632 && e.qty === 1 && !e.extras, JSON.stringify(e && { n: e.name, k: e.kcal, q: e.qty }));
  await openFood('duck rice', null);
  const dk = await names();
  check('Duck rice suggests duck rice, roast/braised duck, braised egg', dk[0] === 'Duck rice (rice only)' && dk.includes('Braised duck') && dk.includes('Braised egg'), dk.join(', '));
  await p.click('#sheetClose'); await W();
  // 3. Noodles and prata
  await openFood('wanton noodles', 'Wanton noodles (dry)');
  const wn = await names();
  check('Noodles suggest extra noodles, fish ball', wn[0] === 'Egg noodles' && wn.includes('Fried fish ball'), wn.join(', '));
  await p.click('#sheetClose'); await W();
  await openFood('prata', 'Plain prata (2 pc, with curry)');
  const pr = await names();
  check('Prata suggests curry and egg', pr[0] === 'Prata curry' && pr.includes('Fried egg'), pr.join(', '));
  await p.click('#sheetClose'); await W();
  // 4. Not for drinks, desserts, plain ingredients, chains, packaged
  for (const [q, name] of [['kopi', null], ['cooked white rice', 'Cooked white rice'], ['chendol', null], ['mcspicy', null], ['milo', null]]) {
    const t = await openFood(q, name);
    const has = await p.evaluate(() => !!document.querySelector('#exBox .extras'));
    check(`No extras for ${t || q}`, !!t && !has);
    await p.click('#sheetClose'); await W();
  }
  check('No script errors', errs.length === 0, errs.slice(0, 3).join(' | '));
  await b.close();
  for (const [s, n, i] of results) console.log(s, '|', n, i ? '| ' + i : '');
  console.log(`\n${results.filter((r) => r[0] === 'PASS').length} passed, ${results.filter((r) => r[0] === 'FAIL').length} failed`);
})();
