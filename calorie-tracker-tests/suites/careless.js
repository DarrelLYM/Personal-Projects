// Careless use: app left open past midnight, negative numbers in Quick add, Manual (My foods) and Edit entry.
const { chromium, devices } = require('playwright');
const fs = require('fs');
const S = process.argv[2];
const results = [];
const check = (name, ok, info = '') => results.push([ok ? 'PASS' : 'FAIL', name, info]);
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['iPhone 13'], timezoneId: 'Asia/Singapore' });
  await ctx.route('https://www.gstatic.com/firebasejs/10.12.2/*', (r) => r.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(S + '/mock/' + r.request().url().split('/').pop(), 'utf8') }));
  await ctx.route('**/firebase-config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: 'self.FIREBASE_CONFIG={apiKey:"test",projectId:"demo"};self.FIREBASE_VAPID_KEY="BTest";' }));
  await ctx.addInitScript(() => { new MutationObserver(() => document.querySelector('[data-tour="end"]')?.click()).observe(document, { childList: true, subtree: true }); });
  await ctx.clock.install({ time: new Date('2026-12-31T23:58:00+08:00') });
  const p = await ctx.newPage(); const errs = [];
  p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  const W = (ms = 400) => p.waitForTimeout(ms);
  const days = () => p.evaluate(() => {
    const d = JSON.parse(localStorage.getItem('mock.fs')); const out = {};
    for (const [k, v] of Object.entries(d)) if (/\/months\/\d{4}-\d{2}$/.test(k)) for (const [date, day] of Object.entries(v.days || {})) {
      const all = ['breakfast', 'lunch', 'dinner', 'supper'].flatMap((m) => day[m] || []); if (all.length) out[date] = all;
    }
    return out;
  });
  const find = async (name) => Object.values(await days()).flat().find((e) => e.name === name);
  await p.goto('http://localhost:8767/'); await W(500);
  await p.click('[data-auth="signup"]'); await p.fill('#sUser', 'Grace'); await p.fill('#sEmail', 'g@example.com'); await p.fill('#sPw', 'secret1'); await p.click('#aSubmit'); await W(2000);

  // 1. Left open over midnight (New Year's Eve -> 1 Jan, also a month and year change)
  await p.clock.fastForward('05:00'); await W(300);
  await p.evaluate(() => { window.dispatchEvent(new Event('focus')); }); await W(300);
  await p.click('[data-add="breakfast"]'); await W(); await p.click('[data-act="quick"]'); await W();
  await p.fill('#qaKcal', '300'); await p.fill('#qaName', 'Morning kopi'); await p.click('#qaAdd'); await W(600);
  const d = await days();
  check('After midnight, food lands on the new day (1 Jan 2027)', (d['2027-01-01'] || []).some((e) => e.name === 'Morning kopi'), Object.keys(d).join(', '));
  check('Nothing put on 31 Dec', !(d['2026-12-31'] || []).some((e) => e.name === 'Morning kopi'));

  // 2. Negative numbers in Quick add
  await p.click('[data-add="lunch"]'); await W(); await p.click('[data-act="quick"]'); await W();
  await p.fill('#qaKcal', '400'); await p.fill('#qaName', 'Neg quick'); await p.fill('#qaP', '-40'); await p.fill('#qaC', '-10'); await p.fill('#qaF', '-5'); await p.fill('#qaS', '-3');
  await p.click('#qaAdd'); await W(600);
  let e = await find('Neg quick');
  check('Quick add: negative protein/carbs/fat/sugar saved as 0', e && e.kcal === 400 && e.protein === 0 && e.carbs === 0 && e.fat === 0 && e.sugar === 0, JSON.stringify(e && { p: e.protein, c: e.carbs, f: e.fat, s: e.sugar }));
  await p.click('[data-add="lunch"]'); await W(); await p.click('[data-act="quick"]'); await W();
  await p.fill('#qaKcal', '-200'); await p.fill('#qaName', 'Neg kcal'); await p.click('#qaAdd'); await W(400);
  check('Quick add: negative calories refused', !(await find('Neg kcal')));
  await p.click('#sheetClose').catch(() => {}); await W();

  // 3. Negative numbers in Manual (and saved to My foods)
  await p.click('[data-add="dinner"]'); await W(); await p.click('[data-act="custom"]'); await W();
  await p.fill('#cName', 'Neg manual'); await p.fill('#cKcal', '-300'); await p.fill('#cProtein', '-20'); await p.fill('#cSodium', '-100');
  await p.click('#cAdd'); await W(600);
  e = await find('Neg manual');
  check('Manual: negatives saved as 0 (kcal, protein, sodium)', e && e.kcal === 0 && e.protein === 0 && e.sodium === 0, JSON.stringify(e && { k: e.kcal, p: e.protein, na: e.sodium }));
  const my = await p.evaluate(() => { const d = JSON.parse(localStorage.getItem('mock.fs')); const u = d[Object.keys(d).find((k) => /^users\/[^/]+$/.test(k))]; return (u.customFoods || []).find((f) => f.name === 'Neg manual'); });
  check('My foods copy has no negatives either', my && my.kcal === 0 && my.protein === 0, JSON.stringify(my && { k: my.kcal, p: my.protein }));

  // 4. Negative numbers when editing an entry
  await p.click('.swipe-row[data-row^="lunch"] .e-edit'); await W();
  await p.fill('#eQty', '-2'); await p.fill('#eKcal', '-50'); await p.fill('#eP', '-9');
  await p.click('#eSave'); await W(600);
  e = (Object.values(await days()).flat().filter((x) => x.name === 'Neg quick'))[0];
  check('Edit: -2 servings becomes 1, negative calories/protein become 0', e && e.qty === 1 && e.kcal === 0 && e.protein === 0, JSON.stringify(e && { q: e.qty, k: e.kcal, p: e.protein }));
  check('Day total never goes below 0', !/-\d/.test(await p.innerText('#bars')), (await p.innerText('#bars')).split('\n').slice(0, 2).join(' '));

  // 5. Looking at another day on purpose is left alone at midnight
  const sel = () => p.getAttribute('#days .day.sel', 'data-date').catch(() => '');
  await p.click('#days [data-date="2026-12-31"]'); await W(300);
  const before = await sel();
  await p.clock.fastForward('24:00'); await W(300);
  await p.evaluate(() => { window.dispatchEvent(new Event('focus')); }); await W(300);
  const after = await sel();
  check('A past day being viewed stays put after midnight', before === '2026-12-31' && after === '2026-12-31', `${before} -> ${after}`);

  check('No script errors', errs.length === 0, errs.slice(0, 3).join(' | '));
  await b.close();
  for (const [s, n, i] of results) console.log(s, '|', n, i ? '| ' + i : '');
  console.log(`\n${results.filter((r) => r[0] === 'PASS').length} passed, ${results.filter((r) => r[0] === 'FAIL').length} failed`);
})();
