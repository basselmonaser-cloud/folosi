// اختبارات ثروتي — الذهب والأسهم والاستثمارات وصافي الثروة والزكاة (4.0)
import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../js/core.js';
import * as Wm from '../js/wealth.js';

const rates = { perUSD: { USD: 1, SAR: 3.75, YER: 535, EUR: 0.9 }, manual: {} };
const near = (a, b, eps = 0.011) => assert.ok(Math.abs(a - b) <= eps, `${a} ≈ ${b}`);
function setup() {
  const d = C.blank('SAR');
  const bank = C.addAccount(d, { name: 'البنك', type: 'bank', opening: '100000' });
  const cash = C.addAccount(d, { name: 'كاش', type: 'cash', opening: '5000' });
  const usd = C.addAccount(d, { name: 'دولار', type: 'bank', currency: 'USD', opening: '10000' });
  d.market = { gold: { usdPerOz: 3110.34768, fetchedAt: new Date().toISOString(), source: 'test' } }; // = 100$ للجرام الخالص
  return { d, bank, cash, usd };
}
const nw = (d) => Wm.netWorth(d, rates).net;

test('سعر الجرام: أونصة تروي = 31.1034768 غ، والنقاء حسب العيار', () => {
  const { d } = setup();
  assert.equal(Wm.OZ, 31.1034768);
  near(Wm.gramPrice(d.market, 'USD', rates), 100);
  near(Wm.gramPrice(d.market, 'SAR', rates, 21 / 24), 328.125);
  assert.equal(Wm.gramPrice({}, 'SAR', rates), null, 'لا سعر = لا قيمة (لا اختلاق)');
  assert.equal(Wm.purityOf({ karat: 'custom', purity: '875' }), 0.875);
  assert.equal(Wm.purityOf({ karat: 'custom', purity: '0.999' }), 0.999);
  assert.throws(() => Wm.purityOf({ karat: 'custom', purity: '1.5' }));
});

test('شراء ذهب من البنك: خصم واحد، لا مصروف في التقارير، وصافي الثروة يتغير بالمصنعية فقط', () => {
  const { d, bank } = setup();
  const before = nw(d);
  // 10 غ عيار 24 بسعر السوق 3750 + مصنعية 150
  const lot = Wm.addGoldLot(d, { name: 'سبيكة', kind: 'bar', karat: 24, grams: '10', cost: '3750', making: '150', currency: 'SAR', accountId: bank.id, date: '2026-10-01' });
  assert.equal(C.balance(d, bank), 100000 - 3900);
  assert.equal(d.transactions.length, 1); assert.ok(d.transactions[0].excludeFromReports); assert.equal(d.transactions[0].link.kind, 'gold');
  const g = Wm.goldSummary(d, rates);
  assert.equal(g.grams, 10); assert.equal(g.valued, false); assert.equal(g.value, null, 'لا تقييم تلقائي');
  near(nw(d), before - 3900, 0.02); assert.equal(Wm.netWorth(d, rates).partial, true, 'صافي الثروة جزئي والذهب غير مقيم');
  Wm.saveGoldValuation(d, { currency: 'SAR', market: 'SA', basis: 'karat', prices: { 24: '375' }, approve: true });
  near(nw(d), before - 150, 0.02); assert.equal(Wm.netWorth(d, rates).partial, false);
  assert.throws(() => C.deleteTransaction(d, lot.txId), /ثروتي/, 'حذف حركة الأصل من سجل العمليات ممنوع');
  const s = C.periodSummary(d, { from: '2026-01-01', to: '2026-12-31' }, rates);
  assert.equal(s.expense || 0, 0);
});

test('بيع جزء من الذهب: المتبقي والربح المحقق، وإلغاء البيع يعيد كل شيء', () => {
  const { d, bank } = setup();
  const lot = Wm.addGoldLot(d, { name: 'مشغولات', kind: 'jewelry', karat: 21, grams: '20', cost: '6000', making: '400', currency: 'SAR', accountId: bank.id });
  const sale = Wm.sellGold(d, lot.id, { grams: '5', proceeds: '1700', fees: '20', currency: 'SAR', accountId: bank.id });
  assert.equal(lot.remaining, 15); near(sale.costPart, 1600); near(sale.realized, 80);
  assert.equal(C.balance(d, bank), 100000 - 6400 + 1680);
  assert.throws(() => Wm.sellGold(d, lot.id, { grams: '16', proceeds: '1' }), /أكبر من المتبقي/);
  Wm.cancelGoldSale(d, sale.id);
  assert.equal(lot.remaining, 20); assert.equal(C.balance(d, bank), 100000 - 6400); assert.equal(d.transactions.length, 1);
});

test('ذهب مملوك سابقًا بتكلفة مجهولة: لا يُخصم من أي حساب، ويدخل الثروة فقط بتقييم معتمد', () => {
  const { d } = setup();
  const before = nw(d);
  const lot = Wm.addGoldLot(d, { name: 'ذهب الوالدة', kind: 'jewelry', karat: 18, grams: '40', acquisition: 'owned', costKnown: 'no' });
  assert.equal(lot.costBasis, null); assert.equal(d.transactions.length, 0);
  assert.equal(nw(d), before, 'غير مقيم = لا يُضاف');
  Wm.saveGoldValuation(d, { currency: 'SAR', market: 'SA', basis: '24', prices: { 24: '375' }, discountPct: '10', approve: true });
  const g = Wm.goldSummary(d, rates);
  near(g.value, 40 * 0.75 * 375 * 0.9); near(nw(d) - before, g.value, 0.02);
  const s = Wm.sellGold(d, lot.id, { grams: '10', proceeds: '2500', currency: 'SAR' });
  assert.equal(s.realized, null, 'لا ربح محقق مع تكلفة مجهولة');
});

test('تغيّر السعر العالمي لا يغيّر شيئًا؛ تقييم جديد يغيّر القيمة فقط لا الأرصدة ولا التكلفة', () => {
  const { d, bank } = setup();
  const lot = Wm.addGoldLot(d, { name: 'ليرة', kind: 'lira', karat: 21, grams: '8', cost: '2600', currency: 'SAR', accountId: bank.id });
  const b1 = C.balance(d, bank), n1 = nw(d);
  d.market.gold.usdPerOz *= 1.1;
  assert.equal(nw(d), n1, 'السعر العالمي لا يدخل تلقائيًا');
  Wm.saveGoldValuation(d, { currency: 'SAR', market: 'SA', basis: 'karat', prices: { 21: '330' }, approve: true });
  const v1 = Wm.goldSummary(d, rates).value;
  Wm.saveGoldValuation(d, { currency: 'SAR', market: 'SA', basis: 'karat', prices: { 21: '363' }, approve: true });
  near(Wm.goldSummary(d, rates).value - v1, 8 * 33);
  assert.equal(C.balance(d, bank), b1); assert.equal(lot.costBasis, 2600); assert.equal(lot.currency, 'SAR');
});

test('حذف قطعة ذهب لها حركات: يجب اختيار مصير الحركات', () => {
  const { d, bank } = setup();
  const lot = Wm.addGoldLot(d, { name: 'سبيكة', kind: 'bar', karat: 24, grams: '5', cost: '1900', currency: 'SAR', accountId: bank.id });
  Wm.sellGold(d, lot.id, { grams: '2', proceeds: '800', currency: 'SAR', accountId: bank.id });
  assert.throws(() => Wm.deleteGoldLot(d, lot.id), /مصير/);
  const b = C.balance(d, bank);
  const k = JSON.parse(JSON.stringify(d)); Wm.deleteGoldLot(k, lot.id, { mode: 'keep' }); assert.equal(C.balance(k, bank.id), b); assert.ok(k.transactions.every((t) => !t.link));
  Wm.deleteGoldLot(d, lot.id, { mode: 'reverse' }); assert.equal(C.balance(d, bank), 100000);
});

test('الأسهم: شراءان ومتوسط تكلفة، بيع جزئي وربح محقق، توزيعات دخل، تقسيم، ومنع البيع فوق الكمية', () => {
  const { d, bank } = setup();
  const pf = Wm.addPortfolio(d, { name: 'محفظة الراجحي', broker: 'الراجحي المالية' });
  const aramco = Wm.addSecurity(d, { symbol: '2222', exchange: 'XSAU', name: 'أرامكو' });
  assert.equal(aramco.currency, 'SAR');
  assert.equal(Wm.addSecurity(d, { symbol: '2222', exchange: 'XSAU' }).id, aramco.id, 'نفس الرمز والسوق = نفس الورقة');
  assert.notEqual(Wm.addSecurity(d, { symbol: '2222', exchange: 'XDFM', name: 'آخر' }).id, aramco.id, 'نفس الرمز في سوق آخر = ورقة مختلفة');
  Wm.addTrade(d, { type: 'buy', portfolioId: pf.id, securityId: aramco.id, qty: '100', price: '28', fees: '10', accountId: bank.id, date: '2026-01-10' });
  Wm.addTrade(d, { type: 'buy', portfolioId: pf.id, securityId: aramco.id, qty: '100', price: '30', fees: '10', accountId: bank.id, date: '2026-02-10' });
  assert.equal(C.balance(d, bank), 100000 - 2810 - 3010);
  let h = Wm.replayHoldings(d).holdings[0];
  assert.equal(h.qty, 200); near(h.cost, 5820);
  const sell = Wm.addTrade(d, { type: 'sell', portfolioId: pf.id, securityId: aramco.id, qty: '120', price: '32', fees: '5', accountId: bank.id, date: '2026-03-10' });
  h = Wm.replayHoldings(d).holdings[0];
  near(h.realized, 120 * 32 - 5 - 120 * 29.1); assert.equal(h.qty, 80);
  assert.throws(() => Wm.addTrade(d, { type: 'sell', portfolioId: pf.id, securityId: aramco.id, qty: '81', price: '30', date: '2026-04-01' }), /الكمية المملوكة/);
  assert.throws(() => Wm.addTrade(d, { type: 'sell', portfolioId: pf.id, securityId: aramco.id, qty: '120', price: '30', date: '2026-01-15' }), /الكمية المملوكة/, 'التاريخ مهم: في 15 يناير المملوك 100');
  Wm.addTrade(d, { type: 'dividend', portfolioId: pf.id, securityId: aramco.id, amount: '75', accountId: bank.id, date: '2026-04-01' });
  const rep = C.periodSummary(d, { from: '2026-01-01', to: '2026-12-31' }, rates);
  assert.equal(rep.income, 75, 'التوزيعات فقط دخل؛ البيع والشراء خارج التقارير'); assert.equal(rep.expense || 0, 0);
  Wm.addTrade(d, { type: 'split', portfolioId: pf.id, securityId: aramco.id, ratio: '2', date: '2026-05-01' });
  h = Wm.replayHoldings(d).holdings[0];
  assert.equal(h.qty, 160); near(h.cost, 80 * 29.1);
  const nTx = d.transactions.length;
  assert.throws(() => Wm.deleteTrade(d, d.wealth.trades[0].id), /تعتمد عليها/);
  assert.equal(d.transactions.length, nTx, 'الرفض لا يغيّر شيئًا');
  Wm.deleteTrade(d, sell.id); assert.equal(Wm.replayHoldings(d).holdings[0].qty, 400);
  assert.equal(d.wealth.trades.filter((t) => t.type === 'buy').length, 2);
});

test('سهم أمريكي من حساب بالريال: يجب إدخال المبلغ المدفوع فعلًا، والقيمة بالسعر اليدوي أو السوقي', () => {
  const { d, bank, usd } = setup();
  const pf = Wm.addPortfolio(d, { name: 'دولية' });
  const aapl = Wm.addSecurity(d, { symbol: 'aapl', exchange: 'XNAS', name: 'Apple' });
  assert.equal(aapl.symbol, 'AAPL'); assert.equal(aapl.currency, 'USD');
  assert.throws(() => Wm.addTrade(d, { type: 'buy', portfolioId: pf.id, securityId: aapl.id, qty: '10', price: '200', accountId: bank.id }), /بعملة SAR/);
  assert.equal(d.wealth.trades.length, 0, 'العملية المرفوضة لا تترك أثرًا');
  Wm.addTrade(d, { type: 'buy', portfolioId: pf.id, securityId: aapl.id, qty: '10', price: '200', accountId: bank.id, cash: '7520' });
  assert.equal(C.balance(d, bank), 100000 - 7520);
  let s = Wm.securitiesSummary(d, rates);
  assert.equal(s.unpriced.length, 1, 'بلا سعر: لا قيمة مختلقة'); assert.equal(s.stocksValue, 0);
  Wm.setManualPrice(d, aapl.id, { price: '210', date: '2026-10-16' });
  s = Wm.securitiesSummary(d, rates);
  near(s.stocksValue, 2100 * 3.75); assert.equal(s.rows[0].quote.kind, 'manual');
  d.market.quotes = { [aapl.id]: { price: 220, asOf: '2026-10-17', fetchedAt: new Date().toISOString(), source: 'Twelve Data', delayed: true } };
  s = Wm.securitiesSummary(d, rates);
  assert.equal(s.rows[0].quote.kind, 'market'); near(s.stocksValue, 2200 * 3.75);
  // تحويل بين المحافظ لا يغيّر القيمة
  const pf2 = Wm.addPortfolio(d, { name: 'ثانية' });
  const v0 = nw(d);
  Wm.addTrade(d, { type: 'transfer', portfolioId: pf.id, toPortfolioId: pf2.id, securityId: aapl.id, qty: '4' });
  near(nw(d), v0); assert.equal(Wm.replayHoldings(d).holdings.find((h) => h.portfolioId === pf2.id).qty, 4);
  assert.ok(usd);
});

test('الاستثمارات الأخرى: رأس مال، تقييم يدوي موثق، أرباح موزعة، سحب، وقيمة تقديرية بلا تقييم', () => {
  const { d, bank } = setup();
  const inv = Wm.addInvestment(d, { name: 'شراكة مقهى', kind: 'partnership', ownership: '25', capital: '50000', accountId: bank.id, start: '2026-01-01' });
  assert.equal(C.balance(d, bank), 50000);
  let st = Wm.investmentStats(inv);
  assert.equal(st.estimated, true); assert.equal(st.value, 50000);
  Wm.addInvestmentEvent(d, inv.id, { type: 'valuation', amount: '60000', date: '2026-09-30', note: 'تقييم الشركاء' });
  Wm.addInvestmentEvent(d, inv.id, { type: 'distribution', amount: '3000', accountId: bank.id, date: '2026-10-01' });
  st = Wm.investmentStats(inv);
  assert.equal(st.estimated, false); assert.equal(st.unrealized, 10000); assert.equal(st.distributed, 3000); assert.equal(st.totalReturn, 13000);
  assert.throws(() => Wm.addInvestmentEvent(d, inv.id, { type: 'withdrawal', amount: '60000' }), /أكبر من رأس المال/);
  const rep = C.periodSummary(d, { from: '2026-01-01', to: '2026-12-31' }, rates);
  assert.equal(rep.income, 3000); assert.equal(rep.expense || 0, 0);
});

test('صافي الثروة: لا ازدواج — التحويل الداخلي والشراء بسعر السوق وأرشفة دين مسدد لا تغيّره، والأهداف لا تُضاف', () => {
  const { d, bank, cash } = setup();
  const base = nw(d);
  C.addTransfer(d, { from: bank.id, to: cash.id, amount: '1000' }); near(nw(d), base);
  const pf = Wm.addPortfolio(d, { name: 'م' }), sec = Wm.addSecurity(d, { symbol: '1120', exchange: 'XSAU', name: 'الراجحي' });
  Wm.setManualPrice(d, sec.id, { price: '90' });
  Wm.addTrade(d, { type: 'buy', portfolioId: pf.id, securityId: sec.id, qty: '10', price: '90', accountId: bank.id }); near(nw(d), base, 0.02);
  const o = C.addObligation(d, { type: 'debt', origin: 'old', party: 'خالد', amount: '400' });
  const afterDebt = nw(d); near(afterDebt, base - 400, 0.02);
  C.addPayment(d, 'obligation', o.id, { amount: '400', accountId: bank.id }); near(nw(d), afterDebt, 0.02);
  C.setArchived(d, 'obligation', o.id, true); near(nw(d), afterDebt, 0.02);
  C.addGoal(d, { name: 'طوارئ', target: '10000', saved: '5000' }); near(nw(d), afterDebt, 0.02);
  const parts = Wm.netWorth(d, rates).parts;
  assert.equal(parts.stocks, 900); assert.equal(parts.liabilities, 0);
});

test('الزكاة تقديرية: النصاب بالذهب، استثناء المشغولات حسب الإعداد، وخصم الديون', () => {
  const { d } = setup();
  Wm.addGoldLot(d, { name: 'سبيكة', kind: 'bar', karat: 24, grams: '100', acquisition: 'owned', costKnown: 'no' });
  Wm.addGoldLot(d, { name: 'طقم', kind: 'jewelry', karat: 21, grams: '50', acquisition: 'owned', costKnown: 'no' });
  C.addObligation(d, { type: 'debt', origin: 'old', party: 'قسط', amount: '5000', due: '2026-11-01' });
  const z0 = Wm.zakatEstimate(d, { hawlDate: '2025-01-01' }, rates);
  assert.equal(z0.unvaluedGold, 2, 'بلا تقييم: الذهب لا يُحسب تلقائيًا'); assert.equal(z0.nisab, null);
  Wm.saveGoldValuation(d, { currency: 'SAR', market: 'SA', basis: '24', prices: { 24: '375' }, approve: true });
  const z = Wm.zakatEstimate(d, { hawlDate: '2025-01-01' }, rates);
  near(z.nisab, 85 * 375); assert.equal(z.nisabSource, 'valuation');
  const zm = Wm.zakatEstimate(d, { hawlDate: '2025-01-01', goldPricing: 'manual', manualGold: { currency: 'SAR', basis: 'karat', prices: { 24: 400, 21: 350 } }, nisabPrice: 380 }, rates);
  near(zm.nisab, 85 * 380); assert.equal(zm.nisabSource, 'manual'); near(zm.lines.find((l) => l.label.includes('سبيكة')).amount, 40000);
  const jewel = z.lines.find((l) => l.label.includes('طقم')); assert.equal(jewel.included, false);
  const liquidity = 105000 + 10000 * 3.75; // البنك + كاش + دولار
  near(z.base, liquidity + 100 * 375 - 5000, 0.05);
  near(z.due, z.base * 0.025, 0.05); assert.equal(z.hawlDone, true);
  const z2 = Wm.zakatEstimate(d, { jewelry: 'include', debts: 'none' }, rates);
  near(z2.base - z.base, 50 * 0.875 * 375 + 5000, 0.05);
});

test('سلامة بيانات الثروة: كمية ذهب غير متطابقة، بيع أسهم يتجاوز الكمية، وحركة يتيمة', () => {
  const { d, bank } = setup();
  const lot = Wm.addGoldLot(d, { name: 'س', kind: 'bar', karat: 24, grams: '10', cost: '3000', currency: 'SAR', accountId: bank.id });
  lot.remaining = 7; // تلف مصطنع
  const pf = Wm.addPortfolio(d, { name: 'م' }), sec = Wm.addSecurity(d, { symbol: 'X', exchange: 'XNAS' });
  d.wealth.trades.push({ id: 't', type: 'sell', portfolioId: pf.id, securityId: sec.id, qty: 5, price: 1, fees: 0, date: '2026-01-01', created: 1 });
  d.transactions.push({ id: 'o', type: 'expense', amount: 5, currency: 'SAR', accountId: bank.id, category: 'شراء ذهب', date: '2026-01-01', link: { kind: 'gold', id: 'gone' }, excludeFromReports: true });
  const f = Wm.diagnoseWealth(d, rates), codes = f.map((x) => x.code);
  assert.ok(codes.includes('gold-qty')); assert.ok(codes.includes('stock-qty')); assert.ok(codes.includes('asset-orphan'));
  Wm.FIXERS['gold-recalc'](d, f.find((x) => x.code === 'gold-qty').fix); assert.equal(lot.remaining, 10);
  assert.equal(C.diagnose(d).filter((x) => x.code === 'orphan-link').length, 0, 'فحص الديون لا يخلط روابط الأصول');
});

test('التراجع يشمل عمليات الأصول كوحدة واحدة (شراء من البنك)', () => {
  const { d, bank } = setup();
  let h = C.emptyHistory();
  const before = JSON.stringify(d);
  Wm.addGoldLot(d, { name: 'سبيكة', kind: 'bar', karat: 24, grams: '10', cost: '3750', currency: 'SAR', accountId: bank.id });
  h = C.recordHistory(h, 'شراء ذهب', before, d);
  d.market.gold.usdPerOz = 4000; // تحديث سعر بعد العملية لا يمنع التراجع
  const r = C.undoHistory(h, d);
  assert.ok(r.ok); assert.equal(r.data.wealth.gold.lots.length, 0); assert.equal(r.data.transactions.length, 0); assert.equal(C.balance(r.data, bank.id), 100000);
  assert.equal(r.data.market.gold.usdPerOz, 4000);
});

test('دمج حساب ينقل مراجع الأصول أيضًا', () => {
  const { d, bank } = setup();
  const b2 = C.addAccount(d, { name: 'بنك2', opening: '0' });
  const lot = Wm.addGoldLot(d, { name: 'س', kind: 'bar', karat: 24, grams: '1', cost: '375', currency: 'SAR', accountId: b2.id });
  C.deleteAccount(d, b2.id, { mode: 'merge', targetId: bank.id });
  assert.equal(lot.accountId, bank.id); assert.equal(d.transactions[0].accountId, bank.id);
});

test('خصائص ثابتة للثروة: تسلسل عشوائي (مع عمليات مرفوضة) يحافظ على الكميات والروابط والذرية وعدم الازدواج', () => {
  let seed = 11; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let run = 0; run < 25; run++) {
    const { d, bank, cash } = setup();
    const pf = Wm.addPortfolio(d, { name: 'م' }), pf2 = Wm.addPortfolio(d, { name: 'م2' });
    const sec = Wm.addSecurity(d, { symbol: 'X' + run, exchange: 'XSAU', name: 'x' }); Wm.setManualPrice(d, sec.id, { price: '10' });
    Wm.saveGoldValuation(d, { currency: 'SAR', market: 'SA', basis: 'karat', prices: { 24: '375' }, approve: true });
    const pick = (a) => a[Math.floor(rnd() * a.length)];
    for (let i = 0; i < 40; i++) {
      const before = JSON.stringify(d), nwBefore = nw(d);
      const amt = String(1 + Math.floor(rnd() * 50));
      try {
        const r = rnd();
        if (r < 0.2) { // شراء ذهب بسعر السوق تمامًا ← صافي الثروة لا يتغير
          const g = 1 + Math.floor(rnd() * 5);
          Wm.addGoldLot(d, { name: 'ذ' + i, kind: 'bar', karat: 24, grams: String(g), cost: String(g * 375), currency: 'SAR', accountId: pick([bank.id, cash.id]) });
          near(nw(d), nwBefore, 0.05);
        } else if (r < 0.35 && d.wealth.gold.lots.length) { const l = pick(d.wealth.gold.lots); Wm.sellGold(d, l.id, { grams: String(1 + Math.floor(rnd() * 6)), proceeds: amt, currency: 'SAR', accountId: bank.id }); }
        else if (r < 0.5) { const q = 1 + Math.floor(rnd() * 20); Wm.addTrade(d, { type: 'buy', portfolioId: pf.id, securityId: sec.id, qty: String(q), price: '10', accountId: bank.id, date: '2026-0' + (1 + Math.floor(rnd() * 9)) + '-10' }); near(nw(d), nwBefore, 0.05); }
        else if (r < 0.65) Wm.addTrade(d, { type: 'sell', portfolioId: pick([pf.id, pf2.id]), securityId: sec.id, qty: String(1 + Math.floor(rnd() * 30)), price: '10', accountId: bank.id, date: '2026-0' + (1 + Math.floor(rnd() * 9)) + '-15' });
        else if (r < 0.72) { Wm.addTrade(d, { type: 'transfer', portfolioId: pf.id, toPortfolioId: pf2.id, securityId: sec.id, qty: String(1 + Math.floor(rnd() * 10)), date: '2026-09-28' }); near(nw(d), nwBefore, 0.05); }
        else if (r < 0.8 && d.wealth.trades.length) Wm.deleteTrade(d, pick(d.wealth.trades).id);
        else if (r < 0.88 && d.wealth.gold.sales.length) Wm.cancelGoldSale(d, pick(d.wealth.gold.sales).id);
        else if (r < 0.94) { const a = pick([bank, cash]), b2 = a === bank ? cash : bank; C.addTransfer(d, { from: a.id, to: b2.id, amount: amt }); near(nw(d), nwBefore, 0.01); }
        else if (d.wealth.gold.lots.length) Wm.deleteGoldLot(d, pick(d.wealth.gold.lots).id, { mode: pick(['keep', 'reverse', undefined]) });
      } catch (e) {
        if (!(e instanceof C.ValidationError)) throw e;
        assert.equal(JSON.stringify(d), before, 'عملية مرفوضة لا تترك أي أثر');
      }
      for (const l of d.wealth.gold.lots) { const sold = d.wealth.gold.sales.filter((s) => s.lotId === l.id).reduce((s, x) => s + x.grams, 0); assert.ok(Math.abs(l.grams - sold - l.remaining) < 1e-6 && l.remaining >= 0); }
      const { holdings, problems } = Wm.replayHoldings(d, { strict: false });
      assert.equal(problems.length, 0); assert.ok(holdings.every((h) => h.qty >= -1e-9));
      for (const t of d.transactions) if (t.link) assert.ok({ gold: () => d.wealth.gold.lots.some((l) => l.id === t.link.id), 'gold-sale': () => d.wealth.gold.sales.some((s) => s.id === t.link.id), trade: () => d.wealth.trades.some((x) => x.id === t.link.id) }[t.link.kind](), 'كل حركة مرتبطة تشير لأصل موجود');
      assert.equal(Wm.diagnoseWealth(d, rates).filter((x) => x.severity === 'error').length, 0);
    }
  }
});
