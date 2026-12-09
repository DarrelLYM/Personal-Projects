// Rapid random tapping on the period tracker, then checks storage and the calendar for damage.
const { chromium, devices } = require('playwright');
const fs = require('fs');
const S = process.argv[2];
const WAIT = Number(process.argv[3] || 0); // ms between actions (0 = as fast as possible)
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['iPhone 13'] });
  await ctx.route('https://www.gstatic.com/firebasejs/10.12.2/*', (r) => r.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(S + '/mock/' + r.request().url().split('/').pop(), 'utf8') }));
  await ctx.route('**/firebase-config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: 'self.FIREBASE_CONFIG={apiKey:"test",projectId:"demo"};self.FIREBASE_VAPID_KEY="BTest";' }));
  await ctx.addInitScript(() => { new MutationObserver(() => document.querySelector('[data-tour="end"]')?.click()).observe(document, { childList: true, subtree: true }); }); // older tests: skip the new-account tutorial
  const p = await ctx.newPage(); const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await p.goto('http://localhost:8767/'); await p.waitForTimeout(500);
  await p.click('[data-auth="signup"]'); await p.fill('#sUser', 'Grace'); await p.fill('#sEmail', 'g@example.com'); await p.fill('#sPw', 'secret1');
  await p.click('#aSubmit'); await p.waitForTimeout(900);
  await p.click('#cycleBtn'); await p.waitForTimeout(500);
  await p.click('[data-cyact="prev"]'); await p.waitForTimeout(300);
  let seed = 7; const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  const snaps = [];
  for (let i = 0; i < 300; i++) {
    const r = rnd(10);
    try {
      if (await p.$('.confirm-wrap')) { await p.click(rnd(2) ? '[data-cf="yes"]' : '[data-cf="no"]', { timeout: 1500 }); await p.waitForTimeout(200); continue; }
      if (r < 4) { const d = 1 + rnd(30); await p.click(`[data-cy="2026-11-${String(d).padStart(2, '0')}"]`, { timeout: 1500 }); }
      else if (r < 8) { const btns = await p.$$('#cySelBar button'); if (btns.length) await btns[rnd(btns.length)].click({ timeout: 1500 }); }
      else if (r === 8) { const q = await p.$('#cyQuick button'); if (q) await q.click({ timeout: 1500 }); }
      else { await p.click('[data-cyact="next"]', { timeout: 1500 }); await p.click('[data-cyact="prev"]', { timeout: 1500 }); }
    } catch (e) { errs.push('action ' + i + ': ' + e.message.split('\n')[0]); }
    if (WAIT) await p.waitForTimeout(WAIT);
    if (i % 30 === 0) {
      const st = await p.evaluate(() => ({ label: document.querySelector('#cyLabel')?.textContent, cells: document.querySelectorAll('#cyGrid .cy-cell').length, colored: document.querySelectorAll('#cyGrid .cy-cell[class*="ph-"]').length }));
      snaps.push(`${i}:${st.cells}c/${st.colored}col`);
    }
  }
  await p.waitForTimeout(1500);
  const data = await p.evaluate(() => { const d = JSON.parse(localStorage.getItem('mock.fs')); return d[Object.keys(d).find((k) => /^users\/[^/]+$/.test(k))].cycle; });
  console.log('snapshots:', snaps.join(' | '));
  console.log('stored cycle:', JSON.stringify(data));
  const stale = Object.keys(data?.ends || {}).filter((k) => !(data.starts || []).includes(k));
  console.log('stale ends left in storage:', stale);
  const uiState = await p.evaluate(() => document.querySelectorAll('#cyGrid .cy-cell').length + ' cells, ' + document.querySelectorAll('#cyGrid .cy-cell[class*="ph-"]').length + ' coloured');
  await p.reload(); await p.waitForTimeout(1200); await p.click('#cycleBtn'); await p.waitForTimeout(500); await p.click('[data-cyact="prev"]'); await p.waitForTimeout(400);
  console.log('before reload:', uiState, '| after reload Nov:', await p.evaluate(() => document.querySelectorAll('#cyGrid .cy-cell').length + ' cells, ' + document.querySelectorAll('#cyGrid .cy-cell[class*="ph-"]').length + ' coloured'));
  console.log('errors:', errs.length, errs.slice(0, 8));
  await b.close();
})();
