// اختبارات النسخ المحلية متعددة الإصدارات — 4.0
import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../js/core.js';
import * as B from '../js/backup.js';
import * as S from '../js/security.js';

function sample() {
  const d = C.blank('SAR');
  const bank = C.addAccount(d, { name: 'البنك', type: 'bank', opening: '1000' });
  C.addTransaction(d, { type: 'expense', amount: '50', accountId: bank.id, category: 'أخرى' });
  d.updatedAt = '2026-10-17T10:00:00.000Z';
  return d;
}
const session = { raw: S.rand(32), keys: {} };
const seal = (d) => S.sealVault(session, d), open = (v) => S.openWithSession(v, session);

test('نسخة غير مشفرة: إنشاء ثم تحقق ناجح', async () => {
  const d = sample();
  const { meta, record } = await B.makeRecord(d, { appVersion: '4.0.0', reason: 'manual' });
  assert.equal(meta.sha.length, 64); assert.equal(meta.sealed, false); assert.ok(meta.size > 100);
  const r = await B.verifyRecord(record, meta);
  assert.ok(r.ok); assert.deepEqual(r.data, d);
});

test('نسخة مشفرة: لا نص مقروء، وتُفتح بالجلسة فقط', async () => {
  const d = sample();
  const { meta, record } = await B.makeRecord(d, { seal, appVersion: '4.0.0' });
  assert.ok(!JSON.stringify(record).includes('البنك'));
  assert.equal((await B.verifyRecord(record, meta)).code, 'locked');
  assert.ok((await B.verifyRecord(record, meta, { open })).ok);
  const other = { raw: S.rand(32), keys: {} };
  assert.equal((await B.verifyRecord(record, meta, { open: (v) => S.openWithSession(v, other) })).code, 'corrupt');
});

test('التلف يُكتشف: تعديل المحتوى أو البصمة أو البنية', async () => {
  const d = sample();
  const { meta, record } = await B.makeRecord(d, {});
  const tampered = JSON.parse(JSON.stringify(record)); tampered.data.accounts[0].opening = 999999;
  assert.equal((await B.verifyRecord(tampered, meta)).code, 'corrupt');
  const broken = { data: { accounts: 'x' }, sha: meta.sha };
  assert.equal((await B.verifyRecord(broken, meta)).code, 'invalid');
  assert.equal((await B.verifyRecord(null, meta)).code, 'missing');
  const { meta: m2, record: r2 } = await B.makeRecord(d, { seal });
  const ct = r2.vault.ct; r2.vault.ct = (ct[0] === 'A' ? 'B' : 'A') + ct.slice(1);
  assert.equal((await B.verifyRecord(r2, m2, { open })).code, 'corrupt');
});

test('التدوير: يحذف الأقدم فوق الحد لكل نوع ولا يمس النسخ المعطوبة المعلّمة أو الأنواع الأخرى', () => {
  const mk = (i, reason, extra = {}) => ({ key: 'k' + i, at: new Date(Date.UTC(2026, 0, i)).toISOString(), reason, ...extra });
  const idx = [...Array.from({ length: 16 }, (_, i) => mk(i + 1, 'auto')), mk(30, 'manual'), mk(31, 'pre-fix')];
  const drop = B.planRotation(idx);
  assert.deepEqual(drop.sort(), ['k1', 'k2'].sort());
  assert.deepEqual(B.planRotation(idx, { auto: 14, manual: 1, 'pre-fix': 1 }).sort(), ['k1', 'k2']);
  assert.equal(B.needsDaily(idx, Date.parse('2026-01-16T12:00:00Z')), false);
  assert.equal(B.needsDaily(idx, Date.parse('2026-01-18T12:00:00Z')), true);
});

test('الترقية إلى 4.0 تضيف هياكل الثروة دون تغيير أي رصيد', () => {
  const d = sample(); const old = JSON.parse(JSON.stringify(d)); old.schema = 4; delete old.wealth;
  const up = C.upgrade(old);
  assert.equal(up.schema, 5);
  assert.deepEqual(up.wealth.gold, { lots: [], sales: [] });
  assert.equal(C.balance(up, up.accounts[0]), 950);
  assert.ok(Array.isArray(up.netWorthHistory));
});

test('ملخص المعاينة والمقارنة قبل الاستعادة', () => {
  const a = sample(), b = JSON.parse(JSON.stringify(a));
  C.addTransaction(b, { type: 'income', amount: '200', accountId: b.accounts[0].id, category: 'راتب' });
  const cmp = C.compareSummaries(C.dataSummary(a), C.dataSummary(b));
  assert.deepEqual(cmp.counts, [{ key: 'transactions', from: 1, to: 2 }]);
  assert.equal(cmp.balances[0].from, 950); assert.equal(cmp.balances[0].to, 1150);
});

test('التراجع لا يتعطل بسبب تحديث الأسعار أو سجل الثروة اليومي', () => {
  const d = sample();
  let h = C.emptyHistory();
  const before = JSON.stringify(d);
  C.addTransaction(d, { type: 'expense', amount: '5', accountId: d.accounts[0].id, category: 'أخرى' });
  h = C.recordHistory(h, 'x', before, d);
  d.market = { gold: { usdPerOz: 4000, fetchedAt: 'now' } }; d.netWorthHistory = [{ date: '2026-10-17', value: 1 }];
  const r = C.undoHistory(h, d);
  assert.ok(r.ok); assert.equal(r.data.market.gold.usdPerOz, 4000, 'الأسعار الحالية تبقى');
  assert.equal(r.data.transactions.length, 1);
});

test('خاصية: upgrade لا تغيّر بيانات الإصدار الحالي (البصمة ثابتة بعد الحفظ وإعادة الفتح)', () => {
  const d = C.blank('SAR');
  const bank = C.addAccount(d, { name: 'ب', opening: '100' }), cash = C.addAccount(d, { name: 'ك', type: 'cash' });
  C.addTransaction(d, { type: 'income', amount: '10', accountId: bank.id, category: 'راتب' });
  C.addTransfer(d, { from: bank.id, to: cash.id, amount: '5' });
  const o = C.addObligation(d, { type: 'debt', origin: 'old', party: 'س', amount: '50' });
  C.addPayment(d, 'obligation', o.id, { amount: '20', accountId: bank.id });
  C.addProject(d, { client: 'ع', name: 'م', amount: '100', initialPaid: '30', initialAccountId: cash.id });
  C.addGoal(d, { name: 'هدف', target: '100', saved: '10' });
  C.addRecurring(d, { type: 'expense', name: 'نت', amount: '99', next: '2026-11-01', frequency: 'monthly', accountId: bank.id });
  C.reconcileAccount(d, bank.id, { statement: '1000' });
  const again = C.upgrade(JSON.parse(JSON.stringify(d)));
  assert.equal(C.stateHash(again), C.stateHash(d));
});

test('كل ملفات التطبيق مخزنة في Service Worker (العمل دون إنترنت)', async () => {
  const fs = await import('node:fs');
  const sw = fs.readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  for (const f of fs.readdirSync(new URL('../js/', import.meta.url))) if (f.endsWith('.js')) assert.ok(sw.includes(`'./js/${f}'`), 'ناقص في sw.js: ' + f);
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /connect-src[^;]*api\.gold-api\.com/); assert.match(html, /connect-src[^;]*api\.twelvedata\.com/);
});
