// إضافة مبلغ فوق دين موجود — الإصدار 4.5.0
import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../js/core.js';

function setup() {
  const d = C.blank('SAR');
  const bank = C.addAccount(d, { name: 'الراجحي', type: 'bank', currency: 'SAR', opening: '5000' });
  return { d, bank };
}

test('الدين المشابه: نفس الشخص (رغم فروق الهمزة والمسافات) ونفس الاتجاه والعملة', () => {
  const { d } = setup();
  const o = C.addObligation(d, { type: 'debt', origin: 'old', party: 'أحمد  علي', amount: '500', currency: 'SAR' });
  C.addObligation(d, { type: 'receivable', origin: 'old', party: 'احمد علي', amount: '100', currency: 'SAR' });
  C.addObligation(d, { type: 'debt', origin: 'old', party: 'احمد علي', amount: '100', currency: 'USD' });
  const sim = C.findSimilarObligations(d, { type: 'debt', party: 'احمد علي ', currency: 'SAR' });
  assert.deepEqual(sim.map((x) => x.id), [o.id]);
  assert.equal(C.findSimilarObligations(d, { type: 'debt', party: 'خالد', currency: 'SAR' }).length, 0);
});

test('إضافة لدين «سابق» يزيد المتبقي دون تغيير الرصيد، والإلغاء يعيده', () => {
  const { d, bank } = setup();
  const o = C.addObligation(d, { type: 'debt', origin: 'old', party: 'سالم', amount: '1000', currency: 'SAR' });
  C.addPayment(d, 'obligation', o.id, { amount: '300', accountId: bank.id });
  const a = C.addToObligation(d, o.id, { amount: '500', note: 'دفعة ثانية' });
  assert.equal(o.amount, 1500); assert.equal(C.remainingOf(o), 1200);
  assert.equal(C.balance(d, bank.id), 4700);
  assert.equal(o.additions.length, 1); assert.equal(a.txId, undefined);
  C.deleteAddition(d, o.id, a.id);
  assert.equal(o.amount, 1000); assert.equal(C.remainingOf(o), 700); assert.equal(o.additions.length, 0);
});

test('إضافة لقرض مستلم تضيف المبلغ للحساب مرة واحدة، وحذف حركتها يلغي الزيادة', () => {
  const { d, bank } = setup();
  const o = C.addObligation(d, { type: 'debt', origin: 'received', party: 'البنك', amount: '2000', currency: 'SAR', movementAccountId: bank.id });
  assert.equal(C.balance(d, bank.id), 7000);
  assert.throws(() => C.addToObligation(d, o.id, { amount: '1000' }), /اختر الحساب/);
  const a = C.addToObligation(d, o.id, { amount: '1000', movementAccountId: bank.id });
  assert.equal(C.balance(d, bank.id), 8000); assert.equal(o.amount, 3000);
  const t = d.transactions.find((x) => x.id === a.txId);
  assert.equal(t.excludeFromReports, true); assert.equal(t.link.additionId, a.id);
  assert.equal(C.diagnose(d).filter((f) => f.code.startsWith('orphan')).length, 0);
  C.deleteTransaction(d, t.id);
  assert.equal(o.amount, 2000); assert.equal(C.balance(d, bank.id), 7000); assert.equal(o.additions.length, 0);
});

test('لا يُسمح بإلغاء زيادة تجعل المبلغ أقل من المسدد، والحذف العكسي يشمل حركات الزيادات', () => {
  const { d, bank } = setup();
  const o = C.addObligation(d, { type: 'receivable', origin: 'lent', party: 'فهد', amount: '100', currency: 'SAR', movementAccountId: bank.id });
  const a = C.addToObligation(d, o.id, { amount: '400', movementAccountId: bank.id });
  assert.equal(C.balance(d, bank.id), 4500);
  C.addPayment(d, 'obligation', o.id, { amount: '450', accountId: bank.id });
  assert.throws(() => C.deleteAddition(d, o.id, a.id), /المسدد/);
  assert.equal(C.itemDeleteEffects(d, 'obligation', o.id).linked, 3);
  C.deleteItem(d, 'obligation', o.id, { mode: 'reverse' });
  assert.equal(C.balance(d, bank.id), 5000);
});

test('الدين المسدد يعود نشطًا بعد إضافة مبلغ، والمؤرشف يرفض', () => {
  const { d, bank } = setup();
  const o = C.addObligation(d, { type: 'debt', origin: 'credit', party: 'محل', amount: '50', currency: 'SAR' });
  C.addPayment(d, 'obligation', o.id, { amount: '50', accountId: bank.id });
  assert.equal(C.obligationStatus(o), 'settled');
  C.addToObligation(d, o.id, { amount: '20' });
  assert.equal(C.obligationStatus(o), 'active');
  C.deleteAddition(d, o.id, o.additions[0].id);
  C.setArchived(d, 'obligation', o.id, true);
  assert.throws(() => C.addToObligation(d, o.id, { amount: '20' }), /مؤرشف/);
});
