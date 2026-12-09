// After the revert: a username record left without its email gets it back when the owner opens the app.
const { chromium, devices } = require('playwright');
const fs = require('fs');
const S = process.argv[2];
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['iPhone 13'] });
  await ctx.route('https://www.gstatic.com/firebasejs/10.12.2/*', (r) => r.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(S + '/mock/' + r.request().url().split('/').pop(), 'utf8') }));
  await ctx.route('**/firebase-config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: 'self.FIREBASE_CONFIG={apiKey:"test",projectId:"demo"};self.FIREBASE_VAPID_KEY="BTest";' }));
  await ctx.addInitScript(() => { new MutationObserver(() => document.querySelector('[data-tour="end"]')?.click()).observe(document, { childList: true, subtree: true }); });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  const W = (ms = 400) => p.waitForTimeout(ms);
  const rec = () => p.evaluate(() => JSON.parse(localStorage.getItem('mock.fs'))['usernames/grace']);
  await p.goto('http://localhost:8767/'); await W(500);
  await p.click('[data-auth="signup"]'); await p.fill('#sUser', 'Grace'); await p.fill('#sEmail', 'grace@example.com'); await p.fill('#sPw', 'secret1'); await p.click('#aSubmit'); await W(1500);
  console.log('new account record has email:', JSON.stringify(await rec()));
  await p.evaluate(() => { const d = JSON.parse(localStorage.getItem('mock.fs')); delete d['usernames/grace'].email; d['usernames/other'] = { uid: 'x' }; localStorage.setItem('mock.fs', JSON.stringify(d)); });
  console.log('email removed (as by the undone version):', JSON.stringify(await rec()));
  await p.reload(); await W(2000);
  console.log('after opening the app:', JSON.stringify(await rec()), '| other record untouched:', JSON.stringify(await p.evaluate(() => JSON.parse(localStorage.getItem('mock.fs'))['usernames/other'])));
  await p.click('#profileBtn'); await W(); await p.click('#signOutBtn'); await W(800);
  await p.fill('#aLogin', 'GRACE'); await p.fill('#aPw', 'secret1'); await p.click('#aSubmit'); await W(1200);
  console.log('username sign-in works again:', await p.isVisible('#appScreen'), '| errors:', errs);
  await b.close();
})();
