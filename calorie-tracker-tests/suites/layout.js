// Opens every screen at several sizes, light and dark, and reports horizontal overflow.
const { chromium } = require('playwright');
const fs = require('fs');
const S = process.argv[2];
const SIZES = [[320, 640], [360, 740], [390, 844], [430, 932], [768, 1024], [1280, 900]];
(async () => {
  const b = await chromium.launch();
  const problems = []; let checks = 0; const errs = [];
  for (const scheme of ['light', 'dark']) for (const [w, h] of SIZES) {
    const ctx = await b.newContext({ viewport: { width: w, height: h }, colorScheme: scheme, hasTouch: w < 768, isMobile: w < 768 });
    await ctx.route('https://www.gstatic.com/firebasejs/10.12.2/*', (r) => r.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(S + '/mock/' + r.request().url().split('/').pop(), 'utf8') }));
    await ctx.route('**/firebase-config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: 'self.FIREBASE_CONFIG={apiKey:"test",projectId:"demo"};self.FIREBASE_VAPID_KEY="BTest";' }));
    await ctx.addInitScript(() => { new MutationObserver(() => document.querySelector('[data-tour="end"]')?.click()).observe(document, { childList: true, subtree: true }); }); // older tests: skip the new-account tutorial
    const p = await ctx.newPage(); p.on('pageerror', (e) => errs.push(`${w}${scheme}: ${e.message}`));
    const W = (ms = 350) => p.waitForTimeout(ms);
    await p.goto('http://localhost:8767/'); await W(500);
    const measure = async (label) => {
      checks++;
      const r = await p.evaluate(() => {
        const vw = window.innerWidth, out = [];
        if (document.documentElement.scrollWidth > vw + 1) out.push('page scrolls sideways: ' + document.documentElement.scrollWidth + ' > ' + vw);
        const body = document.querySelector('#sheet.open #sheetBody');
        if (body && body.scrollWidth > body.clientWidth + 1) out.push('panel scrolls sideways: ' + body.scrollWidth + ' > ' + body.clientWidth);
        for (const el of document.querySelectorAll('#appScreen *, #sheet.open *, #authScreen *')) {
          const rc = el.getBoundingClientRect();
          if (!rc.width || getComputedStyle(el).visibility === 'hidden') continue;
          if (el.closest('.chips, .rec-row, .meal-tabs, .swipe-row, .cy-sel-btns')) continue; // intentionally scrollable/slidable rows
          if (rc.right > vw + 1 && rc.left < vw) out.push('sticks out: ' + el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + '.' + String(el.className).split(' ')[0] + ' right=' + Math.round(rc.right));
        }
        return out.slice(0, 4);
      });
      if (r.length) problems.push(`${w}px ${scheme} ${label}: ${r.join(' ; ')}`);
    };
    await measure('sign-in');
    await p.click('[data-auth="signup"]'); await W(200); await measure('sign-up');
    await p.fill('#sUser', 'Gracelyn_Tan-99'); await p.fill('#sEmail', 'a.very.long.email.address.for.testing@example-domain.com'); await p.fill('#sPw', 'secret1');
    await p.click('#aSubmit'); await W(900);
    // some data: long food name, price, weight, period
    await p.click('[data-add="lunch"]'); await W(); await p.click('[data-act="quick"]'); await W();
    await p.fill('#qaKcal', '1234'); await p.fill('#qaName', 'Extra large seafood laksa with cockles, fishcake, prawns and tau pok (special)'); await p.fill('#qaPrice', '1234.5'); await p.click('#qaAdd'); await W(500);
    await p.evaluate(() => { const d = JSON.parse(localStorage.getItem('mock.fs')); const k = Object.keys(d).find((x) => /^users\/[^/]+$/.test(x)); d[k].cycle = { starts: ['2026-10-05', '2026-11-02'], ends: { '2026-10-05': '2026-10-09' } }; localStorage.setItem('mock.fs', JSON.stringify(d)); });
    await p.reload(); await W(1000);
    await measure('main');
    await p.click('[data-act-main=weight]'); await W(); await p.fill('#wAm', '70.5'); await p.fill('#wPm', '71.2'); await p.click('#wSave'); await W(500);
    await measure('main with weight');
    const views = [
      ['add', async () => { await p.click('[data-add="dinner"]'); await W(); await p.fill('#q', 'chicken'); await W(500); }],
      ['detail', async () => { await p.click('[data-pick="0"]'); await W(); }],
      ['quick', async () => { await p.click('#sheetClose'); await W(); await p.click('[data-add="dinner"]'); await W(); await p.click('[data-act="quick"]'); await W(); }],
      ['manual', async () => { await p.click('#sheetBack'); await W(); await p.click('[data-act="custom"]'); await W(); }],
      ['scan', async () => { await p.click('#sheetBack'); await W(); await p.click('[data-act="scan"]'); await W(500); }],
      ['edit entry', async () => { await p.click('#sheetClose'); await W(); await p.click('.swipe-row .e-edit'); await W(); }],
      ['stats spending week', async () => { await p.click('#sheetClose'); await W(); await p.click('#fabStats'); await W(700); }],
      ['stats spending year', async () => { await p.click('[data-period="year"]'); await W(700); }],
      ['stats weight month', async () => { await p.click('[data-tab="weight"]'); await W(500); await p.click('#wsPeriod [data-period="month"]'); await W(600); }],
      ['history', async () => { await p.click('#sheetClose'); await W(); await p.click('#fabHistory'); await W(700); }],
      ['calendar', async () => { await p.click('#sheetClose'); await W(); await p.click('#calBtn'); await W(600); }],
      ['period tracker', async () => { await p.click('#sheetClose'); await W(); await p.click('#cycleBtn'); await W(700); await p.click('[data-cy="2026-12-01"]').catch(() => {}); await W(); }],
      ['profile', async () => { await p.click('#sheetClose'); await W(); await p.click('#profileBtn'); await W(500); }],
      ['notifications', async () => { await p.click('[data-act="notifications"]'); await W(); }],
      ['about data', async () => { await p.click('#sheetBack'); await W(); await p.click('[data-act="about-data"]'); await W(); }],
      ['confirm pop-up', async () => { await p.click('#sheetClose'); await W(); await p.click('#profileBtn'); await W(400); await p.click('#cyResetAll'); await W(400); }],
    ];
    for (const [label, go] of views) {
      try { await go(); await measure(label); } catch (e) { problems.push(`${w}px ${scheme} ${label}: could not open (${e.message.split('\n')[0]})`); }
      if (w === 320 && scheme === 'dark' && ['main', 'period tracker', 'stats spending year', 'profile'].includes(label)) await p.screenshot({ path: `${S}/lay-${label.replace(/ /g, '-')}.png` });
    }
    if (w === 320 && scheme === 'dark') { await p.click('[data-cf="no"]').catch(() => {}); await W(); await p.click('#sheetClose').catch(() => {}); await W(); await p.screenshot({ path: `${S}/lay-main-320-dark.png` }); }
    await ctx.close();
  }
  await b.close();
  console.log(`${checks} screen checks across ${SIZES.length} sizes x light/dark`);
  console.log(problems.length ? problems.join('\n') : 'No overflow problems found');
  console.log('script errors:', errs.length, errs.slice(0, 5));
})();
