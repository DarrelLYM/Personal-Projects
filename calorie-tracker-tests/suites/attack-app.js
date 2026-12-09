// Outsider attack simulation through the app itself (local copy + mock only):
// poisoned Open Food Facts data (live search, barcode lookup, weekly packaged list), a booby-trapped
// backup file, crafted links. Detects any injected script running or injected HTML appearing.
const { chromium, devices } = require('playwright');
const fs = require('fs');
const S = process.argv[2];
const results = [];
const check = (name, ok, info = '') => results.push([ok ? 'PASS' : 'FAIL', name, info]);
const X = (tag) => `<img src=x onerror="window.__pwned=(window.__pwned||[]).concat('${tag}')"><script>window.__pwned=(window.__pwned||[]).concat('s-${tag}')</script>"'><svg onload="window.__pwned=(window.__pwned||[]).concat('v-${tag}')">`;
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['iPhone 13'] });
  await ctx.route('https://www.gstatic.com/firebasejs/10.12.2/*', (r) => r.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(S + '/mock/' + r.request().url().split('/').pop(), 'utf8') }));
  await ctx.route('**/firebase-config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: 'self.FIREBASE_CONFIG={apiKey:"test",projectId:"demo"};self.FIREBASE_VAPID_KEY="BTest";' }));
  await ctx.addInitScript(() => { new MutationObserver(() => document.querySelector('[data-tour="end"]')?.click()).observe(document, { childList: true, subtree: true }); });
  // Poisoned weekly packaged-food list
  const pk = JSON.parse(fs.readFileSync('/home/user/Personal-Projects/calorie-tracker/data/packaged.json', 'utf8'));
  pk.items.unshift(['99999999', 'Evilbar ' + X('pack-name'), X('pack-brand'), X('pack-serving'), 50, 400, 1, 2, 3, 4, 5]);
  await ctx.route('**/data/packaged.json', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(pk) }));
  // Poisoned live Open Food Facts responses, including wrong data types
  const evilProd = (code, tag) => ({ code, product_name: 'Evilbar ' + X(tag), brands: X(tag + '-brand') + ',x', serving_size: X(tag + '-serv'), nutriments: { 'energy-kcal_100g': 250, proteins_100g: '<b>5</b>', sugars_100g: 'NaN', sodium_100g: 1e308 } });
  await ctx.route('https://world.openfoodfacts.org/**', (r) => {
    const u = r.request().url();
    if (u.includes('/api/v2/product/')) return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ status: 1, product: evilProd('12345678', 'barcode') }) });
    return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ products: [evilProd('11111111', 'online'), { code: '2', product_name: { evil: 1 }, brands: 42, nutriments: { 'energy-kcal_100g': 100 } }, { code: '3', product_name: 'Evilbar typed', brands: ['a'], serving_size: 7, nutriments: { 'energy-kcal_100g': '120' } }, null] }) });
  });
  const p = await ctx.newPage(); const errs = [];
  p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  p.on('dialog', (d) => { errs.push('dialog: ' + d.message()); d.dismiss(); });
  const W = (ms = 400) => p.waitForTimeout(ms);
  const pwned = () => p.evaluate(() => window.__pwned || []);
  const injectedHtml = () => p.evaluate(() => [...document.querySelectorAll('[onerror],[onload],script:not([src]):not([type]), svg[onload]')].filter((e) => !e.closest('head')).map((e) => e.outerHTML.slice(0, 60)));

  await p.goto('http://localhost:8767/'); await W(500);
  await p.click('[data-auth="signup"]'); await p.fill('#sUser', 'Grace'); await p.fill('#sEmail', 'g@example.com'); await p.fill('#sPw', 'secret1');
  await p.click('#aSubmit'); await W(2000);

  // ---- 1. Poisoned food data ----
  await p.click('[data-add="lunch"]'); await W(); await p.fill('#q', 'evilbar'); await W(1200);
  check('Poisoned packaged list shows as plain text', /Evilbar <img/.test(await p.innerText('#sheetBody')), (await p.innerText('#sheetBody')).slice(0, 80).replace(/\s+/g, ' '));
  await p.click('#onlineBtn').catch(() => {}); await W(1200);
  check('Poisoned online search shows as plain text (and odd data types don\'t break it)', /online/i.test(await p.innerText('#sheetBody')) && !(await p.innerText('#sheetBody')).includes("Couldn't reach"), (await p.innerText('#online').catch(() => '')).slice(0, 120).replace(/\s+/g, ' '));
  const picks = await p.$$('[data-pick]');
  if (picks.length) { await picks[0].click(); await W(); await p.fill('#qty', '1').catch(() => {}); await p.fill('#price', '3').catch(() => {}); await p.click('#addBtn').catch(() => {}); await W(600); }
  // barcode lookup by typed number
  await p.click('#fabScan'); await W(600);
  const manualIn = await p.$('#codeInput');
  if (manualIn) { await manualIn.fill('12345678'); await p.keyboard.press('Enter'); await W(1200); await p.click('#addBtn').catch(() => {}); await W(600); }
  await p.click('#sheetClose').catch(() => {}); await W();
  check('Poisoned items logged show as plain text on the main screen', /Evilbar/.test(await p.innerText('#meals')), (await p.innerText('#meals')).replace(/\s+/g, ' ').slice(0, 100));

  // ---- 2. Booby-trapped backup file ----
  const today = new Date().toISOString().slice(0, 10), month = today.slice(0, 7);
  const evilEntry = (t) => ({ id: X(t + '-id'), name: X(t), brand: X(t + '-b'), serving: X(t + '-s'), kcal: '<b>9</b>', qty: -5, protein: 'x', price: X(t + '-price'), ptype: X(t + '-ptype'), tier: X(t + '-tier'), source: X(t + '-src'), category: X(t + '-cat') });
  const backup = { app: 'graces-calorie-tracker', months: { [month]: { days: { [today]: { breakfast: [evilEntry('bk1')], lunch: [evilEntry('bk2'), 'string-entry', null, 42], dinner: { not: 'array' }, wAm: 60, wPm: X('w'), cy: { f: X('flow'), s: [X('sym')], m: X('mood-not-array') } } } } },
    profile: { goals: { kcal: X('goal'), protein: -1, sugar: 'abc' }, customFoods: [evilEntry('cf'), null], scheme: X('scheme'), weightMode: X('wm'), cycleColors: { period: 'red;}</style>' + X('col'), late: X('late') }, cycleHidden: 'yes',
      cycle: { starts: [X('start'), '2026-11-02', '2026-13-45', '2026-11-03'], ends: { '2026-11-02': X('end'), [X('endkey')]: '2026-11-05' }, cycle: X('len'), period: -9 } } };
  fs.writeFileSync(S + '/evil-backup.json', JSON.stringify(backup));
  await p.click('#profileBtn'); await W(); await p.click('[data-act="restore"]'); await W();
  const fileIn = await p.$('#sheetBody input[type=file]');
  await fileIn.setInputFiles(S + '/evil-backup.json'); await W(600);
  await p.click('#restoreGo'); await W(300); await p.click('#restoreGo'); await W(500);
  await p.click('[data-cf="yes"]').catch(() => {}); await W(1800);
  await p.click('#sheetClose').catch(() => {}); await W(600);
  // open every screen with the poisoned data
  const screens = [
    ['main', async () => {}],
    ['history', async () => { await p.click('#fabHistory'); await W(700); }],
    ['stats', async () => { await p.click('#sheetClose'); await W(); await p.click('#fabStats'); await W(700); for (const per of ['day', 'week', 'month', 'year', 'all']) { await p.click(`[data-period="${per}"]`).catch(() => {}); await W(300); } await p.click('[data-tab="weight"]').catch(() => {}); await W(500); }],
    ['period tracker', async () => { await p.click('#sheetClose'); await W(); await p.click('#cycleBtn').catch(() => {}); await W(800); await p.click(`[data-cy="${today}"]`).catch(() => {}); await W(400); await p.click('[data-cy="2026-11-02"]').catch(() => {}); await W(400); }],
    ['edit entry', async () => { await p.click('#sheetClose'); await W(); await p.click('.swipe-row .e-edit').catch(() => {}); await W(500); }],
    ['weight', async () => { await p.click('#sheetClose'); await W(); await p.click('[data-act-main=weight]'); await W(500); }],
    ['profile', async () => { await p.click('#sheetClose'); await W(); await p.click('#profileBtn'); await W(600); }],
    ['my foods', async () => { await p.click('#sheetClose'); await W(); await p.click('[data-add="dinner"]'); await W(); await p.click('[data-cat="My foods"]').catch(() => {}); await W(500); }],
    ['calendar', async () => { await p.click('#sheetClose'); await W(); await p.click('#calBtn'); await W(500); }],
    ['tutorial', async () => { await p.click('#sheetClose'); await W(); }],
  ];
  const broken = [];
  for (const [n, f] of screens) { try { await f(); } catch (e) { broken.push(n + ': ' + e.message.split('\n')[0]); } }
  console.log('RESTORED DAY', await p.evaluate(() => { const d = JSON.parse(localStorage.getItem('mock.fs')); const k = Object.keys(d).find((x) => /\/months\/\d{4}-\d{2}$/.test(x)); return JSON.stringify(d[k].days).slice(0, 900); }));
  check('Booby-trapped backup: junk entries dropped, real ones kept', await p.evaluate(() => { const d = JSON.parse(localStorage.getItem('mock.fs')); const k = Object.keys(d).find((x) => /\/months\/\d{4}-\d{2}$/.test(x)); const day = Object.values(d[k].days).find((v) => (v.breakfast||[]).length); return day && day.lunch.every((e) => e && typeof e === 'object') && day.lunch.length === 1 && Array.isArray(day.dinner) && day.dinner.length === 0; }));
  check('Every screen opens with the poisoned data', broken.length === 0, broken.join(' | '));
  const css = await p.evaluate(() => [...document.querySelectorAll('[style]')].map((e) => e.getAttribute('style')).filter((s) => /<|onerror|url\(\s*['"]?(?!data:image)/.test(s)).slice(0, 3));
  check('No injected CSS (colours/photo) reached the page', css.length === 0, css.join(' | '));
  const sch = await p.evaluate(() => document.documentElement.dataset.scheme || '');
  check('Colour theme can\'t be set to a junk value', !/[<"]/.test(sch), sch);
  // CSV export: formula injection guard
  await p.click('#sheetClose').catch(() => {}); await W();
  const evilFormula = { app: 'graces-calorie-tracker', months: { [month]: { days: { [today]: { supper: [{ id: 'f1', name: '=HYPERLINK("http://evil.example","click")', kcal: 1, qty: 1 }, { id: 'f2', name: '+cmd|calc', kcal: 1, qty: 1 }, { id: 'f3', name: '@SUM(1)', kcal: 1, qty: 1 }, { id: 'f4', name: '-2+3', kcal: 1, qty: 1 }] } } } } };
  fs.writeFileSync(S + '/evil-formula.json', JSON.stringify(evilFormula));
  await p.click('#profileBtn'); await W(); await p.click('[data-act="restore"]'); await W();
  await (await p.$('#sheetBody input[type=file]')).setInputFiles(S + '/evil-formula.json'); await W(500);
  await p.click('#restoreGo'); await W(300); await p.click('#restoreGo'); await W(500);
  await p.click('[data-cf="yes"]').catch(() => {}); await W(1500);
  await p.click('#sheetClose').catch(() => {}); await W(); await p.click('#profileBtn'); await W();
  const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 5000 }).catch(() => null), p.click('#exportCsv')]);
  let csv = ''; if (dl) csv = fs.readFileSync(await dl.path(), 'utf8');
  const bad = csv.split('\n').filter((l) => /(^|,)"?[=+@-]/.test(l) && !/(^|,)"?'[=+@-]/.test(l) && /HYPERLINK|cmd|SUM|-2\+3/.test(l));
  check('CSV export defuses spreadsheet formulas', !!csv && bad.length === 0, bad.slice(0, 2).join(' | ') || `${csv.split('\n').length} lines`);
  await p.click('#sheetClose').catch(() => {}); await W();

  // ---- 3. Crafted links ----
  const urls = [
    '/?confirm=delete&u=' + encodeURIComponent('"><img src=x onerror="window.__pwned=1">'),
    '/?confirm=reset-cycle&u=someoneElse&oobCode=fake&apiKey=test&mode=signIn',
    '/?confirm=' + encodeURIComponent('<script>alert(1)</script>'),
    '/#<img src=x onerror=alert(1)>',
    '/?confirm=delete&u=x&continueUrl=https://evil.example',
  ];
  for (const u of urls) { await p.goto('http://localhost:8767' + u); await W(1000); }
  check('Crafted links can\'t inject anything or redirect off the app', (await pwned()).length === 0 && p.url().startsWith('http://localhost:8767/'), p.url());
  await p.goto('http://localhost:8767/'); await W(1200);

  // ---- Verdict ----
  const pw = await pwned(); const inj = await injectedHtml();
  check('No injected script ran anywhere', pw.length === 0, pw.join(', '));
  check('No injected HTML elements in the page', inj.length === 0, inj.join(' | '));
  const real = errs.filter((e) => !/Requested device not found/.test(e)); // test browser has no camera (app shows a message)
  check('No crashes or pop-ups', real.length === 0, [...new Set(real)].slice(0, 4).join(' | '));
  await b.close();
  for (const [s, n, i] of results) console.log(s, '|', n, i ? '| ' + i : '');
  console.log(`\n${results.filter((r) => r[0] === 'PASS').length} passed, ${results.filter((r) => r[0] === 'FAIL').length} failed`);
})();
