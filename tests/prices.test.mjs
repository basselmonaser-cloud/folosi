// اختبارات مزودي الأسعار بمحاكاة الشبكة — لا اتصال حقيقي
import test from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../js/prices.js';

const res = (body, status = 200) => async () => ({ ok: status < 400, status, json: async () => body });
const fail = async () => { throw new TypeError('network'); };

test('الذهب: سعر صالح يُحفظ مع مصدره ووقته', async () => {
  const r = await P.refreshMetals({}, { fetchImpl: async (u) => ({ ok: true, status: 200, json: async () => (u.includes('XAU') ? { price: 4173.3, currency: 'USD', updatedAt: '2026-10-16T11:58:07Z' } : { price: 52.1, currency: 'USD' }) }) });
  assert.ok(r.ok); assert.equal(r.market.gold.usdPerOz, 4173.3); assert.equal(r.market.gold.source, 'gold-api'); assert.ok(r.market.gold.fetchedAt);
  assert.equal(r.market.silver.usdPerOz, 52.1);
});

test('فشل المزود أو انقطاع الشبكة لا يحذف آخر سعر صالح ولا يختلق سعرًا', async () => {
  const old = { gold: { usdPerOz: 4000, fetchedAt: '2026-10-10T00:00:00Z' } };
  for (const f of [fail, res({ error: 'x' }, 500), res({ price: 3 }), res({ price: 99999 })]) {
    const r = await P.refreshMetals(old, { fetchImpl: f });
    assert.equal(r.ok, false); assert.equal(r.market.gold.usdPerOz, 4000); assert.ok(r.market.goldError.reason);
  }
});

test('مهلة الاتصال: لا تعليق دائم', async () => {
  const hang = (u, { signal }) => new Promise((_, rej) => signal.addEventListener('abort', () => rej(Object.assign(new Error('a'), { name: 'AbortError' }))));
  const r = await P.fetchMetal('XAU', { fetchImpl: hang, timeoutMs: 50 });
  assert.equal(r.reason, 'timeout');
});

test('حالة السعر: محدّث/قديم/غير موجود', () => {
  const now = Date.parse('2026-10-17T12:00:00Z');
  assert.equal(P.priceStatus(null).state, 'none');
  assert.equal(P.priceStatus({ usdPerOz: 1, fetchedAt: '2026-10-17T10:00:00Z' }, { now }).state, 'fresh');
  assert.equal(P.priceStatus({ usdPerOz: 1, fetchedAt: '2026-10-16T10:00:00Z' }, { now }).state, 'stale');
});

test('الأسهم: الرابط يميز السوق (MIC)، والمفتاح مطلوب، والأخطاء مفهومة', async () => {
  const sec = { id: 's', symbol: '2222', exchange: 'XSAU', currency: 'SAR' };
  assert.match(P.quoteURL(sec, 'K'), /symbol=2222&apikey=K&mic_code=XSAU/);
  assert.equal((await P.fetchQuote(sec, '')).reason, 'no-key');
  const e = await P.fetchQuote(sec, 'K', { fetchImpl: res({ status: 'error', code: 403, message: 'x' }, 200) });
  assert.match(e.message, /اشتراك/);
  const ok = await P.fetchQuote({ ...sec, symbol: 'AAPL', exchange: 'XNAS', currency: 'USD' }, 'K', { fetchImpl: res({ close: '231.5', currency: 'USD', datetime: '2026-10-16', is_market_open: false }) });
  assert.equal(ok.quote.price, 231.5); assert.equal(ok.quote.delayed, true);
  const cur = await P.fetchQuote(sec, 'K', { fetchImpl: res({ close: '27', currency: 'USD' }) });
  assert.equal(cur.reason, 'currency', 'عملة لا تطابق = لا يُعتمد');
});

test('تحديث عدة أسهم: الأقدم أولًا، بحد 8، والفشل لا يحذف السعر القديم', async () => {
  const secs = Array.from({ length: 10 }, (_, i) => ({ id: 's' + i, symbol: 'S' + i, exchange: 'XNAS', currency: 'USD' }));
  const market = { quotes: { s0: { price: 5, fetchedAt: '2026-10-17' } } };
  let calls = 0;
  const r = await P.refreshQuotes(market, secs, 'K', { fetchImpl: async (u) => { calls++; return u.includes('S1&') ? { ok: false, status: 500, json: async () => ({}) } : { ok: true, status: 200, json: async () => ({ close: '10', currency: 'USD' }) }; } });
  assert.equal(calls, 8); assert.equal(r.tried, 8);
  assert.ok(!('s0' in r.market.quoteErrors)); assert.ok(r.market.quoteErrors.s1);
  assert.equal(r.market.quotes.s0.price, 5, 's0 الأحدث لم يُطلب هذه المرة وبقي سعره');
});
