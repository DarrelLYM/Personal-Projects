// Zi char search: "zi char" lists the zi char dishes, and common local names find HPB's spellings.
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
  await p.goto('http://localhost:8767/'); await W(500);
  await p.click('[data-auth="signup"]'); await p.fill('#sUser', 'Grace'); await p.fill('#sEmail', 'g@example.com'); await p.fill('#sPw', 'secret1'); await p.click('#aSubmit'); await W(2000);
  await p.click('[data-add="lunch"]'); await W();
  const names = async (q) => { await p.fill('#q', q); await W(700); return p.$$eval('[data-pick]', (r) => r.map((x) => x.innerText.split('\n')[0].trim())); };

  const z = await names('zi char');
  check('"zi char" lists zi char dishes', z.length >= 50 && ['Sweet and sour pork', 'Kung po chicken', 'Cereal prawn', 'Hot plate tofu', 'Sambal kangkong', 'Prawn paste chicken'].every((n) => z.includes(n)), z.length + ' results');
  check('"zi char" shows no drinks or chains', !z.some((n) => /coffee|\btea\b|mcd|kfc|subway/i.test(n)), z.filter((n) => /coffee|\btea\b/i.test(n)).join(', '));
  for (const [q, want] of [
    ['tze char', 'Mapo tofu'], ['zichar', 'Egg fuyong'], ['kung pao chicken', 'Kung po chicken'], ['gong bao chicken', 'Kung po chicken'],
    ['egg foo young', 'Egg fuyong'], ['fu yong egg', 'Egg fuyong'], ['har cheong gai', 'Prawn paste chicken'], ['fried tofu', 'Tahu goreng'],
    ['fried tofu', 'Hot plate tofu'], ['egg tofu', 'Hot plate tofu'], ['hotplate tofu', 'Hot plate tofu'], ['kangkong belacan', 'Sambal kangkong'],
    ['sweet sour pork', 'Sweet and sour pork'], ['salted egg pork ribs', 'Salted egg pork rib'], ['ginger onion fish', 'Stir fried fish with ginger and scallion'],
    ['three egg spinach', 'Trio eggs spinach'], ['yeung chow fried rice', 'Yang chow fried rice'], ['san lou hor fun', 'Sliced fish hor fun'],
    ['hor fun', 'Beef hor fun'], ['kway teow', 'Char kway teow'], ['ma po tofu', 'Mapo tofu'], ['chicken rice', 'Steamed chicken rice'],
  ]) {
    const r = await names(q);
    check(`"${q}" finds ${want}`, r.includes(want), r.slice(0, 4).join(', '));
  }
  // Picking one still logs the official HPB entry
  await names('kung pao chicken');
  for (const it of await p.$$('[data-pick]')) if ((await it.innerText()).startsWith('Kung po chicken\n')) { await it.click(); break; }
  await W(500);
  check('Kung po chicken opens with its HPB values (220 kcal per 100g)', (await p.innerText('#dk')) === '220', await p.innerText('#dk'));
  check('Shown as Official', /Official/.test(await p.innerText('#sheetBody')));
  check('No script errors', errs.length === 0, errs.slice(0, 3).join(' | '));
  await b.close();
  for (const [s, n, i] of results) console.log(s, '|', n, i ? '| ' + i : '');
  console.log(`\n${results.filter((r) => r[0] === 'PASS').length} passed, ${results.filter((r) => r[0] === 'FAIL').length} failed`);
})();
