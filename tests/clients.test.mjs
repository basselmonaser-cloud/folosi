// 4.12: دفعات «سجل فقط» للمشاريع، وحسبة ومقارنة العملاء
import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../js/core.js';

const setup = () => { const d = C.blank('SAR'); const a = C.addAccount(d, { name: 'بنك', opening: '1000' }); return { d, a }; };

test('دفعة سجل فقط: تنقص المتبقي ولا تغيّر أي رصيد ولا تنشئ حركة ولا دخلًا في التقارير', () => {
  const { d, a } = setup();
  const p = C.addProject(d, { client: 'سالم', name: 'شعار', amount: '1000', currency: 'SAR' });
  const bal0 = C.balance(d, a), tx0 = d.transactions.length;
  const pay = C.addPayment(d, 'project', p.id, { amount: '400', date: '2026-03-10', recordOnly: 'on' });
  assert.equal(pay.recordOnly, true); assert.equal(pay.txId, null); assert.equal(pay.accountId, null);
  assert.equal(C.balance(d, a), bal0); assert.equal(d.transactions.length, tx0);
  assert.equal(C.remainingOf(p), 600); assert.equal(C.paidOf(p), 400);
  assert.equal(C.diagnose(d).filter((x) => x.severity === 'error').length, 0, 'لا أخطاء سلامة');
  // لا تتجاوز المتبقي
  assert.throws(() => C.addPayment(d, 'project', p.id, { amount: '700', recordOnly: 'on' }), /أكبر من المتبقي/);
  // تعديل ثم إلغاء بلا أثر على الحساب
  C.updatePayment(d, 'project', p.id, pay.id, { amount: '300', date: '2026-03-11' });
  assert.equal(C.paidOf(p), 300); assert.equal(C.balance(d, a), bal0);
  C.deletePayment(d, 'project', p.id, pay.id);
  assert.equal(C.paidOf(p), 0); assert.equal(C.balance(d, a), bal0);
});

test('سجل فقط للمشاريع فقط، والدفعة العادية تبقى كما كانت (حركة واحدة وتغيّر الرصيد)', () => {
  const { d, a } = setup();
  const o = C.addObligation(d, { party: 'خالد', type: 'receivable', amount: '500', currency: 'SAR', origin: 'earned' });
  assert.throws(() => C.addPayment(d, 'obligation', o.id, { amount: '100', recordOnly: 'on', accountId: a.id }), /المشاريع/);
  const p = C.addProject(d, { client: 'سالم', name: 'شعار', amount: '1000', currency: 'SAR' });
  const bal0 = C.balance(d, a);
  C.addPayment(d, 'project', p.id, { amount: '250', accountId: a.id });
  assert.equal(C.balance(d, a), bal0 + 250); assert.equal(d.transactions.filter((t) => t.link?.kind === 'project').length, 1);
});

test('مبلغ مدفوع قديم عند الإنشاء بخيار سجل فقط يأخذ تاريخ الاتفاق، بلا حركة', () => {
  const { d, a } = setup(); const bal0 = C.balance(d, a);
  const p = C.addProject(d, { client: 'منى', name: 'موقع', amount: '2000', currency: 'SAR', start: '2025-06-01', initialPaid: '500', initialRecordOnly: 'on' });
  assert.equal(p.start, '2025-06-01'); assert.equal(p.payments[0].date, '2025-06-01'); assert.equal(C.balance(d, a), bal0);
});

test('حسبة العملاء: المتفق عليه والمستلم وما في السوق', () => {
  const { d, a } = setup();
  const p1 = C.addProject(d, { client: 'أ', name: 'م1', amount: '1000', currency: 'SAR' });
  C.addProject(d, { client: 'ب', name: 'م2', amount: '500', currency: 'SAR' });
  C.addPayment(d, 'project', p1.id, { amount: '300', accountId: a.id });
  const ov = C.clientsOverview(d, { perUSD: { SAR: 3.75 }, manual: {} }, 'SAR');
  assert.deepEqual([ov.agreed, ov.received, ov.market], [1500, 300, 1200]);
});

test('مقارنة شهرين وسنتين لكل عميل بالمستلم بتاريخ الدفعة والمتفق عليه بتاريخ الاتفاق', () => {
  const { d } = setup(); const R = { perUSD: { SAR: 3.75 }, manual: {} };
  const p1 = C.addProject(d, { client: 'أ', name: 'م1', amount: '1000', currency: 'SAR', start: '2026-10-05' });
  const p2 = C.addProject(d, { client: 'ب', name: 'م2', amount: '800', currency: 'SAR', start: '2025-11-02' });
  C.addPayment(d, 'project', p1.id, { amount: '200', date: '2026-10-20', recordOnly: 'on' });
  C.addPayment(d, 'project', p1.id, { amount: '300', date: '2026-11-03', recordOnly: 'on' });
  C.addPayment(d, 'project', p2.id, { amount: '100', date: '2025-11-15', recordOnly: 'on' });
  const m = C.clientsCompare(d, { from: '2026-11-01', to: '2026-11-31' }, { from: '2026-10-01', to: '2026-10-31' }, R, 'SAR');
  assert.equal(m.totals.a, 300); assert.equal(m.totals.b, 200); assert.equal(m.rows[0].client, 'أ'); assert.equal(m.rows[0].diff, 100);
  assert.equal(m.totals.newB, 1); assert.equal(m.totals.agreedB, 1000);
  const y = C.clientsCompare(d, { from: '2026-01-01', to: '2026-12-31' }, { from: '2025-01-01', to: '2025-12-31' }, R, 'SAR');
  assert.equal(y.totals.a, 500); assert.equal(y.totals.b, 100);
  assert.deepEqual(y.rows.map((r) => r.client).sort(), ['أ', 'ب']);
});
