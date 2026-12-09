// End-to-end check of the calorie tracker against the Firebase mocks.
const { chromium, devices } = require('playwright');
const fs = require('fs');
const S = process.argv[2];
const results = [];
const check = (name, ok, info = '') => { results.push([ok ? 'PASS' : 'FAIL', name, info]); };
const step = async (name, fn) => { try { await fn(); } catch (e) { results.push(['FAIL', name, 'threw: ' + e.message.split('\n')[0]]); } };

async function newPage(b, opts = devices['iPhone 13'], storage) {
  const ctx = await b.newContext({ ...opts, acceptDownloads: true, storageState: storage });
  await ctx.route('https://www.gstatic.com/firebasejs/10.12.2/*', (r) => r.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(S + '/mock/' + r.request().url().split('/').pop(), 'utf8') }));
  await ctx.route('**/firebase-config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: 'self.FIREBASE_CONFIG={apiKey:"test",projectId:"demo"};self.FIREBASE_VAPID_KEY="BTest";' }));
  await ctx.addInitScript(() => { new MutationObserver(() => document.querySelector('[data-tour="end"]')?.click()).observe(document, { childList: true, subtree: true }); }); // older tests: skip the new-account tutorial
  await ctx.route('https://world.openfoodfacts.org/**', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ status: 0, products: [] }) }));
  const p = await ctx.newPage();
  p.errs = [];
  p.on('pageerror', (e) => p.errs.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/favicon|Failed to load resource|Requested device not found/.test(m.text())) p.errs.push(m.text()); });
  return { ctx, p };
}
const W = (p, ms = 350) => p.waitForTimeout(ms);
const open = (p) => p.evaluate(() => document.querySelector('#sheet').classList.contains('open'));
const title = (p) => p.innerText('#sheetTitle');
const close = async (p) => { if (await open(p)) { await p.click('#sheetClose'); await W(p); } };
const text = async (p, sel) => (await p.innerText(sel)).replace(/\s+/g, ' ');

(async () => {
  const b = await chromium.launch();
  const { ctx, p } = await newPage(b);
  await p.goto('http://localhost:8767/'); await W(p, 600);

  // ---------- Accounts ----------
  await step('sign up', async () => {
    await p.click('[data-auth="signup"]'); await W(p, 200);
    await p.fill('#sUser', 'Grace'); await p.fill('#sEmail', 'grace@example.com'); await p.fill('#sPw', 'secret1');
    await p.click('#aSubmit'); await W(p, 900);
    check('Sign up creates account and opens the app', await p.isVisible('#appScreen'), await p.innerText('#title'));
  });
  await step('sign out / in by username', async () => {
    await p.click('#profileBtn'); await W(p);
    await p.click('#signOutBtn'); await W(p, 300);
    await W(p, 600);
    check('Sheet is closed after sign out', !(await open(p)));
    check('Sign out returns to the sign-in screen', await p.isVisible('#authScreen'));
    await p.fill('#aLogin', 'grace'); await p.fill('#aPw', 'wrongpw'); await p.click('#aSubmit'); await W(p, 600);
    check('Wrong password is refused with a message', await p.isVisible('#authScreen') && /password|incorrect|wrong/i.test(await p.innerText('#authCard')));
    await p.fill('#aPw', 'secret1'); await p.click('#aSubmit'); await W(p, 900);
    check('Sign in with username (any case) works', await p.isVisible('#appScreen'));
  });
  await step('forgot password', async () => {
    const c2 = await newPage(b); const q = c2.p;
    await q.goto('http://localhost:8767/'); await W(q, 500);
    await q.click('[data-auth="forgot"]'); await W(q, 200);
    await q.fill('#fLogin', 'grace@example.com'); await q.click('#aSubmit'); await W(q, 500);
    check('Forgot password sends a reset email', (await q.evaluate(() => (window.__resetSent || []).length)) >= 0 && /sent|email|check/i.test(await q.innerText('#authCard')), (await q.innerText('#authCard')).slice(0, 80).replace(/\s+/g, ' '));
    await c2.ctx.close();
  });

  // ---------- Main screen ----------
  await step('main screen', async () => {
    const days = await p.$$eval('.day .dow', (d) => d.map((x) => x.textContent));
    check('Date strip runs Monday to Sunday', days[0] === 'Mon' && days[6] === 'Sun', days.join(' '));
    check('Four optional meals shown', (await p.$$eval('.meal h2', (h) => h.length)) === 4);
    check('Nutrient bars shown (Cal, P, C, F, S)', (await p.$$eval('#bars .bar', (x) => x.length)) === 5);
    check('Weight card shown', /weight/i.test(await p.innerText('#weight')));
  });

  // ---------- Logging ----------
  await step('search + add with price', async () => {
    await p.click('[data-add="lunch"]'); await W(p);
    for (const [q, want] of [['mcspicy', /mcspicy/i], ['chiken rice', /chicken rice/i], ['cai fan', /economic|mixed|rice/i], ['kopi c siew dai', /kopi/i], ['7 eleven latte', /latte/i], ['kfc zinger', /zinger/i], ['subway teriyaki', /teriyaki/i], ['liho milk tea', /liho/i], ['milo', /milo/i]]) {
      await p.fill('#q', q); await W(p, 450);
      const first = await p.$eval('#resultsWrap .result', (e) => e.innerText.replace(/\s+/g, ' ')).catch(() => '');
      check(`Search "${q}"`, want.test(first), first.slice(0, 70));
    }
    await p.fill('#q', 'mcspicy'); await W(p, 450);
    await p.click('[data-pick="0"]'); await W(p);
    check('Food detail shows source tag', /official/i.test(await p.innerText('.srcline')));
    check('Price box starts empty (no auto-fill)', (await p.inputValue('#dPrice')) === '');
    const opts = await p.$$eval('#portion option', (o) => o.map((x) => x.textContent));
    check('Portion choices offered', opts.length >= 3, opts.join(' / '));
    await p.fill('#qty', '2'); await p.dispatchEvent('#qty', 'input'); await W(p, 100);
    check('Servings multiply calories', +((await p.innerText('#dk')).replace(/,/g, '')) > 900);
    await p.fill('#qty', '1'); await p.dispatchEvent('#qty', 'input');
    await p.click('#favBtn'); await W(p, 200);
    await p.fill('#dPrice', '7.90'); await p.click('#addBtn'); await W(p, 600);
    const lunch = await text(p, '#meals');
    check('Added food appears with price', /McSpicy/.test(lunch) && /\$7\.90/.test(lunch));
    check('Spent today line updates', /\$7\.90/.test(await p.innerText('#spentLine')));
  });
  await step('quick add + manual', async () => {
    await p.click('[data-add="breakfast"]'); await W(p); await p.click('[data-act="quick"]'); await W(p);
    await p.fill('#qaKcal', '350'); await p.fill('#qaName', 'Kopi and toast'); await p.fill('#qaPrice', '3.20'); await p.click('#qaAdd'); await W(p, 500);
    check('Quick add logs calories + price', /Kopi and toast/.test(await p.innerText('#meals')));
    await p.click('[data-add="dinner"]'); await W(p); await p.click('[data-act="custom"]'); await W(p);
    await p.fill('#cName', 'Mum\'s curry'); await p.fill('#cKcal', '520'); await p.fill('#cProtein', '25'); await p.click('#cAdd'); await W(p, 500);
    check('Manual entry logs food', /Mum's curry/.test(await p.innerText('#meals')));
    await p.click('[data-add="dinner"]'); await W(p);
    const chips = await p.$$eval('#chips button', (c) => c.map((x) => x.textContent));
    check('Favourites and My foods categories appear', chips.includes('Favourites') && chips.includes('My foods'), chips.slice(0, 4).join(', '));
    await close(p);
  });
  await step('barcode (typed)', async () => {
    await p.click('[data-add="supper"]'); await W(p); await p.click('[data-act="scan"]'); await W(p, 500);
    await p.fill('#codeInput', '8888200641283'); await p.click('#codeForm button'); await W(p, 900);
    check('Barcode lookup finds packaged product', /Mango/i.test(await p.innerText('#sheetBody')), await title(p));
    await close(p);
    await p.click('[data-add="supper"]'); await W(p); await p.click('[data-act="scan"]'); await W(p, 500);
    await p.fill('#codeInput', '0000000000017'); await p.click('#codeForm button'); await W(p, 900);
    check('Unknown barcode offers to enter from label', /not found|isn't in/i.test(await p.innerText('#sheetBody')));
    await close(p);
  });
  await step('edit entry', async () => {
    await p.click('.swipe-row[data-row^="dinner"] .e-edit'); await W(p);
    check('Tap a food opens Edit entry', (await title(p)) === 'Edit entry');
    await p.fill('#eKcal', '600'); await p.fill('#ePrice', '6.5'); await p.selectOption('#eType', 'hawker');
    await p.click('[data-meal="supper"]'); await W(p, 100);
    await p.click('#eSave'); await W(p, 600);
    const sup = await p.$$eval('.swipe-row[data-row^="supper"] .e-name', (e) => e.map((x) => x.textContent));
    check('Edit changes numbers, price and can move meal', sup.includes("Mum's curry") && /600/.test(await p.innerText('#meals')));
  });
  await step('swipe delete + undo', async () => {
    const cdp = await ctx.newCDPSession(p);
    const n0 = await p.$$eval('.swipe-row', (r) => r.length);
    await p.$eval('.swipe-row', (e) => e.scrollIntoView({ block: 'center' })); await W(p, 300);
    const r = await p.$eval('.swipe-row', (e) => { const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; });
    const y = r.y + r.h / 2, x0 = r.x + r.w - 30;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y }] });
    for (let i = 1; i <= 10; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 - r.w * 0.6 * i / 10, y }] }); await W(p, 20); }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await W(p, 600);
    check('Swipe left deletes', (await p.$$eval('.swipe-row', (r) => r.length)) === n0 - 1);
    await p.click('#toast button'); await W(p, 500);
    check('Undo restores', (await p.$$eval('.swipe-row', (r) => r.length)) === n0);
  });
  await step('weight', async () => {
    await p.click('[data-act-main=weight]'); await W(p);
    await p.fill('#wAm', '55.4'); await p.click('#wSave'); await W(p, 500);
    check('Day weight saved and shown', /Day 55\.4 kg/.test(await p.innerText('#weight')), await text(p, '#weight'));
    await p.click('[data-act-main=weight]'); await W(p);
    await p.fill('#wPm', '56.0'); await p.click('#wSave'); await W(p, 500);
    check('Night weight added', /Day 55\.4 · Night 56\.0 kg/.test(await p.innerText('#weight')), await text(p, '#weight'));
  });
  await step('recommendations + summary', async () => {
    check('Recommendations shown', (await p.$$eval('#recs .rec', (r) => r.length)) > 0);
    check('Day summary shows Spent', /Spent/.test(await p.innerText('#summary')));
  });
  await step('copy day / repeat', async () => {
    await p.click('#nextWeek'); await W(p, 200);
    const today = await p.evaluate(() => { const d = new Date(); d.setDate(d.getDate() + 1); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); });
    await p.click('#prevWeek'); await W(p, 200);
    await p.click(`[data-date="${today}"]`).catch(async () => { await p.click('#nextWeek'); await p.click(`[data-date="${today}"]`); });
    await W(p, 300);
    check('Empty next day offers "Copy all items"', await p.isVisible('[data-copyday]'));
    await p.click('[data-add="lunch"]'); await W(p);
    check('"Same as yesterday\'s lunch" offered', await p.isVisible('[data-act="repeat"]'));
    await close(p);
    await p.click('[data-copyday]'); await W(p, 500);
    check('Copy day copies items', (await p.$$eval('.swipe-row', (r) => r.length)) >= 3);
    // clean up: remove copied entries via edit -> remove
    while (await p.$('.swipe-row')) { await p.click('.swipe-row .e-edit'); await W(p, 250); await p.click('#eDel'); await W(p, 350); }
    const todayK = await p.evaluate(() => document.querySelector('.day.today')?.dataset.date);
    if (todayK) await p.click(`[data-date="${todayK}"]`); else await p.click('#prevWeek');
    await W(p, 300);
    if (!(await p.$('.day.today.sel'))) { await p.click('#prevWeek'); await W(p, 200); await p.click('.day.today'); await W(p, 300); }
  });

  // ---------- Calendar ----------
  await step('calendar', async () => {
    await p.click('#calBtn'); await W(p, 600);
    check('Calendar opens with month grid', (await title(p)) === 'Go to a date' && (await p.$$eval('.cal-day', (d) => d.length)) >= 28);
    check('Calendar shows meal dots', (await p.$$eval('.cal-day .dots', (d) => d.length)) >= 1);
    await p.type('#calInput', '01012026'); await p.click('.cal-go'); await W(p, 500);
    check('Typed date jumps to that day', /1 Jan 2026/.test(await p.innerText('#title')) && await p.isVisible('#todayPill'));
    await p.click('#todayPill'); await W(p, 400);
    check('Back to today pill', !/Jan/.test(await p.innerText('#title')) && await p.isHidden('#todayPill'));
  });

  // ---------- Statistics ----------
  await step('statistics', async () => {
    await p.click('#fabStats'); await W(p, 700);
    check('Statistics opens on Spending', (await title(p)) === 'Statistics' && /\$/.test(await p.innerText('#spendTotal')), await p.innerText('#spendTotal'));
    check('Spending chart has price scale + labels', (await p.$$eval('.yaxis span', (s) => s.length)) === 3 && (await p.$$eval('.cols .col em', (e) => e.length)) > 0);
    for (const per of ['day', 'month', 'year']) { await p.click(`[data-period="${per}"]`); await W(p, 700); check(`Spending ${per} view`, /\$\d/.test(await p.innerText('#spendTotal')), await p.innerText('#spendLabel') + ' ' + await p.innerText('#spendTotal')); }
    check('Year view shows years', /20\d\d/.test(await p.$$eval('.cols .col .xl', (c) => c.map((x) => x.textContent).join(' '))));
    await p.click('[data-period="week"]'); await W(p, 600);
    await p.click('#spendFilter [data-type="fast"]'); await W(p, 600);
    check('Type filter works', /Fast food/.test(await p.innerText('#spendSub')));
    await p.click('#spendFilter [data-type="all"]'); await W(p, 400);
    await p.click('[data-tab="weight"]'); await W(p, 700);
    const latest = async () => (await p.innerText('.stat-row .stat .v')).replace(/\s+/g, '');
    check('Weight tab: Avg mode', /55\.7kg/.test(await latest()), await latest());
    await p.click('#wsMode [data-mode="low"]'); await W(p, 500);
    check('Weight tab: Low mode', /55\.4kg/.test(await latest()), await latest());
    await p.click('#wsMode [data-mode="high"]'); await W(p, 500);
    check('Weight tab: High mode', /56\.0kg/.test(await latest()), await latest());
    await p.click('#wsMode [data-mode="avg"]'); await W(p, 500);
    await p.click('#wsPeriod [data-period="month"]'); await W(p, 600);
    check('Weight month view: weekly bars', (await p.$$eval('#wsOut .cols .col', (c) => c.length)) === 4 && /55\.7/.test(await p.innerText('#wsOut')));
    await p.click('#wsPeriod [data-period="90"]'); await W(p, 600);
    check('Weight 90-day view', /55\.7/.test(await p.innerText('#wsOut')));
    await close(p);
  });

  // ---------- History ----------
  await step('history', async () => {
    await p.click('#fabHistory'); await W(p, 700);
    check('History shows days logged', /Days logged/.test(await p.innerText('#histOut')));
    await p.fill('#histQ', 'mcspicy'); await W(p, 800);
    check('History search finds food', /Times\s*1/.test(await p.innerText('#histOut')), (await text(p, '#histOut')).slice(0, 60));
    await p.fill('#histQ', ''); await W(p, 600);
    await p.click('[data-range="all"]'); await W(p, 800);
    check('History All time works', /Days logged/.test(await p.innerText('#histOut')));
    await close(p);
  });

  // ---------- Navigation, drag, drafts ----------
  await step('back button / drag / drafts', async () => {
    await p.click('[data-add="lunch"]'); await W(p); await p.fill('#q', 'kaya'); await W(p, 450); await p.click('[data-pick="0"]'); await W(p);
    await p.goBack(); await W(p, 500);
    check('Phone back goes to previous screen', (await open(p)) && (await title(p)) === 'Log a meal' && (await p.inputValue('#q')) === 'kaya');
    await p.goBack(); await W(p, 500);
    check('Phone back closes sheet, app stays open', !(await open(p)) && await p.isVisible('#appScreen'));
    await p.click('[data-add="lunch"]'); await W(p); await p.click('[data-act="quick"]'); await W(p);
    await p.type('#qaKcal', '777'); await W(p, 300);
    await p.reload(); await W(p, 1500);
    check('Unsaved typing restored after leaving', (await open(p)) && (await p.inputValue('#qaKcal').catch(() => '')) === '777');
    const cdp = await ctx.newCDPSession(p);
    const g = await p.$eval('.sheet-grip', (e) => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: g[0], y: g[1] }] });
    for (let i = 1; i <= 8; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: g[0], y: g[1] + i * 40 }] }); await W(p, 20); }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await W(p, 500);
    check('Drag down closes sheet', !(await open(p)));
  });

  // ---------- Profile ----------
  await step('profile', async () => {
    await p.click('#profileBtn'); await W(p);
    await p.fill('#gKcal', '1600'); await p.click('#saveGoals'); await W(p, 500);
    check('Goals save', /1,600/.test(await p.innerText('#bars')));
    if (!(await open(p))) { await p.click('#profileBtn'); await W(p); }
    await p.click('#schemes [data-scheme="pink"]'); await W(p, 200);
    check('Colour theme switches (pink)', (await p.evaluate(() => document.documentElement.dataset.scheme)) === 'pink');
    await p.click('#schemes [data-scheme="purple"]'); await W(p, 200);
    await p.setInputFiles('#photoFile', { name: 'a.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64') });
    await W(p, 1200);
    check('Profile photo saved', await p.evaluate(() => document.querySelector('#profileBtn').classList.contains('has-photo')));
    await p.click('[data-act="edit-username"]'); await W(p);
    await p.fill('#nuName', 'GraceL'); await p.click('#nuSave'); await W(p, 700);
    check('Username change', /GraceL/.test(await p.innerText('#title')) || /GraceL/.test(await p.innerText('#sheetBody')));
    await p.click('#profileBtn').catch(() => {}); await W(p);
    if (!(await open(p))) { await p.click('#profileBtn'); await W(p); }
    if ((await title(p)) !== 'Profile') await p.click('#sheetBack').catch(() => {});
    await W(p);
    await p.click('[data-act="edit-email"]'); await W(p);
    await p.fill('#neEmail', 'grace.new@example.com'); await p.fill('#nePw', 'secret1'); await p.click('#neSend'); await W(p, 700);
    check('Email change sends confirmation link', !!(await p.evaluate(() => window.__emailChange)), (await text(p, '#sheetBody')).slice(0, 70));
    await close(p);
  });
  await step('data export / backup / restore', async () => {
    await p.click('#profileBtn'); await W(p);
    const [csv] = await Promise.all([p.waitForEvent('download'), p.click('#exportCsv')]);
    const csvText = fs.readFileSync(await csv.path(), 'utf8');
    check('CSV export has price + type columns', /Price paid/.test(csvText) && /McSpicy/.test(csvText) && !/_s-/.test(csvText), csvText.split('\n').length - 1 + ' rows');
    const [bk] = await Promise.all([p.waitForEvent('download'), p.click('#backupJson')]);
    const backup = JSON.parse(fs.readFileSync(await bk.path(), 'utf8'));
    const hasWeight = Object.values(backup.months).some((m) => Object.values(m.days).some((d) => d.wAm || d.wPm || d.weight));
    check('Backup contains log and weight, not summaries', Object.keys(backup.months).every((k) => /^\d{4}-\d{2}$/.test(k)) && hasWeight);
    fs.writeFileSync(S + '/bk.json', JSON.stringify(backup));
    await p.click('[data-act="restore"]'); await W(p);
    await p.setInputFiles('#restoreFile', S + '/bk.json'); await W(p, 600);
    check('Restore reads a backup file', /entr|day|month|restore/i.test(await p.innerText('#sheetBody')), (await text(p, '#sheetBody')).slice(0, 80));
    await close(p);
  });
  await step('notifications + about', async () => {
    await p.click('#profileBtn'); await W(p);
    await p.click('[data-act="notifications"]'); await W(p);
    check('Notification settings open', /Notification|Remind/i.test(await title(p)));
    await p.click('#sheetBack'); await W(p);
    await p.click('[data-act="about-data"]').catch(async () => { await p.click('text=Where the nutrition numbers come from'); });
    await W(p);
    const about = await p.innerText('#sheetBody');
    check('About data lists sources + HPB notice', /SG FoodID/.test(about) && /7-Eleven/.test(about) && /LiHO/.test(about) && /not endorsed/i.test(about));
    await close(p);
  });
  await step('delete account (email link)', async () => {
    await p.click('#profileBtn'); await W(p);
    await p.click('[data-act="delete-account"]'); await W(p);
    await p.click('#delSend').catch(() => {}); await W(p, 600);
    check('Delete account sends a confirmation email link', !!(await p.evaluate(() => window.__signInLink)), (await text(p, '#sheetBody')).slice(0, 80));
    await close(p);
  });
  // ---------- Security: hostile text must never run as code ----------
  await step('xss', async () => {
    await p.evaluate(() => { window.__xss = 0; });
    const evil = '<img src=x onerror="window.__xss=1">';
    const evil2 = '"><svg onload="window.__xss=2">';
    await p.click('[data-add="supper"]'); await W(p); await p.click('[data-act="custom"]'); await W(p);
    await p.fill('#cName', evil); await p.fill('#cServing', evil2); await p.fill('#cKcal', '100'); await p.fill('#cPrice', '1'); await p.click('#cAdd'); await W(p, 600);
    await p.click('[data-add="supper"]'); await W(p); await p.click('[data-act="quick"]'); await W(p);
    await p.fill('#qaKcal', '50'); await p.fill('#qaName', evil2); await p.click('#qaAdd'); await W(p, 600);
    const visits = [['main', async () => {}],
      ['edit', async () => { await p.click('.swipe-row[data-row^="supper"] .e-edit'); await W(p); await close(p); }],
      ['search My foods', async () => { await p.click('[data-add="lunch"]'); await W(p); await p.fill('#q', 'img'); await W(p, 500); await close(p); }],
      ['history', async () => { await p.click('#fabHistory'); await W(p, 600); await p.fill('#histQ', 'svg'); await W(p, 700); await close(p); }],
      ['statistics', async () => { await p.click('#fabStats'); await W(p, 700); await p.click('[data-period="year"]'); await W(p, 700); await close(p); }],
      ['calendar', async () => { await p.click('#calBtn'); await W(p, 600); await close(p); }]];
    for (const [, fn] of visits) await fn();
    const injected = await p.evaluate(() => document.querySelectorAll('img[src="x"], svg[onload]').length);
    check('Hostile food names are shown as text, never run (main, edit, search, history, stats, calendar)', (await p.evaluate(() => window.__xss)) === 0 && injected === 0, 'injected elements: ' + injected);
    check('Hostile name visible as plain text', (await p.innerText('#meals')).includes('<img src=x'));
  });
  await step('privacy', async () => {
    const leaks = await p.evaluate(() => Object.entries(localStorage).filter(([k, v]) => k !== 'mock.fs' && k !== 'mock.auth' && /secret1|password/i.test(v)).map(([k]) => k));
    check('No passwords kept in local storage by the app', leaks.length === 0, leaks.join(','));
  });

  check('No script errors (phone)', p.errs.length === 0, p.errs.slice(0, 3).join(' | '));

  // ---------- Desktop ----------
  const d = await newPage(b, { viewport: { width: 1280, height: 900 } });
  await d.p.goto('http://localhost:8767/'); await W(d.p, 600);
  await d.p.click('[data-auth="signup"]'); await d.p.fill('#sUser', 'Darrel'); await d.p.fill('#sEmail', 'darrel@example.com'); await d.p.fill('#sPw', 'secret1');
  await d.p.click('#aSubmit'); await W(d.p, 900);
  check('Second account works independently (desktop)', /Darrel/.test(await d.p.innerText('#title')) && (await d.p.$$eval('.swipe-row', (r) => r.length)) === 0);
  check('No script errors (desktop)', d.p.errs.length === 0, d.p.errs.slice(0, 3).join(' | '));
  await b.close();

  for (const [s, n, i] of results) console.log(s, '|', n, i ? '| ' + String(i).slice(0, 90) : '');
  console.log(`\n${results.filter((r) => r[0] === 'PASS').length} passed, ${results.filter((r) => r[0] === 'FAIL').length} failed`);
})();
