// اختبارات وحدات المنطق المالي والتشفير — تشغيل: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../js/core.js';
import * as S from '../js/security.js';

const rates = { perUSD: { USD: 1, SAR: 3.75, YER: 235.87, EUR: 0.9 }, manual: {} };
function fresh() {
  const d = C.blank('SAR');
  const cash = C.addAccount(d, { name: 'كاش', type: 'cash', currency: 'SAR', opening: '500' });
  const rajhi = C.addAccount(d, { name: 'الراجحي', type: 'bank', currency: 'SAR', opening: '1000' });
  const usd = C.addAccount(d, { name: 'محفظة دولار', type: 'wallet', currency: 'USD', opening: '100' });
  return { d, cash, rajhi, usd };
}

test('parseAmount يقبل الأرقام العربية والفواصل', () => {
  assert.equal(C.parseAmount('١٬٢٥٠٫٥'), 1250.5);
  assert.equal(C.parseAmount('1,250.75'), 1250.75);
  assert.equal(C.parseAmount('35,5'), 35.5);
  assert.ok(Number.isNaN(C.parseAmount('abc')));
  assert.ok(Number.isNaN(C.parseAmount('-5')));
});

test('1. إضافة وتعديل وحذف دخل ومصروف مع تحديث الرصيد', () => {
  const { d, cash } = fresh();
  const t = C.addTransaction(d, { type: 'expense', amount: '35', accountId: cash.id, category: 'مطاعم وتوصيل', date: '2026-10-05' });
  assert.equal(C.balance(d, cash.id), 465);
  C.updateTransaction(d, t.id, { type: 'income', amount: '100', accountId: cash.id, category: 'راتب', date: '2026-10-05' });
  assert.equal(C.balance(d, cash.id), 600);
  C.deleteTransaction(d, t.id);
  assert.equal(C.balance(d, cash.id), 500);
  assert.throws(() => C.addTransaction(d, { type: 'expense', amount: '0', accountId: cash.id }), C.ValidationError);
  assert.throws(() => C.addTransaction(d, { type: 'expense', amount: '10', accountId: 'nope' }), C.ValidationError);
});

test('اكتشاف العملية المكررة خلال دقيقتين', () => {
  const { d, cash } = fresh();
  const input = { type: 'expense', amount: '20', accountId: cash.id, category: 'مقاضي', date: C.today() };
  C.addTransaction(d, input);
  assert.ok(C.findDuplicate(d, input));
  assert.equal(C.findDuplicate(d, input, Date.now() + 5 * 60e3), null);
});

test('2. التحويل بين الحسابات لا يغيّر الإجمالي ولا يُحتسب دخلًا', () => {
  const { d, cash, rajhi } = fresh();
  const before = C.totalBalance(d, rates).total;
  C.addTransfer(d, { from: rajhi.id, to: cash.id, amount: '250', date: '2026-10-06' });
  assert.equal(C.balance(d, rajhi.id), 750);
  assert.equal(C.balance(d, cash.id), 750);
  assert.equal(C.totalBalance(d, rates).total, before);
  const s = C.periodSummary(d, C.monthRange('2026-10'), rates);
  assert.equal(s.income, 0); assert.equal(s.expense, 0);
  assert.throws(() => C.addTransfer(d, { from: cash.id, to: cash.id, amount: '1' }), /نفس الحساب/);
});

test('6. تحويل بين عملات مختلفة بسعر واضح', () => {
  const { d, usd, rajhi } = fresh();
  const t = C.addTransfer(d, { from: usd.id, to: rajhi.id, amount: '50', rate: '3.75' });
  assert.equal(t.toAmount, 187.5);
  assert.equal(C.balance(d, usd.id), 50);
  assert.equal(C.balance(d, rajhi.id), 1187.5);
  assert.throws(() => C.addTransfer(d, { from: usd.id, to: rajhi.id, amount: '5' }), /سعر التحويل/);
  const t2 = C.addTransfer(d, { from: rajhi.id, to: usd.id, amount: '375', toAmount: '99' });
  assert.equal(t2.rate.toFixed(4), (99 / 375).toFixed(4));
});

test('3. الإجمالي بعملة العرض والتقارير لا تخترع أسعارًا', () => {
  const { d, usd } = fresh();
  assert.equal(C.totalBalance(d, rates).total, 500 + 1000 + 375);
  const noRates = C.totalBalance(d, { perUSD: {}, manual: {} });
  assert.deepEqual(noRates.missing, ['USD']);
  assert.equal(noRates.total, 1500);
  C.addTransaction(d, { type: 'income', amount: '10', accountId: usd.id, category: 'فريلانس', date: '2026-10-01' });
  assert.equal(C.periodSummary(d, C.monthRange('2026-10'), rates).income, 37.5);
});

test('مصروف بعملة أخرى يحتفظ بالمبلغ والعملة الأصليين', () => {
  const { d, rajhi } = fresh();
  const t = C.addTransaction(d, { type: 'expense', amount: '20', currency: 'USD', rate: 3.75, accountId: rajhi.id, category: 'تسوق' });
  assert.equal(t.amount, 75); assert.equal(t.currency, 'SAR');
  assert.equal(t.origAmount, 20); assert.equal(t.origCurrency, 'USD');
});

test('السعر اليدوي للريال اليمني يتقدم على السعر الآلي', () => {
  const r = { ...rates, manual: { YER: { ref: 'SAR', value: 140 } } };
  assert.equal(C.convert(1400, 'YER', 'SAR', r), 10);
  assert.equal(C.rateSource('YER', r), 'manual');
  assert.equal(C.convert(10, 'XYZ', 'SAR', r), null);
});

test('4. دفعات العملاء الجزئية دون تكرار الإيراد', () => {
  const { d, rajhi, cash } = fresh();
  const p = C.addProject(d, { client: 'أحمد', name: 'مونتاج إعلان', amount: '3000', initialPaid: '1000', initialAccountId: rajhi.id, due: '2026-10-20' });
  assert.equal(C.paidOf(p), 1000); assert.equal(C.remainingOf(p), 2000);
  C.addPayment(d, 'project', p.id, { amount: '500', accountId: cash.id });
  assert.equal(C.remainingOf(p), 1500);
  assert.equal(C.balance(d, rajhi.id), 2000); assert.equal(C.balance(d, cash.id), 1000);
  assert.equal(C.obligationTotals(d, rates).receivable.total, 1500);
  const month = C.monthRange(C.today().slice(0, 7));
  assert.equal(C.periodSummary(d, month, rates).income, 1500, 'الإيراد = الدفعات المستلمة فقط');
  assert.throws(() => C.addPayment(d, 'project', p.id, { amount: '1600', accountId: cash.id }), /أكبر من المتبقي/);
  const tx = d.transactions.find((t) => t.link?.paymentId === p.payments[1].id);
  C.deleteTransaction(d, tx.id);
  assert.equal(C.remainingOf(p), 2000, 'حذف العملية يحذف الدفعة المرتبطة');
  C.deleteItem(d, 'project', p.id, { mode: 'reverse' });
  assert.equal(C.balance(d, rajhi.id), 1000);
  assert.equal(d.transactions.length, 0);
});

test('5. الديون والسلف والادخار', () => {
  const { d, cash } = fresh();
  const lend = C.addObligation(d, { type: 'receivable', party: 'خالد', amount: '200', movementAccountId: cash.id });
  assert.equal(C.balance(d, cash.id), 300, 'السلفة تخرج من الحساب');
  C.addPayment(d, 'obligation', lend.id, { amount: '50', accountId: cash.id });
  assert.equal(C.remainingOf(lend), 150);
  const s = C.periodSummary(d, C.monthRange(C.today().slice(0, 7)), rates);
  assert.equal(s.income, 0); assert.equal(s.expense, 0);
  const owe = C.addObligation(d, { type: 'debt', party: 'محل', amount: '120' });
  C.addPayment(d, 'obligation', owe.id, { amount: '120', accountId: cash.id });
  assert.equal(C.remainingOf(owe), 0);
  assert.equal(C.periodSummary(d, C.monthRange(C.today().slice(0, 7)), rates).expense, 120, 'دين شراء: السداد مصروف');
  const g = C.addGoal(d, { name: 'طوارئ', target: '1000', saved: '100' });
  C.addGoalAmount(d, g.id, '150');
  assert.equal(g.saved, 250);
  C.addGoalAmount(d, g.id, '50', true);
  assert.equal(g.saved, 200);
  assert.throws(() => C.addGoalAmount(d, g.id, '500', true));
});

test('الفواتير المتكررة وتواريخ نهاية الشهر', () => {
  const { d, cash } = fresh();
  assert.equal(C.addPeriod('2026-01-31', 'monthly'), '2026-02-28');
  assert.equal(C.addPeriod('2028-01-31', 'monthly'), '2028-02-29');
  const r = C.addRecurring(d, { type: 'expense', name: 'إيجار', amount: '1500', accountId: cash.id, next: '2026-10-01', frequency: 'monthly' });
  C.postRecurring(d, r.id);
  assert.equal(r.next, '2026-11-01');
  assert.equal(C.balance(d, cash.id), -1000);
  C.skipRecurring(d, r.id);
  assert.equal(r.next, '2026-12-01');
  const liq = C.liquidity(d, rates, 30, 'SAR', '2026-11-15');
  assert.ok(liq.items.some((i) => i.label === 'إيجار'));
});

test('9. الترقية من بيانات الإصدار 2.3 دون فقد أي شيء', () => {
  const v2 = { schema: 2, updatedAt: '2026-10-01T10:00:00Z',
    accounts: [{ id: 'a1', name: 'الكاش', opening: 100 }, { id: 'a2', name: 'الراجحي', opening: 0 }],
    transactions: [
      { id: 't1', type: 'expense', amount: 30, accountId: 'a1', category: 'قهوة', note: '', date: '2026-10-01', created: 1 },
      { id: 't2', type: 'income', amount: 400, accountId: 'a2', category: 'تحصيل مستحقات', note: 'مشروع', date: '2026-10-02', created: 2, sourceId: 'p1' }],
    transfers: [{ id: 'x1', from: 'a2', to: 'a1', amount: 50, date: '2026-10-03', note: '' }],
    obligations: [{ id: 'o1', type: 'debt', party: 'سعد', amount: 300, paid: 100, phone: '', due: '', repeat: 'none', note: '' }],
    projects: [{ id: 'p1', client: 'عميل', phone: '', name: 'تصوير', amount: 1000, paid: 400, due: '', note: '' }],
    goals: [{ id: 'g1', name: 'هدف', target: 500, saved: 50 }],
    recurring: [{ id: 'r1', type: 'expense', name: 'نت', category: 'نت', amount: 99, next: '2026-10-10', frequency: 'monthly' }] };
  const before = { a1: 100 - 30 + 50, a2: 400 - 50 };
  const d = C.upgrade(v2);
  assert.equal(d.schema, C.SCHEMA);
  assert.equal(C.balance(d, 'a1'), before.a1); assert.equal(C.balance(d, 'a2'), before.a2);
  assert.equal(d.accounts[0].type, 'cash'); assert.equal(d.accounts[0].currency, 'SAR');
  assert.equal(C.remainingOf(d.projects[0]), 600);
  assert.equal(d.projects[0].payments[0].txId, 't2');
  assert.equal(C.remainingOf(d.obligations[0]), 200, 'المسدد القديم بدون عملية يبقى محسوبًا');
  assert.ok(d.categories.expense.includes('قهوة'), 'التصنيفات المخصصة القديمة محفوظة');
  assert.equal(v2.schema, 2, 'لا تعديل على الأصل');
  assert.deepEqual(C.upgrade(d).transactions, d.transactions, 'الترقية متكررة بأمان');
  const v1 = C.migrateV1({ opening: 900, transactions: [{ type: 'income', amount: 10, date: '2025-01-01', category: 'x' }] });
  assert.equal(C.balance(C.upgrade(v1), 'legacy'), 910);
});

test('فحص الملف المستورد', () => {
  assert.ok(C.validateImport({ foo: 1 }).length > 0);
  const { d } = fresh();
  assert.deepEqual(C.validateImport(d), []);
  d.transactions.push({ type: 'gift', amount: -1 });
  assert.equal(C.validateImport(d).length, 2);
});

test('CSV يمنع حقن الصيغ', () => {
  const { d, cash } = fresh();
  C.addTransaction(d, { type: 'expense', amount: '5', accountId: cash.id, category: 'أخرى', note: '=HYPERLINK("x")' });
  assert.ok(C.toCSV(d).includes(`"'=HYPERLINK(""x"")"`));
});

test('15. التشفير: القفل والاسترداد ورفض الرمز الخاطئ', async () => {
  const { d } = fresh();
  assert.ok(S.checkSecretStrength('123456', 'pin'));
  assert.ok(S.checkSecretStrength('111111', 'pin'));
  assert.equal(S.checkSecretStrength('482916', 'pin'), null);
  const { vault, recovery } = await S.createVault(d, { secret: '482916', kind: 'pin' });
  assert.ok(!JSON.stringify(vault).includes('الراجحي'), 'لا نص مقروء داخل الخزنة');
  const ok = await S.openVaultWithSecret(vault, '482916');
  assert.equal(ok.data.accounts[1].name, 'الراجحي');
  await assert.rejects(S.openVaultWithSecret(vault, '000000'), (e) => e.code === 'wrong');
  const rec = await S.openVaultWithSecret(vault, recovery.toLowerCase(), 'recovery');
  await S.changeSecret(rec.session, 'new-password-1', 'password');
  const v2 = await S.sealVault(rec.session, rec.data);
  assert.equal((await S.openVaultWithSecret(v2, 'new-password-1')).data.accounts.length, 3);
  const tampered = { ...v2, ct: v2.ct.slice(0, -4) + 'AAAA' };
  await assert.rejects(S.openVaultWithSecret(tampered, 'new-password-1'));
});

test('10. النسخة الاحتياطية المشفرة: سلامة الملف وكلمة المرور', async () => {
  const { d } = fresh();
  const k = await S.makeBackupKey('backup-pass-9');
  const file = await S.sealBackup(d, k);
  assert.ok(S.isEncryptedBackup(file));
  assert.equal((await S.openBackup(file, 'backup-pass-9')).accounts.length, 3);
  await assert.rejects(S.openBackup(file, 'wrong'), (e) => e.code === 'wrong');
  await assert.rejects(S.openBackup({ ...file, ct: 'AAAA' + file.ct.slice(4) }, 'backup-pass-9'), (e) => e.code === 'corrupt');
});

test('3.0.2: تفصيل الأرصدة حسب النوع مع عدة عملات دون جمع عملات بلا تحويل', () => {
  const d = C.blank('SAR');
  C.addAccount(d, { name: 'كاش', type: 'cash', currency: 'SAR', opening: '200' });
  C.addAccount(d, { name: 'كاش دولار', type: 'cash', currency: 'USD', opening: '10' });
  const rj = C.addAccount(d, { name: 'الراجحي', type: 'bank', currency: 'SAR', opening: '5000' });
  const yb = C.addAccount(d, { name: 'بنك يمني', type: 'bank', currency: 'YER', opening: '140000' });
  C.addAccount(d, { name: 'STC Bank', type: 'wallet', currency: 'SAR', opening: '300' });
  C.addAccount(d, { name: 'بطاقة', type: 'card', currency: 'SAR', opening: '-150' });
  C.addTransfer(d, { from: rj.id, to: d.accounts[4].id, amount: '1000' }); // بين حساباتي
  const r = { perUSD: { SAR: 3.75, YER: 535 }, manual: { YER: { ref: 'SAR', value: 140 } } };
  const b = C.balancesByType(d, r);
  const g = Object.fromEntries(b.groups.map((x) => [x.key, x]));
  assert.equal(g.cash.total, 237.5, '200 ر.س + 10$ = 237.5 ر.س');
  assert.deepEqual(g.cash.byCurrency, { SAR: 200, USD: 10 }, 'العملات الأصلية محفوظة');
  assert.equal(g.bank.total, 4000 + 1000, 'الراجحي 4000 + 140000 ريال يمني ÷ 140 = 1000');
  assert.equal(g.wallet.total, 1300);
  assert.equal(g.other.total, -150);
  assert.equal(b.total, 237.5 + 5000 + 1300 - 150, 'الإجمالي = مجموع المجموعات');
  assert.equal(b.total, C.totalBalance(d, r).total);
  assert.equal(C.periodSummary(d, C.monthRange(C.today().slice(0, 7)), r).income, 0, 'التحويل ليس دخلًا');
  const noYer = C.balancesByType(d, { perUSD: { SAR: 3.75 }, manual: {} });
  assert.deepEqual(noYer.missing, ['YER'], 'العملة التي لا سعر لها مذكورة صراحة');
  assert.equal(noYer.groups.find((x) => x.key === 'bank').total, 4000, 'الريال اليمني بلا سعر لا يُجمع كأنه ريال سعودي');
  assert.equal(noYer.groups.find((x) => x.key === 'bank').accounts.find((a) => a.id === yb.id).converted, null);
});

test('3.0.2: محول العملات — الحساب والتبديل والتقريب وغياب السعر', () => {
  const r = { perUSD: { SAR: 3.75, KWD: 0.3075, JPY: 149.5, YER: 535 }, manual: {} };
  const a = C.convertDetail('100', 'USD', 'SAR', r);
  assert.equal(a.ok, true); assert.equal(a.result, 375); assert.equal(a.rate, 3.75);
  const back = C.convertDetail(String(a.result), 'SAR', 'USD', r);
  assert.equal(back.result, 100, 'التبديل يعيد المبلغ');
  assert.equal(C.convertDetail('١٠٠', 'SAR', 'KWD', r).result, 8.2, 'أرقام عربية + تقريب 3 خانات للدينار الكويتي');
  assert.equal(C.convertDetail('1', 'SAR', 'KWD', r).result, 0.082);
  assert.equal(C.convertDetail('10', 'USD', 'JPY', r).result, 1495, 'الين بلا كسور');
  assert.equal(C.convertDetail('50', 'SAR', 'SAR', r).result, 50);
  const miss = C.convertDetail('10', 'SAR', 'EGP', r);
  assert.equal(miss.ok, false); assert.deepEqual(miss.missing, ['EGP'], 'لا سعر مختلق');
  assert.equal(C.convertDetail('abc', 'SAR', 'USD', r).ok, false);
  assert.equal(C.convertDetail('0', 'SAR', 'USD', r).result, 0);
});

test('3.0.2: أسعار الريال اليمني لصنعاء وعدن', () => {
  const base = { perUSD: { SAR: 3.75, YER: 235.87 }, manual: {}, yer: { sanaa: { ref: 'SAR', value: 140 }, aden: { ref: 'SAR', value: 430 } } };
  const sanaa = C.withYerMarket(base, 'sanaa');
  assert.equal(C.convertDetail('100', 'SAR', 'YER', sanaa).result, 14000);
  assert.equal(C.convertDetail('100', 'SAR', 'YER', sanaa).manual, true);
  const aden = C.withYerMarket(sanaa, 'aden');
  assert.equal(C.convertDetail('100', 'SAR', 'YER', aden).result, 43000);
  const auto = C.withYerMarket(aden, 'auto');
  assert.equal(auto.manual.YER, undefined);
  assert.equal(C.convertDetail('375', 'SAR', 'YER', auto).result, 23587, 'العودة للسعر الآلي');
  assert.equal(C.withYerMarket({ ...base, yer: {} }, 'aden').yer.active, 'auto', 'سوق بلا سعر لا يُفعَّل');
  assert.equal(base.manual.YER, undefined, 'لا تعديل على الأصل');
});

test('3.0.2: اقتراح نوع الحساب من الاسم', () => {
  assert.equal(C.guessAccountType('كاش دولار'), 'cash'); assert.equal(C.guessAccountType('STC Bank'), 'wallet');
  assert.equal(C.guessAccountType('برق'), 'wallet'); assert.equal(C.guessAccountType('الراجحي'), 'bank');
  assert.equal(C.guessAccountType('D360'), 'bank'); assert.equal(C.guessAccountType('حساب'), null);
});
