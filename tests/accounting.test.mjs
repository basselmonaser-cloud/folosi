// اختبارات إصلاح المحاسبة والتراجع — الإصدار 3.1.0 — تشغيل: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../js/core.js';

// بيئة تشبه التطبيق: كل عملية تمر عبر commit فتُسجَّل في التراجع
function app(data) {
  let h = C.emptyHistory();
  return {
    get data() { return data; }, get history() { return h; },
    commit(label, fn) { const before = JSON.stringify(data); const r = fn(data); h = C.recordHistory(h, label, before, data); return r; },
    undo() { const r = C.undoHistory(h, data); if (r.ok) { data = r.data; h = r.history; } return r; },
    redo() { const r = C.redoHistory(h, data); if (r.ok) { data = r.data; h = r.history; } return r; },
  };
}
const snap = (d) => JSON.stringify({ ...d, updatedAt: null });
function demo() {
  const d = C.blank('SAR');
  const bank = C.addAccount(d, { name: 'الراجحي', type: 'bank', currency: 'SAR', opening: '5000' });
  const cash = C.addAccount(d, { name: 'كاش', type: 'cash', currency: 'SAR', opening: '300' });
  const wallet = C.addAccount(d, { name: 'STC Bank', type: 'wallet', currency: 'SAR', opening: '200' });
  const usd = C.addAccount(d, { name: 'دولار', type: 'cash', currency: 'USD', opening: '100' });
  const yer = C.addAccount(d, { name: 'الكريمي', type: 'bank', currency: 'YER', opening: '100000' });
  return { d, bank, cash, wallet, usd, yer };
}

test('السيناريو المطلوب بالكامل (10 خطوات)', () => {
  const d = C.blank('SAR');
  const a = app(d);
  // 1) حساب بنكي برصيد افتتاحي
  const bank = a.commit('إضافة حساب', (x) => C.addAccount(x, { name: 'البنك', type: 'bank', currency: 'SAR', opening: '1000' }));
  const s1 = snap(a.data);
  // 2) دين عليّ
  const debt = a.commit('دين جديد', (x) => C.addObligation(x, { type: 'debt', origin: 'old', party: 'خالد', amount: '400', currency: 'SAR' }));
  assert.equal(C.balance(a.data, bank.id), 1000, 'دين سابق لا يغيّر الرصيد عند إنشائه');
  const s2 = snap(a.data);
  // 3) سداد كامل من البنك
  a.commit('سداد', (x) => C.addPayment(x, 'obligation', debt.id, { amount: '400', accountId: bank.id, date: '2026-10-17' }));
  assert.equal(C.balance(a.data, bank.id), 600);
  assert.equal(C.remainingOf(a.data.obligations[0]), 0);
  assert.equal(C.obligationStatus(a.data.obligations[0]), 'settled');
  const s3 = snap(a.data);
  // 4) أرشفة الدين
  a.commit('أرشفة', (x) => C.setArchived(x, 'obligation', debt.id, true));
  // 5) البنك لم يُخصم مرتين (ولم يُرجع المبلغ)
  assert.equal(C.balance(a.data, bank.id), 600);
  assert.equal(a.data.transactions.length, 1);
  assert.equal(C.obligationStatus(a.data.obligations[0]), 'archived');
  const s4 = snap(a.data);
  // 6) تعديل الافتتاحي
  const pv = C.previewOpening(a.data, bank.id, '1500');
  assert.deepEqual(pv, { current: 600, next: 1100, delta: 500 });
  a.commit('افتتاحي', (x) => C.updateAccount(x, bank.id, { name: 'البنك', opening: '1500' }));
  assert.equal(C.balance(a.data, bank.id), 1100);
  // 7) تراجع عن التعديل
  assert.ok(a.undo().ok); assert.equal(snap(a.data), s4); assert.equal(C.balance(a.data, bank.id), 600);
  // 8) تراجع عن الأرشفة
  assert.ok(a.undo().ok); assert.equal(snap(a.data), s3); assert.equal(C.obligationStatus(a.data.obligations[0]), 'settled');
  // 9) تراجع عن السداد
  assert.ok(a.undo().ok); assert.equal(snap(a.data), s2);
  // 10) كل شيء عاد كما كان
  assert.equal(C.balance(a.data, bank.id), 1000);
  assert.equal(C.remainingOf(a.data.obligations[0]), 400);
  assert.equal(a.data.transactions.length, 0);
  assert.equal(C.obligationStatus(a.data.obligations[0]), 'active');
  assert.equal(a.history.redo.length, 3);
  // وإعادة الكل ترجع للحالة بعد التعديل
  a.redo(); a.redo(); a.redo();
  assert.equal(C.balance(a.data, bank.id), 1100);
  assert.ok(s1);
});

test('السبب الجذري 1: حذف دين مسدد لم يعد يعيد المال للبنك بصمت', () => {
  const { d, bank } = demo();
  const o = C.addObligation(d, { type: 'debt', origin: 'old', party: 'سعد', amount: '400' });
  C.addPayment(d, 'obligation', o.id, { amount: '400', accountId: bank.id });
  assert.equal(C.balance(d, bank.id), 4600);
  assert.throws(() => C.deleteItem(d, 'obligation', o.id), /حدد مصير/);
  assert.equal(C.balance(d, bank.id), 4600, 'محاولة الحذف دون اختيار لا تغيّر شيئًا');
  const eff = C.itemDeleteEffects(d, 'obligation', o.id);
  assert.deepEqual(eff, { linked: 1, reverse: [{ accountId: bank.id, delta: 400 }] });
  C.deleteItem(d, 'obligation', o.id, { mode: 'keep' });
  assert.equal(C.balance(d, bank.id), 4600);
  assert.equal(d.transactions.length, 1); assert.equal(d.transactions[0].link, undefined);
  assert.match(d.transactions[0].note, /دين محذوف/);
});

test('السبب الجذري 2: دين سابق لا يضيف مالًا وهميًا؛ القرض المستلم يضيفه مرة واحدة', () => {
  const { d, bank, cash } = demo();
  C.addObligation(d, { type: 'debt', origin: 'old', party: 'أ', amount: '1000' });
  C.addObligation(d, { type: 'debt', origin: 'credit', party: 'ب', amount: '500' });
  assert.equal(C.balance(d, bank.id), 5000);
  const loan = C.addObligation(d, { type: 'debt', origin: 'received', party: 'ج', amount: '700', movementAccountId: cash.id });
  assert.equal(C.balance(d, cash.id), 1000);
  C.addPayment(d, 'obligation', loan.id, { amount: '700', accountId: cash.id });
  assert.equal(C.balance(d, cash.id), 300, 'استلام ثم سداد = صفر صافٍ');
  const sum = C.periodSummary(d, { from: '2000-01-01', to: '2100-01-01' }, { perUSD: { USD: 1, SAR: 3.75 }, manual: {} });
  assert.equal(sum.income || 0, 0); assert.equal(sum.expense || 0, 0, 'القرض وسداده لا يُحتسبان دخلًا ولا مصروفًا');
  assert.throws(() => C.addObligation(d, { type: 'debt', origin: 'received', party: 'د', amount: '5' }), /اختر الحساب/);
});

test('أثر السداد على التقارير حسب الأصل — مرة واحدة فقط', () => {
  const { d, bank } = demo();
  const credit = C.addObligation(d, { type: 'debt', origin: 'credit', party: 'متجر', amount: '300' });
  const earned = C.addObligation(d, { type: 'receivable', origin: 'earned', party: 'عميل', amount: '800' });
  const lent = C.addObligation(d, { type: 'receivable', origin: 'lent', party: 'أخ', amount: '200', movementAccountId: bank.id });
  assert.equal(C.balance(d, bank.id), 4800);
  C.addPayment(d, 'obligation', credit.id, { amount: '300', accountId: bank.id });
  C.addPayment(d, 'obligation', earned.id, { amount: '800', accountId: bank.id });
  C.addPayment(d, 'obligation', lent.id, { amount: '200', accountId: bank.id });
  assert.equal(C.balance(d, bank.id), 5000 - 200 - 300 + 800 + 200);
  const rep = d.transactions.filter(C.reportable);
  assert.equal(rep.filter((t) => t.type === 'expense').reduce((a, t) => a + t.amount, 0), 300);
  assert.equal(rep.filter((t) => t.type === 'income').reduce((a, t) => a + t.amount, 0), 800);
});

test('دفعات جزئية، تعديل دفعة، إلغاء دفعة، منع التكرار', () => {
  const { d, bank, wallet } = demo();
  const o = C.addObligation(d, { type: 'debt', origin: 'old', party: 'سعد', amount: '1000' });
  const p1 = C.addPayment(d, 'obligation', o.id, { amount: '300', accountId: bank.id, date: '2026-10-01' });
  const p2 = C.addPayment(d, 'obligation', o.id, { amount: '200', accountId: bank.id, date: '2026-10-05' });
  assert.equal(C.remainingOf(o), 500); assert.equal(C.balance(d, bank.id), 4500);
  assert.ok(C.findDuplicatePayment(d, 'obligation', o.id, { amount: '200', accountId: bank.id, date: '2026-10-05' }), 'ضغطة مزدوجة تُكتشف');
  assert.equal(C.findDuplicatePayment(d, 'obligation', o.id, { amount: '200', accountId: bank.id, date: '2026-10-05' }, Date.now() + 120000), null);
  // تعديل الدفعة الأولى إلى 450 ومن المحفظة
  C.updatePayment(d, 'obligation', o.id, p1.id, { amount: '450', accountId: wallet.id, date: '2026-10-02' });
  assert.equal(C.remainingOf(o), 350); assert.equal(C.balance(d, bank.id), 4800); assert.equal(C.balance(d, wallet.id), -250);
  assert.throws(() => C.updatePayment(d, 'obligation', o.id, p1.id, { amount: '900', accountId: bank.id }), /أكبر من المتبقي/);
  assert.equal(C.remainingOf(o), 350, 'رفض التعديل لا يغيّر شيئًا');
  C.deletePayment(d, 'obligation', o.id, p2.id);
  assert.equal(C.remainingOf(o), 550); assert.equal(C.balance(d, bank.id), 5000);
  assert.equal(d.transactions.length, 1);
  assert.throws(() => C.setArchived(d, 'obligation', o.id, true), /لم يُسدد بالكامل/);
});

test('دين بعملة مختلفة عن الحساب', () => {
  const { d, bank, yer } = demo();
  const o = C.addObligation(d, { type: 'debt', origin: 'old', party: 'يمني', amount: '50000', currency: 'YER' });
  assert.throws(() => C.addPayment(d, 'obligation', o.id, { amount: '50000', accountId: bank.id }), /بعملة SAR/);
  C.addPayment(d, 'obligation', o.id, { amount: '50000', accountId: bank.id, received: '350' });
  assert.equal(C.balance(d, bank.id), 4650); assert.equal(C.remainingOf(o), 0);
  C.addPayment(d, 'obligation', C.addObligation(d, { type: 'debt', origin: 'old', party: 'ك', amount: '10000', currency: 'YER' }).id, { amount: '10000', accountId: yer.id });
  assert.equal(C.balance(d, yer.id), 90000);
});

test('الأرشفة تحمي الحركات: لا سداد ولا حذف حركة ولا تعديل حتى إلغاء الأرشفة', () => {
  const { d, bank } = demo();
  const o = C.addObligation(d, { type: 'debt', origin: 'old', party: 'س', amount: '100' });
  const p = C.addPayment(d, 'obligation', o.id, { amount: '100', accountId: bank.id });
  C.setArchived(d, 'obligation', o.id, true);
  assert.throws(() => C.deleteTransaction(d, p.txId), /مؤرشف/);
  assert.throws(() => C.deletePayment(d, 'obligation', o.id, p.id), /مؤرشف/);
  assert.throws(() => C.updateObligation(d, o.id, { party: 'س', amount: '50' }), /مؤرشف/);
  assert.equal(C.balance(d, bank.id), 4900);
  const tot = C.obligationTotals(d, { perUSD: { USD: 1, SAR: 3.75 }, manual: {} });
  assert.ok(tot);
  C.setArchived(d, 'obligation', o.id, false);
  C.deletePayment(d, 'obligation', o.id, p.id);
  assert.equal(C.balance(d, bank.id), 5000);
});

test('الحسابات: تسوية مع الكشف، أرشفة واسم مكرر، الدمج بلا فقد', () => {
  const { d, bank, cash, usd } = demo();
  C.addTransaction(d, { type: 'expense', amount: '120', accountId: bank.id, category: 'أخرى' });
  const adj = C.reconcileAccount(d, bank.id, { statement: '4800' });
  assert.equal(C.balance(d, bank.id), 4800); assert.equal(adj.amount, 80); assert.equal(adj.type, 'expense'); assert.ok(adj.excludeFromReports);
  assert.throws(() => C.reconcileAccount(d, bank.id, { statement: '4800' }), /مطابق/);
  const twin = C.addAccount(d, { name: 'الراجحي' }); assert.notEqual(twin.id, bank.id, 'اسم مكرر مسموح بمعرّف مختلف'); C.deleteAccount(d, twin.id);
  assert.throws(() => C.deleteAccount(d, bank.id), /دون تحديد مصيرها/);
  C.updateAccount(d, bank.id, { name: 'الراجحي', archived: true });
  const nb = C.addAccount(d, { name: 'الراجحي', type: 'bank', currency: 'SAR', opening: '0' });
  assert.equal(C.balance(d, bank.id), 4800, 'الحساب المؤرشف يحتفظ بكشفه');
  C.addTransfer(d, { from: bank.id, to: nb.id, amount: '1000' });
  C.addTransfer(d, { from: cash.id, to: bank.id, amount: '50' });
  const total = C.balance(d, bank.id) + C.balance(d, nb.id);
  assert.throws(() => C.deleteAccount(d, bank.id, { mode: 'merge', targetId: usd.id }), /بنفس العملة/);
  const r = C.deleteAccount(d, bank.id, { mode: 'merge', targetId: nb.id });
  assert.equal(r.removedSelf, 1);
  assert.equal(C.balance(d, nb.id), total); assert.equal(C.balance(d, cash.id), 250);
  assert.ok(!d.accounts.some((a) => a.id === bank.id));
  const empty = C.addAccount(d, { name: 'فارغ' });
  assert.deepEqual(C.deleteAccount(d, empty.id), { deleted: true });
  assert.throws(() => C.updateAccount(d, nb.id, { name: 'الراجحي', currency: 'USD' }), /عملة/);
});

test('التراجع: 5 عمليات كحد أقصى، والعملية الجديدة تمسح الإعادة، ورفض التراجع عند تغيّر البيانات', () => {
  const { d, cash } = demo();
  const a = app(d);
  for (let i = 1; i <= 7; i++) a.commit('مصروف ' + i, (x) => C.addTransaction(x, { type: 'expense', amount: String(i), accountId: cash.id, category: 'أخرى' }));
  assert.equal(a.history.undo.length, 5);
  assert.equal(C.balance(a.data, cash.id), 300 - 28);
  for (let i = 0; i < 5; i++) assert.ok(a.undo().ok);
  assert.equal(C.balance(a.data, cash.id), 300 - 3, 'بقيت أول عمليتين');
  const sixth = a.undo(); assert.equal(sixth.ok, false); assert.match(sixth.reason, /لا توجد/);
  assert.ok(a.redo().ok); assert.equal(a.history.redo.length, 4);
  a.commit('جديد', (x) => C.addTransaction(x, { type: 'income', amount: '10', accountId: cash.id, category: 'أخرى' }));
  assert.equal(a.history.redo.length, 0);
  assert.equal(a.redo().ok, false);
  // تغيير خارج السجل (مثل استعادة نسخة أو نافذة أخرى) => يُرفض التراجع بدل إتلاف البيانات
  C.addTransaction(a.data, { type: 'income', amount: '1', accountId: cash.id, category: 'أخرى' });
  const before = snap(a.data);
  const r = a.undo(); assert.equal(r.ok, false); assert.ok(r.stale);
  assert.equal(snap(a.data), before);
  // تغيير الإعدادات وحدها لا يمنع التراجع ولا يُعاد
  const b = app(demo().d);
  b.commit('حساب', (x) => C.addAccount(x, { name: 'جديد' }));
  b.data.settings.theme = 'dark';
  const u = b.undo(); assert.ok(u.ok); assert.equal(b.data.settings.theme, 'dark');
});

test('التراجع عن عملية مترابطة يعيد كل أطرافها (حذف دين مع عكس حركاته)', () => {
  const { d, bank, wallet } = demo();
  const a = app(d);
  const o = a.commit('دين', (x) => C.addObligation(x, { type: 'debt', origin: 'old', party: 'ع', amount: '600' }));
  a.commit('سداد 1', (x) => C.addPayment(x, 'obligation', o.id, { amount: '200', accountId: bank.id }));
  a.commit('سداد 2', (x) => C.addPayment(x, 'obligation', o.id, { amount: '100', accountId: wallet.id }));
  const before = snap(a.data);
  a.commit('حذف', (x) => C.deleteItem(x, 'obligation', o.id, { mode: 'reverse' }));
  assert.equal(C.balance(a.data, bank.id), 5000); assert.equal(C.balance(a.data, wallet.id), 200);
  const diff = C.balanceDiff(a.data, JSON.parse(a.history.undo.at(-1).snapshot));
  assert.equal(diff.length, 2);
  a.undo();
  assert.equal(snap(a.data), before);
  assert.equal(C.balance(a.data, bank.id), 4800); assert.equal(C.balance(a.data, wallet.id), 100);
  assert.equal(C.remainingOf(a.data.obligations[0]), 300);
});

test('سجل تراجع تالف يُرفض دون تغيير', () => {
  const { d } = demo();
  const h = { v: 1, undo: [{ label: 'x', snapshot: '{bad', expect: C.stateHash(d) }], redo: [] };
  const r = C.undoHistory(h, d); assert.equal(r.ok, false);
  const h2 = { v: 1, undo: [{ label: 'x', snapshot: JSON.stringify({ accounts: 1 }), expect: C.stateHash(d) }], redo: [] };
  assert.equal(C.undoHistory(h2, d).ok, false);
});

test('التشخيص على بيانات قديمة معطوبة: يكتشف ولا يغيّر شيئًا', () => {
  // بيانات تحاكي ما حدث: سداد مزدوج + حركة يتيمة من دين محذوف + دين أضاف مالًا وهميًا + رصيد سالب
  const old = { schema: 3, updatedAt: '2026-10-10T00:00:00Z', settings: { displayCurrency: 'SAR' },
    accounts: [{ id: 'b', name: 'البنك', type: 'bank', currency: 'SAR', opening: 100 }, { id: 'c', name: 'كاش', type: 'cash', currency: 'SAR', opening: 0 }, { id: 'c2', name: 'كاش', type: 'cash', currency: 'SAR', opening: 0 }],
    transactions: [
      { id: 't1', type: 'expense', amount: 500, currency: 'SAR', accountId: 'b', category: 'سداد ديون', note: '', date: '2026-10-03' },
      { id: 't2', type: 'expense', amount: 500, currency: 'SAR', accountId: 'b', category: 'سداد ديون', note: 'خالد', date: '2026-10-04', link: { kind: 'obligation', id: 'o1', paymentId: 'p1' }, excludeFromReports: true },
      { id: 't3', type: 'expense', amount: 200, currency: 'SAR', accountId: 'b', category: 'سداد ديون', note: 'محذوف', date: '2026-10-05', link: { kind: 'obligation', id: 'gone', paymentId: 'px' } },
      { id: 't4', type: 'income', amount: 1000, currency: 'SAR', accountId: 'b', category: 'قرض مستلم', note: 'سعد', date: '2026-10-01', link: { kind: 'obligation', id: 'o2' }, excludeFromReports: true },
      { id: 't5', type: 'expense', amount: 40, currency: 'SAR', accountId: 'c', category: 'مطاعم', note: '', date: '2026-10-06' },
      { id: 't6', type: 'expense', amount: 40, currency: 'SAR', accountId: 'c', category: 'مطاعم', note: '', date: '2026-10-06' },
    ],
    transfers: [], goals: [], recurring: [], projects: [],
    obligations: [
      { id: 'o1', type: 'debt', party: 'خالد', amount: 500, paid: 0, currency: 'SAR', payments: [{ id: 'p1', amount: 500, received: 500, accountId: 'b', date: '2026-10-04', txId: 't2' }, { id: 'p9', amount: 0.0001, accountId: 'b', date: '2026-10-04', txId: 'nope' }] },
      { id: 'o2', type: 'debt', party: 'سعد', amount: 1000, paid: 0, currency: 'SAR', payments: [], initialTxId: 't4' },
    ] };
  const d = C.upgrade(old);
  const before = JSON.stringify(d);
  const f = C.diagnose(d);
  assert.equal(JSON.stringify(d), before, 'التشخيص قراءة فقط');
  const codes = f.map((x) => x.code);
  for (const c of ['double-payment', 'orphan-link', 'initial-movement', 'payment-no-tx', 'duplicate-tx', 'negative', 'same-name']) assert.ok(codes.includes(c), 'يكتشف ' + c);
  assert.equal(f.find((x) => x.code === 'double-payment').fix.txId, 't1', 'يقترح حذف المصروف اليدوي لا الدفعة المرتبطة');
  // إصلاح بضغطة المستخدم + تراجع
  const a = app(d);
  a.commit('إصلاح', (x) => C.applyFix(x, f.find((y) => y.code === 'double-payment').fix));
  assert.equal(C.balance(a.data, 'b'), 100 - 500 - 200 + 1000);
  a.undo(); assert.equal(JSON.stringify(a.data), before);
  assert.throws(() => C.applyFix(d, null));
});

test('ترحيل 3.0.x إلى 3.1 لا يغيّر الأرصدة ولا الديون', () => {
  const { d, bank } = demo();
  const o = C.addObligation(d, { type: 'debt', party: 'قديم', amount: '300', movementAccountId: bank.id });
  C.addPayment(d, 'obligation', o.id, { amount: '100', accountId: bank.id });
  const legacy = JSON.parse(JSON.stringify(d)); legacy.schema = 3;
  for (const x of legacy.obligations) { delete x.origin; delete x.archived; x.countInReports = false; }
  const balances = legacy.accounts.map((a) => C.balance(legacy, a));
  const up = C.upgrade(legacy);
  assert.equal(up.schema, C.SCHEMA);
  assert.deepEqual(up.accounts.map((a) => C.balance(up, a)), balances);
  assert.equal(up.obligations[0].origin, 'legacy'); assert.equal(up.obligations[0].archived, false);
  assert.equal(C.originCounts(up.obligations[0]), false);
  assert.equal(C.remainingOf(up.obligations[0]), 200);
});

// ================= 4.0 المرحلة 2–4 =================
test('كشف الحساب: رصيد جارٍ يطابق الرصيد، بحث وتصفية، وتصدير CSV', () => {
  const { d, bank, cash } = demo();
  C.addTransaction(d, { type: 'expense', amount: '200', accountId: bank.id, category: 'مطاعم', note: 'عشاء', date: '2026-10-02' });
  C.addTransaction(d, { type: 'income', amount: '1000', accountId: bank.id, category: 'راتب', date: '2026-10-01' });
  C.addTransfer(d, { from: bank.id, to: cash.id, amount: '300', date: '2026-10-03' });
  const st = C.accountStatement(d, bank.id);
  assert.equal(st.rows.length, 3); assert.equal(st.rows[0].title, 'راتب');
  assert.equal(st.closing, C.balance(d, bank.id)); assert.equal(st.rows.at(-1).balance, 5500);
  assert.equal(C.accountStatement(d, bank.id, { q: 'عشاء' }).rows.length, 1);
  assert.equal(C.accountStatement(d, bank.id, { dir: 'out' }).rows.length, 2);
  assert.equal(C.accountStatement(d, bank.id, { from: '2026-10-02', to: '2026-10-02' }).rows.length, 1);
  assert.equal(C.accountStatement(d, bank.id, { min: '500' }).rows.length, 1);
  const csv = C.statementCSV(st);
  assert.ok(csv.startsWith('﻿')); assert.match(csv, /عشاء/); assert.match(csv, /5500/);
});

test('مطابقة البنك: تحليل الفرق دون تغيير، ثم تسوية بسبب وتاريخ', () => {
  const { d, bank } = demo();
  C.addTransaction(d, { type: 'expense', amount: '150', accountId: bank.id, category: 'مقاضي', date: '2026-10-05' });
  C.addTransaction(d, { type: 'expense', amount: '150', accountId: bank.id, category: 'مقاضي', date: '2026-10-06' });
  C.addRecurring(d, { type: 'expense', name: 'نت', amount: '99', next: '2026-10-01', frequency: 'monthly', accountId: bank.id });
  const o = C.addObligation(d, { type: 'debt', origin: 'received', party: 'قرض', amount: '500', movementAccountId: bank.id });
  const before = JSON.stringify(d);
  const r = C.reconcileAnalysis(d, bank.id, '5350', '2026-10-17'); // الحقيقي: مكرر 150 غير موجود
  assert.equal(JSON.stringify(d), before, 'التحليل لا يغيّر شيئًا');
  assert.equal(r.computed, 5200); assert.equal(r.diff, 150);
  assert.equal(r.duplicates.length, 1); assert.equal(r.sameAsDiff.length, 2);
  assert.equal(r.missingRecurring.length, 1); assert.equal(r.initialDebt[0].id, o.id);
  assert.deepEqual(r.opening, { current: 5000, needed: 5150 });
  const adj = C.reconcileAccount(d, bank.id, { statement: '5350', reason: 'كشف الراجحي أكتوبر', date: '2026-10-17' });
  assert.equal(adj.adjustment.reason, 'كشف الراجحي أكتوبر'); assert.equal(adj.adjustment.computed, 5200); assert.equal(adj.date, '2026-10-17');
  assert.equal(C.reconcileAnalysis(d, bank.id, '5350').matched, true);
});

test('تذكيرات الديون: المتأخر والقريب حسب أيام التذكير، والمؤرشف والمسدد مستبعدان', () => {
  const { d, bank } = demo();
  C.addObligation(d, { type: 'debt', origin: 'old', party: 'متأخر', amount: '100', due: '2026-10-10' });
  C.addObligation(d, { type: 'receivable', origin: 'old', party: 'قريب', amount: '50', due: '2026-10-20', remindDays: '5' });
  C.addObligation(d, { type: 'debt', origin: 'old', party: 'بعيد', amount: '50', due: '2026-12-20' });
  const paid = C.addObligation(d, { type: 'debt', origin: 'old', party: 'مسدد', amount: '10', due: '2026-10-12' });
  C.addPayment(d, 'obligation', paid.id, { amount: '10', accountId: bank.id });
  const r = C.dueReminders(d, '2026-10-17');
  assert.deepEqual(r.map((x) => x.party), ['متأخر', 'قريب']);
  assert.equal(r[0].overdue, true); assert.equal(r[1].days, 3);
});

test('سجل التعديلات: يصف الإضافة والتعديل والحذف وأثر الأرصدة، ويعلّم التراجع', () => {
  const { d, bank } = demo();
  const b0 = JSON.parse(JSON.stringify(d));
  const t = C.addTransaction(d, { type: 'expense', amount: '40', accountId: bank.id, category: 'مطاعم' });
  let e = C.auditEntry('مصروف', b0, d);
  assert.equal(e.changes[0].op, 'add'); assert.equal(e.changes[0].kind, 'عملية');
  assert.deepEqual(e.balances.map((b) => [b.from, b.to]), [[5000, 4960]]);
  const b1 = JSON.parse(JSON.stringify(d));
  C.updateAccount(d, bank.id, { name: 'الراجحي', opening: '6000' });
  e = C.auditEntry('افتتاحي', b1, d);
  assert.deepEqual(e.changes[0].fields, [{ field: 'opening', from: 5000, to: 6000 }]);
  let log = C.appendAudit(null, C.auditEntry('مصروف', b0, b1));
  log = C.appendAudit(log, e);
  const m = C.markAudit(log, 'افتتاحي', 'undone');
  assert.equal(m.entries[1].status, 'undone'); assert.ok(m.ref);
  const b2 = JSON.parse(JSON.stringify(d)); C.deleteTransaction(d, t.id);
  assert.equal(C.auditEntry('حذف', b2, d).changes[0].op, 'delete');
  let big = null; for (let i = 0; i < 1100; i++) big = C.appendAudit(big, { id: String(i) });
  assert.equal(big.entries.length, C.AUDIT_LIMIT);
});

test('سلامة البيانات: أسعار صرف مفقودة وعمليات غير مكتملة', () => {
  const { d, bank } = demo();
  C.addAccount(d, { name: 'ين', currency: 'JPY', opening: '1000' });
  const o = C.addObligation(d, { type: 'debt', origin: 'old', party: 'س', amount: '100' });
  const p = C.addPayment(d, 'obligation', o.id, { amount: '100', accountId: bank.id });
  d.transactions.find((t) => t.id === p.txId).amount = 90; // حركة لا تطابق دفعتها
  const f = C.diagnose(d, { rates: { perUSD: { USD: 1, SAR: 3.75, YER: 535 }, manual: {} } });
  const codes = f.map((x) => x.code);
  assert.ok(codes.includes('missing-rate')); assert.ok(codes.includes('payment-mismatch'));
});

test('خصائص ثابتة: تسلسل عشوائي من العمليات لا يكسر المعادلات المحاسبية', () => {
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let run = 0; run < 30; run++) {
    const { d, bank, cash, wallet } = demo();
    const accs = [bank, cash, wallet];
    const pick = (x) => x[Math.floor(rnd() * x.length)];
    const total = () => accs.reduce((s, a) => s + C.balance(d, a), 0);
    for (let i = 0; i < 40; i++) {
      const r = rnd();
      const before = total(), amt = String(1 + Math.floor(rnd() * 300));
      try {
        if (r < 0.25) { const a = pick(accs), b = pick(accs.filter((x) => x !== a)); C.addTransfer(d, { from: a.id, to: b.id, amount: amt }); assert.ok(Math.abs(total() - before) < 1e-6, 'التحويل الداخلي لا يغيّر المجموع'); }
        else if (r < 0.45) { const o = C.addObligation(d, { type: rnd() < 0.5 ? 'debt' : 'receivable', origin: 'old', party: 'x' + i, amount: amt }); assert.ok(Math.abs(total() - before) < 1e-6, 'دين سابق لا يغيّر الرصيد');
          const a = pick(accs); C.addPayment(d, 'obligation', o.id, { amount: amt, accountId: a.id });
          const mid = total(); C.setArchived(d, 'obligation', o.id, true); assert.ok(Math.abs(total() - mid) < 1e-6, 'أرشفة دين مسدد لا تغيّر الأرصدة'); }
        else if (r < 0.65) { C.addTransaction(d, { type: rnd() < 0.5 ? 'income' : 'expense', amount: amt, accountId: pick(accs).id, category: 'أخرى' }); }
        else if (r < 0.8 && d.transactions.length) { const t = pick(d.transactions.filter((x) => !x.link)); if (t) C.deleteTransaction(d, t.id); }
        else { const o = d.obligations.find((x) => !x.archived && x.payments.length); if (o) { const mid = total(); C.deleteItem(d, 'obligation', o.id, { mode: 'keep' }); assert.ok(Math.abs(total() - mid) < 1e-6, 'حذف دين مع إبقاء الحركات لا يغيّر الأرصدة'); } }
      } catch (e) { if (!(e instanceof C.ValidationError)) throw e; }
      // كل دفعة لها حركة واحدة بالضبط، والرصيد = الافتتاحي + الحركات + التحويلات
      for (const o of d.obligations) for (const p of o.payments) assert.equal(d.transactions.filter((t) => t.id === p.txId).length, 1);
      for (const a of accs) assert.equal(C.balance(d, a), C.accountStatement(d, a.id).closing);
      assert.equal(C.diagnose(d).filter((x) => x.severity === 'error').length, 0, 'لا أخطاء سلامة');
    }
  }
});

test('ذرية العملية: فشل في منتصف دالة مركبة لا يترك تغييرًا جزئيًا عند المرور عبر commit', () => {
  // يحاكي commit في الواجهة: لقطة ثم استرجاع عند الخطأ
  const { d, bank } = demo();
  const commit = (data, fn) => { const snap = JSON.stringify(data); try { fn(data); return data; } catch (e) { return JSON.parse(snap); } };
  const o = C.addObligation(d, { type: 'debt', origin: 'old', party: 'س', amount: '100' });
  const before = JSON.stringify(d);
  const after = commit(d, (x) => { C.addPayment(x, 'obligation', o.id, { amount: '60', accountId: bank.id }); C.addPayment(x, 'obligation', o.id, { amount: '60', accountId: bank.id }); });
  assert.equal(JSON.stringify(after), before, 'الدفعة الأولى لا تبقى وحدها');
});
