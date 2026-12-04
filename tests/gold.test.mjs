// اختبارات الذهب بالكمية + العملات (4.0 المعدّل) — تغطي البنود 8–15 و24 من الاختبارات المطلوبة وانحدار «7 ملايين».
import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../js/core.js';
import * as Wm from '../js/wealth.js';

const rates = { perUSD: { USD: 1, SAR: 3.75, YER: 535, EUR: 0.9 }, manual: {} };
const near = (a, b, eps = 0.011) => assert.ok(Math.abs(a - b) <= eps, `${a} ≈ ${b}`);
const base = { name: 'طقم', kind: 'jewelry', karat: 21, grams: '25', acquisition: 'owned', costKnown: 'yes', cost: '2,000,000' };
const snap = (d) => JSON.stringify(d);

test('#7M انحدار: سعر شراء بلا عملة صريحة يُرفض — لا افتراض لعملة العرض أو لغة الجهاز', () => {
  for (const disp of ['SAR', 'USD', 'YER']) {
    const d = C.blank(disp), before = snap(d);
    assert.throws(() => Wm.addGoldLot(d, { ...base }), /صراحة/);
    assert.equal(snap(d), before, 'الرفض لا يترك أثرًا');
  }
  // مسار التعديل (التكلفة تُضاف لاحقًا) كان بلا حقل عملة
  const d = C.blank('SAR'); const l = Wm.addGoldLot(d, { ...base, costKnown: 'no', cost: '' });
  assert.equal(l.currency, null);
  assert.throws(() => Wm.updateGoldLot(d, l.id, { name: 'طقم', costKnown: 'yes', cost: '2000000' }), /صراحة/);
  Wm.updateGoldLot(d, l.id, { name: 'طقم', costKnown: 'yes', cost: '2000000', currency: 'YER' });
  assert.equal(l.currency, 'YER'); assert.equal(l.costBasis, 2000000);
});

test('#10–12 الريال اليمني يبقى يمنيًا: 2,000,000 ر.ي لا يظهر أبدًا كريال سعودي، وتغيير عملة العرض لا يغيّر المحفوظ', () => {
  const d = C.blank('SAR');
  const l = Wm.addGoldLot(d, { ...base, currency: 'YER' });
  assert.equal(l.cost, 2000000); assert.equal(l.currency, 'YER');
  const h = Wm.goldHoldings(d);
  assert.deepEqual(Object.keys(h.costs), ['YER']); assert.equal(h.costs.YER, 2000000);
  assert.equal(h.costs.SAR, undefined, 'لا تكلفة بالريال السعودي');
  for (const disp of ['SAR', 'USD', 'YER']) {
    d.settings.displayCurrency = disp;
    const n = Wm.netWorth(d, rates);
    assert.equal(n.parts.gold, 0, 'الذهب غير المقيم لا يُحوَّل ولا يُضاف');
    assert.equal(l.cost, 2000000); assert.equal(l.currency, 'YER');
    assert.ok(n.net < 1e6, `لا رقم بالملايين (${n.net} ${disp})`);
  }
  // مبيعات بعملات مختلفة لا تُجمع
  Wm.sellGold(d, l.id, { grams: '5', proceeds: '500000', currency: 'YER' });
  Wm.sellGold(d, l.id, { grams: '5', proceeds: '1500', currency: 'SAR' });
  const h2 = Wm.goldHoldings(d);
  assert.equal(h2.realizedByCur.YER, 500000 - 400000);
  assert.equal(h2.realizedByCur.SAR, undefined, 'بيع بعملة تختلف عن عملة الشراء: لا ربح محسوب بتحويل ضمني');
});

test('تصحيح العملة الخاطئة: يغيّر الرمز فقط دون تحويل الرقم، ويُسجَّل، ويُرفض للقطعة المرتبطة بحساب', () => {
  const d = C.blank('USD');
  const l = Wm.addGoldLot(d, { ...base, currency: 'USD' }); // الحالة الأصلية: 2,000,000 حُفظت بالدولار
  const f = Wm.diagnoseWealth(d, rates).find((x) => x.code === 'gold-currency-suspect');
  assert.ok(f, 'فحص السلامة يكشف التكلفة غير المنطقية'); assert.equal(f.fix.type, 'open-gold'); assert.equal(l.currency, 'USD', 'الفحص لا يعدّل');
  Wm.relabelGoldCurrency(d, l.id, 'YER');
  assert.equal(l.cost, 2000000); assert.equal(l.costBasis, 2000000); assert.equal(l.currency, 'YER');
  assert.equal(l.fixes.at(-1).from, 'USD'); assert.equal(l.fixes.at(-1).to, 'YER');
  assert.ok(!Wm.diagnoseWealth(d, rates).some((x) => x.code === 'gold-currency-suspect'), 'بعد التصحيح: 2,000,000 ر.ي لـ 25 غ عيار 21 منطقي');
  const d2 = C.blank('SAR'); const bank = C.addAccount(d2, { name: 'البنك', opening: '10000' });
  const l2 = Wm.addGoldLot(d2, { name: 'س', kind: 'bar', karat: 24, grams: '1', cost: '400', currency: 'SAR', accountId: bank.id });
  assert.throws(() => Wm.relabelGoldCurrency(d2, l2.id, 'YER'), /مرتبطة/);
});

test('#8 الذهب المملوك سابقًا لا يُخصم من البنك؛ الشراء الجديد يُخصم مرة واحدة', () => {
  const d = C.blank('SAR'); const bank = C.addAccount(d, { name: 'البنك', opening: '50000' });
  Wm.addGoldLot(d, { ...base, currency: 'YER', accountId: bank.id }); // حتى لو مُرر حساب
  assert.equal(C.balance(d, bank), 50000); assert.equal(d.transactions.length, 0);
  Wm.addGoldLot(d, { name: 'سبيكة', kind: 'bar', karat: 24, grams: '10', cost: '4000', currency: 'SAR', accountId: bank.id });
  assert.equal(C.balance(d, bank), 46000); assert.equal(d.transactions.length, 1);
  assert.equal(C.periodSummary(d, { from: '2000-01-01', to: '2100-01-01' }, rates).expense || 0, 0, 'تبادل أصول وليس مصروفًا');
});

test('#9 الذهب يُعرض بالجرامات والعيار والقطع وأماكن الحفظ، بلا قيمة مفروضة حتى مع وجود سعر عالمي', () => {
  const d = C.blank('SAR');
  d.market = { gold: { usdPerOz: 4166.1, fetchedAt: new Date().toISOString() } };
  Wm.addGoldLot(d, { name: 'سبيكة', kind: 'bar', karat: 24, grams: '10', acquisition: 'owned', costKnown: 'no', location: 'الخزنة' });
  Wm.addGoldLot(d, { name: 'أساور', kind: 'jewelry', karat: 21, grams: '30', grossGrams: '32', pieces: '4', acquisition: 'owned', costKnown: 'no', location: 'عند الوالدة', ownership: 'owned-elsewhere', holder: 'الوالدة' });
  Wm.addGoldLot(d, { name: 'أمانة أختي', kind: 'jewelry', karat: 18, grams: '15', acquisition: 'owned', costKnown: 'no', ownership: 'trust', holder: 'أختي' });
  Wm.addGoldLot(d, { name: 'مهر لم يُسلّم', kind: 'jewelry', karat: 21, grams: '50', acquisition: 'owned', costKnown: 'no', ownership: 'claim' });
  const h = Wm.goldHoldings(d);
  assert.equal(h.grams, 40); assert.equal(h.pieces, 5); assert.equal(h.lots, 2);
  near(h.pureGrams, 10 + 30 * 0.875, 1e-6);
  assert.deepEqual(h.byKarat, { 'عيار 24': 10, 'عيار 21': 30 });
  assert.deepEqual(h.byLocation, { 'الخزنة': 10, 'عند الوالدة': 30 });
  assert.equal(h.trust.grams, 15); assert.equal(h.claim.grams, 50);
  const g = Wm.goldSummary(d, rates); assert.equal(g.value, null); assert.equal(g.valueDisplay, 0);
  const n = Wm.netWorth(d, rates); assert.equal(n.parts.gold, 0); assert.equal(n.partial, true); assert.ok(n.notes.some((x) => x.includes('غير مقيَّم')));
  // أمانة/مطالبة لا تُباع ولا تُقيّم
  const trust = d.wealth.gold.lots.find((l) => l.ownership === 'trust');
  assert.throws(() => Wm.sellGold(d, trust.id, { grams: '1', proceeds: '1', currency: 'SAR' }), /لا تملكه/);
  Wm.saveGoldValuation(d, { currency: 'SAR', market: 'SA', basis: 'karat', prices: { 24: '400', 21: '350', 18: '300' }, approve: true });
  near(Wm.goldSummary(d, rates).value, 10 * 400 + 30 * 350, 0.01, 'الأمانة والمطالبة خارج القيمة');
});

test('نقل الذهب بين الأماكن مع السجل، والأرشفة فقط بعد البيع الكامل', () => {
  const d = C.blank('SAR');
  const l = Wm.addGoldLot(d, { name: 'ليرة', kind: 'lira', karat: 21, grams: '8', acquisition: 'owned', costKnown: 'no', location: 'البيت' });
  Wm.moveGold(d, l.id, { to: 'صندوق الأمانات', date: '2026-10-01' });
  assert.equal(l.location, 'صندوق الأمانات'); assert.equal(l.moves[0].from, 'البيت');
  assert.throws(() => Wm.setGoldArchived(d, l.id, true), /المباعة بالكامل/);
  Wm.sellGold(d, l.id, { grams: '8', proceeds: '2800', currency: 'SAR' });
  Wm.setGoldArchived(d, l.id, true); assert.equal(l.archived, true);
  Wm.cancelGoldSale(d, d.wealth.gold.sales[0].id); assert.equal(l.archived, false); assert.equal(l.remaining, 8);
});

test('#13 حاسبة الذهب: 25 غ × 350 = 8,750، سعر 24 × النقاء، خصم ورسوم، وأسعار لكل عيار', () => {
  const r = Wm.goldCalc([{ name: 'يدوي', grams: 25, karat: 21, purity: 0.875 }], { prices: { 21: '350' }, currency: 'SAR' });
  assert.equal(r.net, 8750); assert.equal(r.gross, 8750);
  const r24 = Wm.goldCalc([{ name: 'يدوي', grams: 25, karat: 21, purity: 0.875 }], { prices: { 24: '400' }, basis: '24', currency: 'SAR' });
  near(r24.net, 25 * 400 * 0.875);
  const items = [{ name: 'أ', grams: 10, karat: 24, purity: 1 }, { name: 'ب', grams: 20, karat: 21, purity: 0.875 }, { name: 'ج', grams: 5, karat: 18, purity: 0.75 }];
  const m = Wm.goldCalc(items, { prices: { 24: '400', 21: '350' }, currency: 'SAR', discountPct: '2', fees: '50' });
  assert.equal(m.gross, 4000 + 7000); assert.deepEqual(m.missing, ['18'], 'العيار بلا سعر يُذكر ولا يُخمَّن');
  near(m.net, 11000 * 0.98 - 50);
  assert.throws(() => Wm.goldCalc(items, { prices: { 21: '350' } }), /عملة/);
  // أرقام عربية
  assert.equal(Wm.goldCalc([{ name: 'x', grams: 25, karat: 21, purity: 0.875 }], { prices: { 21: '٣٥٠' }, currency: 'YER' }).net, 8750);
});

test('#14 الحاسبة لا تغيّر أي بيانات؛ حفظ التقييم لا يعتمده إلا بطلب صريح ولا يغيّر الكميات أو التكلفة أو الأرصدة', () => {
  const d = C.blank('SAR'); const bank = C.addAccount(d, { name: 'البنك', opening: '10000' });
  const l = Wm.addGoldLot(d, { name: 'سبيكة', kind: 'bar', karat: 24, grams: '10', cost: '4000', currency: 'SAR', accountId: bank.id });
  const before = snap(d);
  Wm.goldCalc(Wm.lotItems(d.wealth.gold.lots), { prices: { 24: '450' }, currency: 'SAR' });
  assert.equal(snap(d), before, 'الحساب وحده لا يمس البيانات');
  const v = Wm.saveGoldValuation(d, { currency: 'SAR', market: 'SA', basis: 'karat', prices: { 24: '450' } });
  assert.equal(v.approved, false); assert.equal(Wm.netWorth(d, rates).parts.gold, 0, 'غير معتمد = لا يدخل ثروتي');
  Wm.setValuationApproved(d, v.id, true); assert.equal(Wm.netWorth(d, rates).parts.gold, 4500);
  assert.equal(l.grams, 10); assert.equal(l.costBasis, 4000); assert.equal(C.balance(d, bank), 6000);
  Wm.deleteGoldValuation(d, v.id); assert.equal(Wm.netWorth(d, rates).parts.gold, 0);
});

test('#15 السعر العالمي لا يُطبَّق على اليمن: لا تقييم تلقائي، والسوق اليمني بعملته وتسميته، ومصدر الاقتراح يُحفظ', () => {
  const d = C.blank('YER');
  d.market = { gold: { usdPerOz: 4166.1, fetchedAt: new Date().toISOString() } };
  Wm.addGoldLot(d, { name: 'شبكة', kind: 'jewelry', karat: 21, grams: '20', acquisition: 'owned', costKnown: 'no' });
  assert.equal(Wm.netWorth(d, rates).parts.gold, 0, 'وجود السعر العالمي لا يقيّم ذهب صنعاء');
  assert.equal(Wm.GOLD_MARKETS['YE-SANAA'].currency, 'YER'); assert.equal(Wm.GOLD_MARKETS['YE-ADEN'].currency, 'YER');
  const v = Wm.saveGoldValuation(d, { currency: 'YER', market: 'YE-SANAA', basis: 'karat', prices: { 21: '٤٥٬٠٠٠' }, approve: true });
  assert.equal(v.marketLabel, 'اليمن — صنعاء'); assert.equal(v.source, 'manual'); assert.equal(v.prices['21'], 45000);
  assert.equal(Wm.goldSummary(d, rates, 'YER').value, 900000);
  const vo = Wm.saveGoldValuation(d, { currency: 'YER', market: 'YE-ADEN', basis: '24', prices: { 24: '1' }, source: 'online' });
  assert.equal(vo.source, 'online', 'الاقتراح العالمي مُعلَّم بمصدره');
});

test('#24 الأرقام العربية والإنجليزية والفواصل تُقرأ بدقة، والصيغ الملتبسة تُرفض بدل قيمة صامتة', () => {
  for (const s of ['2,000,000', '٢٬٠٠٠٬٠٠٠', '2 000 000', '2000000', '٢٠٠٠٠٠٠', '۲۰۰۰۰۰۰']) assert.equal(C.parseAmount(s), 2000000, s);
  assert.equal(C.parseAmount('12.5'), 12.5); assert.equal(C.parseAmount('١٢٫٥'), 12.5);
  assert.ok(!Number.isFinite(C.parseAmount('2.000.000')), 'صيغة ملتبسة لا تُقبل');
  const d = C.blank('SAR');
  assert.throws(() => Wm.addGoldLot(d, { ...base, cost: '2.000.000', currency: 'YER' }));
  assert.equal(Wm.addGoldLot(d, { ...base, grams: '٢٥', cost: '٢٬٠٠٠٬٠٠٠', currency: 'YER' }).cost, 2000000);
});

test('فحوص العملات في مركز السلامة: تحويل يمني↔سعودي بسعر غير منطقي، ومبلغ أصلي × السعر ≠ المبلغ — دون تعديل', () => {
  const d = C.blank('SAR');
  const sar = C.addAccount(d, { name: 'سعودي', opening: '10000' });
  const yer = C.addAccount(d, { name: 'يمني', currency: 'YER', opening: '0' });
  C.addTransfer(d, { from: sar.id, to: yer.id, amount: '1000', toAmount: '140000' }); // صنعاء 140 — سليم
  let codes = C.diagnose(d, { rates }).map((x) => x.code);
  assert.ok(!codes.includes('fx-implausible'));
  C.addTransfer(d, { from: sar.id, to: yer.id, amount: '1000', toAmount: '1000' }); // 1:1 — خطأ إدخال واضح
  const before = snap(d);
  const f = C.diagnose(d, { rates }).filter((x) => x.code === 'fx-implausible');
  assert.equal(f.length, 1); assert.equal(snap(d), before, 'الفحص لا يعدّل');
  const t = C.addTransaction(d, { type: 'expense', amount: '100', currency: 'USD', rate: '3.75', accountId: sar.id, category: 'أخرى' });
  assert.ok(!C.diagnose(d, { rates }).some((x) => x.code === 'fx-mismatch'));
  d.transactions.find((x) => x.id === t.id).amount = 500; // تلف مصطنع
  assert.ok(C.diagnose(d, { rates }).some((x) => x.code === 'fx-mismatch'));
});

test('التقارير: تفصيل بالعملات الأصلية دون تحويل، والإجمالي المحوَّل مُعلَّم كتقدير؛ فروق الصرف ليست دخلًا', () => {
  const d = C.blank('SAR');
  const sar = C.addAccount(d, { name: 'سعودي', opening: '10000' });
  const yer = C.addAccount(d, { name: 'يمني', currency: 'YER', opening: '0' });
  C.addTransaction(d, { type: 'income', amount: '2000000', accountId: yer.id, category: 'راتب', date: '2026-10-05' });
  C.addTransaction(d, { type: 'expense', amount: '100', accountId: sar.id, category: 'أخرى', date: '2026-10-06' });
  C.addTransfer(d, { from: sar.id, to: yer.id, amount: '1000', toAmount: '140000', date: '2026-10-07' });
  const s = C.periodSummary(d, C.monthRange('2026-10'), rates);
  const y = s.byCurrency.find((x) => x.currency === 'YER'), r = s.byCurrency.find((x) => x.currency === 'SAR');
  assert.equal(y.income, 2000000); assert.equal(y.expense, 0); assert.equal(r.expense, 100);
  assert.equal(s.converted, true);
  near(s.income, 2000000 / 535 * 3.75, 0.02, 'الإجمالي تقدير بسعر اليوم');
  assert.ok(s.income < 20000, 'لا يُعرض 2,000,000 ر.ي كريال سعودي');
  assert.equal(y.income + r.income, 2000000, 'التحويل بين الحسابات ليس دخلًا');
});
