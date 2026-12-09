// Second end-to-end suite: period tracker (logging, log, confirm, reset), backup round trip, CSV safety.
const { chromium, devices } = require('playwright');
const fs = require('fs');
const S = process.argv[2];
const results = [];
const check = (name, ok, info = '') => results.push([ok ? 'PASS' : 'FAIL', name, info]);
const step = async (name, fn) => { try { await fn(); } catch (e) { results.push(['FAIL', name, 'threw: ' + e.message.split('\n')[0]]); } };
async function page(b, opts = devices['iPhone 13']) {
  const ctx = await b.newContext({ ...opts, acceptDownloads: true });
  await ctx.clock.install({ time: new Date("2026-12-01T10:00:00+08:00") }); // the period checks below are written for 1 Dec 2026
  await ctx.route('https://www.gstatic.com/firebasejs/10.12.2/*', (r) => r.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(S + '/mock/' + r.request().url().split('/').pop(), 'utf8') }));
  await ctx.route('**/firebase-config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: 'self.FIREBASE_CONFIG={apiKey:"test",projectId:"demo"};self.FIREBASE_VAPID_KEY="BTest";' }));
  await ctx.addInitScript(() => { new MutationObserver(() => document.querySelector('[data-tour="end"]')?.click()).observe(document, { childList: true, subtree: true }); }); // older tests: skip the new-account tutorial
  const p = await ctx.newPage(); p.errs = [];
  p.on('pageerror', (e) => p.errs.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|device not found/.test(m.text())) p.errs.push(m.text()); });
  return { ctx, p };
}
const W = (p, ms = 350) => p.waitForTimeout(ms);
const signup = async (p, user, email) => {
  await p.goto('http://localhost:8767/'); await W(p, 500);
  await p.click('[data-auth="signup"]'); await p.fill('#sUser', user); await p.fill('#sEmail', email); await p.fill('#sPw', 'secret1');
  await p.click('#aSubmit'); await W(p, 900);
};
const profileDoc = (p) => p.evaluate(() => { const d = JSON.parse(localStorage.getItem('mock.fs')); return d[Object.keys(d).find((k) => /^users\/[^/]+$/.test(k))]; });
const monthDoc = (p, m) => p.evaluate((m) => { const d = JSON.parse(localStorage.getItem('mock.fs')); const k = Object.keys(d).find((x) => x.endsWith('/months/' + m)); return k ? d[k] : null; }, m);
const isOpen = (p) => p.evaluate(() => document.querySelector('#sheet').classList.contains('open'));

(async () => {
  const b = await chromium.launch();
  const { p } = await page(b);
  await signup(p, 'Darrel', 'd@example.com');

  // food + weight first, so we can prove the period tools never touch them
  await step('setup food and weight', async () => {
    await p.click('[data-add="lunch"]'); await W(p); await p.click('[data-act="quick"]'); await W(p);
    await p.fill('#qaKcal', '600'); await p.fill('#qaName', '=HYPERLINK("http://x","click")'); await p.fill('#qaPrice', '5'); await p.click('#qaAdd'); await W(p, 500);
    await p.click('[data-act-main=weight]'); await W(p); await p.fill('#wAm', '70.5'); await p.click('#wSave'); await W(p, 500);
    check('Food and weight logged', /HYPERLINK/.test(await p.innerText('#meals')) && /70\.5/.test(await p.innerText('#weight')));
  });

  await step('period tracker: empty state', async () => {
    await p.click('#cycleBtn'); await W(p, 600);
    check('Tracker opens with first-time message', /Log the first day/.test(await p.innerText('#cyHead')));
    check('No date box (calendar is the way to log past days)', !(await p.$('#cyDate')));
  });
  await step('period tracker: log two periods via the calendar', async () => {
    await p.click('[data-cyact="prev"]'); await W(p); await p.click('[data-cyact="prev"]'); await W(p);
    check('Month arrows move one month at a time', /October 2026/.test(await p.innerText('#cyLabel')), await p.innerText('#cyLabel'));
    await p.click('[data-cy="2026-10-05"]'); await W(p);
    check('Selected bar names the tapped day', /Selected: Mon, 5 Oct/.test(await p.innerText('#cySelBar')));
    await p.click('#cySelBar [data-cyact="start"]'); await W(p, 600);
    await p.click('[data-cy="2026-10-09"]'); await W(p, 400);
    check('Days inside a logged period only offer the end option', !(await p.$('#cySelBar [data-cyact="start"]')) && !!(await p.$('#cySelBar [data-cyact="end"]')));
    await p.click('#cySelBar [data-cyact="end"]'); await W(p, 600);
    await p.click('[data-cy="2026-10-15"]'); await W(p, 400);
    check('Days within 14 days of a period explain why they can\'t be a start', /Can't be a new period/.test(await p.innerText('#cySelBar')));
    await p.click('[data-cyact="next"]'); await W(p, 400);
    await p.click('[data-cy="2026-11-02"]'); await W(p); await p.click('#cySelBar [data-cyact="start"]'); await W(p, 600);
    await p.click('[data-cy="2026-11-06"]'); await W(p, 400); await p.click('#cySelBar [data-cyact="end"]'); await W(p, 600);
    const c = (await profileDoc(p)).cycle;
    check('Starts and ends saved', JSON.stringify(c.starts) === '["2026-10-05","2026-11-02"]' && c.ends['2026-10-05'] === '2026-10-09' && c.ends['2026-11-02'] === '2026-11-06', JSON.stringify(c));
    check('Cycle history: 28-day cycle, 5-day periods', /28 days/.test(await p.innerText('#cySettings')) && /5 days/.test(await p.innerText('#cySettings')));
    check('Logged list shows timing and bleed length', /28-day cycle · on time · bled 5d/.test(await p.innerText('#cySettings')), (await p.innerText('#cySettings .top-foods')).replace(/\s+/g, ' '));
  });
  await step('period tracker: today and predictions', async () => {
    const head = (await p.innerText('#cyHead')).replace(/\s+/g, ' ');
    check('Today shows late period (expected 30 Nov, today 1 Dec)', /Period 1 day late/.test(head), head);
    const nov = await p.$$eval('#cyGrid .cy-cell', (c) => c.map((x) => (x.className.match(/ph-\w+/) || ['-'])[0].slice(3)));
    check('Nov 2–6 period, 15 Nov ovulation, 29 Nov PMS, 30 Nov due', nov[1] === 'period' && nov[5] === 'period' && nov[6] === 'follicular' && nov[14] === 'ovulation' && nov[28] === 'pms' && nov[29] === 'late', nov.join(','));
    await p.click('[data-cy="2026-11-15"]'); await W(p);
    check('Day detail explains the phase with symptoms and effects', /Ovulation/.test(await p.innerText('#cyDay')) && /Energy/.test(await p.innerText('#cyDay')) && /Appetite/.test(await p.innerText('#cyDay')));
  });
  await step('period tracker: daily log', async () => {
    await p.click('[data-cy="2026-11-03"]'); await W(p);
    await p.click('[data-cylog="f:medium"]'); await W(p, 200); await p.click('[data-cylog="s:cramps"]'); await W(p, 200); await p.click('[data-cylog="m:irritable"]'); await W(p, 500);
    const m = await monthDoc(p, '2026-11');
    check('Flow/symptom/mood saved on the day', JSON.stringify(m.days['2026-11-03'].cy) === '{"f":"medium","s":["cramps"],"m":["irritable"]}', JSON.stringify(m.days['2026-11-03']));
    check('Logged day shows a mark', !!(await p.$('[data-cy="2026-11-03"] .cy-mark')));
    await p.click('[data-cylog="f:medium"]'); await W(p, 400);
    check('Tapping a chip again turns it off', !(await p.$('[data-cylog="f:medium"].on')));
  });
  await step('period tracker: confirm before removing', async () => {
    await p.click('[data-cy="2026-11-06"]'); await W(p, 1000);
    await p.click('#cySelBar [data-cyact="unend"]'); await W(p, 400);
    check('Remove asks in a pop-up', /Remove this period end\?/.test(await p.innerText('.confirm-box')));
    await p.click('[data-cf="no"]'); await W(p, 400);
    check('Cancel keeps it', (await profileDoc(p)).cycle.ends['2026-11-02'] === '2026-11-06');
    await p.click('#cySelBar [data-cyact="unend"]'); await W(p, 400); await p.click('[data-cf="yes"]'); await W(p, 700);
    check('Remove deletes it from storage', !(await profileDoc(p)).cycle.ends['2026-11-02']);
    await p.click('#cySelBar [data-cyact="end"]'); await W(p, 700);
  });
  await step('period tracker: back button and reopening', async () => {
    await p.click('[data-cy="2026-11-02"]'); await W(p, 1000);
    await p.click('#cySelBar [data-cyact="remove"]'); await W(p, 400);
    await p.goBack(); await W(p, 500);
    check('Back closes only the pop-up', !(await p.$('.confirm-wrap')) && await isOpen(p) && (await profileDoc(p)).cycle.starts.length === 2);
    await p.click('#sheetClose'); await W(p);
    for (let i = 0; i < 4; i++) { await p.click('#cycleBtn'); await W(p, 300); await p.click('#sheetClose'); await W(p, 300); }
    await p.click('#cycleBtn'); await W(p, 500);
    const l0 = await p.innerText('#cyLabel'); await p.click('[data-cyact="prev"]'); await W(p, 300);
    check('After reopening 5 times one arrow tap still moves one month', l0 === 'December 2026' && (await p.innerText('#cyLabel')) === 'November 2026', l0 + ' -> ' + await p.innerText('#cyLabel'));
    await p.click('#sheetClose'); await W(p);
  });

  let backupFile;
  await step('backup includes everything', async () => {
    await p.click('#profileBtn'); await W(p);
    await p.click('[data-scheme="blue"]'); await W(p, 200);
    await p.click('[data-phcolor="period:pink"]'); await W(p, 200);
    const [csv] = await Promise.all([p.waitForEvent('download'), p.click('#exportCsv')]);
    const csvText = fs.readFileSync(await csv.path(), 'utf8');
    check('CSV neutralises formula-like text', csvText.includes("'=HYPERLINK") && !/,=HYPERLINK|^=HYPERLINK/m.test(csvText));
    const [bk] = await Promise.all([p.waitForEvent('download'), p.click('#backupJson')]);
    backupFile = S + '/bk2.json'; fs.copyFileSync(await bk.path(), backupFile);
    const j = JSON.parse(fs.readFileSync(backupFile, 'utf8'));
    check('Backup has period data, colours and theme', j.profile.cycle?.starts?.length === 2 && j.profile.cycleColors?.period === 'pink' && j.profile.scheme === 'blue', JSON.stringify(j.profile).slice(0, 160));
    check('Backup has food, weight and daily period log', JSON.stringify(j.months).includes('HYPERLINK') && JSON.stringify(j.months).includes('"wAm":70.5') && JSON.stringify(j.months).includes('"cramps"'));
    await p.click('#sheetClose'); await W(p);
  });

  await step('reset period tracker', async () => {
    await p.click('#profileBtn'); await W(p);
    await p.click('#cyResetAll'); await W(p, 400);
    check('Reset needs an emailed link first', (await p.innerText('#sheetTitle')) === 'Reset period tracker' && (await profileDoc(p)).cycle.starts.length === 2);
    await p.click('#rsSend'); await W(p, 500);
    const link = await p.evaluate(() => window.__signInLink);
    await p.goto(link.url + '&oobCode=x'); await W(p, 900);
    await p.click('#rfGo'); await W(p, 900);
    await p.click('#rcGo'); await W(p, 400);
    check('Reset asks "Are you sure?"', /Are you sure\?/.test(await p.innerText('.confirm-box')));
    await p.click('[data-cf="no"]'); await W(p, 300);
    check('Cancel keeps period data', (await profileDoc(p)).cycle.starts.length === 2);
    await p.click('#rcGo'); await W(p, 400); await p.click('[data-cf="yes"]'); await W(p, 1500);
    await p.click('#rcDone'); await W(p, 1200);
    const prof = await profileDoc(p);
    const nov = await monthDoc(p, '2026-11'), dec = await monthDoc(p, '2026-12');
    check('Reset clears periods and reminder settings', JSON.stringify(prof.cycle) === '{}' && prof.cycleNotify?.enabled === false, JSON.stringify({ c: prof.cycle, n: prof.cycleNotify }));
    check('Reset removes every daily flow/symptom/mood log', !JSON.stringify(nov).includes('"cy"'));
    check('Reset keeps food, weight, colours and theme', JSON.stringify(dec).includes('HYPERLINK') && JSON.stringify(dec).includes('70.5') && prof.cycleColors?.period === 'pink' && prof.scheme === 'blue');
    await p.click('#sheetClose').catch(() => {}); await W(p);
    await p.click('#cycleBtn'); await W(p, 600);
    check('Tracker shows the first-time state again', /Log the first day/.test(await p.innerText('#cyHead')));
    await p.click('[data-cyact="prev"]'); await W(p, 500);
    check('No marks left on the calendar', (await p.$$eval('#cyGrid .cy-mark, #cyGrid [class*="ph-"]', (c) => c.length)) === 0);
    await p.click('#sheetClose'); await W(p);
  });
  check('No script errors (main account)', p.errs.length === 0, p.errs.slice(0, 3).join(' | '));

  await step('restore into a new account', async () => {
    const q = (await page(b)).p;
    await signup(q, 'Grace', 'g@example.com');
    await q.click('#profileBtn'); await W(q); await q.click('[data-act="restore"]'); await W(q);
    await q.setInputFiles('#restoreFile', backupFile); await W(q, 600);
    await q.click('#restoreGo'); await W(q, 600);
    if (await q.$('#restoreGo')) { await q.click('#restoreGo').catch(() => {}); await W(q, 1500); }
    await W(q, 1500);
    const prof = await profileDoc(q); const dec = await monthDoc(q, '2026-12'); const nov = await monthDoc(q, '2026-11');
    check('Restore brings back food and weight', JSON.stringify(dec).includes('HYPERLINK') && JSON.stringify(dec).includes('70.5'));
    check('Restore brings back periods and daily log', JSON.stringify(prof.cycle?.starts) === '["2026-10-05","2026-11-02"]' && JSON.stringify(nov).includes('cramps'), JSON.stringify(prof.cycle));
    check('Restore brings back colours and theme', prof.cycleColors?.period === 'pink' && prof.scheme === 'blue');
    check('No script errors (restore account)', q.errs.length === 0, q.errs.slice(0, 3).join(' | '));
  });
  await b.close();
  for (const [s, n, i] of results) console.log(s, '|', n, i ? '| ' + String(i).slice(0, 110) : '');
  console.log(`\n${results.filter((r) => r[0] === 'PASS').length} passed, ${results.filter((r) => r[0] === 'FAIL').length} failed`);
})();
