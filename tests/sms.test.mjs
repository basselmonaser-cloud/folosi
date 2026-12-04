// 4.2: قراءة رسائل البنوك السعودية
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSms, splitMessages, parseNum } from '../js/bank-sms.js';

const T = '2026-12-04';
const cases = [
  ['الراجحي — شراء مدى', 'شراء عبر نقاط البيع\nبطاقة: **4567;مدى\nمبلغ: 34.00 SAR\nلدى: STARBUCKS RIYADH\nفي: 2026-12-03 01:29', { type: 'expense', amount: 34, merchant: 'STARBUCKS RIYADH', date: '2026-12-03', card: 'مدى ••4567' }],
  ['ائتمانية — Apple Pay', 'شراء عبر نقاط البيع\nبطاقة: **1234;الإئتمانية\nلدى: Jahez\nمبلغ: 12.50 SAR\nفي: 2026/12/04 23:44', { amount: 12.5, merchant: 'Jahez', date: '2026-12-04' }],
  ['الأهلي — إنجليزي', 'PoS Purchase\nCard: *8821\nAmount: SAR 1,245.75\nAt: IKEA RIYADH\nDate: 04/12/2026 13:05', { amount: 1245.75, merchant: 'IKEA RIYADH', date: '2026-12-04' }],
  ['سطر واحد', 'Purchase of SAR 45.00 at NOON.COM on 2026-12-02 using card ****9911', { amount: 45, merchant: 'NOON.COM', date: '2026-12-02', card: '••9911' }],
  ['أرقام عربية وعملة ر.س', 'شراء إنترنت\nمبلغ: ٤٩٫٩٩ ر.س\nلدى: Netflix\nفي: ٢٠٢٦-١٢-٠١', { amount: 49.99, merchant: 'Netflix', date: '2026-12-01' }],
  ['شراء بعملة أجنبية', 'Online Purchase\nAmount: USD 20.00\nAt: OPENAI\nCard: **1111', { amount: 20, currency: 'USD', foreign: true }],
  ['حوالة واردة = دخل', 'حوالة واردة محلية\nمبلغ: 2,500.00 SAR\nمن: أحمد علي\nالى حساب: **3344\nفي: 2026-12-04', { type: 'income', kind: 'in', amount: 2500, merchant: 'أحمد علي' }],
  ['راتب', 'إيداع راتب\nمبلغ: 18,000.00 SAR\nفي: 2026-11-27', { type: 'income', kind: 'salary', amount: 18000, date: '2026-11-27' }],
  ['سحب صراف', 'سحب نقدي من الصراف\nمبلغ: 500 SAR\nبطاقة: **4567;مدى\nفي: 2026-12-04 09:00', { type: 'expense', kind: 'atm', amount: 500 }],
  ['استرداد = دخل', 'استرداد مبلغ\nمبلغ: 120.00 SAR\nلدى: NAMSHI\nفي: 2026-12-04', { type: 'income', kind: 'refund', amount: 120, merchant: 'NAMSHI' }],
  ['الرصيد لا يُقرأ كمبلغ', 'شراء\nالرصيد: 9,000.00 SAR\nمبلغ: 15.00 SAR\nلدى: Uber', { amount: 15, merchant: 'Uber' }],
];
for (const [name, sms, exp] of cases) test(`رسالة: ${name}`, () => {
  const r = parseSms(sms, { today: T });
  assert.ok(r && !r.ignore, JSON.stringify(r));
  for (const [k, v] of Object.entries(exp)) assert.deepEqual(r[k], v, `${k}: ${JSON.stringify(r)}`);
  if (!exp.date) assert.match(r.date, /^\d{4}-\d{2}-\d{2}$/);
});

test('رسائل تُتجاهل: رمز تحقق، عملية مرفوضة، رسالة بلا مبلغ', () => {
  assert.ok(parseSms('رمز التحقق لعملية الشراء: 482916 لا تشاركه مع أحد', { today: T }).ignore);
  assert.equal(parseSms('عملية شراء مرفوضة\nمبلغ: 30.00 SAR\nلدى: X', { today: T }).ignore, 'declined');
  assert.ok(parseSms('عميلنا العزيز نشكرك على استخدام خدماتنا', { today: T }).ignore);
});

test('تقسيم الملف: أسطر الاختصار، أو رسائل ملصوقة مفصولة بسطر فارغ', () => {
  const f = 'folosi-sms|2026-12-04T10:20:00+03:00|شراء | مبلغ: 10 SAR | لدى: Uber\nfolosi,45,Starbucks,Visa,2026-12-04\nfolosi-sms|2026-12-04T11:00:00+03:00|شراء | مبلغ: 20 SAR | لدى: Careem';
  const m = splitMessages(f);
  assert.equal(m.length, 2); assert.equal(parseSms(m[1].raw, { today: T }).merchant, 'Careem');
  const p = splitMessages('شراء\nمبلغ: 5 SAR\nلدى: A\n\nشراء\nمبلغ: 6 SAR\nلدى: B');
  assert.equal(p.length, 2); assert.equal(parseSms(p[1].raw).amount, 6);
  assert.equal(parseNum('1.234,50'), 1234.5); assert.equal(parseNum('١٬٢٣٤٫٥'), 1234.5);
});
