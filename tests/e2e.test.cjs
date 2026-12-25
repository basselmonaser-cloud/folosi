// اختبارات عملية في متصفح Chromium حقيقي (Playwright).
// التشغيل: npm i playwright@1.56.1 && node --test tests/e2e.test.cjs
// لا تُستخدم أي بيانات مالية حقيقية — كل البيانات هنا تجريبية.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execSync } = require('node:child_process');
const { chromium } = require('playwright');

const APP = path.resolve(__dirname, '..');
const OLD = process.env.FOLOSI_OLD_ROOT; // جذر نسخة 2.3 الأصلية لاختبار الترقية
const SHOTS = process.env.FOLOSI_SHOTS || path.join(os.tmpdir(), 'folosi-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const SW_VERSION = /VERSION = '([^']+)'/.exec(fs.readFileSync(path.join(APP, 'sw.js'), 'utf8'))[1];
const RATES = { result: 'success', rates: { USD: 1, SAR: 3.75, YER: 235.87, EUR: 0.89, AED: 3.6725 }, time_last_update_unix: 1791331200 };

// خادم ملفات بسيط يمكن تبديل جذره (لمحاكاة نشر إصدار جديد على نفس الرابط)
let root = APP;
// FOLOSI_PREFIX=/folosi/ يحاكي GitHub Pages (التطبيق داخل مجلد فرعي وليس في جذر النطاق)
const PREFIX = process.env.FOLOSI_PREFIX || '/';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (!p.startsWith(PREFIX)) { res.writeHead(404); return res.end('nf'); }
  // FOLOSI_PRETTY=1 يحاكي Cloudflare Pages: ‎/index.html ← ‎/ ، و‎/x.html ← ‎/x (تحويل 308)
  if (process.env.FOLOSI_PRETTY && /\.html$/.test(p)) { res.writeHead(308, { Location: p.endsWith('/index.html') ? p.slice(0, -10) : p.slice(0, -5) }); return res.end(); }
  p = '/' + p.slice(PREFIX.length);
  if (p.endsWith('/')) p += 'index.html';
  else if (process.env.FOLOSI_PRETTY && !path.extname(p)) p += '.html';
  const f = path.join(root, p);
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('nf'); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  fs.createReadStream(f).pipe(res);
});
let BASE, browser;
test.before(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  BASE = `http://localhost:${server.address().port}${PREFIX}`;
  browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
});
test.after(async () => { await browser?.close(); server.close(); });

async function newApp(opts = {}) {
  const { goldFail, goldPrice, studio, ...ctxOpts } = opts;
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ar-SA', acceptDownloads: true, ...ctxOpts });
  await ctx.route(/open\.er-api\.com|cdn\.jsdelivr\.net/, (r) => r.fulfill({ json: RATES }));
  // أسعار ذهب وهمية للاختبار (لا اتصال حقيقي): 3110.34768$ للأونصة = 100$ للجرام الخالص
  ctx.goldCalls = 0;
  await ctx.route(/api\.gold-api\.com/, (r) => (ctx.goldCalls++, opts.goldFail ? r.abort() : r.fulfill({ json: /XAG/.test(r.request().url()) ? { price: 31.1034768, currency: 'USD', updatedAt: '2026-10-17T09:00:00Z' } : { price: opts.goldPrice || 3110.34768, currency: 'USD', updatedAt: '2026-10-17T09:00:00Z' } })));
  await ctx.route(/api\.twelvedata\.com/, (r) => { const u = new URL(r.request().url()); return r.fulfill({ json: u.searchParams.get('mic_code') === 'XSAU' ? { status: 'error', code: 403, message: 'plan' } : { close: '220', currency: 'USD', datetime: '2026-10-16', is_market_open: false } }); });
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  await page.goto(BASE);
  await ready(page);
  // ننتظر انتهاء أول حفظ حتى لا يتسابق مع بيانات يحقنها الاختبار
  await page.waitForFunction(() => !window.__folosi || /محفوظ/.test(document.getElementById('saveStatus')?.textContent || ''), null, { timeout: 10000 }).catch(() => {});
  // الذهب لا يُحدَّث تلقائيًا في 4.0؛ نسجل أي طلب لمزود الذهب لنتحقق أنه لا يحدث إلا بطلب المستخدم
  await page.waitForTimeout(300);
  // 4.1: الرئيسية الافتراضية «الاستوديو»؛ الاختبارات القديمة تختبر الرئيسية الكلاسيكية (في الذاكرة فقط)
  if (!studio && await page.evaluate(() => !!window.__folosi?.data)) await classicHome(page);
  return { ctx, page };
}
// جاهز = البيانات محمّلة، أو شاشة قفل/خطأ فعلية (وليس شاشة «جارٍ التحقق» الافتراضية)
const ready = (page) => page.waitForFunction(() => window.__folosi?.data || (() => { const l = document.getElementById('lock'); return l && !l.hidden && !!l.querySelector('[data-k], #pwIn, #eRetry, #recIn'); })(), null, { timeout: 15000 });
const state = (page) => page.evaluate(() => JSON.parse(JSON.stringify(window.__folosi.data)));
const sheetClosed = (page) => page.waitForFunction(() => !document.getElementById('sheet').open);
const sheet = (page) => page.locator('#sheet');
async function selectByText(loc, startsWith) {
  const v = await loc.evaluate((sel, t) => [...sel.options].find((o) => o.textContent.trim().startsWith(t))?.value, startsWith);
  assert.ok(v, 'لم يُعثر على الخيار: ' + startsWith);
  await loc.selectOption(v);
}
async function addAccount(page, name, opening, currency) {
  await page.evaluate(() => (location.hash = '#/accounts'));
  await page.getByRole('button', { name: 'إضافة حساب' }).click();
  const s = sheet(page);
  await s.locator('[name=name]').fill(name);
  await s.locator('[name=opening]').fill(String(opening));
  if (currency) await s.locator('[name=currency]').selectOption(currency);
  await s.locator('button[type=submit]').click();
  await sheetClosed(page);
}
async function addTx(page, { type = 'expense', amount, account, category, note, currency, rate }) {
  // 4.1: زر الإضافة يفتح الإدخال السريع؛ النموذج الكامل من «تفاصيل أكثر»
  await page.click('.nav-add'); await page.waitForSelector('#sheet [name=amount]');
  if (await page.locator('#stMoreBtn').count()) { await page.click('#stMoreBtn'); await page.waitForSelector('#sheet #fNote'); } // النسخ الأقدم تفتح النموذج الكامل مباشرة
  const s = sheet(page);
  if (type === 'income') await s.locator('[data-pick="type"][data-value="income"]').click();
  await s.locator('[name=amount]').fill(String(amount));
  if (account) await selectByText(s.locator('[name=accountId]'), account);
  if (currency) await s.locator('[name=currency]').selectOption(currency);
  if (rate) await s.locator('[name=rate]').fill(String(rate));
  if (category) await s.locator(`[data-pick="category"][data-value="${category}"]`).click();
  if (note) await s.locator('[name=note]').fill(note);
  await s.locator('button[type=submit]').click();
  await sheetClosed(page);
}
const accId = async (page, name) => (await state(page)).accounts.find((a) => a.name === name).id;
const balanceOf = (page, name) => page.evaluate((n) => {
  const d = window.__folosi.data, a = d.accounts.find((x) => x.name === n);
  let b = a.opening; for (const t of d.transactions) if (t.accountId === a.id) b += (t.type === 'income' ? 1 : -1) * t.amount;
  for (const t of d.transfers) { if (t.from === a.id) b -= t.fromAmount; if (t.to === a.id) b += t.toAmount; } return Math.round(b * 100) / 100;
}, name);
// 4.1: الرئيسية الافتراضية «الاستوديو»؛ اختبارات الرئيسية الكلاسيكية تختارها صراحة (في الذاكرة فقط)
const classicHome = async (page) => { if (await page.evaluate(() => { const d = window.__folosi?.data; if (!d || (d.settings.homeStyle === 'classic' && d.settings.simple === false)) return false; d.settings.homeStyle = 'classic'; d.settings.simple = false; return true; })) await page.evaluate(() => { const h = location.hash; location.hash = '#/more'; location.hash = h || '#/home'; }); };
const heroText = async (page) => { await classicHome(page); return page.locator('#v-home .hero .big').innerText(); };

test('1. إضافة وتعديل وحذف دخل ومصروف من الواجهة', async () => {
  const { ctx, page } = await newApp();
  await addAccount(page, 'الراجحي', 1000);
  await addTx(page, { amount: '٣٥', account: 'الراجحي', category: 'مطاعم وتوصيل', note: 'غداء' });
  await addTx(page, { type: 'income', amount: '5000', account: 'الراجحي', category: 'راتب' });
  assert.equal(await balanceOf(page, 'الراجحي'), 5965);
  await page.evaluate(() => (location.hash = '#/home'));
  assert.match(await heroText(page), /5,965\.00/);
  // تعديل
  await page.locator('#v-home [data-action="open-tx"]', { hasText: 'مطاعم' }).click();
  await sheet(page).getByRole('button', { name: 'تعديل' }).click();
  await sheet(page).locator('[name=amount]').fill('50');
  await sheet(page).locator('button[type=submit]').click(); await sheetClosed(page);
  assert.equal(await balanceOf(page, 'الراجحي'), 5950);
  // حذف مع إلغاء ثم تأكيد
  await page.locator('#v-home [data-action="open-tx"]', { hasText: 'مطاعم' }).click();
  await sheet(page).getByRole('button', { name: 'حذف' }).click();
  await page.locator('#modal [data-r="0"]').click();
  assert.equal((await state(page)).transactions.length, 2, 'الإلغاء لا يحذف');
  await sheet(page).getByRole('button', { name: 'حذف' }).click();
  await page.locator('#modal [data-r="1"]').click(); await sheetClosed(page);
  assert.equal((await state(page)).transactions.length, 1);
  assert.equal(await balanceOf(page, 'الراجحي'), 6000);
  // التحقق: المبلغ إلزامي
  await page.click('.nav-add'); await sheet(page).locator('button[type=submit]').click();
  assert.match(await page.locator('#sfErr').innerText(), /أكبر من صفر/);
  await page.locator('#sheet [data-close]').click();
  // تكرار سريع لنفس العملية يطلب تأكيدًا
  await addTx(page, { amount: '20', account: 'الراجحي', category: 'مقاضي' });
  await page.click('.nav-add'); const s = sheet(page);
  await s.locator('[name=amount]').fill('20'); await selectByText(s.locator('[name=accountId]'), 'الراجحي');
  await s.locator('[data-pick="category"][data-value="مقاضي"]').click(); await s.locator('button[type=submit]').click();
  await page.waitForSelector('#modal[open]'); assert.match(await page.locator('#modal').innerText(), /مشابهة/);
  await page.locator('#modal [data-r="0"]').click();
  assert.equal((await state(page)).transactions.length, 2, 'لم تُسجل العملية المكررة');
  assert.deepEqual(page.errors, []);
  await ctx.close();
});

test('2. التحويل بين الحسابات وقائمة الوجهة', async () => {
  const { ctx, page } = await newApp();
  await addAccount(page, 'الإنماء', 800);
  await page.getByRole('button', { name: 'تحويل بين الحسابات' }).click();
  const s = sheet(page);
  await selectByText(s.locator('[name=from]'), 'الإنماء');
  const toOptions = await s.locator('[name=to] option').allInnerTexts();
  assert.ok(!toOptions.some((t) => t.startsWith('الإنماء')), 'حساب المصدر لا يظهر في الوجهة');
  await selectByText(s.locator('[name=to]'), 'كاش');
  await s.locator('[name=amount]').fill('300');
  await s.locator('button[type=submit]').click(); await sheetClosed(page);
  assert.equal(await balanceOf(page, 'الإنماء'), 500);
  assert.equal(await balanceOf(page, 'كاش'), 300);
  await page.evaluate(() => (location.hash = '#/home'));
  assert.match(await heroText(page), /800\.00/, 'الإجمالي لا يتغير بالتحويل');
  assert.match(await page.locator('.stat').first().innerText(), /0\.00/, 'التحويل ليس دخلًا');
  // تحويل أكبر من الرصيد يطلب تأكيدًا
  await classicHome(page); await page.locator('[data-shortcut="transfer"]').click();
  await selectByText(s.locator('[name=from]'), 'كاش'); await s.locator('[name=amount]').fill('9999');
  await s.locator('button[type=submit]').click(); await page.waitForSelector('#modal[open]');
  await page.locator('#modal [data-r="0"]').click();
  assert.equal((await state(page)).transfers.length, 1);
  await ctx.close();
});

test('3+6. الأرصدة والتقارير والعملات وأسعار الصرف', async () => {
  const { ctx, page } = await newApp();
  await addAccount(page, 'محفظة دولار', 100, 'USD');
  await addAccount(page, 'حساب يمني', 140000, 'YER');
  await page.evaluate(() => (location.hash = '#/home'));
  // 100 USD = 375 SAR ، 140000 YER / 235.87 * 3.75
  const yerAuto = (140000 / 235.87) * 3.75;
  assert.match(await heroText(page), new RegExp((375 + yerAuto).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace('.', '\\.')));
  // سعر يدوي للريال اليمني: 1 SAR = 140 YER
  await page.evaluate(() => (location.hash = '#/settings'));
  await page.locator('#v-settings [data-action="manual-rate"][data-cur="YER"]').first().click();
  const s = sheet(page);
  await s.locator('[name=code]').selectOption('YER'); await s.locator('[name=ref]').selectOption('SAR'); await s.locator('[name=value]').fill('140');
  await s.locator('button[type=submit]').click(); await sheetClosed(page);
  await page.evaluate(() => (location.hash = '#/home'));
  assert.match(await heroText(page), /1,375\.00/, '375 + 1000');
  // مصروف بالدولار من حساب بالريال يحفظ الأصل
  await addTx(page, { amount: '10', account: 'كاش', currency: 'USD', category: 'تسوق' });
  const t = (await state(page)).transactions.at(-1);
  assert.equal(t.amount, 37.5); assert.equal(t.origAmount, 10); assert.equal(t.origCurrency, 'USD');
  // تحويل بين عملتين بسعر واضح
  await classicHome(page); await page.locator('[data-shortcut="transfer"]').click();
  await selectByText(s.locator('[name=from]'), 'محفظة دولار'); await selectByText(s.locator('[name=to]'), 'كاش');
  await s.locator('[name=amount]').fill('20');
  assert.match(await s.locator('#tRateHint').innerText(), /1 USD = 3\.75 SAR/);
  assert.equal(await s.locator('[name=toAmount]').inputValue(), '75');
  await s.locator('[name=toAmount]').fill('74'); await s.locator('[name=toAmount]').dispatchEvent('input');
  await s.locator('button[type=submit]').click(); await sheetClosed(page);
  assert.equal(await balanceOf(page, 'محفظة دولار'), 80); assert.equal(await balanceOf(page, 'كاش'), 36.5);
  // التقارير: مصروف الشهر = 37.5
  await page.evaluate(() => (location.hash = '#/reports'));
  assert.match(await page.locator('#v-reports .kpis').first().innerText(), /37\.50/);
  await page.locator('[data-rep-mode="year"]').click();
  assert.equal(await page.locator('#v-reports svg.chart rect').count(), 24);
  // فشل الاتصال: لا أسعار مخترعة
  await page.evaluate(() => window.__folosi.setRates({ perUSD: {}, manual: {} }));
  await page.evaluate(() => (location.hash = '#/home'));
  assert.match(await page.locator('#v-home').innerText(), /لا يتوفر سعر صرف/);
  await ctx.close();
});

test('4+5. العملاء والدفعات الجزئية والديون والادخار', async () => {
  const { ctx, page } = await newApp();
  await page.evaluate(() => (location.hash = '#/clients'));
  await page.getByRole('button', { name: 'إضافة عميل / مشروع' }).click();
  const s = sheet(page);
  await s.locator('[name=client]').fill('عميل تجريبي'); await s.locator('[name=phone]').fill('+966500000000');
  await s.locator('[name=name]').fill('مونتاج إعلان'); await s.locator('[name=amount]').fill('3000');
  await s.locator('[name=initialPaid]').fill('1000');
  await s.locator('button[type=submit]').click(); await sheetClosed(page);
  await page.locator('[data-action="open-project"]').first().click();
  await sheet(page).getByRole('button', { name: 'تسجيل دفعة' }).click();
  await s.locator('[name=amount]').fill('500'); await s.locator('button[type=submit]').click();
  await page.waitForFunction(() => document.querySelector('#sheet h2')?.textContent.includes('عميل تجريبي'));
  let d = await state(page);
  assert.equal(d.projects[0].payments.length, 2);
  assert.equal(d.transactions.filter((t) => t.type === 'income').length, 2, 'دفعتان = دخلان فقط');
  assert.equal(await balanceOf(page, 'كاش'), 1500);
  assert.match(await sheet(page).innerText(), /1,500\.00/);
  await page.locator('#sheet [data-close]').click();
  await page.evaluate(() => (location.hash = '#/home'));
  assert.match(await page.locator('.stat').nth(2).innerText(), /1,500\.00/, 'مستحقات لي');
  assert.match(await page.locator('.stat').nth(0).innerText(), /1,500\.00/, 'دخل الشهر = المستلم فقط');
  await page.locator('.stat').nth(2).click(); await page.waitForSelector('#v-detail.active');
  assert.match(await page.locator('#v-detail').innerText(), /مونتاج إعلان/);
  // دين بسلفة من الحساب
  await page.evaluate(() => (location.hash = '#/debts'));
  await page.getByRole('button', { name: 'إضافة دين لي' }).click();
  await s.locator('[name=party]').fill('صديق'); await s.locator('[name=amount]').fill('200');
  await s.locator('[data-pick="origin"][data-value="lent"]').click();
  await selectByText(s.locator('[name=movementAccountId]'), 'كاش');
  await s.locator('button[type=submit]').click(); await sheetClosed(page);
  assert.equal(await balanceOf(page, 'كاش'), 1300);
  await page.locator('[data-action="open-ob"]').first().click();
  await sheet(page).getByRole('button', { name: 'تسجيل تحصيل' }).click();
  await s.locator('[name=amount]').fill('50'); await s.locator('button[type=submit]').click();
  await page.waitForFunction(() => document.querySelector('#sheet h2')?.textContent.includes('صديق'));
  d = await state(page);
  assert.equal(d.obligations[0].payments.length, 1);
  assert.equal(await balanceOf(page, 'كاش'), 1350);
  await page.locator('#sheet [data-close]').click();
  await page.evaluate(() => (location.hash = '#/home'));
  assert.match(await page.locator('.stat').nth(0).innerText(), /1,500\.00/, 'تحصيل السلفة ليس دخلًا');
  // ادخار
  await page.evaluate(() => (location.hash = '#/goals'));
  await page.getByRole('button', { name: 'هدف جديد' }).click();
  await s.locator('[name=name]').fill('طوارئ'); await s.locator('[name=target]').fill('1000');
  await s.locator('button[type=submit]').click(); await sheetClosed(page);
  await page.locator('[data-action="open-goal"]').click();
  await s.locator('[name=amount]').fill('250'); await page.locator('[data-goal-op="add"]').click();
  await page.waitForFunction(() => document.querySelector('#sheet')?.innerText.includes('250.00'));
  assert.equal((await state(page)).goals[0].saved, 250);
  await page.locator('#sheet [data-close]').click();
  // فاتورة متكررة
  await page.evaluate(() => (location.hash = '#/recurring'));
  await page.getByRole('button', { name: 'إضافة عملية مجدولة' }).click();
  await s.locator('[name=name]').fill('إنترنت'); await s.locator('[name=amount]').fill('99');
  await s.locator('button[type=submit]').click(); await sheetClosed(page);
  await page.locator('#v-recurring [data-action="post-rec"]').click();
  await s.locator('button[type=submit]').click(); await sheetClosed(page);
  d = await state(page);
  assert.ok(d.recurring[0].next > d.transactions.at(-1).date);
  assert.equal(await balanceOf(page, 'كاش'), 1251);
  await ctx.close();
});

test('7. الحفظ بعد إغلاق المتصفح بالكامل وإعادة فتحه', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'folosi-profile-'));
  let ctx = await chromium.launchPersistentContext(dir, { ...(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {}), viewport: { width: 390, height: 844 } });
  let page = ctx.pages()[0] || (await ctx.newPage());
  await page.goto(BASE); await ready(page);
  await addTx(page, { type: 'income', amount: '1234.5', category: 'فريلانس' });
  await ctx.close(); // إغلاق كامل
  ctx = await chromium.launchPersistentContext(dir, { ...(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {}), viewport: { width: 390, height: 844 } });
  page = ctx.pages()[0] || (await ctx.newPage());
  await page.goto(BASE); await ready(page);
  const d = await state(page);
  assert.equal(d.transactions.length, 1); assert.equal(d.transactions[0].amount, 1234.5);
  const both = await page.evaluate(async () => {
    const ls = JSON.parse(localStorage.getItem('folosi_v2'));
    const idb = await new Promise((res) => { const r = indexedDB.open('folosi-store', 1); r.onsuccess = () => { const g = r.result.transaction('snapshots').objectStore('snapshots').get('latest'); g.onsuccess = () => res(g.result); }; });
    return [ls.transactions.length, idb.transactions.length];
  });
  assert.deepEqual(both, [1, 1], 'محفوظ في IndexedDB و localStorage');
  await ctx.close();
});

test('8. العمل دون إنترنت بعد أول تحميل', async () => {
  const { ctx, page } = await newApp();
  await page.waitForFunction(() => navigator.serviceWorker.controller || navigator.serviceWorker.ready.then(() => true), null, { timeout: 15000 });
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload(); await ready(page);
  assert.ok(await page.evaluate(() => !!navigator.serviceWorker.controller));
  await ctx.setOffline(true);
  await page.reload(); await ready(page);
  assert.equal(await page.locator('#netStatus').isVisible(), true, 'يظهر «دون اتصال»');
  await addTx(page, { amount: '15', category: 'مواصلات' });
  assert.equal((await state(page)).transactions.length, 1);
  // ثروتي والذهب دون إنترنت: كل الوحدات مخزنة، وآخر سعر ذهب محفوظ يُعرض بتاريخه
  for (const v of ['wealth', 'gold', 'stocks', 'search', 'alerts', 'integrity']) { await page.evaluate((x) => (location.hash = '#/' + x), v); await page.waitForSelector(`#v-${v}.active`); }
  await page.evaluate(() => (location.hash = '#/gold'));
  assert.match(await page.locator('#v-gold').innerText(), /الذهب يُعرض بالجرامات فقط/);
  assert.deepEqual(page.errors, []);
  await page.evaluate(() => (location.hash = '#/settings'));
  await page.getByRole('button', { name: 'تحديث الأسعار الآن' }).click();
  await page.waitForFunction(() => document.getElementById('toast').textContent.includes('آخر أسعار محفوظة'));
  const rates = await page.evaluate(() => JSON.parse(localStorage.getItem('folosi_fx_rates_v1')));
  assert.equal(rates.perUSD.SAR, 3.75, 'آخر أسعار معروفة محفوظة للعمل دون إنترنت');
  await ctx.setOffline(false);
  await ctx.close();
});

test('9. الترقية من الإصدار 2.3 المنشور + إشعار التحديث', { skip: !OLD && 'FOLOSI_OLD_ROOT غير محدد' }, async () => {
  const site = fs.mkdtempSync(path.join(os.tmpdir(), 'folosi-site-'));
  execSync(`cp -R "${OLD}/." "${site}/"`); root = site;
  test.after(() => { root = APP; });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  await page.goto(BASE); await page.waitForSelector('#total');
  // التطبيق القديم يعيد تحميل الصفحة عند أول تفعيل لـ Service Worker — ننتظر استقراره
  await page.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 15000 });
  await page.waitForTimeout(1500); await page.waitForSelector('#total');
  // بيانات تجريبية بصيغة 2.3 (مشروع بدفعة، دين، تحويل، هدف) ثم يقرأها التطبيق القديم نفسه
  await page.evaluate(() => {
    const d = { schema: 2, updatedAt: new Date().toISOString(),
      accounts: [{ id: 'a1', name: 'الكاش', opening: 100 }, { id: 'a2', name: 'الراجحي', opening: 2000 }],
      transactions: [{ id: 't1', created: 1, type: 'expense', amount: 30, accountId: 'a1', category: 'مطاعم وتوصيل', note: 'تجربة', date: '2026-10-01' },
        { id: 't2', created: 2, type: 'income', amount: 400, accountId: 'a2', category: 'تحصيل مستحقات', note: 'تصوير', date: '2026-10-02', sourceId: 'p1' }],
      transfers: [{ id: 'x1', from: 'a2', to: 'a1', amount: 50, date: '2026-10-03', note: '' }],
      obligations: [{ id: 'o1', type: 'debt', party: 'سعد', amount: 300, paid: 0, phone: '', due: '2026-10-20', repeat: 'none', note: '' }],
      projects: [{ id: 'p1', client: 'عميل', phone: '', name: 'تصوير', amount: 1000, paid: 400, due: '', note: '' }],
      goals: [{ id: 'g1', name: 'هدف', target: 500, saved: 50 }], recurring: [] };
    localStorage.setItem('folosi_v2', JSON.stringify(d));
  });
  await page.reload(); await page.waitForFunction(() => document.getElementById('total').textContent.includes('2,470'));
  // إضافة بيانات من واجهة الإصدار القديم نفسها (حساب جديد + مصروف)
  await page.click('[data-tab="accounts"]');
  await page.fill('#accountName', 'حساب-من-الواجهة-القديمة'); await page.fill('#accountOpening', '333');
  await page.click('#accountForm button'); await page.waitForFunction(() => document.getElementById('total').textContent.includes('2,803'));
  await page.click('[data-tab="add"]');
  await page.selectOption('#type', 'expense'); await page.fill('#amount', '75'); await page.selectOption('#txAccount', 'a2');
  await page.click('#txForm button[type=submit]'); await page.waitForFunction(() => document.getElementById('total').textContent.includes('2,728'));
  const oldTotal = await page.locator('#total').innerText();
  const before = await page.evaluate(() => {
    const d = JSON.parse(localStorage.getItem('folosi_v2'));
    const bal = (a) => { let b = Number(a.opening); for (const t of d.transactions) if (t.accountId === a.id) b += (t.type === 'income' ? 1 : -1) * t.amount; for (const t of d.transfers) { if (t.from === a.id) b -= t.amount; if (t.to === a.id) b += t.amount; } return Math.round(b * 100) / 100; };
    return { balances: Object.fromEntries(d.accounts.map((a) => [a.name, bal(a)])), tx: d.transactions.length, ids: d.transactions.map((t) => t.id).sort() };
  });
  await page.evaluate(() => navigator.serviceWorker.ready);
  // نشر الإصدار الجديد على نفس الرابط
  execSync(`rm -rf "${site}"/* && cp -R "${APP}/." "${site}/" && rm -rf "${site}/tests" "${site}/.git"`);
  await page.reload(); await ready(page);
  const d = await state(page);
  assert.equal(d.schema, 5);
  assert.match(await heroText(page), /2,728\.00/, `نفس الإجمالي القديم ${oldTotal}`);
  for (const [name, b] of Object.entries(before.balances)) assert.equal(await balanceOf(page, name), b, 'رصيد ' + name + ' بقي كما هو');
  assert.equal(d.transactions.length, before.tx, 'نفس عدد العمليات');
  assert.deepEqual(d.transactions.map((t) => t.id).sort(), before.ids, 'نفس العمليات بالضبط');
  assert.equal(d.projects[0].payments[0].txId, 't2');
  assert.match(await page.locator('#banners').innerText(), /تم تحديث فلوسي/);
  const backup = await page.evaluate(() => new Promise((res) => { const r = indexedDB.open('folosi-store', 1); r.onsuccess = () => { const g = r.result.transaction('snapshots').objectStore('snapshots').get('backup-before-v3'); g.onsuccess = () => res(g.result); }; }));
  assert.equal(backup.data.schema, 2, 'نسخة أمان من بيانات 2.3');
  await page.waitForFunction(async (v) => (await navigator.serviceWorker.getRegistration())?.active?.scriptURL.endsWith('sw.js') && caches.has('folosi-app-' + v), SW_VERSION, { timeout: 15000 });
  // إصدار أحدث: يجب أن تظهر رسالة التحديث ولا تضيع البيانات
  fs.writeFileSync(path.join(site, 'sw.js'), fs.readFileSync(path.join(site, 'sw.js'), 'utf8').replace(`VERSION = '${SW_VERSION}'`, "VERSION = '9.9.9-test'"));
  await page.reload(); await ready(page);
  await page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r.update()));
  await page.waitForSelector('[data-action="apply-update"]', { timeout: 15000 });
  await page.screenshot({ path: path.join(SHOTS, 'update-banner.png') });
  await Promise.all([page.waitForEvent('load', { timeout: 15000 }), page.click('[data-action="apply-update"]')]);
  await page.waitForFunction(async () => caches.has('folosi-app-9.9.9-test'), null, { timeout: 15000 });
  await ready(page);
  assert.equal((await state(page)).transactions.length, before.tx, 'البيانات باقية بعد التحديث');
  for (const [name, b] of Object.entries(before.balances)) assert.equal(await balanceOf(page, name), b);
  root = APP;
  await ctx.close();
});

test('10. النسخ الاحتياطي المشفر والاستعادة (بيانات تجريبية)', async () => {
  const { ctx, page } = await newApp();
  await addTx(page, { type: 'income', amount: '777', category: 'هدية', note: 'سري-تجريبي' });
  await page.evaluate(() => (location.hash = '#/settings'));
  await page.getByRole('button', { name: 'نسخة مشفرة (موصى به)' }).click();
  const s = sheet(page);
  await s.locator('[name=p1]').fill('test-backup-pass'); await s.locator('[name=p2]').fill('test-backup-pass');
  const [dl] = await Promise.all([page.waitForEvent('download'), s.locator('button[type=submit]').click()]);
  const file = path.join(os.tmpdir(), 'folosi-test-backup.json'); await dl.saveAs(file);
  const raw = fs.readFileSync(file, 'utf8');
  // لا نبحث عن «777» وحدها: النص المشفر base64 عشوائي وقد يحتويها صدفة (سبب فشل متقطع)
  assert.ok(!raw.includes('سري-تجريبي') && !/"amount"\s*:\s*777/.test(raw) && !raw.includes('هدية'), 'الملف مشفر');
  // تغيير البيانات ثم الاستعادة
  await addTx(page, { amount: '5', category: 'أخرى' });
  await page.evaluate(() => (location.hash = '#/settings'));
  await page.setInputFiles('#importFile', file);
  await s.locator('[name=p1]').fill('wrong-pass'); await s.locator('button[type=submit]').click();
  await page.waitForFunction(() => document.getElementById('toast').textContent.includes('غير صحيحة'));
  await s.locator('[name=p1]').fill('test-backup-pass'); await s.locator('button[type=submit]').click();
  await page.waitForFunction(() => document.querySelector('#sheet h2')?.textContent.includes('معاينة'));
  assert.match(await sheet(page).innerText(), /العمليات: 1/);
  await s.locator('button[type=submit]').click();
  await page.waitForFunction(() => window.__folosi.data.transactions.length === 1);
  assert.equal((await state(page)).transactions[0].amount, 777);
  // التراجع عن الاستعادة
  await page.getByRole('button', { name: 'التراجع عن آخر استعادة' }).click();
  await page.locator('#modal [data-r="1"]').click();
  await page.waitForFunction(() => window.__folosi.data.transactions.length === 2);
  // ملف تالف
  fs.writeFileSync(file, raw.replace(/"ct":"(.{10})/, '"ct":"AAAAAAAAAA'));
  await page.setInputFiles('#importFile', file);
  await s.locator('[name=p1]').fill('test-backup-pass'); await s.locator('button[type=submit]').click();
  await page.waitForFunction(() => document.getElementById('toast').textContent.includes('تالف'));
  assert.equal((await state(page)).transactions.length, 2, 'الملف التالف لا يغير شيئًا');
  // ملف عشوائي
  fs.writeFileSync(file, '{"hello":1}');
  await page.setInputFiles('#importFile', file);
  await page.waitForFunction(() => document.getElementById('toast').textContent.includes('غير صالح'));
  await ctx.close();
});

test('11. حذف جميع البيانات: الإلغاء لا يحذف، والتأكيد يحذف ولا يعيدها', async () => {
  const { ctx, page } = await newApp();
  await addTx(page, { amount: '42', category: 'أخرى' });
  await page.evaluate(() => localStorage.setItem('folosi_v1', JSON.stringify({ opening: 999, transactions: [{ type: 'income', amount: 1, date: '2025-01-01' }] })));
  await page.evaluate(() => (location.hash = '#/settings'));
  await page.getByRole('button', { name: 'حذف جميع بياناتي' }).click();
  const text = await page.locator('#modal').innerText();
  assert.match(text, /هل أنت متأكد من حذف جميع بياناتك؟ سيتم حذف الحسابات والعمليات والعملاء والديون والادخار المحفوظة على هذا الجهاز\. لا يمكن استعادتها دون نسخة احتياطية\./);
  await page.locator('#modal [data-r="0"]').click();
  assert.equal((await state(page)).transactions.length, 1, 'الإلغاء لم يحذف');
  await page.getByRole('button', { name: 'حذف جميع بياناتي' }).click();
  await Promise.all([page.waitForEvent('load'), page.locator('#modal [data-r="1"]').click()]);
  await ready(page);
  const d = await state(page);
  assert.equal(d.transactions.length, 0); assert.equal(d.accounts.length, 1);
  assert.equal(d.accounts[0].opening, 0, 'لم تُستعد بيانات الإصدار الأول');
  const keys = await page.evaluate(() => Object.keys(localStorage));
  assert.ok(!keys.includes('folosi_v1'));
  await page.reload(); await ready(page);
  assert.equal((await state(page)).transactions.length, 0, 'لا عودة للبيانات بعد إعادة الفتح');
  await ctx.close();
});

test('12. الوضع الفاتح والداكن والتلقائي', async () => {
  const { ctx, page } = await newApp({ colorScheme: 'dark' });
  const bg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  assert.equal(await bg(), 'rgb(11, 19, 32)', 'تلقائي يتبع الجهاز (داكن)');
  await page.screenshot({ path: path.join(SHOTS, 'home-dark.png') });
  await page.evaluate(() => (location.hash = '#/settings'));
  await page.locator('#themeSel').selectOption('light');
  assert.equal(await bg(), 'rgb(243, 246, 250)');
  await page.reload(); await ready(page);
  assert.equal(await bg(), 'rgb(243, 246, 250)', 'الاختيار محفوظ');
  await page.evaluate(() => (location.hash = '#/settings')); await page.locator('#themeSel').selectOption('dark');
  await page.emulateMedia({ colorScheme: 'light' });
  assert.equal(await bg(), 'rgb(11, 19, 32)', 'الداكن اليدوي يتجاوز إعداد الجهاز');
  await ctx.close();
});

test('13. العرض على شاشات الجوال دون تمرير أفقي', async () => {
  const { ctx, page } = await newApp();
  await addAccount(page, 'STC Bank', 1520.75);
  await addTx(page, { amount: '123456.78', account: 'STC Bank', category: 'إيجار وسكن', note: 'ملاحظة طويلة جدًا لاختبار الالتفاف داخل البطاقة دون كسر التصميم' });
  for (const [w, h] of [[320, 640], [375, 667], [390, 844], [430, 932], [768, 1024], [1280, 800]]) {
    await page.setViewportSize({ width: w, height: h });
    for (const v of ['home', 'history', 'accounts', 'clients', 'debts', 'goals', 'recurring', 'reports', 'more', 'settings', 'detail/expense']) {
      await page.evaluate((x) => (location.hash = '#/' + x), v); await page.waitForTimeout(40);
      const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert.ok(over <= 0, `تمرير أفقي ${over}px في ${v} على عرض ${w}`);
    }
    await page.evaluate(() => (location.hash = '#/home'));
    await page.screenshot({ path: path.join(SHOTS, `home-${w}.png`), fullPage: w <= 430 });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.click('.nav-add'); await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(SHOTS, 'quick-add.png') });
  await ctx.close();
});

test('14. Google Drive: أقل صلاحية، نسخ مشفر، استعادة، فصل، ولا استعادة تلقائية بعد الحذف', async () => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  await ctx.route(/open\.er-api\.com|cdn\.jsdelivr\.net/, (r) => r.fulfill({ json: RATES }));
  await ctx.route('**/js/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: "export const GOOGLE_CLIENT_ID = 'test-123.apps.googleusercontent.com'; export const BETA = false;" }));
  const requested = [];
  await ctx.route('https://accounts.google.com/gsi/client', (r) => r.fulfill({ contentType: 'text/javascript', body: `
    window.google = { accounts: { oauth2: {
      initTokenClient: (cfg) => ({ requestAccessToken: () => { window.__scopes = (window.__scopes||[]).concat(cfg.scope); setTimeout(() => cfg.callback({ access_token: 'fake-token', expires_in: 3600, scope: cfg.scope }), 10); } }),
      hasGrantedAllScopes: (r, s) => r.scope === s, revoke: (t, cb) => { window.__revoked = t; cb && cb(); } } } };` }));
  const drive = { files: {}, n: 0 };
  await ctx.route('https://www.googleapis.com/**', async (r) => {
    const req = r.request(), u = new URL(req.url()); requested.push(req.method() + ' ' + u.pathname);
    assert.equal(req.headers().authorization, 'Bearer fake-token');
    if (u.pathname.endsWith('/about')) return r.fulfill({ json: { user: { emailAddress: 'folosi.tester@example.com' } } });
    if (u.pathname === '/drive/v3/files' && req.method() === 'GET') {
      const q = u.searchParams.get('q') || '';
      if (q.includes('mimeType')) return r.fulfill({ json: { files: Object.values(drive.files).filter((f) => f.folder) } });
      return r.fulfill({ json: { files: Object.values(drive.files).filter((f) => !f.folder && !f.trashed).sort((a, b) => b.createdTime.localeCompare(a.createdTime)) } });
    }
    if (u.pathname === '/drive/v3/files' && req.method() === 'POST') { const id = 'folder1'; drive.files[id] = { id, folder: true }; return r.fulfill({ json: { id } }); }
    if (u.pathname.startsWith('/upload/')) {
      const body = req.postData(); const json = body.split('\r\n\r\n')[2].split('\r\n--')[0];
      const id = 'f' + ++drive.n; drive.files[id] = { id, name: 'b' + id, createdTime: new Date(Date.now() + drive.n * 1000).toISOString(), size: String(json.length), appProperties: { folosi: 'backup' }, body: json };
      return r.fulfill({ json: { id } });
    }
    const m = u.pathname.match(/\/files\/([^/]+)$/);
    if (m && u.searchParams.get('alt') === 'media') return r.fulfill({ contentType: 'application/json', body: drive.files[m[1]].body });
    if (m) return r.fulfill({ json: { id: m[1], trashed: false } });
    r.fulfill({ status: 404, body: '{}' });
  });
  const page = await ctx.newPage(); page.errors = []; page.on('pageerror', (e) => page.errors.push(e.message));
  await page.goto(BASE); await ready(page);
  await addTx(page, { type: 'income', amount: '321', category: 'راتب', note: 'drive-secret-note' });
  await page.evaluate(() => (location.hash = '#/settings'));
  await page.getByRole('button', { name: 'ربط Google Drive' }).click();
  await page.waitForSelector('#modal[open]'); assert.match(await page.locator('#modal').innerText(), /folosi\.tester@example\.com/);
  await page.locator('#modal [data-r="1"]').click();
  const s = sheet(page);
  await s.locator('[name=p1]').fill('drive-pass-1'); await s.locator('[name=p2]').fill('drive-pass-1'); await s.locator('button[type=submit]').click();
  await page.waitForFunction(() => document.getElementById('toast').textContent.includes('تم النسخ إلى Google Drive'), null, { timeout: 15000 });
  assert.deepEqual(await page.evaluate(() => [...new Set(window.__scopes)]), ['https://www.googleapis.com/auth/drive.file'], 'صلاحية drive.file فقط');
  const up = Object.values(drive.files).find((f) => f.body);
  assert.ok(!up.body.includes('drive-secret-note') && JSON.parse(up.body).encrypted, 'المرفوع مشفر');
  const stored = await page.evaluate(() => JSON.stringify(localStorage));
  assert.ok(!stored.includes('fake-token'), 'رمز الوصول غير محفوظ في التخزين');
  assert.match(await page.locator('#v-settings').innerText(), /آخر نسخة ناجحة/);
  // نسخ تلقائي بعد تفعيله وتعديل البيانات
  await page.locator('#driveAuto').check();
  await page.waitForFunction(() => Object.keys(JSON.parse(localStorage.getItem('folosi_drive_v1'))).includes('auto'));
  // الرفع التلقائي غير متزامن: ننتظر حدوثه (حتى 10 ثوانٍ) بدل مهلة ثابتة كانت تفشل على مشغّل CI البطيء
  const uploaded = () => Object.values(drive.files).filter((f) => f.body).length;
  for (let i = 0; i < 50 && uploaded() < 2; i++) await page.waitForTimeout(200);
  const countAfterAuto = uploaded();
  assert.ok(countAfterAuto >= 2, 'نسخة تلقائية رُفعت');
  // حذف كل البيانات: لا رفع نسخة فارغة ولا استعادة تلقائية
  await page.getByRole('button', { name: 'حذف جميع بياناتي' }).click();
  await Promise.all([page.waitForEvent('load'), page.locator('#modal [data-r="1"]').click()]);
  await ready(page); await page.waitForTimeout(1500);
  assert.equal((await state(page)).transactions.length, 0, 'لم تُستعد البيانات تلقائيًا');
  assert.equal(Object.values(drive.files).filter((f) => f.body).length, countAfterAuto, 'لم تُرفع نسخة فارغة ولم تُحذف نسخ Drive');
  // استعادة يدوية على «جهاز جديد»
  await page.evaluate(() => (location.hash = '#/settings'));
  await page.getByRole('button', { name: 'ربط Google Drive' }).click();
  await page.locator('#modal [data-r="1"]').click();
  await s.locator('[name=p1]').fill('wrong-pass'); await s.locator('button[type=submit]').click();
  await page.waitForFunction(() => document.getElementById('toast').textContent.includes('غير صحيحة'), null, { timeout: 15000 });
  await s.locator('[name=p1]').fill('drive-pass-1'); await s.locator('button[type=submit]').click();
  await page.waitForSelector('#modal[open]', { timeout: 15000 });
  assert.match(await page.locator('#modal').innerText(), /بيانات هذا الجهاز فارغة/);
  await page.locator('#modal [data-r="1"]').click();
  await page.waitForFunction(() => document.querySelector('#sheet h2')?.textContent.includes('معاينة'));
  await page.locator('#sheet button[type=submit]').click();
  await page.waitForFunction(() => window.__folosi.data.transactions.length === 1);
  assert.equal((await state(page)).transactions[0].note, 'drive-secret-note');
  // فصل Drive لا يحذف البيانات المحلية
  await page.evaluate(() => (location.hash = '#/settings'));
  await page.getByRole('button', { name: 'فصل Google Drive' }).click(); await page.locator('#modal [data-r="1"]').click();
  await page.waitForFunction(() => document.getElementById('toast').textContent.includes('تم الفصل'));
  assert.equal(await page.evaluate(() => window.__revoked), 'fake-token', 'تم إبطال رمز الوصول');
  assert.equal((await state(page)).transactions.length, 1);
  assert.ok(!requested.some((x) => x.startsWith('DELETE')), 'لم يُحذف أي ملف من Drive');
  assert.deepEqual(page.errors, []);
  await ctx.close();
});

test('15. القفل والتشفير وFace ID والاسترداد', async () => {
  const { ctx, page } = await newApp();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, hasPrf: true, automaticPresenceSimulation: true } });
  // مستخدم قديم: بيانات 2.x وبيانات الإصدار الأول تُرحَّل (وتُحفظ نسخة أمان غير مشفرة) ثم يفعّل القفل
  await page.evaluate(() => {
    localStorage.setItem('folosi_v2', JSON.stringify({ schema: 2, updatedAt: new Date(Date.now() + 60000).toISOString(), accounts: [{ id: 'a1', name: 'حساب-قديم-سري', opening: 10 }], transactions: [], transfers: [], obligations: [], projects: [], goals: [], recurring: [] }));
    localStorage.setItem('folosi_v1', JSON.stringify({ opening: 5, transactions: [{ type: 'income', amount: 3, date: '2025-01-01', category: 'ملاحظة-v1-سرية' }] }));
  });
  await page.reload(); await ready(page);
  await addAccount(page, 'حساب-خاص-تجريبي', 4321);
  await page.reload(); await ready(page); // لإعادة فحص دعم مفاتيح المرور
  await page.evaluate(() => (location.hash = '#/settings'));
  await page.getByRole('button', { name: 'تفعيل القفل والتشفير' }).click();
  const s = sheet(page);
  await s.locator('[name=s1]').fill('123456'); await s.locator('[name=s2]').fill('123456'); await s.locator('button[type=submit]').click();
  assert.match(await page.locator('#sfErr').innerText(), /سهل التخمين/);
  await s.locator('[name=s1]').fill('482916'); await s.locator('[name=s2]').fill('482916'); await s.locator('button[type=submit]').click();
  await page.waitForSelector('#recCode', { timeout: 20000 });
  const recovery = await page.locator('#recCode').innerText();
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#recCode').isVisible(), true, 'لا يمكن إغلاق نافذة المفتاح قبل التأكيد');
  assert.equal(await page.locator('#recDone').isDisabled(), true);
  await page.fill('#recTail', 'ZZZZ'); assert.equal(await page.locator('#recDone').isDisabled(), true);
  await page.fill('#recTail', recovery.slice(-4).toLowerCase()); await page.locator('#recDone').click();
  await page.waitForSelector('#modal[open]'); await page.locator('#modal [data-r="0"]').click(); // «لاحقًا» للنسخة الاحتياطية
  // ننتظر انتهاء تشفير المخازن الجانبية (نسخ ما قبل الترحيل وسجل التراجع)
  await page.waitForFunction(() => new Promise((res) => { const r = indexedDB.open('folosi-store', 1); r.onsuccess = () => { const g = r.result.transaction('snapshots').objectStore('snapshots').getAll(); g.onsuccess = () => res(g.result.every((x) => !x || !x.data || !JSON.stringify(x.data).includes('حساب'))); }; }), null, { timeout: 10000 });
  await page.waitForTimeout(300);
  const dump = await page.evaluate(async () => {
    const idb = await new Promise((res) => { const r = indexedDB.open('folosi-store', 1); r.onsuccess = () => { const st = r.result.transaction('snapshots').objectStore('snapshots'); const g = st.getAll(); const k = st.getAllKeys(); g.onsuccess = () => k.onsuccess = () => res({ keys: k.result, json: JSON.stringify(g.result) }); }; });
    return { ls: JSON.stringify(localStorage), idb: idb.json, keys: idb.keys, hasPlainKey: localStorage.getItem('folosi_v2') !== null || localStorage.getItem('folosi_v1') !== null };
  });
  for (const secret of ['حساب-خاص-تجريبي', 'حساب-قديم-سري', 'ملاحظة-v1-سرية'])
    assert.ok(!dump.ls.includes(secret) && !dump.idb.includes(secret), 'لا نص مقروء على الجهاز: ' + secret);
  assert.equal(dump.hasPlainKey, false, 'لا مفاتيح غير مشفرة');
  assert.ok(dump.keys.includes('backup-before-v3') && dump.keys.includes('legacy-v1'), 'النسخ القديمة محفوظة (مشفرة) ولم تُحذف: ' + dump.keys.join(','));
  assert.ok(dump.keys.includes('backup-before-4.0') && dump.keys.includes('history') && dump.keys.some((k) => k.startsWith('snap:')), 'نسخة ما قبل 4.0 وسجل التراجع والنسخ اليومية محفوظة مشفرة: ' + dump.keys.join(','));
  // Face ID (مفتاح مرور افتراضي يدعم PRF)
  await page.getByRole('button', { name: 'تفعيل Face ID' }).click();
  await page.waitForFunction(() => document.getElementById('toast').textContent.includes('تم تفعيل Face ID'), null, { timeout: 15000 });
  // إعادة الفتح ← شاشة القفل
  await page.reload(); await ready(page);
  assert.equal(await page.locator('#lock').isVisible(), true);
  assert.equal(await page.evaluate(() => !!window.__folosi), false, 'البيانات غير محملة قبل الفتح');
  await page.screenshot({ path: path.join(SHOTS, 'lock.png') });
  // رمز خاطئ 5 مرات ← تأخير
  for (let i = 0; i < 5; i++) { for (const k of '000000') await page.click(`#lock [data-k="${k}"]`); await page.click('#lock [data-k="ok"]'); await page.waitForFunction(() => !document.getElementById('lockErr').textContent.includes('جارٍ')); }
  assert.match(await page.locator('#lockErr').innerText(), /انتظر \d+ ثانية/);
  // Face ID يفتح دون الرمز
  await page.click('#pkGo'); await page.waitForFunction(() => window.__folosi?.data, null, { timeout: 15000 });
  assert.equal(await balanceOf(page, 'حساب-خاص-تجريبي'), 4321);
  // نسيت الرمز لكن لدي Face ID: تغيير الرمز بالتحقق عبر Face ID
  await page.evaluate(() => (location.hash = '#/settings'));
  await page.getByRole('button', { name: 'تغيير الرمز' }).click();
  await page.click('#askPk');
  await page.waitForSelector('#sheet [name=s1]', { timeout: 15000 });
  await s.locator('[name=s1]').fill('739164'); await s.locator('[name=s2]').fill('739164'); await s.locator('button[type=submit]').click();
  await page.waitForFunction(() => document.getElementById('toast').textContent.includes('تم تغيير الرمز'), null, { timeout: 20000 });
  await page.reload(); await ready(page);
  for (const k of '739164') await page.click(`#lock [data-k="${k}"]`); await page.click('#lock [data-k="ok"]');
  await page.waitForFunction(() => window.__folosi?.data, null, { timeout: 20000 });
  assert.ok((await state(page)).accounts.some((a) => a.name === 'حساب-قديم-سري'), 'البيانات المرحّلة سليمة بعد القفل والتغيير');
  // مفتاح الاسترداد
  await page.evaluate(() => localStorage.setItem('folosi_lock_attempts_v1', '{"fails":0,"until":0}'));
  await page.reload(); await ready(page);
  await page.click('#forgot'); await page.fill('#recIn', recovery.toLowerCase()); await page.click('#recGo');
  await page.waitForFunction(() => window.__folosi?.data, null, { timeout: 20000 });
  assert.match(await page.locator('#banners').innerText(), /عيّن رمزًا جديدًا/);
  await page.locator('[data-action="change-secret"]').first().click();
  await s.locator('[data-pick="kind"][data-value="password"]').click();
  await s.locator('[name=s1]').fill('new-strong-pass'); await s.locator('[name=s2]').fill('new-strong-pass'); await s.locator('button[type=submit]').click();
  await sheetClosed(page);
  await page.reload(); await ready(page);
  await page.fill('#pwIn', 'new-strong-pass'); await page.click('#pwGo');
  await page.waitForFunction(() => window.__folosi?.data, null, { timeout: 20000 });
  // القفل التلقائي بعد عدم الاستخدام
  await page.evaluate(() => (location.hash = '#/settings')); await page.locator('#autoLock').selectOption('1');
  await page.waitForTimeout(300);
  await page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); });
  await page.evaluate(() => { const real = Date.now; Date.now = () => real() + 2 * 60e3; });
  await page.waitForEvent('load', { timeout: 20000 }); await ready(page);
  assert.equal(await page.locator('#lock').isVisible(), true, 'قُفل تلقائيًا');
  assert.deepEqual(page.errors, []);
  await ctx.close();
});

test('الاختصارات القابلة للتخصيص والتصنيفات المخصصة', async () => {
  const { ctx, page } = await newApp();
  await classicHome(page); await page.waitForSelector('#v-home [data-action="edit-shortcuts"]');
  await page.click('[data-action="edit-shortcuts"]');
  await page.locator('#scList [data-sc="reports"]').check();
  await page.locator('#scList [data-up="reports"]').click();
  await page.locator('#scList [data-sc="clients"]').uncheck();
  await page.locator('#sheet [data-close]').first().click();
  const order = await page.locator('#v-home [data-shortcut]').evaluateAll((els) => els.map((e) => e.dataset.shortcut));
  assert.deepEqual(order, ['accounts', 'transfer', 'reports', 'obligations']);
  await page.reload(); await ready(page); await classicHome(page);
  assert.deepEqual(await page.locator('#v-home [data-shortcut]').evaluateAll((els) => els.map((e) => e.dataset.shortcut)), order, 'الترتيب محفوظ');
  await page.click('.nav-add'); await page.click('#stMoreBtn'); await page.waitForSelector('#sheet #fNote'); const s = sheet(page);
  await s.locator('[name=amount]').fill('60'); await s.locator('[data-pick="category"][data-value="__new"]').click();
  await s.locator('[name=newCategory]').fill('قهوة'); await s.locator('button[type=submit]').click(); await sheetClosed(page);
  const d = await state(page);
  assert.ok(d.categories.expense.includes('قهوة')); assert.equal(d.transactions[0].category, 'قهوة');
  assert.deepEqual(page.errors, []);
  await ctx.close();
});

test('PWA: قابلية التثبيت وصحة المسارات (المانيفست، الأيقونات، ملفات Service Worker)', async () => {
  const { ctx, page } = await newApp();
  await page.evaluate(() => navigator.serviceWorker.ready);
  const r = await page.evaluate(async () => {
    const link = document.querySelector('link[rel=manifest]').href;
    const m = await (await fetch(link)).json();
    const abs = (u) => new URL(u, link).href;
    const icons = await Promise.all(m.icons.map(async (i) => (await fetch(abs(i.src))).status));
    const reg = await navigator.serviceWorker.getRegistration();
    const swText = await (await fetch(reg.active.scriptURL)).text();
    const assets = JSON.parse(swText.match(/ASSETS = (\[[\s\S]*?\]);/)[1].replace(/'/g, '"').replace(/,\s*\]/, ']'));
    const st = await Promise.all(assets.map(async (a) => [a, (await fetch(new URL(a, reg.scope))).status]));
    return { start: abs(m.start_url), scope: abs(m.scope), swScope: reg.scope, icons, bad: st.filter(([, s]) => s !== 200), touch: (await fetch(document.querySelector('link[rel=apple-touch-icon]').href)).status, base: location.href.split('#')[0] };
  });
  assert.equal(r.start, r.base); assert.equal(r.scope, r.base); assert.equal(r.swScope, r.base, 'نطاق Service Worker = مسار التطبيق');
  assert.ok(r.icons.every((s) => s === 200)); assert.equal(r.touch, 200);
  assert.deepEqual(r.bad, [], 'كل ملفات التخزين المؤقت موجودة');
  const cdp = await ctx.newCDPSession(page);
  const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
  assert.deepEqual(installabilityErrors.filter((e) => e.errorId !== 'in-incognito'), [], 'التطبيق قابل للتثبيت'); // in-incognito: سياق الاختبار المؤقت فقط
  assert.equal(await page.locator('#banners').innerText().then((t) => t.includes('نسخة تجريبية')), false, 'لا شريط تجريبي في النسخة الرسمية');
  await ctx.close();
});

// ================= اختبارات منع تجاوز القفل (3.0.2) =================
const PREV = process.env.FOLOSI_PREV_ROOT; // جذر الإصدار 3.0.1 لاختبار التحديث مع القفل
async function enableLock(page, pin = '482916') {
  await page.evaluate(() => (location.hash = '#/settings'));
  await page.getByRole('button', { name: 'تفعيل القفل والتشفير' }).click();
  const s = sheet(page);
  await s.locator('[name=s1]').fill(pin); await s.locator('[name=s2]').fill(pin); await s.locator('button[type=submit]').click();
  await page.waitForSelector('#recCode', { timeout: 20000 });
  const recovery = await page.locator('#recCode').innerText();
  await page.fill('#recTail', recovery.slice(-4)); await page.locator('#recDone').click();
  await page.waitForSelector('#modal[open]'); await page.locator('#modal [data-r="0"]').click();
  return recovery;
}
async function typePin(page, pin) { for (const k of pin) await page.click(`#lock [data-k="${k}"]`); await page.click('#lock [data-k="ok"]'); }
const lockedScreen = async (page) => {
  await page.waitForFunction(() => { const l = document.getElementById('lock'); return l && !l.hidden && (l.querySelector('[data-k]') || l.querySelector('#pwIn') || l.querySelector('#eRetry')); }, null, { timeout: 20000 });
  return page.evaluate(() => ({ appHidden: document.getElementById('app').hidden, exposed: !!window.__folosi, text: document.body.innerText }));
};
const SECRET_NAME = 'حساب-سري-للقفل';
const unlocked = (page) => page.waitForFunction(() => window.__folosi?.data, null, { timeout: 20000 });

test('القفل يبقى بعد إعادة التحميل وإغلاق المتصفح بالكامل، ولا تظهر أي أرقام قبل المصادقة', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'folosi-lock-'));
  let ctx = await chromium.launchPersistentContext(dir, { ...(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {}), viewport: { width: 390, height: 844 } });
  let page = ctx.pages()[0] || (await ctx.newPage());
  await page.goto(BASE); await ready(page);
  await addAccount(page, SECRET_NAME, 98765);
  await enableLock(page);
  for (let i = 0; i < 3; i++) { // إعادة تحميل متكررة
    await page.reload();
    const st = await lockedScreen(page);
    assert.equal(st.appHidden, true); assert.equal(st.exposed, false, 'البيانات غير محملة في الذاكرة');
    assert.ok(!st.text.includes(SECRET_NAME) && !st.text.includes('98,765'), 'لا أرقام أو أسماء قبل المصادقة');
  }
  await ctx.close(); // إغلاق كامل (مثل إعادة تشغيل الجهاز)
  ctx = await chromium.launchPersistentContext(dir, { ...(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {}), viewport: { width: 390, height: 844 } });
  page = ctx.pages()[0] || (await ctx.newPage());
  await page.goto(BASE);
  const st = await lockedScreen(page);
  assert.equal(st.exposed, false); assert.ok(!st.text.includes(SECRET_NAME));
  await typePin(page, '482916'); await unlocked(page);
  assert.equal(await balanceOf(page, SECRET_NAME), 98765);
  await ctx.close();
});

test('مغادرة التطبيق إلى الخلفية تقفله فورًا افتراضيًا، ومهلة اختيارية تعمل كما هو موضح', async () => {
  const { ctx, page } = await newApp();
  await addAccount(page, SECRET_NAME, 500);
  await enableLock(page);
  const setHidden = (h) => page.evaluate((hid) => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => hid }); Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hid ? 'hidden' : 'visible') }); document.dispatchEvent(new Event('visibilitychange')); }, h);
  await Promise.all([page.waitForEvent('load'), setHidden(true)]);
  let st = await lockedScreen(page);
  assert.equal(st.exposed, false, 'قُفل بمجرد الذهاب للخلفية');
  await typePin(page, '482916'); await unlocked(page);
  // مهلة 5 دقائق: عودة سريعة لا تقفل، وعودة بعد 6 دقائق تقفل
  await page.evaluate(() => (location.hash = '#/settings')); await page.locator('#lockGrace').selectOption('5');
  await page.waitForFunction(() => window.__folosi.data.settings.lockGrace === 5);
  await setHidden(true);
  assert.equal(await page.evaluate(() => document.documentElement.classList.contains('privacy-cover')), true, 'غطاء الخصوصية يخفي الأرقام في الخلفية');
  await setHidden(false);
  assert.equal(await page.evaluate(() => !!window.__folosi?.data && !document.documentElement.classList.contains('privacy-cover')), true, 'عودة سريعة ضمن المهلة');
  await setHidden(true);
  await page.evaluate(() => { const real = Date.now; Date.now = () => real() + 6 * 60e3; });
  await Promise.all([page.waitForEvent('load'), setHidden(false)]);
  st = await lockedScreen(page);
  assert.equal(st.exposed, false, 'قُفل بعد انتهاء المهلة');
  await ctx.close();
});

test('نافذة قديمة غير مقفلة لا تستطيع إلغاء القفل أو حفظ نسخة غير مشفرة', async () => {
  const { ctx, page } = await newApp();
  const stale = await ctx.newPage();
  await stale.addInitScript(() => { window.BroadcastChannel = undefined; }); // نحاكي نافذة لم تصلها رسالة تفعيل القفل
  await stale.goto(BASE); await ready(stale);
  await addAccount(page, SECRET_NAME, 777);
  await enableLock(page);
  await Promise.all([stale.waitForEvent('load', { timeout: 20000 }), addTx(stale, { amount: '5', category: 'أخرى' }).catch(() => {})]);
  const st = await lockedScreen(stale);
  assert.equal(st.exposed, false, 'النافذة القديمة أُجبرت على القفل');
  const store = await page.evaluate(() => ({ plain: localStorage.getItem('folosi_v2'), vault: !!localStorage.getItem('folosi_v2_vault'), flag: localStorage.getItem('folosi_lock_v1') }));
  assert.equal(store.plain, null, 'لم تُحفظ نسخة غير مشفرة'); assert.equal(store.vault, true); assert.equal(store.flag, 'on');
  await ctx.close();
});

test('خزنة تالفة أو مفقودة مع القفل المفعّل: شاشة خطأ آمنة، لا فتح ولا كتابة فوق البيانات', async () => {
  const { ctx, page } = await newApp();
  await addAccount(page, SECRET_NAME, 321);
  await enableLock(page);
  await page.close(); // التطبيق المفتوح يحفظ عند المغادرة؛ نفسد التخزين من نافذة مقفلة لا تحفظ شيئًا
  const p2 = await ctx.newPage(); await p2.goto(BASE); await lockedScreen(p2);
  await p2.evaluate(async () => {
    localStorage.setItem('folosi_v2_vault', '{"broken":');
    await new Promise((r) => { const q = indexedDB.open('folosi-store', 1); q.onsuccess = () => { const t = q.result.transaction('snapshots', 'readwrite'); t.objectStore('snapshots').delete('vault'); t.oncomplete = () => { q.result.close(); r(); }; }; });
  });
  await p2.reload();
  const st = await lockedScreen(p2);
  assert.ok(st.text.includes('لم يُفتح التطبيق لحمايتك')); assert.equal(st.exposed, false); assert.equal(st.appHidden, true);
  await p2.waitForTimeout(800);
  const after = await p2.evaluate(() => ({ vault: localStorage.getItem('folosi_v2_vault'), plain: localStorage.getItem('folosi_v2'), flag: localStorage.getItem('folosi_lock_v1') }));
  assert.deepEqual(after, { vault: '{"broken":', plain: null, flag: 'on' }, 'لم يُكتب أو يُحذف شيء');
  await ctx.close();
});

test('تعذر فتح IndexedDB: يبقى القفل مطلوبًا من النسخة المحفوظة الأخرى', async () => {
  const { ctx, page } = await newApp();
  await addAccount(page, SECRET_NAME, 654);
  await enableLock(page);
  const broken = await ctx.newPage();
  await broken.addInitScript(() => { const o = indexedDB.open.bind(indexedDB); indexedDB.open = () => { throw new Error('idb-broken'); }; });
  await broken.goto(BASE);
  const st = await lockedScreen(broken);
  assert.equal(st.exposed, false);
  await typePin(broken, '482916'); await unlocked(broken);
  assert.equal(await balanceOf(broken, SECRET_NAME), 654);
  await ctx.close();
});

test('نسيان الرمز ومفتاح الاسترداد: محاولات خاطئة كثيرة لا تحذف ولا تعيد تهيئة شيئًا', async () => {
  const { ctx, page } = await newApp();
  await addAccount(page, SECRET_NAME, 111);
  await enableLock(page);
  await page.reload(); await lockedScreen(page);
  const vaultBefore = await page.evaluate(() => localStorage.getItem('folosi_v2_vault')); // بعد القفل (النسخة المختومة عند المغادرة)
  for (let i = 0; i < 6; i++) { await page.evaluate(() => localStorage.setItem('folosi_lock_attempts_v1', '{"fails":0,"until":0}')); await typePin(page, '000000'); await page.waitForFunction(() => !document.getElementById('lockErr').textContent.includes('جارٍ')); }
  await page.click('#forgot'); await page.fill('#recIn', 'AAAA-BBBB-CCCC-DDDD-EEEE'); await page.click('#recGo');
  await page.waitForFunction(() => document.getElementById('lockErr').textContent.includes('غير صحيح'));
  await page.reload(); const st = await lockedScreen(page);
  assert.equal(st.exposed, false);
  assert.equal(await page.evaluate(() => localStorage.getItem('folosi_v2_vault')), vaultBefore, 'الخزنة كما هي تمامًا');
  await typePin(page, '482916'); await unlocked(page);
  assert.equal(await balanceOf(page, SECRET_NAME), 111, 'البيانات سليمة');
  await ctx.close();
});

test('تغيير الرمز بالتحقق عبر مفتاح الاسترداد، والرمز القديم لم يعد يفتح', async () => {
  const { ctx, page } = await newApp();
  await addAccount(page, SECRET_NAME, 222);
  const recovery = await enableLock(page);
  await page.getByRole('button', { name: 'تغيير الرمز' }).click();
  await page.click('#askRec'); await page.fill('#vRec', recovery); await sheet(page).locator('button[type=submit]').click();
  await page.waitForSelector('#sheet [name=s1]', { timeout: 20000 });
  const s = sheet(page);
  await s.locator('[name=s1]').fill('516273'); await s.locator('[name=s2]').fill('516273'); await s.locator('button[type=submit]').click();
  await page.waitForFunction(() => document.getElementById('toast').textContent.includes('تم تغيير الرمز'), null, { timeout: 20000 });
  await page.reload(); await lockedScreen(page);
  await typePin(page, '482916'); await page.waitForFunction(() => document.getElementById('lockErr').textContent.includes('غير صحيح'), null, { timeout: 20000 });
  await typePin(page, '516273'); await unlocked(page);
  assert.equal(await balanceOf(page, SECRET_NAME), 222);
  await ctx.close();
});

test('التحديث من 3.0.1 إلى الإصدار الحالي يحافظ على البيانات وإعدادات القفل', { skip: (!PREV && 'FOLOSI_PREV_ROOT غير محدد') || (process.env.FOLOSI_PRETTY && 'نسخة 3.0.1 نفسها معطلة على استضافة التحويل — يغطيها اختبار التعافي') }, async () => {
  const site = fs.mkdtempSync(path.join(os.tmpdir(), 'folosi-301-'));
  execSync(`cp -R "${PREV}/." "${site}/"`); root = site;
  test.after(() => { root = APP; });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.route(/open\.er-api\.com|cdn\.jsdelivr\.net/, (r) => r.fulfill({ json: RATES }));
  const page = await ctx.newPage();
  await page.goto(BASE); await ready(page);
  await addAccount(page, SECRET_NAME, 3010);
  await addTx(page, { type: 'income', amount: '99', account: SECRET_NAME, category: 'راتب' });
  // تفعيل القفل في 3.0.1 (نافذة المفتاح فيها نفس الخطوات)
  await enableLock(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  execSync(`rm -rf "${site}"/* && cp -R "${APP}/." "${site}/" && rm -rf "${site}/tests" "${site}/.git"`);
  await page.reload(); // قد يبقى الإصدار القديم مخزنًا حتى «تحديث الآن»
  await lockedScreen(page);
  await typePin(page, '482916'); await unlocked(page);
  await page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r.update()));
  await page.waitForSelector('[data-action="apply-update"]', { timeout: 20000 });
  await Promise.all([page.waitForEvent('load', { timeout: 20000 }), page.click('[data-action="apply-update"]')]);
  const st = await lockedScreen(page);
  assert.equal(st.exposed, false, 'بعد التحديث يُطلب الرمز');
  await typePin(page, '482916'); await unlocked(page);
  assert.equal(await page.evaluate(() => document.querySelector('#v-settings') && true), true);
  assert.equal(await balanceOf(page, SECRET_NAME), 3109);
  assert.equal(await page.evaluate(() => localStorage.getItem('folosi_lock_v1')), 'on', 'علامة القفل سُجلت للمستخدم القديم');
  
  root = APP;
  await ctx.close();
});

// ================= الزوم والأرصدة ومحول العملات (3.0.2) =================
test('منع التكبير غير المقصود على الآيفون مع بقاء تكبير الإصبعين', async () => {
  const { ctx, page } = await newApp();
  const vp = await page.getAttribute('meta[name=viewport]', 'content');
  assert.ok(!/maximum-scale|user-scalable\s*=\s*no/.test(vp), 'لا تعطيل شامل للتكبير: ' + vp);
  assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).touchAction), 'manipulation', 'يمنع تكبير النقر المزدوج');
  const small = [];
  const check = async (where) => small.push(...(await page.evaluate((w) => [...document.querySelectorAll('input:not([type=checkbox]):not([type=file]):not(.sr-only), select, textarea')].filter((e) => e.offsetParent !== null && parseFloat(getComputedStyle(e).fontSize) < 16).map((e) => `${w}: ${e.id || e.name} ${getComputedStyle(e).fontSize}`), where)));
  for (const v of ['home', 'history', 'settings', 'reports', 'converter', 'wealth', 'gold', 'stocks', 'investments', 'zakat', 'performance', 'search', 'alerts', 'recurring', 'goals', 'integrity']) { await page.evaluate((x) => (location.hash = '#/' + x), v); await page.waitForTimeout(60); await check(v); }
  await page.click('.nav-add'); await check('quick-add'); await page.locator('#sheet [data-close]').click();
  await page.evaluate(() => (location.hash = '#/accounts')); await page.getByRole('button', { name: 'إضافة حساب' }).click(); await check('add-account'); await page.locator('#sheet [data-close]').click();
  assert.deepEqual(small, [], 'كل الحقول ≥ 16px');
  await ctx.close();
});

test('الصفحة الرئيسية: إجمالي كل الحسابات وتفصيل النقد والبنوك والمحافظ بعدة عملات', async () => {
  const { ctx, page } = await newApp();
  await addAccount(page, 'كاش دولار', 20, 'USD');
  await addAccount(page, 'الراجحي', 4000);
  await page.evaluate(() => (location.hash = '#/accounts')); await page.getByRole('button', { name: 'إضافة حساب' }).click();
  let s = sheet(page); await s.locator('[name=name]').fill('STC Bank'); await s.locator('[name=type]').selectOption('wallet'); await s.locator('[name=opening]').fill('300'); await s.locator('button[type=submit]').click(); await sheetClosed(page);
  await addTx(page, { type: 'income', amount: '100', account: 'كاش', category: 'هدية' }); // كاش (ر.س) = 100
  await page.evaluate(() => (location.hash = '#/home')); await page.waitForSelector('#v-home.active');
  await classicHome(page); await page.locator('[data-shortcut="transfer"]').click(); s = sheet(page);
  await selectByText(s.locator('[name=from]'), 'الراجحي'); await selectByText(s.locator('[name=to]'), 'STC Bank'); await s.locator('[name=amount]').fill('500');
  await s.locator('button[type=submit]').click(); await sheetClosed(page);
  await page.evaluate(() => (location.hash = '#/home'));
  const hero = await page.locator('#v-home .hero').innerText();
  // كاش 100 + 20$ (75) = 175 · البنوك 3500 · المحافظ 800 · الإجمالي 4475
  assert.match(await heroText(page), /4,475\.00/);
  assert.match(hero, /النقد\s*175\.00/); assert.match(hero, /البنوك\s*3,500\.00/); assert.match(hero, /المحافظ\s*800\.00/);
  assert.match(await page.locator('.stat').first().innerText(), /100\.00/, 'التحويل لم يُحتسب دخلًا');
  await page.locator('#v-home .hero').click(); await page.waitForSelector('#v-detail.active');
  const det = await page.locator('#v-detail').innerText();
  assert.match(det, /النقد \(الكاش\)/); assert.match(det, /20\.00\s*\$/); assert.match(det, /≈ 75\.00/); assert.match(det, /الحسابات البنكية/); assert.match(det, /المحافظ الإلكترونية/);
  await page.evaluate(() => window.__folosi.setRates({ perUSD: {}, manual: {} }));
  await page.evaluate(() => (location.hash = '#/home'));
  assert.match(await heroText(page), /4,400\.00/, 'الدولار بلا سعر لا يُجمع كأنه ريال');
  assert.match(await page.locator('#v-home').innerText(), /لا يتوفر سعر صرف/);
  await ctx.close();
});

test('محول العملات: نتيجة فورية، تبديل، السعر والمصدر، دون إنترنت، وصنعاء/عدن', async () => {
  const { ctx, page } = await newApp();
  await page.waitForFunction(() => !!JSON.parse(localStorage.getItem('folosi_fx_rates_v1') || '{}').fetchedAt);
  await page.evaluate(() => (location.hash = '#/converter'));
  await page.selectOption('#cvFrom', 'USD'); await page.selectOption('#cvTo', 'SAR');
  await page.fill('#cvAmount', '٢٠٠');
  assert.match(await page.locator('#cvOut').innerText(), /750\.00/);
  assert.match(await page.locator('#cvOut').innerText(), /1 USD = 3\.75 SAR/);
  assert.match(await page.locator('#cvSource').innerText(), /ExchangeRate-API/);
  await page.click('#cvSwap');
  assert.equal(await page.inputValue('#cvFrom'), 'SAR'); assert.equal(await page.inputValue('#cvTo'), 'USD');
  assert.match(await page.locator('#cvOut').innerText(), /53\.33/, '200 ر.س = 53.33$');
  // عملة بلا سعر: لا رقم مختلق
  await page.selectOption('#cvTo', 'EGP');
  assert.match(await page.locator('#cvOut').innerText(), /لا يتوفر سعر صرف لـ EGP/);
  assert.ok(!/\d/.test((await page.locator('#cvOut .conv-big').count()) ? 'x1' : ''), 'لا نتيجة رقمية');
  // صنعاء وعدن
  await page.selectOption('#cvTo', 'YER'); await page.fill('#cvAmount', '100');
  await page.click('[data-yer="sanaa"]');
  const s = sheet(page); await s.locator('[name=sanaa]').fill('140'); await s.locator('[name=aden]').fill('430'); await s.locator('[name=active]').selectOption('sanaa');
  await s.locator('button[type=submit]').click(); await sheetClosed(page);
  assert.match(await page.locator('#cvOut').innerText(), /14,000\.00/); assert.match(await page.locator('#cvOut').innerText(), /سعر يدوي/);
  assert.match(await page.locator('#cvSource').innerText(), /صنعاء/);
  await page.click('[data-yer="aden"]'); assert.match(await page.locator('#cvOut').innerText(), /43,000\.00/);
  await page.click('[data-yer="auto"]'); assert.match(await page.locator('#cvOut').innerText(), /6,289\.87/, '100 ر.س بالسعر الآلي 235.87/3.75');
  // دون إنترنت + سعر قديم
  await page.evaluate(() => { const r = JSON.parse(localStorage.getItem('folosi_fx_rates_v1')); r.fetchedAt = new Date(Date.now() - 3 * 864e5).toISOString(); localStorage.setItem('folosi_fx_rates_v1', JSON.stringify(r)); });
  await ctx.setOffline(true);
  await ctx.route(/open\.er-api\.com|cdn\.jsdelivr\.net/, (r) => r.abort());
  await page.reload(); await ready(page);
  await page.evaluate(() => (location.hash = '#/converter'));
  assert.match(await page.locator('#cvSource').innerText(), /سعر قديم/); assert.match(await page.locator('#cvSource').innerText(), /لا يوجد اتصال/);
  assert.match(await page.locator('#cvOut').innerText(), /6,289\.87/, 'يعمل بآخر سعر محفوظ');
  await page.getByRole('button', { name: 'تحديث الأسعار الآن' }).click();
  await page.waitForFunction(() => document.getElementById('toast').textContent.includes('آخر أسعار محفوظة'));
  await ctx.setOffline(false);
  await ctx.close();
});

test('تعافي جهاز عالق بنسخة 3.0.1 على استضافة تحوّل ‎/index.html (مثل Cloudflare) بعد نشر الإصلاح', { skip: (!PREV || !process.env.FOLOSI_PRETTY) && 'يتطلب FOLOSI_PRETTY و FOLOSI_PREV_ROOT' }, async () => {
  const site = fs.mkdtempSync(path.join(os.tmpdir(), 'folosi-stuck-'));
  execSync(`cp -R "${PREV}/." "${site}/"`); root = site;
  test.after(() => { root = APP; });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.route(/open\.er-api\.com|cdn\.jsdelivr\.net/, (r) => r.fulfill({ json: RATES }));
  const page = await ctx.newPage();
  await page.goto(BASE); await ready(page);
  await addAccount(page, SECRET_NAME, 1234);
  await page.evaluate(() => navigator.serviceWorker.ready);
  const broken = await page.reload().then(() => false, () => true);
  // نشر الإصلاح
  execSync(`rm -rf "${site}"/* && cp -R "${APP}/." "${site}/" && rm -rf "${site}/tests" "${site}/.git"`);
  let loaded = false;
  for (let i = 0; i < 4 && !loaded; i++) {
    loaded = await page.goto(BASE).then(() => ready(page)).then(() => true, () => false);
    if (!loaded) await page.waitForTimeout(1500);
  }
  assert.ok(loaded, `الجهاز تعافى بعد النشر (كان معطلًا: ${broken})`);
  assert.equal(await balanceOf(page, SECRET_NAME), 1234, 'البيانات التجريبية سليمة');
  await page.reload(); await ready(page); // إعادة تحميل أخرى تعمل
  assert.equal(await balanceOf(page, SECRET_NAME), 1234);
  root = APP;
  await ctx.close();
});

// ================= 3.1: إصلاح المحاسبة والتراجع =================
const R302 = process.env.FOLOSI_R302_ROOT; // جذر الإصدار 3.0.2 لاختبار التحديث
const toastHas = (page, re) => page.waitForFunction((src) => new RegExp(src).test(document.getElementById('toast').textContent), re.source, { timeout: 10000 });
const confirmModal = async (page) => { await page.waitForSelector('#modal[open]'); await page.locator('#modal [data-r="1"]').click(); };
async function undo(page, redo = false) {
  // نمسح الإشعار السابق: وإلا يطابق إشعار التراجع القديم فنتابع قبل انتهاء الحفظ (كان سبب الفشل المتقطع)
  await page.evaluate(() => { const t = document.getElementById('toast'); if (t) t.textContent = ''; });
  await page.click(redo ? '#redoBtn' : '#undoBtn');
  try { await page.waitForSelector('#modal[open]', { timeout: 8000 }); } catch (e) { throw new Error('modal not opened; toast=' + (await page.locator('#toast').textContent())); }
  await confirmModal(page);
  await toastHas(page, redo ? /تمت الإعادة/ : /تم التراجع عن/);
}
const ob = async (page) => (await state(page)).obligations[0];
const remaining = (o) => Math.round((o.amount - o.payments.reduce((a, p) => a + p.amount, 0)) * 100) / 100;

test('3.1 السيناريو الكامل من الواجهة: دين ← سداد ← أرشفة ← تعديل افتتاحي ← تراجع ×3 ← إعادة', async () => {
  const { ctx, page } = await newApp();
  // 1) حساب بنكي برصيد افتتاحي
  await addAccount(page, 'البنك', 1000);
  // 2) دين عليّ (دين سابق) — لا يغيّر الرصيد
  await page.evaluate(() => (location.hash = '#/debts'));
  await page.click('[data-debt-tab="debt"]');
  await page.getByRole('button', { name: 'إضافة دين عليّ' }).click();
  const s = sheet(page);
  await s.locator('[name=party]').fill('خالد'); await s.locator('[name=amount]').fill('400');
  await s.locator('button[type=submit]').click();
  assert.match(await page.locator('#sfErr').innerText(), /أصل الدين/, 'يجب اختيار أصل الدين');
  await s.locator('[data-pick="origin"][data-value="old"]').click();
  assert.match(await page.locator('#omH').innerText(), /لا يتغير أي رصيد الآن/);
  await s.locator('button[type=submit]').click(); await sheetClosed(page);
  assert.equal(await balanceOf(page, 'البنك'), 1000);
  const afterDebt = await state(page);
  // 3) سداد كامل من البنك
  await page.locator('[data-action="open-ob"]').first().click();
  await sheet(page).getByRole('button', { name: 'تسجيل سداد' }).click();
  await selectByText(s.locator('[name=accountId]'), 'البنك');
  await s.locator('button[type=submit]').click();
  await page.waitForFunction(() => document.querySelector('#sheet h2')?.textContent.includes('خالد'));
  assert.equal(await balanceOf(page, 'البنك'), 600);
  assert.equal(remaining(await ob(page)), 0);
  assert.match(await sheet(page).innerText(), /مسدد/);
  // 4) أرشفة
  await s.locator('[data-action="archive-item"]').click();
  await toastHas(page, /تمت الأرشفة/);
  await page.waitForFunction(() => document.querySelector('#sheet')?.innerText.includes('مؤرشف'));
  // 5) لا خصم مزدوج
  let d = await state(page);
  assert.equal(await balanceOf(page, 'البنك'), 600);
  assert.equal(d.transactions.length, 1); assert.equal(d.obligations[0].archived, true);
  await page.locator('#sheet [data-close]').click();
  assert.match(await page.locator('#v-debts').innerText(), /مؤرشف \(1\)/);
  // 6) تعديل الافتتاحي مع معاينة قبل الحفظ
  await page.evaluate(() => (location.hash = '#/accounts'));
  await page.locator('[data-action="open-account"]', { hasText: 'البنك' }).click();
  await s.locator('[name=opening]').fill('1500');
  await page.waitForFunction(() => document.getElementById('aOpenHint')?.textContent.includes('معاينة'));
  assert.match(await page.locator('#aOpenHint').innerText(), /600\.00[\s\S]*1,100\.00/);
  await s.locator('button[type=submit]').click(); await confirmModal(page); await sheetClosed(page);
  assert.equal(await balanceOf(page, 'البنك'), 1100);
  await page.screenshot({ path: path.join(SHOTS, '31-before-undo.png') });
  // 7) تراجع عن تعديل الافتتاحي
  await undo(page); assert.equal(await balanceOf(page, 'البنك'), 600);
  // 8) تراجع عن الأرشفة
  await undo(page); assert.equal((await ob(page)).archived, false); assert.equal(await balanceOf(page, 'البنك'), 600);
  // 9) تراجع عن السداد
  await undo(page);
  // 10) كل شيء عاد كما كان بعد إنشاء الدين
  d = await state(page);
  assert.equal(await balanceOf(page, 'البنك'), 1000);
  assert.equal(remaining(d.obligations[0]), 400); assert.equal(d.transactions.length, 0);
  const strip = (x) => JSON.stringify({ ...x, updatedAt: null });
  assert.equal(strip(d), strip(afterDebt), 'البيانات مطابقة تمامًا لما بعد إنشاء الدين');
  // السجل يبقى بعد إعادة التحميل، والإعادة تعمل
  await page.reload(); await ready(page);
  assert.equal(await page.locator('#redoBtn').isDisabled(), false);
  await undo(page, true); assert.equal(await balanceOf(page, 'البنك'), 600);
  assert.deepEqual(page.errors, []);
  await ctx.close();
});

test('3.1 التراجع: 5 عمليات فقط، والعملية الجديدة تمسح الإعادة، ولا تراجع عن الإعدادات', async () => {
  const { ctx, page } = await newApp();
  for (let i = 1; i <= 6; i++) await addTx(page, { amount: String(i), account: 'كاش', category: 'مطاعم وتوصيل' });
  await page.evaluate(() => (location.hash = '#/home'));
  let h = await page.evaluate(() => window.__folosi.history);
  assert.equal(h.undo.length, 5);
  for (let i = 0; i < 5; i++) await undo(page);
  assert.equal(await page.locator('#undoBtn').isDisabled(), true, 'توقف بعد 5');
  assert.equal(await balanceOf(page, 'كاش'), -1, 'بقيت العملية الأولى فقط');
  await undo(page, true); await undo(page, true);
  await addTx(page, { amount: '50', account: 'كاش', category: 'مطاعم وتوصيل' });
  assert.equal(await page.locator('#redoBtn').isDisabled(), true, 'عملية جديدة تمسح الإعادة');
  await page.evaluate(() => (location.hash = '#/settings'));
  await page.selectOption('#curSel', 'USD'); await toastHas(page, /عملة العرض/);
  h = await page.evaluate(() => window.__folosi.history);
  assert.ok(!h.undo.some((e) => /عملة/.test(e.label)), 'تغيير الإعدادات لا يدخل التراجع');
  // تغيير من نافذة أخرى بعد العملية => التراجع يُرفض ولا يتلف شيء
  await page.evaluate(() => { window.__folosi.data.transactions.push({ id: 'ext', type: 'income', amount: 7, currency: 'SAR', accountId: window.__folosi.data.accounts[0].id, category: 'أخرى', date: '2026-10-17', note: '' }); });
  const before = await state(page);
  await page.click('#undoBtn'); await toastHas(page, /قد يتلف البيانات/);
  assert.deepEqual(await state(page), before);
  await ctx.close();
});

test('3.1 حذف دين عليه دفعات: خيارات واضحة ولا تُحذف الحركات بصمت', async () => {
  const { ctx, page } = await newApp();
  await addAccount(page, 'البنك', 1000);
  await page.evaluate(() => (location.hash = '#/debts')); await page.click('[data-debt-tab="debt"]');
  await page.getByRole('button', { name: 'إضافة دين عليّ' }).click();
  const s = sheet(page);
  await s.locator('[name=party]').fill('سعد'); await s.locator('[name=amount]').fill('500');
  await s.locator('[data-pick="origin"][data-value="credit"]').click();
  await s.locator('button[type=submit]').click(); await sheetClosed(page);
  await page.locator('[data-action="open-ob"]').first().click();
  await sheet(page).getByRole('button', { name: 'تسجيل سداد' }).click();
  await selectByText(s.locator('[name=accountId]'), 'البنك'); await s.locator('[name=amount]').fill('200');
  await s.locator('button[type=submit]').click();
  await page.waitForFunction(() => document.querySelector('#sheet h2')?.textContent.includes('سعد'));
  // ضغطة مزدوجة: نفس الدفعة مرة ثانية => تحذير
  await sheet(page).getByRole('button', { name: 'تسجيل سداد' }).click();
  await selectByText(s.locator('[name=accountId]'), 'البنك'); await s.locator('[name=amount]').fill('200');
  await s.locator('button[type=submit]').click();
  await page.waitForSelector('#modal[open]');
  assert.match(await page.locator('#modal').innerText(), /دفعة مكررة/);
  await page.locator('#modal [data-r="0"]').click();
  await page.locator('#sheet [data-close]').click();
  assert.equal((await ob(page)).payments.length, 1); assert.equal(await balanceOf(page, 'البنك'), 800);
  // تعديل الدفعة السابقة إلى 250
  await page.locator('[data-action="open-ob"]').first().click();
  await s.locator('[data-action="edit-payment"]').click();
  await s.locator('[name=amount]').fill('250'); await s.locator('button[type=submit]').click();
  await page.waitForFunction(() => document.querySelector('#sheet h2')?.textContent.includes('سعد'));
  assert.equal(await balanceOf(page, 'البنك'), 750); assert.equal(remaining(await ob(page)), 250);
  // الحذف: تظهر الخيارات
  await s.locator('[data-action="del-item"]').click();
  await page.waitForSelector('#delKeep');
  const txt = await sheet(page).innerText();
  assert.match(txt, /إبقاء الحركات/); assert.match(txt, /عكس أثرها/); assert.match(txt, /750\.00[\s\S]*1,000\.00/);
  await page.click('#delKeep'); await toastHas(page, /بقيت الحركات/);
  const d = await state(page);
  assert.equal(d.obligations.length, 0); assert.equal(d.transactions.length, 1); assert.equal(d.transactions[0].link, undefined);
  assert.equal(await balanceOf(page, 'البنك'), 750, 'الرصيد لم يتغير');
  await undo(page); assert.equal((await state(page)).obligations.length, 1);
  await ctx.close();
});

test('3.1 الحسابات: تسوية مع الكشف، أرشفة وإعادة استخدام الاسم، حذف عبر نقل الحركات', async () => {
  const { ctx, page } = await newApp();
  await addAccount(page, 'الأهلي', 2000);
  await addTx(page, { amount: '300', account: 'الأهلي', category: 'مطاعم وتوصيل' });
  await page.evaluate(() => (location.hash = '#/accounts'));
  await page.locator('[data-action="open-account"]', { hasText: 'الأهلي' }).click();
  const s = sheet(page);
  await s.locator('[data-action="reconcile"]').click();
  await s.locator('[name=statement]').fill('1650');
  await page.waitForFunction(() => document.getElementById('bmA')?.textContent.includes('الفرق'));
  await s.locator('[name=reason]').fill('كشف تجريبي');
  await s.locator('button[type=submit]').click(); await confirmModal(page); await sheetClosed(page);
  assert.equal(await balanceOf(page, 'الأهلي'), 1650);
  let d = await state(page);
  const adj = d.transactions.find((t) => t.category === 'تسوية رصيد');
  assert.ok(adj && adj.excludeFromReports && adj.amount === 50);
  assert.equal(adj.adjustment.reason, 'كشف تجريبي');
  // حذف حساب عليه حركات => خيارات
  await page.locator('[data-action="open-account"]', { hasText: 'الأهلي' }).click();
  await s.locator('[data-action="del-account"]').click();
  await page.waitForFunction(() => document.querySelector('#sheet')?.innerText.includes('الخيار الآمن'));
  await s.locator('[data-action="archive-account"]').click(); await confirmModal(page); await toastHas(page, /تمت الأرشفة/);
  // نفس الاسم: تنبيه ثم إنشاء حساب منفصل بمعرّف مختلف
  await page.evaluate(() => (location.hash = '#/accounts'));
  await page.getByRole('button', { name: 'إضافة حساب' }).click();
  await s.locator('[name=name]').fill('الأهلي'); await s.locator('[name=opening]').fill('0'); await s.locator('button[type=submit]').click();
  await page.waitForSelector('#modal[open]'); assert.match(await page.locator('#modal').innerText(), /بنفس الاسم/);
  await confirmModal(page); await sheetClosed(page);
  d = await state(page);
  assert.equal(d.accounts.filter((a) => a.name === 'الأهلي').length, 2);
  // نقل حركات المؤرشف إلى الجديد ثم حذفه
  const [oldA] = d.accounts.filter((a) => a.name === 'الأهلي' && a.archived);
  await page.evaluate(() => (location.hash = '#/accounts'));
  await page.locator(`[data-action="open-account"][data-id="${oldA.id}"]`).click();
  await s.locator('[data-action="del-account"]').click();
  await page.waitForSelector('#mergeF');
  await selectByText(page.locator('#mergeF [name=target]'), 'الأهلي');
  await page.locator('#mergeF button[type=submit]').click(); await confirmModal(page); await toastHas(page, /النقل والحذف/);
  d = await state(page);
  assert.equal(d.accounts.filter((a) => a.name === 'الأهلي').length, 1);
  assert.equal(await balanceOf(page, 'الأهلي'), 1650, 'لا فقد في الرصيد');
  assert.equal(d.transactions.length, 2);
  await ctx.close();
});

test('3.1 بيانات قديمة معطوبة: نسخة أمان قبل الترحيل + تشخيص دون أي تعديل تلقائي + إصلاح يدوي قابل للتراجع', async () => {
  const { ctx, page } = await newApp();
  const old = { schema: 3, updatedAt: new Date(Date.now() + 60000).toISOString(), settings: { displayCurrency: 'SAR' },
    accounts: [{ id: 'b', name: 'البنك', type: 'bank', currency: 'SAR', opening: 100, archived: false }],
    transactions: [
      { id: 't1', type: 'expense', amount: 500, currency: 'SAR', accountId: 'b', category: 'سداد ديون', note: '', date: '2026-10-03' },
      { id: 't2', type: 'expense', amount: 500, currency: 'SAR', accountId: 'b', category: 'سداد ديون', note: 'خالد', date: '2026-10-04', link: { kind: 'obligation', id: 'o1', paymentId: 'p1' }, excludeFromReports: true },
      { id: 't3', type: 'income', amount: 1000, currency: 'SAR', accountId: 'b', category: 'قرض مستلم', note: 'سعد', date: '2026-10-01', link: { kind: 'obligation', id: 'o2' }, excludeFromReports: true }],
    transfers: [], goals: [], recurring: [], projects: [], categories: { income: ['دخل آخر'], expense: ['أخرى'] },
    obligations: [
      { id: 'o1', type: 'debt', party: 'خالد', amount: 500, paid: 500, currency: 'SAR', payments: [{ id: 'p1', amount: 500, received: 500, accountId: 'b', date: '2026-10-04', txId: 't2' }], countInReports: false },
      { id: 'o2', type: 'debt', party: 'سعد', amount: 1000, paid: 0, currency: 'SAR', payments: [], initialTxId: 't3', countInReports: false }] };
  await page.evaluate((o) => { localStorage.setItem('folosi_v2', JSON.stringify(o)); }, old);
  await page.evaluate(() => new Promise((r) => { const q = indexedDB.open('folosi-store', 1); q.onsuccess = () => { const t = q.result.transaction('snapshots', 'readwrite'); t.objectStore('snapshots').delete('latest'); t.oncomplete = () => { q.result.close(); r(); }; }; }));
  await page.reload(); await ready(page);
  const backup = await page.evaluate(() => new Promise((res) => { const r = indexedDB.open('folosi-store', 1); r.onsuccess = () => { const g = r.result.transaction('snapshots').objectStore('snapshots').get('backup-before-4.0'); g.onsuccess = () => res(g.result); }; }));
  assert.ok(backup && backup.data && backup.data.schema === 3, 'نسخة أمان من البيانات القديمة قبل الترحيل');
  assert.equal(JSON.stringify(backup.data.transactions), JSON.stringify(old.transactions));
  assert.equal(await balanceOf(page, 'البنك'), 100, 'الترحيل لم يغيّر الرصيد');
  const before = await state(page);
  await page.evaluate(() => (location.hash = '#/home'));
  await page.waitForSelector('[data-action="diagnostics"]');
  await page.click('#banners [data-action="diagnostics"]');
  await page.waitForSelector('#v-integrity.active');
  const txt = await page.locator('#v-integrity').innerText();
  assert.match(txt, /سداد قد يكون مسجلًا مرتين/); assert.match(txt, /أضاف مبلغه لحسابك/); assert.match(txt, /لم يُغيَّر أي شيء/);
  assert.deepEqual(await state(page), before, 'الفحص لا يغيّر شيئًا');
  await page.screenshot({ path: path.join(SHOTS, '31-diagnostics.png'), fullPage: true });
  // إصلاح السداد المزدوج بضغطة وتأكيد
  await page.locator('#v-integrity li', { hasText: 'مرتين' }).locator('[data-action="integrity-fix"]').click();
  await confirmModal(page); await toastHas(page, /تم الإصلاح/);
  assert.equal(await balanceOf(page, 'البنك'), 600);
  assert.ok(!(await state(page)).transactions.some((t) => t.id === 't1'));
  await undo(page); assert.equal(await balanceOf(page, 'البنك'), 100);
  // استعادة نسخة ما قبل 3.1 متاحة من الإعدادات
  await page.evaluate(() => (location.hash = '#/settings'));
  await page.waitForSelector('[data-action="backups"]');
  await ctx.close();
});

test('3.1 سجل التراجع مشفر في وضع القفل ولا يُحفظ كنص مقروء', async () => {
  const { ctx, page } = await newApp();
  await addAccount(page, 'حساب-تراجع-سري', 777);
  await enableLock(page);
  await addTx(page, { amount: '12', account: 'حساب-تراجع-سري', category: 'مطاعم وتوصيل', note: 'ملاحظة-تراجع-سرية' });
  await page.waitForTimeout(400);
  const rec = await page.evaluate(() => new Promise((res) => { const r = indexedDB.open('folosi-store', 1); r.onsuccess = () => { const g = r.result.transaction('snapshots').objectStore('snapshots').get('history'); g.onsuccess = () => res(JSON.stringify(g.result)); }; }));
  assert.ok(rec.includes('"vault"') && !rec.includes('"data"'), 'السجل مشفر');
  assert.ok(!rec.includes('حساب-تراجع-سري') && !rec.includes('ملاحظة-تراجع-سرية'), 'لا نص مقروء');
  // بعد القفل والفتح يبقى التراجع متاحًا
  await page.evaluate(() => location.reload()); await lockedScreen(page);
  await typePin(page, '482916'); await page.waitForFunction(() => window.__folosi?.data);
  assert.equal(await page.locator('#undoBtn').isDisabled(), false);
  await undo(page);
  assert.equal((await state(page)).transactions.length, 0);
  await ctx.close();
});

for (const [label, ROOTX, v31] of [['3.0.2', R302, false], ['3.1.0', process.env.FOLOSI_R310_ROOT, true]])
test(`التحديث من ${label} إلى الإصدار الحالي مع القفل: نسخة أمان مشفرة، والأرصدة والديون كما هي`, { skip: !ROOTX && 'جذر الإصدار السابق غير محدد' }, async () => {
  const site = fs.mkdtempSync(path.join(os.tmpdir(), 'folosi-302-'));
  execSync(`cp -R "${ROOTX}/." "${site}/"`); root = site;
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.route(/open\.er-api\.com|cdn\.jsdelivr\.net/, (r) => r.fulfill({ json: RATES }));
  const page = await ctx.newPage();
  await page.goto(BASE); await ready(page);
  await addAccount(page, 'بنك-302', 1000);
  // دين بطريقة 3.0.2 (اختيار حساب الاستلام)
  await page.evaluate(() => (location.hash = '#/debts'));
  await page.getByRole('button', { name: 'إضافة دين لي' }).click();
  const s = sheet(page);
  await s.locator('[data-pick="type"][data-value="debt"]').click();
  await s.locator('[name=party]').fill('قديم'); await s.locator('[name=amount]').fill('300');
  if (v31) await s.locator('[data-pick="origin"][data-value="received"]').click();
  await selectByText(s.locator('[name=movementAccountId]'), 'بنك-302');
  await s.locator('button[type=submit]').click(); await sheetClosed(page);
  await enableLock(page);
  const old = await state(page);
  const balances = await Promise.all(old.accounts.map((a) => balanceOf(page, a.name)));
  await page.evaluate(() => navigator.serviceWorker.ready);
  execSync(`rm -rf "${site}"/* && cp -R "${APP}/." "${site}/" && rm -rf "${site}/tests" "${site}/.git"`);
  await page.reload(); await lockedScreen(page); await typePin(page, '482916'); await page.waitForFunction(() => window.__folosi?.data);
  await page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r.update()));
  await page.waitForSelector('[data-action="apply-update"]', { timeout: 20000 });
  await Promise.all([page.waitForEvent('load', { timeout: 20000 }), page.click('[data-action="apply-update"]')]);
  await lockedScreen(page); await typePin(page, '482916'); await page.waitForFunction(() => window.__folosi?.data);
  assert.match(await page.evaluate(() => document.body.innerText), /3\.1\.0|فلوسي/);
  const d = await state(page);
  assert.equal(d.schema, 5);
  assert.deepEqual(await Promise.all(d.accounts.map((a) => balanceOf(page, a.name))), balances, 'الأرصدة كما هي');
  assert.equal(d.obligations[0].origin, v31 ? 'received' : 'legacy'); assert.equal(d.obligations[0].amount, 300);
  assert.equal(d.wealth.gold.lots.length, 0);
  const errs = await page.evaluate(async () => { const C = await import('./js/core.js'), W = await import('./js/wealth.js'); const dd = window.__folosi.data; return [...C.diagnose(dd), ...W.diagnoseWealth(dd)].filter((x) => x.severity === 'error').length; });
  assert.equal(errs, 0, 'لا أخطاء سلامة بعد الترحيل');
  const bk = await page.evaluate(() => new Promise((res) => { const r = indexedDB.open('folosi-store', 1); r.onsuccess = () => { const g = r.result.transaction('snapshots').objectStore('snapshots').get('backup-before-4.0'); g.onsuccess = () => res(JSON.stringify(g.result || null)); }; }));
  assert.ok(bk.includes('"vault"') && !bk.includes('بنك-302'), 'نسخة الأمان موجودة ومشفرة');
  root = APP;
  await ctx.close();
});

// ================= 4.0 المرحلة 1: النسخ المحلية متعددة الإصدارات =================
const idbAll = (page) => page.evaluate(() => new Promise((res) => { const r = indexedDB.open('folosi-store', 1); r.onsuccess = () => { const st = r.result.transaction('snapshots').objectStore('snapshots'); const g = st.getAll(), k = st.getAllKeys(); g.onsuccess = () => (k.onsuccess = () => res(Object.fromEntries(k.result.map((key, i) => [key, g.result[i]])))); }; }));
const idbPutRaw = (page, key, val) => page.evaluate(([k, v]) => new Promise((res) => { const r = indexedDB.open('folosi-store', 1); r.onsuccess = () => { const t = r.result.transaction('snapshots', 'readwrite'); t.objectStore('snapshots').put(v, k); t.oncomplete = () => res(); }; }), [key, val]);

test('4.0 النسخ على الجهاز: يومية تلقائية، يدوية، كشف التلف، معاينة قبل الاستعادة، ونسخة قبل الاستبدال', async () => {
  const { ctx, page } = await newApp();
  await addAccount(page, 'بنك-نسخ', 500);
  await page.waitForFunction(() => true);
  let all = await idbAll(page);
  assert.ok(all['meta:snapshots']?.list.some((m) => m.reason === 'auto'), 'نسخة يومية تلقائية عند الفتح');
  await page.evaluate(() => (location.hash = '#/settings'));
  await page.click('[data-action="backups"]');
  await page.click('#snapNow'); await toastHas(page, /تم إنشاء النسخة/);
  all = await idbAll(page);
  const manual = all['meta:snapshots'].list.find((m) => m.reason === 'manual');
  assert.ok(manual && manual.sha.length === 64);
  assert.equal(all[manual.key].data.accounts.some((a) => a.name === 'بنك-نسخ'), true);
  await page.locator('#sheet [data-close]').click();
  // تعديل بعد النسخة
  await addTx(page, { amount: '100', account: 'بنك-نسخ', category: 'مطاعم وتوصيل' });
  assert.equal(await balanceOf(page, 'بنك-نسخ'), 400);
  // إتلاف النسخة اليومية يدويًا ← تُكتشف ولا تُستعاد
  const auto = all['meta:snapshots'].list.find((m) => m.reason === 'auto');
  const bad = { ...all[auto.key], data: { ...all[auto.key].data, accounts: [{ id: 'x', name: 'مزور', opening: 99999, currency: 'SAR' }] } };
  await idbPutRaw(page, auto.key, bad);
  await page.evaluate(() => (location.hash = '#/settings'));
  await page.click('[data-action="backups"]');
  await page.click(`[data-snap="${auto.key}"]`); await toastHas(page, /تالفة/);
  assert.equal(await balanceOf(page, 'بنك-نسخ'), 400, 'لم يتغير شيء');
  assert.ok((await idbAll(page))['meta:snapshots'].list.find((m) => m.key === auto.key).bad, 'عُلّمت تالفة');
  // استعادة النسخة اليدوية السليمة مع معاينة
  await page.click(`[data-snap="${manual.key}"]`);
  await page.waitForFunction(() => document.querySelector('#sheet h2')?.textContent.includes('معاينة'));
  const pv = await sheet(page).innerText();
  assert.match(pv, /العمليات/); assert.match(pv, /400\.00[\s\S]*500\.00/);
  await page.click('#sheet button[type=submit]'); await toastHas(page, /تمت الاستعادة/);
  assert.equal(await balanceOf(page, 'بنك-نسخ'), 500);
  all = await idbAll(page);
  const pre = all['meta:snapshots'].list.find((m) => m.reason === 'pre-restore');
  assert.ok(pre, 'نسخة قبل الاستعادة'); assert.equal(all[pre.key].data.transactions.length, 1, 'تحفظ البيانات التي كانت قبل الاستبدال');
  await ctx.close();
});

test('4.0 ملف JSON: بصمة سلامة تمنع استعادة ملف معدّل', async () => {
  const { ctx, page } = await newApp();
  await addAccount(page, 'بنك-ملف', 300);
  await page.evaluate(() => (location.hash = '#/settings'));
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-action="export-json"]')]);
  const file = path.join(SHOTS, 'plain-export.json'); await dl.saveAs(file);
  const obj = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(obj.integrity.length, 64);
  obj.accounts.find((a) => a.name === 'بنك-ملف').opening = 3000000;
  const bad = path.join(SHOTS, 'plain-tampered.json'); fs.writeFileSync(bad, JSON.stringify(obj));
  await page.setInputFiles('#importFile', bad); await toastHas(page, /تالف أو معدّل/);
  assert.equal(await balanceOf(page, 'بنك-ملف'), 300);
  await page.setInputFiles('#importFile', file);
  await page.waitForFunction(() => document.querySelector('#sheet h2')?.textContent.includes('معاينة'));
  await ctx.close();
});

// ================= 4.0 المرحلة 2–4: كشف الحساب، المطابقة، سلامة البيانات، سجل التعديلات =================
test('4.0 كشف الحساب: رصيد جارٍ، بحث وتصفية، تصدير CSV، وإغلاق الحساب دون فقد كشفه', async () => {
  const { ctx, page } = await newApp();
  await addAccount(page, 'بنك-كشف', 1000);
  await addTx(page, { amount: '120', account: 'بنك-كشف', category: 'مطاعم وتوصيل', note: 'عشاء-خاص' });
  await addTx(page, { type: 'income', amount: '500', account: 'بنك-كشف', category: 'راتب' });
  const id = await accId(page, 'بنك-كشف');
  await page.evaluate((i) => (location.hash = '#/statement/' + i), id);
  await page.waitForSelector('#v-statement.active');
  let t = await page.locator('#v-statement').innerText();
  assert.match(t, /1,380\.00/); assert.match(t, /عشاء-خاص/);
  await page.fill('#stQ', 'عشاء'); await page.waitForFunction(() => document.querySelectorAll('#v-statement .list li').length === 1);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-action="export-statement"]')]);
  const f = path.join(SHOTS, 'statement.csv'); await dl.saveAs(f);
  assert.match(fs.readFileSync(f, 'utf8'), /عشاء-خاص/);
  // إغلاق الحساب: يبقى كشفه
  await page.evaluate(() => (location.hash = '#/accounts'));
  await page.locator('[data-action="open-account"]', { hasText: 'بنك-كشف' }).click();
  await page.click('#sheet [data-action="archive-account"]'); await confirmModal(page); await toastHas(page, /تمت الأرشفة/);
  await page.evaluate((i) => (location.hash = '#/statement/' + i), id);
  t = await page.locator('#v-statement').innerText();
  assert.match(t, /مغلق\/مؤرشف/); assert.match(t, /عشاء-خاص/); assert.match(t, /1,380\.00/);
  await ctx.close();
});

test('4.0 مطابقة البنك: تحليل الفرق دون تغيير، ثم تسوية بسبب تظهر في سجل التعديلات ويمكن التراجع عنها', async () => {
  const { ctx, page } = await newApp();
  await addAccount(page, 'بنك-مطابقة', 2000);
  await addTx(page, { amount: '75', account: 'بنك-مطابقة', category: 'مطاعم وتوصيل' });
  await addTx(page, { amount: '75', account: 'بنك-مطابقة', category: 'مقاضي' });
  const before = await state(page);
  await page.evaluate(async (i) => { location.hash = '#/statement/' + i; }, await accId(page, 'بنك-مطابقة'));
  await page.click('#v-statement [data-action="bank-match"]');
  await page.fill('#bmS', '1925');
  await page.waitForFunction(() => document.getElementById('bmA')?.textContent.includes('مكررة'));
  const txt = await page.locator('#bmA').innerText();
  assert.match(txt, /75\.00/); assert.match(txt, /الافتتاحي/);
  assert.deepEqual(await state(page), before, 'التحليل لا يغيّر شيئًا');
  await page.fill('#bmR', 'سبب-تسوية-تجريبي'); await page.click('#sheet button[type=submit]'); await confirmModal(page); await toastHas(page, /تمت التسوية/);
  assert.equal(await balanceOf(page, 'بنك-مطابقة'), 1925);
  await page.evaluate(() => (location.hash = '#/audit'));
  await page.waitForFunction(() => document.getElementById('v-audit')?.innerText.includes('تسوية'));
  let a = await page.locator('#v-audit').innerText();
  assert.match(a, /1,850\.00 ر\.س ← 1,925\.00/);
  await undo(page);
  assert.equal(await balanceOf(page, 'بنك-مطابقة'), 1850);
  await page.evaluate(() => (location.hash = '#/home')); await page.evaluate(() => (location.hash = '#/audit'));
  await page.waitForFunction(() => document.getElementById('v-audit')?.innerText.includes('تم التراجع عنها'));
  a = await page.locator('#v-audit').innerText();
  assert.match(a, /تراجع عن: تسوية/);
  // السجل لا يحتوي نصًا مقروءًا في وضع القفل
  await enableLock(page);
  await page.waitForTimeout(500);
  const all = await idbAll(page);
  assert.ok(all.audit.vault && !all.audit.data && !JSON.stringify(all.audit).includes('سبب-تسوية-تجريبي'), 'سجل التعديلات مشفر');
  await ctx.close();
});

// ================= 4.0 ثروتي: الذهب والأسهم والاستثمارات والأسعار =================
const pickBtn = (page, name, value) => page.click(`#sheet [data-pick="${name}"][data-value="${value}"]`);
test('4.0 الذهب من الواجهة: شراء من البنك بعملة صريحة، بالجرامات دون تقييم، بيع جزئي، تقييم يدوي معتمد، وتراجع', async () => {
  const { ctx, page } = await newApp();
  await addAccount(page, 'بنك-ذهب', 10000);
  await page.evaluate(() => (location.hash = '#/gold'));
  await page.click('[data-action="gold-add"]');
  const s = sheet(page);
  await s.locator('[name=name]').fill('سبيكة-اختبار'); await s.locator('[name=kind]').selectOption('bar'); await s.locator('[name=karat]').selectOption('24');
  await s.locator('[name=grams]').fill('10'); await pickBtn(page, 'acquisition', 'purchase');
  await s.locator('[name=cost]').fill('3750'); await s.locator('[name=making]').fill('100');
  await selectByText(s.locator('[name=accountId]'), 'بنك-ذهب');
  await s.locator('button[type=submit]').click();
  await page.waitForFunction(() => /عملة/.test(document.getElementById('sfErr').textContent), null, { timeout: 3000 });
  assert.equal((await state(page)).wealth.gold.lots.length, 0, 'بلا عملة صريحة لا يُحفظ شيء');
  await s.locator('[name=currency]').selectOption('SAR');
  assert.match(await page.locator('#gEcho').innerText(), /3,750\.00/);
  await s.locator('button[type=submit]').click(); await sheetClosed(page);
  assert.equal(await balanceOf(page, 'بنك-ذهب'), 6150, 'خصم واحد شامل المصنعية');
  let t = await page.locator('#v-gold').innerText();
  assert.match(t, /10 غ/); assert.match(t, /3,850\.00/); assert.match(t, /بالجرامات فقط/);
  assert.equal(ctx.goldCalls, 0, 'لا جلب لسعر الذهب دون طلب');
  // بيع 4 غ
  await page.click('[data-action="gold-open"]'); await page.click('#sheet [data-action="gold-sell"]');
  await s.locator('[name=grams]').fill('4'); await s.locator('[name=proceeds]').fill('1600'); await s.locator('[name=currency]').selectOption('SAR');
  await selectByText(s.locator('[name=accountId]'), 'بنك-ذهب');
  await page.waitForFunction(() => document.getElementById('gsH')?.textContent.includes('ربح محقق'));
  await s.locator('button[type=submit]').click();
  await page.waitForFunction(() => document.querySelector('#sheet')?.innerText.includes('ربح محقق 60.00'));
  assert.equal(await balanceOf(page, 'بنك-ذهب'), 7750);
  const d = await state(page);
  assert.equal(d.wealth.gold.lots[0].remaining, 6);
  assert.equal(d.transactions.filter((x) => x.link).length, 2); assert.ok(d.transactions.every((x) => x.excludeFromReports));
  await page.locator('#sheet [data-close]').click();
  // ثروتي: الذهب غير مقيّم والرقم «جزئي»
  await page.evaluate(() => (location.hash = '#/wealth')); await page.waitForSelector('#v-wealth.active');
  t = await page.locator('#v-wealth').innerText();
  assert.match(t, /جزئي/); assert.match(t, /6 غ/); assert.match(t, /غير مقيّم/); assert.doesNotMatch(t, /2,250\.00/);
  // حاسبة الذهب: 6 غ × 375 = 2,250 ثم حفظ واعتماد
  await page.evaluate(() => (location.hash = '#/gold-calc')); await page.waitForSelector('#v-gold-calc.active');
  const before = JSON.stringify(await state(page));
  await page.selectOption('#gcCur', 'SAR');
  await page.fill('[data-gc-price="24"]', '375');
  await page.waitForFunction(() => document.getElementById('v-gold-calc').innerText.includes('2,250.00'));
  const after = await state(page); delete after.settings; const b0 = JSON.parse(before); delete b0.settings;
  assert.deepEqual(after, b0, 'الحاسبة لا تغيّر أي بيانات');
  await page.click('#gcSave'); await confirmModal(page);
  await page.waitForFunction(() => window.__folosi.data.wealth.gold.valuations?.some((v) => v.approved));
  await page.evaluate(() => (location.hash = '#/wealth')); await page.waitForSelector('#v-wealth.active');
  t = await page.locator('#v-wealth').innerText();
  assert.match(t, /2,250(\.00)?/, 'بعد الاعتماد فقط'); assert.doesNotMatch(t, /جزئي/);
  await page.screenshot({ path: path.join(SHOTS, '40-wealth.png'), fullPage: true });
  // تراجع عن الاعتماد ثم البيع
  await undo(page); await undo(page);
  assert.equal((await state(page)).wealth.gold.lots[0].remaining, 10); assert.equal(await balanceOf(page, 'بنك-ذهب'), 6150);
  assert.equal(ctx.goldCalls, 0);
  assert.deepEqual(page.errors, []);
  await ctx.close();
});

test('4.0 انحدار «7 ملايين»: 2,000,000 ر.ي تُحفظ وتُعرض بالريال اليمني ولا تتحول للسعودي مهما تغيرت عملة العرض (جهاز بلغة إنجليزية)', async () => {
  const { ctx, page } = await newApp({ locale: 'en-US' });
  await page.evaluate(() => (location.hash = '#/gold'));
  await page.click('[data-action="gold-add"]');
  const s = sheet(page);
  await s.locator('[name=name]').fill('طقم-يمني'); await s.locator('[name=karat]').selectOption('21'); await s.locator('[name=grams]').fill('25');
  await pickBtn(page, 'costKnown', 'yes');
  await s.locator('[name=cost]').fill('2,000,000');
  assert.equal(await s.locator('[name=currency]').inputValue(), '', 'لا عملة افتراضية');
  await s.locator('[name=currency]').selectOption('YER');
  assert.match(await page.locator('#gEcho').innerText(), /2,000,000[\s\S]*ر\.ي/);
  await s.locator('button[type=submit]').click(); await sheetClosed(page);
  const lot = (await state(page)).wealth.gold.lots[0];
  assert.equal(lot.cost, 2000000); assert.equal(lot.currency, 'YER'); assert.equal((await state(page)).transactions.length, 0, 'لا خصم لذهب مملوك');
  for (const cur of ['SAR', 'USD', 'YER']) {
    await page.evaluate((c) => { window.__folosi.data.settings.displayCurrency = c; }, cur);
    for (const v of ['gold', 'wealth', 'home']) {
      await page.evaluate((x) => { location.hash = '#/' + x; }, v); await page.waitForSelector(`#v-${v}.active`); await page.waitForTimeout(50);
      const t = await page.locator(`#v-${v}`).innerText();
      assert.doesNotMatch(t, /7,4\d\d,|7,5\d\d,|2,000,000\.00\s*ر\.س|ر\.س\s*2,000,000/, `${v}/${cur}: لا 7 ملايين ولا تحويل لريال سعودي`);
      if (v === 'gold') assert.match(t, /2,000,000/);
    }
  }
  // الفحص لا يعتبر 2,000,000 ر.ي لـ 25 غ غير منطقي
  await page.evaluate(() => (location.hash = '#/integrity')); await page.waitForSelector('#v-integrity.active');
  assert.doesNotMatch(await page.locator('#v-integrity').innerText(), /عملة سعر الشراء قد تكون خاطئة/);
  // الحالة القديمة: نفس الرقم محفوظ بالدولار ← يظهر في مركز السلامة ويُصحَّح بالرمز فقط بعد التأكيد
  await page.evaluate(() => { const l = window.__folosi.data.wealth.gold.lots[0]; l.currency = 'USD'; });
  await page.evaluate(() => (location.hash = '#/home')); await page.evaluate(() => (location.hash = '#/integrity')); await page.waitForSelector('#v-integrity.active');
  assert.match(await page.locator('#v-integrity').innerText(), /عملة سعر الشراء قد تكون خاطئة/);
  assert.equal((await state(page)).wealth.gold.lots[0].currency, 'USD', 'الفحص لا يعدّل');
  await page.locator('#v-integrity [data-action="integrity-fix"]').first().click();
  await page.waitForSelector('#sheet [data-action="gold-relabel"]');
  await page.click('#sheet [data-action="gold-relabel"]');
  await s.locator('[name=currency]').selectOption('YER');
  assert.match(await page.locator('#rlEcho').innerText(), /2,000,000/);
  await s.locator('button[type=submit]').click();
  await page.waitForFunction(() => window.__folosi.data.wealth.gold.lots[0].currency === 'YER');
  const l2 = (await state(page)).wealth.gold.lots[0]; assert.equal(l2.cost, 2000000); assert.equal(l2.fixes[0].from, 'USD');
  assert.ok((await state(page)).wealth.gold.lots.length === 1);
  assert.equal(ctx.goldCalls, 0);
  assert.deepEqual(page.errors, []);
  await ctx.close();
});

test('4.0 اقتراح سعر الذهب من الإنترنت: مغلق افتراضيًا، يعمل بطلب صريح، يُعلَّم كسعر عالمي نظري، ولا يختلق عند الفشل', async () => {
  for (const goldFail of [false, true]) {
    const { ctx, page } = await newApp({ goldFail });
    await page.evaluate(async () => { const W = await import('./js/wealth.js'); W.addGoldLot(window.__folosi.data, { name: 'شبكة', kind: 'jewelry', karat: 21, grams: '20', acquisition: 'owned', costKnown: 'no' }); });
    await page.evaluate(() => (location.hash = '#/gold-calc')); await page.waitForSelector('#v-gold-calc.active');
    assert.equal(await page.locator('#gcSuggest').count(), 0, 'زر الاقتراح غير ظاهر قبل التفعيل');
    await page.selectOption('#gcMarket', 'YE-SANAA');
    assert.equal(await page.locator('#gcCur').inputValue(), 'YER');
    assert.match(await page.locator('#v-gold-calc').innerText(), /لا يوجد سعر موحد لكل اليمن/);
    await page.locator('#v-gold-calc details summary').click();
    await page.check('#gcOnline'); await page.waitForSelector('#gcSuggest');
    assert.match(await page.locator('#v-gold-calc').innerText(), /سعر عالمي نظري[\s\S]*صنعاء أو عدن/);
    assert.equal(ctx.goldCalls, 0);
    await page.click('#gcSuggest');
    await toastHas(page, /أدخل سعر الريال اليمني في صنعاء أولًا/);
    assert.equal(ctx.goldCalls, 0, 'لا جلب قبل وجود سعر صرف صنعاء');
    await page.evaluate(async () => { const C = await import('./js/core.js'); window.__folosi.setRates(C.withYerMarket({ ...window.__folosi.rates, yer: { sanaa: { ref: 'SAR', value: 140 } } }, 'auto')); });
    await page.evaluate(() => (location.hash = '#/gold')); await page.evaluate(() => (location.hash = '#/gold-calc')); await page.waitForSelector('#gcSuggest');
    await page.click('#gcSuggest');
    if (goldFail) {
      await toastHas(page, /تعذر جلب السعر العالمي/);
      assert.equal(await page.locator('[data-gc-price="24"]').count(), 0, 'لا سعر مختلق');
    } else {
      await page.waitForFunction(() => document.querySelector('[data-gc-price="24"]')?.value);
      // 100$ للجرام الخالص × 3.75 ر.س/$ × 140 ر.ي/ر.س (سعر صنعاء) = 52,500
      assert.equal(await page.locator('[data-gc-price="24"]').inputValue(), '52500');
      assert.equal((await state(page)).wealth.gold.valuations?.length || 0, 0, 'الاقتراح لا يُحفظ');
      assert.equal((await state(page)).wealth.gold.lots[0].costBasis, null);
    }
    assert.ok(ctx.goldCalls > 0);
    assert.deepEqual(page.errors, []);
    await ctx.close();
  }
});

test('4.0 الأسهم من الواجهة: شراء سعودي بسعر يدوي، أمريكي بسعر Twelve Data، بيع جزئي، توزيعات، ومنع البيع فوق الكمية', async () => {
  const { ctx, page } = await newApp();
  await addAccount(page, 'بنك-أسهم', 50000);
  await page.evaluate(() => (location.hash = '#/stocks'));
  await page.click('[data-action="portfolio-add"]');
  const s = sheet(page);
  await s.locator('[name=name]').fill('محفظة-اختبار'); await s.locator('[name=broker]').fill('وسيط-تجريبي'); await s.locator('button[type=submit]').click(); await sheetClosed(page);
  // شراء أرامكو
  await page.click('[data-action="trade-add"]');
  await s.locator('[name=symbol]').fill('2222'); await s.locator('[name=name]').fill('أرامكو'); await s.locator('[name=exchange]').selectOption('XSAU');
  await s.locator('[name=qty]').fill('100'); await s.locator('[name=price]').fill('27'); await s.locator('[name=fees]').fill('5');
  await selectByText(s.locator('[name=accountId]'), 'بنك-أسهم');
  await s.locator('button[type=submit]').click(); await sheetClosed(page);
  assert.equal(await balanceOf(page, 'بنك-أسهم'), 50000 - 2705);
  assert.match(await page.locator('#v-stocks').innerText(), /بلا سعر/);
  // سعر يدوي
  await page.click('[data-action="holding-open"]'); await page.click('#sheet [data-action="manual-price"]');
  await s.locator('[name=price]').fill('28'); await s.locator('button[type=submit]').click(); await sheetClosed(page);
  let t = await page.locator('#v-stocks').innerText();
  assert.match(t, /2,800\.00/); assert.match(t, /يدوي/); assert.match(t, /\+95\.00/);
  // بيع 150 مرفوض، بيع 40 مقبول
  await page.click('[data-action="holding-open"]'); await page.click('#sheet [data-action="trade-add"][data-type="sell"]');
  await s.locator('[name=qty]').fill('150'); await s.locator('[name=price]').fill('28'); await s.locator('button[type=submit]').click();
  await page.waitForFunction(() => /الكمية المملوكة/.test(document.getElementById('sfErr')?.textContent || ''));
  await s.locator('[name=qty]').fill('40'); await selectByText(s.locator('[name=accountId]'), 'بنك-أسهم');
  await s.locator('button[type=submit]').click(); await sheetClosed(page);
  assert.equal(await balanceOf(page, 'بنك-أسهم'), 50000 - 2705 + 1120);
  // توزيعات أرباح = دخل
  await page.click('[data-action="holding-open"]'); await page.click('#sheet [data-action="trade-add"][data-type="dividend"]');
  await s.locator('[name=amount]').fill('30'); await selectByText(s.locator('[name=accountId]'), 'بنك-أسهم'); await s.locator('button[type=submit]').click(); await sheetClosed(page);
  const d = await state(page);
  assert.equal(d.transactions.find((x) => x.category === 'توزيعات أرباح').excludeFromReports, undefined, 'التوزيعات دخل');
  // مصدر أسعار + سهم أمريكي
  await page.click('[data-action="stock-source"]'); await s.locator('[name=key]').fill('test-key-123'); await s.locator('button[type=submit]').click(); await sheetClosed(page);
  await page.click('[data-action="trade-add"]');
  await s.locator('[name=securityId]').selectOption('__new');
  await s.locator('[name=symbol]').fill('aapl'); await s.locator('[name=name]').fill('Apple'); await s.locator('[name=exchange]').selectOption('XNAS');
  await s.locator('[name=qty]').fill('2'); await s.locator('[name=price]').fill('200');
  await selectByText(s.locator('[name=accountId]'), 'بنك-أسهم');
  await page.waitForSelector('#tCash:not([hidden])'); await s.locator('[name=cash]').fill('1500');
  await s.locator('button[type=submit]').click(); await sheetClosed(page);
  await page.waitForFunction(() => Object.values(window.__folosi.data.market?.quotes || {}).some((q) => q.price === 220), null, { timeout: 10000 });
  await page.waitForFunction(() => document.getElementById('v-stocks').innerText.includes('440.00'), null, { timeout: 10000 }); // يُعاد الرسم بعد الحفظ
  t = await page.locator('#v-stocks').innerText();
  assert.match(t, /AAPL/); assert.match(t, /سوقي/); assert.match(t, /440\.00/);
  const m = await page.evaluate(() => window.__folosi.data.market);
  assert.ok(Object.values(m.quoteErrors || {}).some((e) => /اشتراك/.test(e.message)), 'السوق السعودي يتطلب خطة مدفوعة — رسالة واضحة');
  // المفتاح لا يُصدَّر في JSON غير مشفر
  await page.evaluate(() => (location.hash = '#/settings'));
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-action="export-json"]')]);
  const f = path.join(SHOTS, 'export-nokey.json'); await dl.saveAs(f);
  assert.ok(!fs.readFileSync(f, 'utf8').includes('test-key-123'));
  await page.evaluate(() => (location.hash = '#/stocks')); await page.screenshot({ path: path.join(SHOTS, '40-stocks.png'), fullPage: true });
  await ctx.close();
});

test('4.0 الاستثمارات والزكاة والأداء: تقييم موثق، رأس مال من البنك، وحاسبة تقديرية', async () => {
  const { ctx, page } = await newApp();
  await addAccount(page, 'بنك-استثمار', 200000);
  await page.evaluate(() => (location.hash = '#/investments'));
  await page.click('[data-action="inv-add"]');
  const s = sheet(page);
  await s.locator('[name=name]').fill('شراكة-تجريبية'); await s.locator('[name=kind]').selectOption('partnership');
  await s.locator('[name=currency]').selectOption('SAR'); await s.locator('[name=capital]').fill('50000');
  await selectByText(s.locator('[name=accountId]'), 'بنك-استثمار'); await s.locator('[name=value]').fill('55000');
  await s.locator('button[type=submit]').click(); await sheetClosed(page);
  assert.equal(await balanceOf(page, 'بنك-استثمار'), 150000);
  assert.match(await page.locator('#v-investments').innerText(), /55,000\.00/);
  await page.evaluate(() => (location.hash = '#/performance')); await page.waitForSelector('#v-performance.active');
  assert.match(await page.locator('#v-performance').innerText(), /أموال جديدة استُثمرت[\s\S]*50,000\.00/);
  await page.evaluate(() => (location.hash = '#/zakat')); await page.waitForSelector('#v-zakat.active');
  const z = await page.locator('#v-zakat').innerText();
  assert.match(z, /ليس فتوى/); assert.match(z, /النصاب غير محسوب/); assert.match(z, /شراكة-تجريبية/);
  await page.fill('[data-zk="nisabPrice"]', '375'); await page.locator('[data-zk="nisabPrice"]').dispatchEvent('change');
  await page.waitForFunction(() => document.getElementById('v-zakat').innerText.includes('31,875.00'));
  await page.screenshot({ path: path.join(SHOTS, '40-zakat.png'), fullPage: true });
  await ctx.close();
});

// ================= 4.0 المراحل 9–14 =================
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
test('4.0 المرفقات: إرفاق فاتورة لقطعة ذهب، تشفير في وضع القفل، وتضمينها في النسخة المشفرة واستعادتها', async () => {
  const { ctx, page } = await newApp();
  await page.evaluate(async () => { const W = await import('./js/wealth.js'); W.addGoldLot(window.__folosi.data, { name: 'ذهب-مرفق', kind: 'bar', karat: 24, grams: '1', acquisition: 'owned', costKnown: 'no' }); });
  await page.evaluate(() => (location.hash = '#/gold')); await page.click('[data-action="gold-open"]');
  await page.click('#sheet [data-action="att-add"]');
  const f = path.join(SHOTS, 'invoice.png'); fs.writeFileSync(f, PNG); // مسار ASCII: Playwright لا يمرر مسارات عربية بشكل موثوق
  await page.setInputFiles('#attFile', f); await page.fill('#sheet [name=name]', 'فاتورة-سرية'); await page.click('#sheet button[type=submit]');
  await toastHas(page, /تم حفظ المرفق/);
  await page.waitForFunction(() => document.querySelector('#sheet')?.innerText.includes('فاتورة-سرية'));
  await page.click('#sheet [data-action="att-view"]'); await page.waitForSelector('#modal[open] img'); await page.click('#modal [data-r="1"]');
  await page.locator('#sheet [data-close]').click();
  await enableLock(page); await page.waitForTimeout(600);
  const all = await idbAll(page), attKey = Object.keys(all).find((k) => k.startsWith('att:'));
  assert.ok(all[attKey].sealed && !all[attKey].b64, 'المرفق مشفر بعد تفعيل القفل');
  // نسخة مشفرة مع المرفقات ثم استعادتها على جهاز جديد
  await page.evaluate(() => (location.hash = '#/settings'));
  await page.click('[data-action="export-enc"]');
  await page.fill('#sheet [name=p1]', 'att-backup-pass'); await page.fill('#sheet [name=p2]', 'att-backup-pass');
  const [dl] = await Promise.all([page.waitForEvent('download'), (async () => { await page.click('#sheet button[type=submit]'); await page.waitForSelector('#modal[open]'); assert.match(await page.locator('#modal').innerText(), /تضمين المرفقات/); await page.click('#modal [data-r="1"]'); })()]);
  const file = path.join(SHOTS, 'att-backup.json'); await dl.saveAs(file);
  assert.ok(!fs.readFileSync(file, 'utf8').includes('فاتورة-سرية'));
  await ctx.close();
  const b = await newApp();
  await b.page.evaluate(() => (location.hash = '#/settings'));
  await b.page.setInputFiles('#importFile', file);
  await b.page.fill('#sheet [name=p1]', 'att-backup-pass'); await b.page.click('#sheet button[type=submit]');
  await b.page.waitForFunction(() => document.querySelector('#sheet h2')?.textContent.includes('معاينة'));
  await b.page.click('#sheet button[type=submit]'); await toastHas(b.page, /تمت الاستعادة/);
  await b.page.evaluate(() => (location.hash = '#/gold')); await b.page.click('[data-action="gold-open"]');
  await b.page.click('#sheet [data-action="att-view"]'); await b.page.waitForSelector('#modal[open] img');
  await b.ctx.close();
});

test('4.0 البحث والتنبيهات والمجدولة والأهداف من الواجهة', async () => {
  const { ctx, page } = await newApp();
  await addAccount(page, 'بنك-بحث', 3000);
  await addTx(page, { amount: '77', account: 'بنك-بحث', category: 'مطاعم وتوصيل', note: 'غداء-مميز' });
  // بحث
  await page.click('#searchBtn'); await page.waitForSelector('#v-search.active');
  await page.fill('#srQ', 'مميز'); await page.waitForFunction(() => document.querySelectorAll('#v-search .list li').length === 1);
  await page.click('#srMore > summary'); await page.selectOption('#srK', 'account'); await page.waitForFunction(() => /لا نتائج/.test(document.getElementById('v-search').innerText));
  // مجدولة مرة واحدة
  await page.evaluate(() => (location.hash = '#/recurring'));
  await page.click('[data-action="add-rec"]');
  const s = sheet(page);
  await s.locator('[name=kind]').selectOption('future'); await s.locator('[name=name]').fill('رسوم-مستقبلية'); await s.locator('[name=amount]').fill('250');
  await s.locator('[name=frequency]').selectOption('once'); await s.locator('[name=next]').fill(new Date(Date.now() + 864e5).toISOString().slice(0, 10));
  await s.locator('button[type=submit]').click(); await sheetClosed(page);
  assert.equal(await balanceOf(page, 'بنك-بحث'), 2923, 'لا خصم قبل التنفيذ');
  assert.match(await page.locator('#v-recurring').innerText(), /رسوم-مستقبلية[\s\S]*مرة واحدة/);
  // التنبيهات: القسط القريب يظهر في الجرس
  await page.evaluate(() => (location.hash = '#/alerts')); await page.waitForSelector('#v-alerts.active');
  assert.match(await page.locator('#v-alerts').innerText(), /رسوم-مستقبلية/);
  assert.match(await page.locator('#v-alerts').innerText(), /لا تصل والتطبيق مغلق/);
  // هدف
  await page.evaluate(() => (location.hash = '#/goals'));
  await page.click('[data-action="add-goal"]');
  await s.locator('[name=kind]').selectOption('emergency'); await s.locator('[name=name]').fill('طوارئ-اختبار'); await s.locator('[name=target]').fill('9000'); await s.locator('[name=saved]').fill('3000');
  await page.locator('#sheet [data-goal-acc]').first().check();
  await s.locator('button[type=submit]').click(); await sheetClosed(page);
  assert.match(await page.locator('#v-goals').innerText(), /طوارئ-اختبار[\s\S]*صندوق الطوارئ[\s\S]*33%/);
  assert.equal(await balanceOf(page, 'بنك-بحث'), 2923, 'الهدف لا يحرك أي حساب');
  // التقارير: بطاقة الادخار والديون
  await page.evaluate(() => (location.hash = '#/reports'));
  assert.match(await page.locator('#v-reports').innerText(), /الادخار والديون والثروة/);
  assert.deepEqual(page.errors, []);
  await ctx.close();
});

test('4.0 التوقف المفاجئ وفشل التخزين: فشل IndexedDB لا يضيع التعديل، وإغلاق الصفحة فورًا بعد الحفظ يحتفظ به', async () => {
  const { ctx, page } = await newApp();
  await addAccount(page, 'بنك-تخزين', 1000);
  // تعطيل الكتابة في IndexedDB (مثل امتلاء المساحة) — تبقى نسخة localStorage
  await page.evaluate(() => { const orig = IDBObjectStore.prototype.put; window.__restorePut = () => (IDBObjectStore.prototype.put = orig); IDBObjectStore.prototype.put = function () { throw new DOMException('quota', 'QuotaExceededError'); }; });
  await addTx(page, { amount: '50', account: 'بنك-تخزين', category: 'مطاعم وتوصيل', note: 'بعد-فشل-التخزين' });
  assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('folosi_v2'))).transactions.some((t) => t.note === 'بعد-فشل-التخزين'), true, 'النسخة المرآة حُفظت');
  await page.evaluate(() => window.__restorePut());
  // إغلاق مفاجئ: عملية ثم إغلاق الصفحة فورًا
  await addTx(page, { amount: '25', account: 'بنك-تخزين', category: 'مطاعم وتوصيل', note: 'قبل-الإغلاق' });
  await page.close({ runBeforeUnload: false });
  const p2 = await ctx.newPage(); await p2.goto(BASE); await ready(p2);
  const d = await state(p2);
  assert.ok(d.transactions.some((t) => t.note === 'قبل-الإغلاق') && d.transactions.some((t) => t.note === 'بعد-فشل-التخزين'));
  assert.equal(await balanceOf(p2, 'بنك-تخزين'), 925);
  await ctx.close();
});

test('واجهات الرئيسية: التبديل بين الأربع، الحفظ بعد إعادة التحميل، ولا تتغير البيانات المالية', async () => {
  const { ctx, page } = await newApp();
  await addAccount(page, 'بنك-واجهات', 5000);
  await page.evaluate(async () => { const C = await import('./js/core.js'); const d = window.__folosi.data; const y = C.addAccount(d, { name: 'يمني-واجهات', currency: 'YER', opening: '2000000' }); C.addTransaction(d, { type: 'expense', amount: '120', accountId: d.accounts.find((a) => a.name === 'بنك-واجهات').id, category: 'مطاعم' }); });
  const strip = (s) => { const x = JSON.parse(JSON.stringify(s)); delete x.settings; delete x.updatedAt; delete x.netWorthHistory; return x; };
  await page.evaluate(() => (location.hash = '#/home')); await page.waitForSelector('#v-home.active');
  await page.click('#v-home [data-action="home-style"]'); await page.click('#sheet [data-hs="classic"]'); await sheetClosed(page); // يحفظ البيانات المحقونة
  await page.waitForTimeout(400); await page.reload(); await ready(page); // خط أساس بعد الترقية عند التحميل
  const before = strip(await state(page));
  for (const [k, title] of [['a', 'الرئيسية'], ['b', 'حساباتي'], ['c', 'ملخصي'], ['classic', 'اختصاراتك']]) {
    await page.evaluate(() => (location.hash = '#/home')); await page.waitForSelector('#v-home.active');
    await page.click('#v-home [data-action="home-style"]');
    await page.click(`#sheet [data-hs="${k}"]`); await sheetClosed(page);
    const t = await page.locator('#v-home').innerText();
    assert.match(t, new RegExp(title));
    if (k !== 'classic') { assert.match(t, /2,000,000/); assert.doesNotMatch(t, /2,000,000(\.00)?\s*ر\.س/, 'اليمني لا يُعرض سعوديًا'); }
    assert.equal(await page.evaluate(() => document.body.classList.contains('home-b')), k === 'b');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.screenshot({ path: path.join(SHOTS, `50-home-${k}.png`), fullPage: true });
  }
  await page.click('#v-home [data-action="home-style"]'); await page.click('#sheet [data-hs="a"]'); await sheetClosed(page);
  await page.waitForTimeout(400); await page.reload(); await ready(page);
  assert.match(await page.locator('#v-home').innerText(), /السيولة المتاحة/);
  assert.deepEqual(strip(await state(page)), before, 'تغيير الواجهة لا يمس البيانات المالية');
  await page.evaluate(() => (location.hash = '#/history')); await page.waitForSelector('#v-history.active');
  assert.equal(await page.evaluate(() => document.body.classList.contains('home-b')), false);
  assert.deepEqual(page.errors, []);
  await ctx.close();
});

// ================= 4.1 «الاستوديو»: صرفية اليوم، الإدخال السريع، الميزانيات، التقرير، CSV وApple Pay =================
const quick = async (page, { amount, merchant, category, type, account }) => {
  await page.click('.nav-add'); await page.waitForSelector('#sheet #stAmount');
  if (account) await selectByText(page.locator('#sheet [name=accountId]'), account);
  if (type === 'income') await page.click('#sheet [data-pick="type"][data-value="income"]');
  await page.fill('#stAmount', String(amount));
  if (merchant != null) await page.fill('#stMerchant', merchant);
  if (category) await page.click(`#sheet [data-pick="category"][data-value="${category}"]`);
  await page.click('#sheet button[type=submit]'); await sheetClosed(page);
};
const pickedCat = (page) => page.locator('#sheet [data-pick="category"][aria-pressed="true"]').getAttribute('data-value');
const goHome = async (page) => { await page.evaluate(() => { location.hash = '#/more'; location.hash = '#/home'; }); await page.waitForSelector('#v-home .st-hero'); };

test('4.1 صرفية اليوم: الحلقة تحسب باقي اليوم وتتلون أخضر ثم برتقالي ثم أحمر، تنبيه ٨٠٪ والتجاوز، إخفاء المبالغ، ولا صوت', async () => {
  const { ctx, page } = await newApp({ studio: true });
  await addAccount(page, 'بنك-يومي', 20000);
  await goHome(page);
  assert.match(await page.locator('#v-home').innerText(), /لقطة اليوم/);
  assert.match(await page.locator('#v-home .st-hero').innerText(), /حدد ميزانية الشهر/);
  assert.match(await page.locator('#v-home .st-start').innerText(), /ابدأ هنا[\s\S]*0 من 3/);
  // ميزانية الشهر من الواجهة
  await page.click('#v-home [data-action="st-budget-total"]');
  await page.fill('#sheet [name=amount]', '3000'); await page.click('#sheet button[type=submit]'); await sheetClosed(page);
  assert.equal((await state(page)).settings.studio.monthly, 3000);
  const allow = await page.evaluate(async () => { const C = await import('./js/core.js'); const t = C.today(), [y, m, d] = t.split('-').map(Number); const dim = new Date(y, m, 0).getDate(); return 3000 / (dim - d + 1); });
  await goHome(page);
  assert.match(await page.locator('#v-home .st-hero').getAttribute('class'), /good/);
  const left = async () => Number((await page.locator('#v-home .st-count').getAttribute('data-val')));
  assert.ok(Math.abs((await left()) - allow) < 0.01, 'باقي اليوم = المتبقي من الميزانية ÷ الأيام المتبقية');
  // مصروف صغير ← أخضر، ثم ٦٥٪ ← برتقالي، ثم تجاوز ← أحمر
  await quick(page, { amount: (allow * 0.1).toFixed(2), merchant: 'Uber' });
  await goHome(page); assert.match(await page.locator('#v-home .st-hero').getAttribute('class'), /good/);
  assert.ok(Math.abs((await left()) - allow * 0.9) < 0.02);
  await quick(page, { amount: (allow * 0.55).toFixed(2), merchant: 'نون' });
  await goHome(page); assert.match(await page.locator('#v-home .st-hero').getAttribute('class'), /warn/);
  await quick(page, { amount: (allow * 0.5).toFixed(2), merchant: 'بنده' });
  await toastHas(page, /تجاوزت حد اليوم/);
  await goHome(page); assert.match(await page.locator('#v-home .st-hero').getAttribute('class'), /bad/);
  assert.match(await page.locator('#v-home .st-center').innerText(), /تجاوزت اليوم/);
  // رسم آخر ٧ أيام
  assert.equal(await page.locator('#v-home .st-week .st-wcol').count(), 7);
  // ميزانية تصنيف: تنبيه ٨٠٪ ثم التجاوز
  await page.evaluate(() => (location.hash = '#/budgets')); await page.waitForSelector('#v-budgets.active');
  await page.evaluate(() => document.querySelectorAll('#v-budgets details.more').forEach((d) => (d.open = true)));
  await page.click('#v-budgets [data-action="st-budget-cat"][data-id="مطاعم وتوصيل"]');
  await page.fill('#sheet [name=amount]', '100'); await page.click('#sheet button[type=submit]'); await sheetClosed(page);
  await quick(page, { amount: '85', merchant: 'ستاربكس' });
  await toastHas(page, /وصلت 85٪ من ميزانية «مطاعم وتوصيل»/);
  await goHome(page); assert.match(await page.locator('#v-home .st-alerts').innerText(), /85٪ من ميزانية «مطاعم وتوصيل»/);
  await quick(page, { amount: '20', merchant: 'البيك' });
  await toastHas(page, /تجاوزت ميزانية «مطاعم وتوصيل»/);
  await goHome(page); assert.match(await page.locator('#v-home .st-alerts').innerText(), /تجاوزت ميزانية «مطاعم وتوصيل»/);
  // إخفاء المبالغ
  await page.click('#eyeBtn');
  await page.waitForFunction(() => document.documentElement.classList.contains('hide-amounts'));
  assert.equal(await page.locator('#v-home .st-count').evaluate((e) => getComputedStyle(e).filter.includes('blur')), true);
  assert.equal(await page.getAttribute('#eyeBtn', 'aria-pressed'), 'true');
  await page.reload(); await ready(page);
  assert.equal(await page.evaluate(() => document.documentElement.classList.contains('hide-amounts')), true, 'يبقى مخفيًا بعد إعادة التحميل');
  await page.click('#eyeBtn'); await page.waitForFunction(() => !document.documentElement.classList.contains('hide-amounts'));
  // لا صوت ولا موسيقى
  assert.equal(await page.evaluate(() => document.querySelectorAll('audio, video').length), 0);
  const src = fs.readFileSync(path.join(APP, 'js/ui-studio.js'), 'utf8');
  assert.doesNotMatch(src, /AudioContext|new Audio|\.play\(|vibrate/);
  // البيانات: حقول اختيارية فقط
  const d = await state(page);
  assert.equal(d.schema, 5);
  assert.ok(d.transactions.every((t) => typeof t.amount === 'number' && t.accountId && t.category));
  await page.screenshot({ path: path.join(SHOTS, '60-studio-home.png'), fullPage: true });
  assert.deepEqual(page.errors, []);
  await ctx.close();
});

test('4.1 الإدخال السريع: تصنيف تلقائي من التاجر، يتعلم من اختياري، و«تفاصيل أكثر» تحتفظ بما كتبته', async () => {
  const { ctx, page } = await newApp({ studio: true });
  await addAccount(page, 'بنك-سريع', 5000);
  await page.click('.nav-add'); await page.waitForSelector('#sheet #stAmount');
  await page.fill('#stAmount', '32'); await page.fill('#stMerchant', 'STARBUCKS RIYADH 1234');
  assert.equal(await pickedCat(page), 'مطاعم وتوصيل'); assert.match(await page.locator('#stHint').innerText(), /تصنيف تلقائي/);
  await page.fill('#stMerchant', 'محطة أرامكو'); assert.equal(await pickedCat(page), 'مواصلات');
  await page.fill('#stMerchant', 'بنده'); assert.equal(await pickedCat(page), 'مقاضي');
  await page.click('#sheet button[type=submit]'); await sheetClosed(page);
  let d = await state(page); const t1 = d.transactions.at(-1);
  assert.equal(t1.merchant, 'بنده'); assert.equal(t1.category, 'مقاضي'); assert.equal(t1.amount, 32);
  // آخر التجار: ضغطة وحدة تعبّي التاجر والتصنيف والمبلغ
  await page.click('.nav-add'); await page.waitForSelector('#sheet .st-rchip');
  await page.locator('#sheet .st-rchip', { hasText: 'بنده' }).click();
  assert.equal(await page.inputValue('#stMerchant'), 'بنده'); assert.equal(await page.inputValue('#stAmount'), '32'); assert.equal(await pickedCat(page), 'مقاضي');
  await page.locator('#sheet [data-close]').first().click(); await sheetClosed(page);
  // تاجر غير معروف: اختيار يدوي ثم يتعلمه
  await quick(page, { amount: '18', merchant: 'مخبز الريم', category: 'احتياجات يومية' });
  await page.click('.nav-add'); await page.waitForSelector('#sheet #stAmount');
  await page.fill('#stAmount', '9'); await page.fill('#stMerchant', 'مخبز الريم - فرع العليا');
  assert.equal(await pickedCat(page), 'احتياجات يومية', 'تعلّم التصنيف من اختياري السابق');
  // الاختيار اليدوي يغلب الاقتراح
  await page.click('#sheet [data-pick="category"][data-value="أخرى"]'); await page.fill('#stMerchant', 'ستاربكس');
  assert.equal(await pickedCat(page), 'أخرى');
  await page.locator('#sheet [data-close]').first().click(); await sheetClosed(page);
  // تفاصيل أكثر
  await page.click('.nav-add'); await page.waitForSelector('#sheet #stAmount');
  await page.fill('#stAmount', '33'); await page.fill('#stMerchant', 'جرير');
  await page.click('#stMoreBtn'); await page.waitForSelector('#sheet #fNote');
  assert.equal(await page.inputValue('#fAmount'), '33'); assert.equal(await page.inputValue('#fNote'), 'جرير');
  assert.equal(await page.locator('#sheet [name=merchant]').inputValue(), 'جرير');
  await page.click('#sheet button[type=submit]'); await sheetClosed(page);
  d = await state(page);
  assert.equal(d.transactions.at(-1).merchant, 'جرير'); assert.equal(d.transactions.at(-1).category, 'تسوق');
  assert.equal(d.settings.studio.merchants['مخبز الريم'], 'احتياجات يومية');
  assert.deepEqual(page.errors, []);
  await ctx.close();
});

test('4.1 تقرير الشهر: مقارنة بالشهر السابق، أكثر التجار، أكبر المصاريف، واكتشاف الاشتراكات', async () => {
  const { ctx, page } = await newApp({ studio: true });
  await addAccount(page, 'بنك-تقرير', 9000);
  await page.evaluate(async () => {
    const C = await import('./js/core.js'); const d = window.__folosi.data, a = d.accounts.find((x) => x.name === 'بنك-تقرير');
    const t = C.today(), m = t.slice(0, 7), [y, mo] = m.split('-').map(Number), pm = new Date(y, mo - 2, 1), p = `${pm.getFullYear()}-${String(pm.getMonth() + 1).padStart(2, '0')}`;
    const add = (amount, merchant, category, date) => C.addTransaction(d, { type: 'expense', amount, accountId: a.id, category, merchant, note: merchant, date });
    add('45', 'Netflix', 'ترفيه', `${p}-03`); add('500', 'نون', 'تسوق', `${p}-10`);
    add('46', 'NETFLIX.COM', 'ترفيه', `${m}-01`); add('300', 'نون', 'تسوق', `${m}-01`); add('900', 'إيكيا', 'تسوق', `${m}-01`); add('60', 'Uber', 'مواصلات', `${m}-01`);
    d.updatedAt = new Date().toISOString(); location.hash = '#/monthreport';
  });
  await page.waitForSelector('#v-reports.active');
  const t = await page.locator('#v-reports').innerText();
  assert.match(t, /مصروفك أكثر من الشهر الماضي بـ 140٪/, '1306 مقابل 545');
  assert.match(t, /أكثر التجار[\s\S]*إيكيا[\s\S]*نون/);
  assert.match(t, /أكبر المصاريف[\s\S]*إيكيا/);
  assert.match(t, /اشتراكات ومدفوعات متكررة[\s\S]*Netflix/i);
  await page.click('#v-reports [data-action="st-sub-add"]'); await confirmModal(page);
  await page.waitForFunction(() => window.__folosi.data.recurring.some((r) => /netflix/i.test(r.name)));
  const r = (await state(page)).recurring.find((x) => /netflix/i.test(x.name));
  assert.equal(r.frequency, 'monthly'); assert.equal((await state(page)).transactions.length, 6, 'إضافة المتكرر لا تخصم شيئًا');
  await page.evaluate(() => (location.hash = '#/history')); await page.evaluate(() => (location.hash = '#/monthreport'));
  assert.match(await page.locator('#v-reports').innerText(), /✓ مسجّل/);
  // الشهر السابق
  await page.locator('#v-reports [data-rep-step="-1"]').click();
  await page.waitForFunction(() => /\b545\b/.test(document.getElementById('v-reports').innerText), null, { timeout: 5000 });
  assert.deepEqual(page.errors, []);
  await ctx.close();
});

test('4.1 CSV: تصدير ثم استيراد نفس الملف لا يكرر شيئًا، واستيراد كشف بنك يكشف المكرر داخل الملف ومع الموجود', async () => {
  const { ctx, page } = await newApp({ studio: true });
  await addAccount(page, 'بنك-csv', 4000);
  await quick(page, { amount: '45', merchant: 'Starbucks', account: 'بنك-csv' });
  await quick(page, { amount: '1200', merchant: 'راتب', type: 'income', account: 'بنك-csv', category: 'راتب' });
  await page.evaluate(() => (location.hash = '#/dataio')); await page.waitForSelector('#v-dataio.active');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#v-dataio [data-action="export-csv"]')]);
  const csvPath = path.join(os.tmpdir(), `folosi-export-${Date.now()}.csv`); await dl.saveAs(csvPath);
  const csv = fs.readFileSync(csvPath, 'utf8');
  assert.match(csv, /التاجر/); assert.match(csv, /Starbucks/);
  await page.click('#v-dataio [data-action="st-import"]'); await page.setInputFiles('#stFileCsv', csvPath);
  await page.waitForSelector('#sheet .st-imp');
  assert.equal(await page.locator('#sheet .st-imp').count(), 2);
  assert.equal(await page.locator('#sheet .st-imp [data-f="on"]:checked').count(), 0, 'كل العمليات الموجودة تُعلَّم مكررة');
  await page.locator('#sheet [data-close]').first().click(); await sheetClosed(page);
  // كشف بنك: سطر مكرر مع الموجود، سطران متطابقان داخل الملف، وإيداع
  const today = await page.evaluate(async () => (await import('./js/core.js')).today());
  const bank = `Date;Description;Debit;Credit\n${today};STARBUCKS;45.00;\n${today};UBER TRIP;12,50;\n${today};UBER TRIP;12,50;\n${today};SALARY BONUS;;300\n`;
  const bankPath = path.join(os.tmpdir(), `bank-${Date.now()}.csv`); fs.writeFileSync(bankPath, bank);
  await page.click('#v-dataio [data-action="st-import"]'); await page.setInputFiles('#stFileCsv', bankPath);
  await page.waitForSelector('#sheet .st-imp');
  assert.equal(await page.locator('#sheet .st-imp').count(), 4);
  assert.equal(await page.locator('#sheet .st-imp [data-f="on"]:checked').count(), 2);
  assert.match(await page.locator('#sheet').innerText(), /يبدو مكرر/);
  const before = (await state(page)).transactions.length;
  for (const sel of await page.locator('#sheet .st-imp [data-f="acc"]').all()) await selectByText(sel, 'بنك-csv');
  await page.click('#sheet button[type=submit]'); await sheetClosed(page);
  await toastHas(page, /تم استيراد 2 عملية/);
  const d = await state(page);
  assert.equal(d.transactions.length, before + 2);
  const uber = d.transactions.find((t) => t.merchant === 'UBER TRIP'); assert.equal(uber.amount, 12.5); assert.equal(uber.category, 'مواصلات');
  assert.equal(d.transactions.find((t) => t.merchant === 'SALARY BONUS').type, 'income');
  assert.equal(await balanceOf(page, 'بنك-csv'), 4000 - 45 + 1200 - 12.5 + 300);
  assert.deepEqual(page.errors, []);
  await ctx.close();
});

test('4.1 دفعات Apple Pay: مراجعة قبل الحفظ، أرقام عربية، دفعة بلا مبلغ، وبلا تكرار عند الاستيراد مرة ثانية', async () => {
  const { ctx, page } = await newApp({ studio: true });
  await addAccount(page, 'بطاقة-الراجحي', 3000);
  const today = await page.evaluate(async () => (await import('./js/core.js')).today());
  const lines = [`folosi,45.50,Starbucks,Mada 1234,${today}T09:15:00+03:00`, `folosi,٢٣٫٧٥,هنقرستيشن,Mada 1234,${today}T13:40:00+03:00`, `folosi,,Unknown,Visa,${today}T15:00:00+03:00`, 'ملاحظة عشوائية ليست دفعة'].join('\n');
  const filePath = path.join(os.tmpdir(), `folosi-inbox-${Date.now()}.txt`); fs.writeFileSync(filePath, lines);
  await page.click('.nav-add'); await page.locator('#sheet [data-close]').first().click(); await sheetClosed(page);
  await page.evaluate(() => (location.hash = '#/dataio')); await page.waitForSelector('#v-dataio.active');
  await page.click('#v-dataio [data-action="st-import"]'); await page.setInputFiles('#stFilePay', filePath);
  await page.waitForSelector('#sheet .st-imp');
  assert.equal(await page.locator('#sheet .st-imp').count(), 3);
  assert.match(await page.locator('#sheet').innerText(), /بدون مبلغ/);
  assert.equal(await page.locator('#sheet .st-imp [data-f="on"]:checked').count(), 2);
  assert.equal((await state(page)).transactions.length, 0, 'لا شيء يُحفظ قبل الموافقة');
  for (const sel of await page.locator('#sheet .st-imp [data-f="acc"]').all()) await selectByText(sel, 'بطاقة-الراجحي');
  await page.click('#sheet button[type=submit]'); await sheetClosed(page);
  await toastHas(page, /تم استيراد 2 عملية/);
  let d = await state(page);
  const sb = d.transactions.find((t) => t.merchant === 'Starbucks'), hs = d.transactions.find((t) => t.merchant === 'هنقرستيشن');
  assert.equal(sb.amount, 45.5); assert.equal(sb.category, 'مطاعم وتوصيل'); assert.equal(sb.date, today);
  assert.equal(hs.amount, 23.75);
  assert.equal(d.settings.studio.cards['Mada 1234'], d.accounts.find((a) => a.name === 'بطاقة-الراجحي').id);
  // نفس الملف مرة ثانية (مع سطر جديد) ← فقط الجديد
  fs.appendFileSync(filePath, `\nfolosi,10,Careem,Mada 1234,${today}T18:00:00+03:00`);
  await page.click('#v-dataio [data-action="st-import"]'); await page.setInputFiles('#stFilePay', filePath);
  await page.waitForSelector('#sheet .st-imp');
  assert.equal(await page.locator('#sheet .st-imp').count(), 1, 'الدفعات السابقة لا تتكرر');
  await page.click('#sheet button[type=submit]'); await sheetClosed(page);
  await page.click('#v-dataio [data-action="st-import"]'); await page.setInputFiles('#stFilePay', filePath);
  await toastHas(page, /ما لقيت عمليات جديدة/);
  d = await state(page);
  assert.equal(d.transactions.length, 3);
  assert.equal(await balanceOf(page, 'بطاقة-الراجحي'), 3000 - 45.5 - 23.75 - 10);
  assert.deepEqual(page.errors, []);
  await ctx.close();
});

test('4.1 التحديث من 4.0.0 مع القفل: «تحديث الآن»، البيانات والأرصدة كما هي، والتشفير باقٍ', { skip: !process.env.FOLOSI_R400_ROOT && 'FOLOSI_R400_ROOT غير محدد' }, async () => {
  const site = fs.mkdtempSync(path.join(os.tmpdir(), 'folosi-400-'));
  execSync(`cp -R "${process.env.FOLOSI_R400_ROOT}/." "${site}/"`); root = site;
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.route(/open\.er-api\.com|cdn\.jsdelivr\.net/, (r) => r.fulfill({ json: RATES }));
  const page = await ctx.newPage(); page.errors = []; page.on('pageerror', (e) => page.errors.push(e.message));
  await page.goto(BASE); await ready(page);
  await addAccount(page, 'بنك-400', 2500);
  await addTx(page, { amount: '75', account: 'بنك-400', category: 'مطاعم وتوصيل' });
  await enableLock(page);
  const old = await state(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  execSync(`rm -rf "${site}"/* && cp -R "${APP}/." "${site}/" && rm -rf "${site}/tests" "${site}/.git" "${site}/node_modules"`);
  await page.reload(); await lockedScreen(page); await typePin(page, '482916'); await page.waitForFunction(() => window.__folosi?.data);
  await page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r.update()));
  await page.waitForSelector('[data-action="apply-update"]', { timeout: 20000 });
  assert.match(await page.locator('#banners').innerText(), /تحديث الآن/);
  await Promise.all([page.waitForEvent('load', { timeout: 20000 }), page.click('[data-action="apply-update"]')]);
  await lockedScreen(page); await typePin(page, '482916'); await page.waitForFunction(() => window.__folosi?.data);
  const d = await state(page);
  for (const k of ['accounts', 'transactions', 'transfers', 'obligations', 'projects', 'recurring', 'goals', 'categories', 'wealth']) assert.deepEqual(d[k], old[k], `${k} كما هي`);
  assert.equal(d.schema, old.schema);
  assert.equal(await balanceOf(page, 'بنك-400'), 2425);
  const cache = await page.evaluate(async () => (await caches.keys()).join(','));
  assert.match(cache, /4\.12\.0/);
  await page.evaluate(() => (location.hash = '#/home')); await page.waitForSelector('#v-home.active');
  assert.match(await page.locator('#v-home').innerText(), /لقطة اليوم/);
  const raw = await page.evaluate(() => localStorage.getItem('folosi_v2') || '');
  assert.ok(!raw.includes('بنك-400'), 'لا بيانات مقروءة خارج الخزنة المشفرة');
  assert.deepEqual(page.errors, []);
  root = APP;
  await ctx.close();
});

// ================= 4.2 رسائل البنك =================
test('4.2 رسائل البنك: لصق رسالة أو ملف الاختصار، تجاهل رموز التحقق، كشف المكرر مع Apple Pay، وبلا تكرار', async () => {
  const { ctx, page } = await newApp({ studio: true });
  await addAccount(page, 'الراجحي-رسائل', 5000);
  const today = await page.evaluate(async () => (await import('./js/core.js')).today());
  // دفعة Apple Pay مسجلة مسبقًا لنفس الشراء
  await page.evaluate(() => (location.hash = '#/dataio')); await page.waitForSelector('#v-dataio.active');
  await page.click('#v-dataio [data-action="st-import"]');
  await page.fill('#stPaste', `folosi,34.00,STARBUCKS RIYADH,Mada,${today}T09:00:00+03:00`); await page.click('#stPasteGo');
  await page.waitForSelector('#sheet .st-imp');
  for (const sel of await page.locator('#sheet .st-imp [data-f="acc"]').all()) await selectByText(sel, 'الراجحي-رسائل');
  await page.click('#sheet button[type=submit]'); await sheetClosed(page);
  const f = path.join(os.tmpdir(), `folosi-inbox-sms-${Date.now()}.txt`);
  fs.writeFileSync(f, [
    `folosi-sms|${today}T09:00:05+03:00|شراء عبر نقاط البيع | بطاقة: **4567;مدى | مبلغ: 34.00 SAR | لدى: STARBUCKS RIYADH | في: ${today} 09:00`,
    `folosi-sms|${today}T10:00:00+03:00|شراء إنترنت | بطاقة: **4567;مدى | مبلغ: ٤٩٫٩٩ ر.س | لدى: Netflix`,
    `folosi-sms|${today}T10:05:00+03:00|رمز التحقق: 482916 لا تشاركه مع أحد`,
    `folosi-sms|${today}T11:00:00+03:00|حوالة واردة | مبلغ: 2,500.00 SAR | من: أحمد علي | في: ${today}`,
    `folosi-sms|${today}T12:00:00+03:00|سحب نقدي من الصراف | مبلغ: 300 SAR | بطاقة: **4567;مدى`,
  ].join('\n'));
  await page.click('#v-dataio [data-action="st-import"]'); await page.setInputFiles('#stFilePay', f);
  await page.waitForSelector('#sheet .st-imp');
  const txt = await page.locator('#sheet').innerText();
  assert.match(txt, /تجاهلت 1 رسالة/);
  assert.equal(await page.locator('#sheet .st-imp').count(), 4);
  assert.match(txt, /STARBUCKS RIYADH[\s\S]*يبدو مكرر/, 'نفس الشراء من Apple Pay ورسالة البنك');
  assert.match(txt, /سحب نقدي/);
  assert.equal(await page.locator('#sheet .st-imp [data-f="on"]:checked').count(), 2, 'Netflix والحوالة فقط');
  for (const sel of await page.locator('#sheet .st-imp [data-f="acc"]').all()) await selectByText(sel, 'الراجحي-رسائل');
  await page.click('#sheet button[type=submit]'); await sheetClosed(page);
  await toastHas(page, /تم استيراد 2 عملية/);
  let d = await state(page);
  const nf = d.transactions.find((t) => t.merchant === 'Netflix'); assert.equal(nf.amount, 49.99); assert.equal(nf.category, 'ترفيه'); assert.equal(nf.type, 'expense');
  const tin = d.transactions.find((t) => t.merchant === 'أحمد علي'); assert.equal(tin.type, 'income'); assert.equal(tin.amount, 2500);
  assert.equal(d.transactions.length, 3);
  assert.ok(Object.keys(d.settings.studio.cards).some((k) => k.includes('4567')));
  // نفس الملف مرة ثانية
  await page.click('#v-dataio [data-action="st-import"]'); await page.setInputFiles('#stFilePay', f);
  await toastHas(page, /ما لقيت عمليات جديدة/);
  // لصق رسالة كما هي
  await page.click('#v-dataio [data-action="st-import"]');
  await page.fill('#stPaste', `شراء عبر نقاط البيع\nبطاقة: **4567;مدى\nمبلغ: 18.50 SAR\nلدى: كودو\nفي: ${today} 13:30`); await page.click('#stPasteGo');
  await page.waitForSelector('#sheet .st-imp');
  assert.equal(await page.locator('#sheet .st-imp [data-f="category"]').inputValue(), 'مطاعم وتوصيل');
  await page.click('#sheet button[type=submit]'); await sheetClosed(page);
  d = await state(page);
  assert.equal(d.transactions.find((t) => t.merchant === 'كودو').accountId, d.accounts.find((a) => a.name === 'الراجحي-رسائل').id, 'البطاقة تذكرت حسابها');
  assert.equal(await balanceOf(page, 'الراجحي-رسائل'), 5000 - 34 - 49.99 + 2500 - 18.5);
  assert.deepEqual(page.errors, []);
  await ctx.close();
});

test('4.2 الوضع البسيط: جهاز جديد يبدأ بسيطًا، المستخدم الحالي متقدم، والإخفاء من القوائم فقط', async () => {
  const { ctx, page } = await newApp({ studio: true });
  await page.waitForFunction(() => window.__folosi.data.settings.simple === true);
  await page.evaluate(() => { location.hash = '#/more'; }); await page.waitForSelector('#v-more.active');
  assert.equal(await page.locator('.bottom-nav [data-nav="wealth"]').isVisible(), false);
  assert.equal(await page.locator('.bottom-nav [data-nav="budgets"]').isVisible(), true);
  assert.equal(await page.locator('#v-more [data-nav-to="gold"]').isVisible(), false);
  assert.equal(await page.locator('#v-more [data-nav-to="reports"]').isVisible(), true);
  assert.equal(await page.locator('#v-more [data-nav-to="wealth"]').isVisible(), true, '4.6.1: ثروتي ظاهرة في البسيط');
  await page.click('.bottom-nav [data-nav="budgets"]'); await page.waitForSelector('#v-budgets.active');
  // الإعدادات: أقسام سريعة + التبديل للمتقدم
  await page.evaluate(() => { location.hash = '#/settings'; }); await page.waitForSelector('#set-mode');
  assert.equal(await page.locator('#v-settings .set-chip').count(), 5);
  await page.click('#v-settings [data-jump="set-backup"]');
  await page.click('#set-mode [data-id="advanced"]');
  await page.waitForFunction(() => window.__folosi.data.settings.simple === false && !document.body.classList.contains('simple'));
  assert.equal(await page.locator('.bottom-nav [data-nav="wealth"]').isVisible(), true);
  // الواجهات المتاحة في البسيط: الاستوديو والكلاسيكية فقط
  await page.click('#set-mode [data-id="simple"]'); await page.waitForFunction(() => document.body.classList.contains('simple'));
  await page.click('#v-settings [data-action="home-style"]'); await page.waitForSelector('#sheet [data-hs]');
  assert.deepEqual(await page.locator('#sheet [data-hs]').evaluateAll((e) => e.map((x) => x.dataset.hs).sort()), ['classic', 'studio']);
  assert.deepEqual(page.errors, []);
  await ctx.close();
});

test('4.2 تذكير النسخة الخارجية: يظهر بعد ٧ أيام بلا نسخة، «بعدين» يؤجله، والنسخة المشفرة توقفه', async () => {
  const { ctx, page } = await newApp({ studio: true });
  await addAccount(page, 'بنك-تذكير', 1000);
  await page.evaluate(async () => { const C = await import('./js/core.js'); const d = window.__folosi.data, a = d.accounts.find((x) => x.name === 'بنك-تذكير'); for (let i = 0; i < 6; i++) C.addTransaction(d, { type: 'expense', amount: '5', accountId: a.id, category: 'أخرى' }); localStorage.setItem('folosi_last_export', new Date(Date.now() - 10 * 864e5).toISOString()); });
  await page.evaluate(() => { location.hash = '#/more'; location.hash = '#/home'; });
  await page.waitForSelector('#backupNag'); assert.match(await page.locator('#backupNag').innerText(), /قبل 10 يوم/);
  await page.click('#backupNag [data-action="backup-snooze"]'); await page.waitForSelector('#backupNag', { state: 'detached' });
  await page.evaluate(() => { localStorage.removeItem('folosi_backup_snooze'); location.hash = '#/more'; location.hash = '#/home'; });
  await page.waitForSelector('#backupNag');
  await page.click('#backupNag [data-action="export-enc"]');
  await page.fill('#sheet [name=p1]', 'Backup-Pass-2026'); await page.fill('#sheet [name=p2]', 'Backup-Pass-2026');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#sheet button[type=submit]')]);
  assert.match(dl.suggestedFilename(), /folosi-backup-/);
  await page.waitForSelector('#backupNag', { state: 'detached' });
  assert.deepEqual(page.errors, []);
  await ctx.close();
});

test('4.2 تقسيم مصروف من الواجهة مع تراجع، وبطاقة الاشتراكات الشهرية تختفي بعد «شفتها»', async () => {
  const { ctx, page } = await newApp({ studio: true });
  await addAccount(page, 'بنك-تقسيم', 1000);
  await quick(page, { amount: '300', merchant: 'كارفور', account: 'بنك-تقسيم' });
  const id = (await state(page)).transactions[0].id;
  await page.evaluate((i) => { location.hash = '#/history'; }, id); await page.waitForSelector('#v-history.active');
  await page.evaluate((i) => { const b = document.createElement('button'); b.dataset.action = 'open-tx'; b.dataset.id = i; b.hidden = true; document.body.append(b); b.click(); b.remove(); }, id);
  await page.click('#sheet [data-action="st-split"]'); await page.waitForSelector('#spRows');
  const amts = page.locator('#spRows [data-s="amt"]');
  await amts.nth(0).fill('200'); await amts.nth(1).fill('50');
  assert.match(await page.locator('#spLeft').innerText(), /المتبقي: 50/);
  await page.click('#sheet button[type=submit]');
  await page.waitForFunction(() => /لا يساوي/.test(document.getElementById('sfErr')?.textContent || ''));
  await amts.nth(1).fill('100'); assert.match(await page.locator('#spLeft').innerText(), /مطابق/);
  await page.click('#sheet button[type=submit]'); await sheetClosed(page);
  let d = await state(page);
  assert.equal(d.transactions.length, 2); assert.equal(await balanceOf(page, 'بنك-تقسيم'), 700);
  await undo(page);
  d = await state(page); assert.equal(d.transactions.length, 1); assert.equal(d.transactions[0].amount, 300);
  // اشتراكات
  await page.evaluate(async () => {
    const C = await import('./js/core.js'); const d = window.__folosi.data, a = d.accounts.find((x) => x.name === 'بنك-تقسيم');
    const t = C.today(), [y, mo] = t.slice(0, 7).split('-').map(Number), pm = new Date(y, mo - 2, 1), p = `${pm.getFullYear()}-${String(pm.getMonth() + 1).padStart(2, '0')}`;
    C.addTransaction(d, { type: 'expense', amount: '45', accountId: a.id, category: 'ترفيه', merchant: 'Shahid', date: `${p}-02` });
    C.addTransaction(d, { type: 'expense', amount: '45', accountId: a.id, category: 'ترفيه', merchant: 'SHAHID.NET', date: `${t.slice(0, 7)}-01` });
  });
  await goHome(page);
  assert.match(await page.locator('#v-home .st-subs').innerText(), /Shahid/i);
  await page.click('#v-home [data-action="st-subs-seen"]');
  await page.waitForSelector('#v-home .st-subs', { state: 'detached' });
  assert.deepEqual(page.errors, []);
  await ctx.close();
});

// ================= 4.3: لوحة الأرقام + جملة الأسبوع =================
test('4.3 لوحة الأرقام: تكتب المبلغ بالضغط، فاصلة واحدة وخانتان، مسح، وتحفظ العملية بلا لوحة مفاتيح النظام', async () => {
  const { ctx, page } = await newApp({ studio: true });
  await addAccount(page, 'بنك-لوحة', 5000);
  await page.click('.nav-add'); await page.waitForSelector('#sheet #stPad');
  assert.equal(await page.getAttribute('#stAmount', 'inputmode'), 'none');
  const key = (k) => page.click(`#stPad [data-k="${k}"]`);
  for (const k of ['1', '2', '.', '5', '.', '7', '9']) await key(k);
  assert.equal(await page.inputValue('#stAmount'), '12.57', 'فاصلة واحدة وخانتان فقط');
  await key('⌫'); await key('⌫'); assert.equal(await page.inputValue('#stAmount'), '12.');
  await key('⌫'); await key('⌫'); await key('⌫'); assert.equal(await page.inputValue('#stAmount'), '');
  await key('.'); assert.equal(await page.inputValue('#stAmount'), '0.');
  await key('0'); await key('5'); assert.equal(await page.inputValue('#stAmount'), '0.05');
  await page.fill('#stAmount', ''); for (const k of ['4', '5']) await key(k);
  await page.fill('#stMerchant', 'ستاربكس');
  await page.click('#sheet button[type=submit]'); await sheetClosed(page);
  const d = await state(page); assert.equal(d.transactions.at(-1).amount, 45); assert.equal(d.transactions.at(-1).merchant, 'ستاربكس');
  assert.deepEqual(page.errors, []);
  await ctx.close();
});

test('4.3 الرئيسية: جملة تفسيرية للأسبوع تقارن بالأسبوع الماضي', async () => {
  const { ctx, page } = await newApp({ studio: true });
  await addAccount(page, 'بنك-أسبوع', 5000);
  await quick(page, { amount: 100, merchant: 'ستاربكس' });
  await goHome(page);
  assert.match(await page.locator('.st-insight').innerText(), /صرفت 100 .* آخر ٧ أيام/);
  assert.deepEqual(page.errors, []);
  await ctx.close();
});

// ================= 4.4: هدوء الواجهة =================
test('4.4 المظهر: لون وحجم كتابة وخط يُحفظون على الجهاز ويُطبَّقون قبل الرسم، دون المساس بالبيانات', async () => {
  const { ctx, page } = await newApp({ studio: true });
  await addAccount(page, 'بنك-مظهر', 1000);
  const before = JSON.stringify((await state(page)).transactions);
  await page.evaluate(() => (location.hash = '#/settings'));
  await page.click('#accentSw [data-accent="green"]');
  await page.selectOption('#fzSel', '1.2'); await page.selectOption('#fontSel', 'tajawal');
  const attrs = () => page.evaluate(() => ({ a: document.documentElement.dataset.accent, f: document.documentElement.dataset.font, z: document.documentElement.style.getPropertyValue('--fz'), size: getComputedStyle(document.body).fontSize }));
  assert.deepEqual(await attrs(), { a: 'green', f: 'tajawal', z: '1.2', size: '19.2px' });
  await page.reload(); await ready(page);
  assert.deepEqual(await attrs(), { a: 'green', f: 'tajawal', z: '1.2', size: '19.2px' }, 'يبقى بعد إعادة التحميل');
  await page.evaluate(() => (location.hash = '#/settings'));
  await page.click('#accentSw [data-accent=""]'); await page.selectOption('#fzSel', '1'); await page.selectOption('#fontSel', '');
  assert.deepEqual(await attrs(), { a: undefined, f: undefined, z: '', size: '16px' });
  assert.equal(JSON.stringify((await state(page)).transactions), before, 'لا تغيير في البيانات');
  assert.equal(await page.locator('#v-home .st-tile').count(), 0);
  assert.deepEqual(page.errors, []);
  await ctx.close();
});

test('4.5 دين مشابه: يقترح الإضافة للدين الموجود، ويضيف المبلغ دون دين جديد، والإلغاء يعيده', async () => {
  const { ctx, page } = await newApp();
  await addAccount(page, 'بنك-دمج', 1000);
  await page.evaluate(() => (location.hash = '#/debts'));
  await page.click('[data-debt-tab="debt"]');
  await page.getByRole('button', { name: 'إضافة دين عليّ' }).click();
  const s = sheet(page);
  await s.locator('[name=party]').fill('سعد'); await s.locator('[name=amount]').fill('300');
  await s.locator('[data-pick="origin"][data-value="old"]').click();
  await s.locator('button[type=submit]').click(); await sheetClosed(page);
  // دين جديد بنفس الاسم (بفرق مسافة) — يظهر الاقتراح
  await page.getByRole('button', { name: 'إضافة دين عليّ' }).click();
  await s.locator('[name=party]').fill(' سعد '); await s.locator('[name=amount]').fill('200');
  await page.waitForSelector('#omSim:not([hidden]) [data-action="merge-ob"]');
  await s.locator('[data-action="merge-ob"]').click();
  await page.waitForFunction(() => document.querySelector('#sheet h2')?.textContent.includes('إضافة مبلغ'));
  assert.equal(await s.locator('[name=amount]').inputValue(), '200');
  await s.locator('button[type=submit]').click();
  await page.waitForFunction(() => document.querySelector('#sheet h2')?.textContent.includes('سعد ·'));
  let d = await state(page);
  assert.equal(d.obligations.length, 1, 'لا يُنشأ دين جديد');
  assert.equal(d.obligations[0].amount, 500); assert.equal(d.obligations[0].additions.length, 1);
  assert.equal(await balanceOf(page, 'بنك-دمج'), 1000, 'دين سابق: لا يتغير الرصيد');
  assert.match(await sheet(page).innerText(), /مبالغ أُضيفت للدين/);
  await s.locator('[data-action="del-addition"]').click(); await confirmModal(page);
  await page.waitForFunction(() => !document.querySelector('#sheet [data-action="del-addition"]'));
  d = await state(page);
  assert.equal(d.obligations[0].amount, 300); assert.equal(d.obligations[0].additions.length, 0);
  assert.deepEqual(page.errors, []);
  await ctx.close();
});

test('4.6 «إضافة لدين سابق» و«استلمت سداد» من صفحة الديون: اختيار الشخص بالبحث ثم المبلغ والحساب', async () => {
  const { ctx, page } = await newApp();
  await addAccount(page, 'بنك-سريع', 1000);
  await page.evaluate(async () => { const C = await import('./js/core.js'); const d = window.__folosi.data;
    C.addObligation(d, { type: 'receivable', origin: 'old', party: 'ناصر', amount: '300', currency: 'SAR' });
    C.addObligation(d, { type: 'receivable', origin: 'old', party: 'ماجد', amount: '100', currency: 'SAR' }); });
  await page.evaluate(() => { location.hash = '#/more'; location.hash = '#/debts'; });
  await page.click('[data-debt-tab="receivable"]');
  const s = sheet(page);
  // من نموذج الدين الجديد: زر «إضافة لدين سابق» ينقل المبلغ المكتوب
  await page.getByRole('button', { name: 'إضافة دين لي جديد' }).click();
  await s.locator('[name=amount]').fill('50');
  await s.locator('[data-action="pick-ob"][data-from-form]').click();
  await page.waitForSelector('#obq');
  await page.fill('#obq', 'ناص');
  assert.equal(await s.locator('#obPickList li:not([hidden])').count(), 1);
  await s.locator('#obPickList li:not([hidden]) [data-action="picked-ob"]').click();
  await page.waitForFunction(() => document.querySelector('#sheet h2')?.textContent.includes('إضافة مبلغ'));
  assert.equal(await s.locator('[name=amount]').inputValue(), '50');
  await s.locator('button[type=submit]').click();
  await page.waitForFunction(() => document.querySelector('#sheet h2')?.textContent.includes('ناصر ·'));
  let d = await state(page);
  assert.equal(d.obligations.find((o) => o.party === 'ناصر').amount, 350);
  await page.locator('#sheet [data-close]').click(); await sheetClosed(page);
  // «استلمت سداد»: اختيار الشخص ثم الحساب
  await page.getByRole('button', { name: 'استلمت سداد' }).click();
  await page.waitForSelector('#obq');
  await s.locator('#obPickList [data-action="picked-ob"]', { hasText: 'ماجد' }).click();
  await page.waitForFunction(() => document.querySelector('#sheet h2')?.textContent.includes('دفعة'));
  await s.locator('[name=amount]').fill('100');
  await selectByText(s.locator('[name=accountId]'), 'بنك-سريع');
  await s.locator('button[type=submit]').click();
  await page.waitForFunction(() => document.querySelector('#sheet h2')?.textContent.includes('ماجد'));
  assert.equal(await balanceOf(page, 'بنك-سريع'), 1100);
  d = await state(page);
  assert.equal(d.obligations.find((o) => o.party === 'ماجد').payments.length, 1);
  assert.deepEqual(page.errors, []);
  await ctx.close();
});

test('4.7 تنظيف الواجهة: لا تصنيف مسبق، المزيد بمجموعات، ثروتي بلا أقسام فاضية، جملة التقرير والتنقل بين الأشهر', async () => {
  const { ctx, page } = await newApp({ studio: true });
  await addAccount(page, 'بنك-٤٧', 1000);
  // الإضافة السريعة: لا تصنيف مختار، والحفظ بدون تصنيف يطلب اختياره
  await page.click('.nav-add'); await page.waitForSelector('#sheet #stAmount');
  assert.equal(await page.locator('#sheet [data-pick="category"][aria-pressed="true"]').count(), 0);
  await page.fill('#stAmount', '30'); await page.fill('#stMerchant', 'محل مجهول');
  await page.click('#sheet button[type=submit]');
  assert.match(await page.locator('#sfErr').innerText(), /اختر التصنيف/);
  await page.click('#sheet [data-pick="category"][data-value="مقاضي"]');
  await page.click('#sheet button[type=submit]'); await sheetClosed(page);
  // الرئيسية: الرصيد قبل الحلقة
  await page.evaluate(() => { location.hash = '#/more'; location.hash = '#/home'; }); await page.waitForSelector('#v-home .st-hero');
  assert.ok(await page.evaluate(() => { const t = document.querySelector('#v-home .st-total-top'), h = document.querySelector('#v-home .st-hero'); return !!t && !!(t.compareDocumentPosition(h) & Node.DOCUMENT_POSITION_FOLLOWING); }), 'الرصيد فوق');
  // المزيد: ثلاث مجموعات، والذهب ليس فيها
  await page.evaluate(() => { location.hash = '#/more'; }); await page.waitForSelector('#v-more.active');
  assert.equal(await page.locator('#v-more .more-title').count(), 3);
  assert.equal(await page.locator('#v-more [data-nav-to="gold"]').count(), 0);
  // ثروتي: بلا ذهب ولا أسهم → لا أقسام لها، وسطر «أضف»
  await page.evaluate(() => { location.hash = '#/wealth'; }); await page.waitForSelector('#v-wealth.active');
  assert.doesNotMatch(await page.locator('#v-wealth').innerText(), /الصناديق وETF/);
  assert.match(await page.locator('#v-wealth .wealth-add').innerText(), /أضف إلى ثروتك/);
  // التقارير: جملة تشرح الشهر + تنقل
  await page.evaluate(() => { location.hash = '#/reports'; }); await page.waitForSelector('#v-reports .rep-insight');
  assert.match(await page.locator('#v-reports .rep-insight').innerText(), /صرفت/);
  const label = await page.locator('#v-reports .month-nav b').innerText();
  await page.click('#v-reports [data-rep-step="-1"]');
  assert.notEqual(await page.locator('#v-reports .month-nav b').innerText(), label);
  assert.deepEqual(page.errors, []);
  await ctx.close();
});

test('4.8 الملاحظات الستة: بطاقة الرئيسية، تقرير واحد، إضافة دين مختصرة، فتح الدين من الحركة، الميزانيات، البحث', async () => {
  const { ctx, page } = await newApp({ studio: true });
  await addAccount(page, 'بنك-٤٨', 5000);
  await page.evaluate(() => { location.hash = '#/more'; location.hash = '#/home'; }); await page.waitForSelector('#v-home .st-compact');
  assert.equal(await page.locator('#v-home .st-ring').count(), 0);
  await page.evaluate(() => { location.hash = '#/more'; }); await page.waitForSelector('#v-more.active');
  assert.equal(await page.locator('#v-more [data-nav-to="monthreport"]').count(), 0);
  await page.evaluate(() => { location.hash = '#/monthreport'; }); await page.waitForSelector('#v-reports.active');
  await page.evaluate(() => { location.hash = '#/debts'; }); await page.click('#v-debts [data-action="add-ob"]');
  const s = sheet(page);
  assert.equal(await s.locator('[name=phone]').isVisible(), false, 'التفاصيل مطوية');
  await s.locator('[name=party]').fill('ناصر'); await s.locator('[name=amount]').fill('200');
  await s.locator('[data-pick="origin"][data-value="lent"]').click();
  await s.locator('button[type=submit]').click(); await sheetClosed(page);
  await page.evaluate(() => { location.hash = '#/history'; }); await page.click('#v-history [data-action="open-tx"] >> nth=0');
  await s.locator('[data-action="open-ob"]').click();
  assert.match(await s.locator('h2').innerText(), /ناصر/);
  await page.locator('#sheet [data-close]').click();
  await page.evaluate(() => { location.hash = '#/budgets'; }); await page.waitForSelector('#v-budgets.active');
  assert.ok(await page.locator('#v-budgets details.more').count() === 1);
  await page.click('#searchBtn'); await page.waitForSelector('#v-search.active');
  assert.equal(await page.locator('#srK').isVisible(), false);
  await page.click('#srMore > summary'); assert.equal(await page.locator('#srK').isVisible(), true);
  assert.deepEqual(page.errors, []);
  await ctx.close();
});


// ================= 4.9: العين العامة، دائرة الألوان، ترتيب الرئيسية =================
test('4.9 الرئيسية الكلاسيكية: الاختصارات تحت الرصيد، وتغيير الواجهة في الأسفل، والعين تخفي الأرقام في كل الشاشات، واللون المخصص يبقى', async () => {
  const { ctx, page } = await newApp({ studio: false });
  await addAccount(page, 'بنك-خصوصية', 1234);
  await classicHome(page);
  const order = await page.evaluate(() => { const h = document.querySelector('#v-home .hero'), s = document.querySelector('#v-home .shortcuts'), w = document.querySelector('#v-home .hs-switch'); return { shortcutsAfterHero: !!(h.compareDocumentPosition(s) & Node.DOCUMENT_POSITION_FOLLOWING), switchAfterShortcuts: !!(s.compareDocumentPosition(w) & Node.DOCUMENT_POSITION_FOLLOWING) }; });
  assert.deepEqual(order, { shortcutsAfterHero: true, switchAfterShortcuts: true });
  await page.click('#eyeBtn');
  assert.equal(await page.locator('#v-home .hero .num').first().evaluate((e) => getComputedStyle(e).filter.includes('blur')), true);
  await page.evaluate(() => (location.hash = '#/accounts'));
  await page.waitForSelector('#v-accounts .num');
  assert.equal(await page.locator('#v-accounts .num').first().evaluate((e) => getComputedStyle(e).filter.includes('blur')), true, 'يخفي في بقية الشاشات أيضًا');
  await page.click('#eyeBtn');
  // سقف الصفحة: مسافة علوية كافية
  assert.ok(await page.evaluate(() => parseFloat(getComputedStyle(document.body).paddingTop) >= 26));
  // دائرة الألوان
  await page.evaluate(() => (location.hash = '#/settings'));
  await page.waitForSelector('#accentWheel');
  await page.locator('#accentWheel').evaluate((e) => { e.value = '#d6336c'; e.dispatchEvent(new Event('input', { bubbles: true })); });
  const read = () => page.evaluate(() => ({ a: document.documentElement.dataset.accent, c: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() }));
  assert.deepEqual(await read(), { a: 'custom', c: '#d6336c' });
  await page.reload(); await ready(page);
  assert.deepEqual(await read(), { a: 'custom', c: '#d6336c' }, 'يبقى بعد إعادة التحميل');
  await page.evaluate(() => (location.hash = '#/settings'));
  await page.click('#accentSw [data-accent="green"]');
  assert.equal((await read()).a, 'green');
  assert.equal(await page.evaluate(() => localStorage.getItem('folosi_ui_accent_custom_v1')), null);
  assert.deepEqual(page.errors, []);
  await ctx.close();
});

// ================= 4.10: أعلى أهدأ، رئيسية أوضح، قفل أوضح =================
test('4.10 تراجع/إعادة تظهران عند الحاجة فقط، وبلا بلاطات أصفار، وشاشة القفل بلا زر حذف ظاهر', async () => {
  const { ctx, page } = await newApp({ studio: false });
  await addAccount(page, 'بنك-هدوء', 500);
  await classicHome(page);
  assert.equal(await page.locator('#redoBtn').isVisible(), false, 'الإعادة مخفية ما لم يوجد ما يُعاد');
  assert.equal(await page.locator('#v-home [data-nav-to="detail/debt"]').count(), 0, 'لا بلاطة ديون عند الصفر');
  assert.equal(await page.locator('#v-home [data-nav-to="detail/receivable"]').count(), 0);
  assert.equal(await page.locator('#v-home .hs-switch-btn').innerText(), 'شكل الشاشة الرئيسية');
  await enableLock(page);
  await page.click('[data-action="lock-now"]').catch(async () => { await page.evaluate(() => window.__folosi && 0); });
  await lockedScreen(page);
  assert.equal(await page.locator('#lock #wipeLocked').count(), 0, 'زر الحذف ليس على شاشة الرمز');
  assert.ok(await page.locator('#lock [data-k="ok"]').evaluate((e) => getComputedStyle(e).backgroundColor !== 'rgba(0, 0, 0, 0)'), 'زر «فتح» مميز');
  await page.click('#forgot');
  await page.waitForSelector('#lock .wipe-box');
  assert.equal(await page.locator('#lock #wipeLocked').isVisible(), false, 'مطوي داخل «لا أملك المفتاح»');
  await page.click('#lock .wipe-box summary');
  assert.equal(await page.locator('#lock #wipeLocked').isVisible(), true);
  assert.deepEqual(page.errors, []);
  await ctx.close();
});

test('4.11 ثروتي: صفوف مضغوطة، لا صفوف صفرية، لا رسم فارغ، وبلا .00 في الإجمالي', async () => {
  const { ctx, page } = await newApp({ studio: false });
  await addAccount(page, 'بنك-ثروة', 20000, 'SAR');
  await page.evaluate(async () => { const W = await import('./js/wealth.js'); const d = window.__folosi.data;
    W.addGoldLot(d, { name: 'سبيكة', kind: 'bar', karat: 24, grams: 10, acquisition: 'owned', costKnown: 'no' });
    window.__folosi.setRates(window.__folosi.rates); });
  await page.evaluate(() => (location.hash = '#/wealth')); await page.waitForSelector('#v-wealth.active');
  const t = await page.locator('#v-wealth').innerText();
  assert.match(t, /ما أملكه/); assert.match(t, /جزئي/); assert.match(t, /10 غ/);
  assert.doesNotMatch(t, /الصناديق وETF/, 'لا صف صفري');
  assert.doesNotMatch(t, /تغيّر صافي الثروة/, 'لا رسم فارغ');
  assert.equal(await page.locator('#v-wealth .stat').count(), 0, 'لا بلاطات');
  assert.match(await page.locator('#v-wealth .hero .big').innerText(), /^20,000\s*\S*$/);
  assert.equal(await page.locator('#v-wealth .more-grid .shortcut').count(), 4);
  await page.locator('#v-wealth .hero .link-btn').click(); await page.waitForSelector('#v-gold-calc.active');
  assert.deepEqual(page.errors, []);
  await ctx.close();
});

test('4.11 سعر الريال اليمني: رقم غير منطقي يُرفض ولا يُحفظ، والمنطقي يُقبل', async () => {
  const { ctx, page } = await newApp({ studio: false });
  await page.evaluate(() => (location.hash = '#/converter')); await page.waitForSelector('#v-converter.active');
  await page.selectOption('#cvFrom', 'YER');
  await page.click('[data-action="yer-markets"]');
  const s = sheet(page);
  await s.locator('#ySanaa').fill('9000000');
  await s.locator('button[type=submit]').click();
  await page.waitForTimeout(300);
  assert.match(await s.innerText(), /غير منطقي/);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('folosi_rates_v1') || localStorage.getItem(Object.keys(localStorage).find((k) => /rates/.test(k)) || '') || '{}').yer?.sanaa), undefined);
  await s.locator('#ySanaa').fill('140');
  await s.locator('button[type=submit]').click(); await sheetClosed(page);
  assert.deepEqual(page.errors, []);
  await ctx.close();
});

test('4.12 العملاء: دفعة «سجل فقط» بلا حساب، حسبة المتفق/المستلم/السوق، ومقارنة فترتين', async () => {
  const { ctx, page } = await newApp({ studio: false });
  await addAccount(page, 'بنك-عملاء', 1000, 'SAR');
  await page.evaluate(async () => { const C = await import('./js/core.js'); const d = window.__folosi.data;
    C.addProject(d, { client: 'سالم', name: 'شعار', amount: '1000', currency: 'SAR', start: '2026-10-01' });
    C.addProject(d, { client: 'منى', name: 'موقع', amount: '500', currency: 'SAR', start: '2026-11-01' });
    window.__folosi.setRates(window.__folosi.rates); });
  const bal0 = await balanceOf(page, 'بنك-عملاء');
  await page.evaluate(() => (location.hash = '#/clients')); await page.waitForSelector('#v-clients.active');
  assert.match(await page.locator('#v-clients .kpis').innerText(), /1,500/);
  await page.locator('#v-clients .item', { hasText: 'سالم' }).click();
  await page.click('[data-action="pay"]');
  const s = sheet(page);
  await s.locator('#payRO').check();
  assert.equal(await s.locator('#payAccBox').isHidden(), true, 'لا اختيار حساب');
  await s.locator('[name=amount]').fill('400'); await s.locator('[name=date]').fill('2026-10-12');
  await s.locator('button[type=submit]').click(); await page.waitForSelector('#sheet .tag:has-text("سجل فقط")');
  const d = await state(page);
  assert.equal(d.transactions.length, 0, 'لا حركة'); assert.equal(await balanceOf(page, 'بنك-عملاء'), bal0, 'الرصيد كما هو');
  assert.equal(d.projects.find((p) => p.client === 'سالم').payments[0].recordOnly, true);
  await page.locator('#sheet [data-close]').click();
  assert.match(await page.locator('#v-clients .kpis').innerText(), /400/);
  // المقارنة
  await page.click('[data-action="clients-compare"]'); await page.waitForSelector('#cmpOut .card');
  await page.click('#cmpMode [data-m="year"]');
  await page.waitForFunction(() => document.getElementById('cmpOut').innerText.includes('مستلم'));
  assert.ok((await page.locator('#cmpA option').count()) >= 5);
  await page.selectOption('#cmpA', String(new Date().getFullYear()));
  await page.waitForFunction(() => /400/.test(document.getElementById('cmpOut').innerText));
  assert.match(await page.locator('#cmpOut').innerText(), /سالم/);
  assert.deepEqual(page.errors, []);
  await ctx.close();
});
