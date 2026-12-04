// اختبارات 4.0: الأهداف، المجدولة، تقرير الفترة، البحث، التنبيهات
import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../js/core.js';
import * as Wm from '../js/wealth.js';
import * as AL from '../js/alerts.js';

const rates = { perUSD: { USD: 1, SAR: 3.75 }, manual: {} };
function setup() { const d = C.blank('SAR'); const bank = C.addAccount(d, { name: 'البنك', opening: '10000' }); return { d, bank }; }

test('الأهداف: نوع، حسابات مرتبطة، تقدم وخطة شهرية، ولا أثر على الأرصدة أو صافي الثروة', () => {
  const { d, bank } = setup();
  const nw0 = Wm.netWorth(d, rates).net;
  const g = C.addGoal(d, { name: 'سيارة', kind: 'car', target: '60000', saved: '6000', due: C.dateStr(new Date(Date.now() + 365 * 864e5)), accountIds: [bank.id, 'غير-موجود'] });
  assert.equal(g.kind, 'car'); assert.deepEqual(g.accountIds, [bank.id]);
  C.addGoalAmount(d, g.id, '4000');
  const p = C.goalProgress(g, d);
  assert.equal(Math.round(p.pct), 17); assert.equal(p.series.at(-1).value, 10000); assert.ok(p.perMonth > 4000 && p.perMonth < 4500);
  assert.equal(p.linked[0].balance, 10000);
  assert.equal(Wm.netWorth(d, rates).net, nw0); assert.equal(C.balance(d, bank), 10000);
});

test('المجدولة: مرة واحدة، أقساط بعدد، تاريخ نهاية، والقادم لا يمس الرصيد', () => {
  const { d, bank } = setup();
  const once = C.addRecurring(d, { type: 'expense', kind: 'future', name: 'رسوم', amount: '500', next: '2026-10-20', frequency: 'once', accountId: bank.id });
  const inst = C.addRecurring(d, { type: 'expense', kind: 'installment', name: 'قسط', amount: '1000', next: '2026-10-25', frequency: 'monthly', remaining: '2', accountId: bank.id });
  C.addRecurring(d, { type: 'income', kind: 'income', name: 'راتب', amount: '9000', next: '2026-10-27', frequency: 'monthly', endDate: '2026-11-30', accountId: bank.id });
  const up = C.upcomingSchedule(d, 60, rates, '2026-10-17');
  assert.equal(up.items.filter((i) => i.id === once.id).length, 1);
  assert.equal(up.items.filter((i) => i.id === inst.id).length, 2, 'قسطان فقط');
  assert.equal(up.items.filter((i) => i.label === 'راتب').length, 2, 'حتى تاريخ النهاية');
  assert.equal(up.outgoing, 2500); assert.equal(up.incoming, 18000);
  assert.equal(C.balance(d, bank), 10000, 'القادم لا يُخصم');
  C.postRecurring(d, once.id); assert.equal(once.done, true); assert.equal(C.balance(d, bank), 9500);
  C.postRecurring(d, inst.id); C.skipRecurring(d, inst.id); assert.equal(inst.done, true);
  assert.equal(C.upcomingSchedule(d, 60, rates, '2026-10-17').items.filter((i) => i.kind === 'recurring' && i.label !== 'راتب').length, 0);
});

test('تقرير الفترة: الادخار، سداد الديون (لا يُحتسب مصروفًا لدين سابق)، وتغير صافي الثروة من اللقطات', () => {
  const { d, bank } = setup();
  C.addTransaction(d, { type: 'income', amount: '8000', accountId: bank.id, category: 'راتب', date: '2026-10-01' });
  C.addTransaction(d, { type: 'expense', amount: '3000', accountId: bank.id, category: 'إيجار وسكن', date: '2026-10-02' });
  const o = C.addObligation(d, { type: 'debt', origin: 'old', party: 'خالد', amount: '2000' });
  C.addPayment(d, 'obligation', o.id, { amount: '1500', accountId: bank.id, date: '2026-10-05' });
  d.netWorthHistory = [{ date: '2026-09-30', value: 20000, currency: 'SAR', parts: { liabilities: 2000, gold: 0 } }, { date: '2026-10-31', value: 23500, currency: 'SAR', parts: { liabilities: 500, gold: 0 } }];
  const r = C.periodReport(d, C.monthRange('2026-10'), rates);
  assert.equal(r.income, 8000); assert.equal(r.expense, 3000); assert.equal(r.savings, 5000); assert.equal(r.debtPaid, 1500);
  assert.equal(r.liabilitiesChange, -1500); assert.equal(r.netWorthChange, 3500);
});

test('البحث الشامل: كل الأنواع مع فلاتر التاريخ والحساب والمبلغ والعملة', () => {
  const { d, bank } = setup();
  const usd = C.addAccount(d, { name: 'دولار', currency: 'USD' });
  C.addTransaction(d, { type: 'expense', amount: '45', accountId: bank.id, category: 'مطاعم', note: 'عشاء خالد', date: '2026-10-03' });
  C.addTransaction(d, { type: 'expense', amount: '10', accountId: usd.id, category: 'أخرى', note: 'خالد', date: '2026-09-03' });
  C.addObligation(d, { type: 'debt', origin: 'old', party: 'خالد', amount: '100' });
  Wm.addGoldLot(d, { name: 'ذهب خالد', kind: 'jewelry', karat: 21, grams: '5', acquisition: 'owned', costKnown: 'no' });
  assert.equal(C.globalSearch(d, 'خالد').length, 4);
  assert.equal(C.globalSearch(d, 'خالد', { kind: 'tx' }).length, 2);
  assert.equal(C.globalSearch(d, 'خالد', { accountId: bank.id }).length, 1);
  assert.equal(C.globalSearch(d, '', { currency: 'USD', kind: 'tx' }).length, 1);
  assert.equal(C.globalSearch(d, '', { from: '2026-10-01', kind: 'tx' }).length, 1);
  assert.equal(C.globalSearch(d, '', { min: '40', kind: 'tx' }).length, 1);
});

test('التنبيهات: دين قريب، قسط، رصيد منخفض، سعر الذهب، سعر قديم، سلامة، نسخة احتياطية — ويمكن إيقاف كل نوع', () => {
  const { d, bank } = setup();
  C.updateAccount(d, bank.id, { name: 'البنك', lowBalance: '20000' });
  C.addObligation(d, { type: 'debt', origin: 'old', party: 'قسط', amount: '100', due: '2026-10-18' });
  C.addRecurring(d, { type: 'expense', name: 'نت', amount: '99', next: '2026-10-18', frequency: 'monthly', accountId: bank.id });
  Wm.addGoldLot(d, { name: 'س', kind: 'bar', karat: 24, grams: '10', acquisition: 'owned', costKnown: 'no' });
  d.market = { gold: { usdPerOz: 3110.34768, fetchedAt: '2026-10-01T00:00:00Z' } };
  d.priceAlerts = [{ id: 'p', asset: 'gold', karat: 24, currency: 'SAR', op: 'above', value: 300, active: true }];
  d.settings.goldOnline = true; // تنبيه سعر الذهب العالمي يعمل فقط إن فعّل المستخدم الاقتراح من الإنترنت
  d.market.quotes = { x: { price: 1, fetchedAt: '2026-10-01T00:00:00Z' } };
  for (let i = 0; i < 6; i++) C.addTransaction(d, { type: 'expense', amount: '1', accountId: bank.id, category: 'أخرى' });
  const a = AL.computeAlerts(d, { rates, now: '2026-10-17', nowMs: Date.parse('2026-10-17T12:00:00Z'), integrityIssues: 2 });
  const kinds = new Set(a.map((x) => x.kind));
  for (const k of ['due', 'installment', 'lowBalance', 'goldPrice', 'staleMarket', 'integrity', 'backup']) assert.ok(kinds.has(k), k);
  const off = AL.computeAlerts(d, { rates, now: '2026-10-17', settings: { due: false, backup: false } });
  d.settings.goldOnline = false;
  assert.ok(!AL.computeAlerts(d, { rates, now: '2026-10-17' }).some((x) => x.kind === 'goldPrice'), 'بلا تفعيل: لا تنبيه لسعر الذهب');
  assert.ok(!off.some((x) => x.kind === 'due' || x.kind === 'backup'));
});
