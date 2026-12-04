// فلوسي 4.2 — قراءة رسائل البنوك السعودية (SMS) وتحويلها إلى عمليات مقترحة للمراجعة.
// وحدة نقية بلا واجهة: لا تحفظ شيئًا. المستخدم يراجع كل عملية قبل الحفظ.
// معظم البنوك السعودية تتبع صيغة «حقل: قيمة» (تعميم ساما لتنبيهات مدى)، مثل:
//   شراء عبر نقاط البيع / بطاقة: **1234;مدى / مبلغ: 34.00 SAR / لدى: STARBUCKS / في: 2026-05-07 01:29
// ونقبل الصيغ الإنجليزية (Amount / At / Card / Date) والصيغة المختصرة في سطر واحد.

const AR_DIG = '٠١٢٣٤٥٦٧٨٩', FA_DIG = '۰۱۲۳۴۵۶۷۸۹';
export const latin = (s) => String(s ?? '').replace(/[٠-٩]/g, (c) => AR_DIG.indexOf(c)).replace(/[۰-۹]/g, (c) => FA_DIG.indexOf(c)).replace(/٫/g, '.').replace(/٬/g, ',');
const pad = (n) => String(n).padStart(2, '0');

const CUR = { SAR: 'SAR', 'ر.س': 'SAR', 'رس': 'SAR', 'ريال': 'SAR', 'ر س': 'SAR', USD: 'USD', '$': 'USD', 'دولار': 'USD', EUR: 'EUR', AED: 'AED', 'درهم': 'AED', KWD: 'KWD', BHD: 'BHD', QAR: 'QAR', OMR: 'OMR', EGP: 'EGP', GBP: 'GBP', YER: 'YER', JOD: 'JOD', TRY: 'TRY' };
const CUR_RE = '(SAR|USD|EUR|AED|KWD|BHD|QAR|OMR|EGP|GBP|YER|JOD|TRY|ر\\.?\\s?س|ريال|دولار|درهم|\\$)';

// مبلغ بصيغ مختلفة: 1,234.50 / 1234,50 / ١٬٢٣٤٫٥٠
export function parseNum(s) {
  let x = latin(s).replace(/[^\d.,]/g, ''); if (!/\d/.test(x)) return null;
  const lc = x.lastIndexOf(','), ld = x.lastIndexOf('.');
  if (lc > -1 && ld > -1) x = lc > ld ? x.replace(/\./g, '').replace(',', '.') : x.replace(/,/g, '');
  else if (lc > -1) x = /,\d{1,2}$/.test(x) && x.split(',').length === 2 ? x.replace(',', '.') : x.replace(/,/g, '');
  const n = Number(x); return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}
export function parseDate(s, fallback) {
  s = latin(s || '').trim(); let m;
  if ((m = s.match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/))) return `${m[1]}-${pad(+m[2])}-${pad(+m[3])}`;
  if ((m = s.match(/(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/))) return +m[2] > 12 ? `${m[3]}-${pad(+m[1])}-${pad(+m[2])}` : `${m[3]}-${pad(+m[2])}-${pad(+m[1])}`;
  if ((m = s.match(/\b(\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/))) return `20${m[1]}-${pad(+m[2])}-${pad(+m[3])}`; // 26-05-07
  return fallback || null;
}

// تصنيف نوع الرسالة
const IGNORE = /(رمز|كلمة المرور|otp|one[- ]?time|passcode|verification|تفعيل|activation|عرض خاص|offer)/i;
const KINDS = [
  ['refund', /(استرداد|استرجاع|مرتجع|refund|reversal|reversed|عكس عملية)/i, 'income'],
  ['salary', /(راتب|salary|payroll)/i, 'income'],
  ['in', /(حوالة واردة|تحويل وارد|ايداع|إيداع|وارد|incoming|credit(ed)?\b|deposit|received|استلام)/i, 'income'],
  ['atm', /(سحب|صراف|atm|cash withdrawal|withdrawal)/i, 'expense'],
  ['out', /(حوالة صادرة|تحويل صادر|حوالة محلية|حوالة دولية|صادرة|outgoing|transfer to|تحويل إلى|تحويل الى|sent)/i, 'expense'],
  ['bill', /(سداد|فاتورة|sadad|bill payment|مدفوعات حكومية)/i, 'expense'],
  ['fee', /(رسوم|عمولة|fee|charges)/i, 'expense'],
  ['purchase', /(شراء|مشتريات|نقاط البيع|pos|purchase|apple ?pay|mada pay|online|انترنت|إنترنت|دفع|payment|paid|spent)/i, 'expense'],
];

// قيمة حقل بعد عنوانه: «مبلغ: 34.00 SAR» أو «Amount: SAR 34»
function field(segs, re) {
  for (const s of segs) { const m = s.match(re); if (m && m[1]?.trim()) return m[1].trim(); }
  return '';
}
const L = {
  amount: /^\s*(?:المبلغ|مبلغ|بمبلغ|بقيمة|القيمة|بـ|amount|amt|value)\s*[:：\-]\s*(.+)$/i,
  merchant: /^\s*(?:لدى|لدي|عند|التاجر|المتجر|من عند|at|merchant|to merchant|where)\s*[:：\-]\s*(.+)$/i,
  merchantLoose: /^\s*(?:من|إلى|الى|المستفيد|المرسل|to|from|beneficiary|sender)\s*[:：\-]\s*(.+)$/i,
  card: /^\s*(?:بطاقة|البطاقة|بطاقه|مدى|card|من بطاقة|من حساب|حساب|account|acc)\s*(?:رقم)?\s*[:：\-]?\s*(.+)$/i,
  date: /^\s*(?:في|بتاريخ|التاريخ|تاريخ|date|on|time)\s*[:：\-]?\s*(.+)$/i,
};
const cleanCard = (s) => { const m = latin(s).match(/(\d{4})(?!.*\d{4})/); const label = s.replace(/[*\d;:•xX]+/g, ' ').replace(/\s+/g, ' ').trim(); return m ? `${label ? label + ' ' : ''}••${m[1]}`.trim() : s.slice(0, 40); };
const cleanMerchant = (s) => s.replace(/\s+/g, ' ').replace(/[;|]+.*$/, '').replace(/\s*(في|on|بتاريخ)\s*[:：]?\s*\d.*$/i, '').trim().slice(0, 80);

function amountFrom(text) {
  // «34.00 SAR» أو «SAR 34.00» أو «34 ريال»
  let m = latin(text).match(new RegExp(`${CUR_RE}\\s*([\\d][\\d.,]*)`, 'i')) || null;
  if (m) return { amount: parseNum(m[2]), currency: CUR[m[1].replace(/\s/g, ' ')] || CUR[m[1]] || normCur(m[1]) };
  m = latin(text).match(new RegExp(`([\\d][\\d.,]*)\\s*${CUR_RE}`, 'i'));
  if (m) return { amount: parseNum(m[1]), currency: normCur(m[2]) };
  const n = parseNum(text); return n ? { amount: n, currency: null } : null;
}
function normCur(c) { c = String(c || '').trim(); if (CUR[c]) return CUR[c]; if (/^ر\.?\s?س$/.test(c)) return 'SAR'; return CUR[c.toUpperCase()] || null; }

// يحلل رسالة واحدة. يعيد null إن لم تكن عملية مالية (رمز تحقق، عملية مرفوضة، إعلان…)
export function parseSms(raw, { today } = {}) {
  const text = String(raw || '').replace(/\r/g, '').trim(); if (!text) return null;
  const segs = text.split(/\n|\s\|\s|¦/).map((s) => s.trim()).filter(Boolean);
  if (IGNORE.test(text) && !/(مبلغ|amount|SAR|ريال)/i.test(text)) return { ignore: 'not-financial' };
  if (/(مرفوض|رفض|declined|rejected|failed|غير ناجحة|لم تتم)/i.test(text)) return { ignore: 'declined' };
  if (/(رمز التحقق|رمز الدخول|كلمة المرور لمرة|otp|one[- ]?time password|verification code)/i.test(text)) return { ignore: 'otp' };
  let kind = 'purchase', type = 'expense';
  for (const [k, re, t] of KINDS) if (re.test(segs[0] || '') || re.test(text.slice(0, 60))) { kind = k; type = t; break; }
  // المبلغ: من حقل «مبلغ» أولًا، وإلا أول مبلغ مع عملة في النص (وليس «الرصيد»)
  let a = null; const af = field(segs, L.amount);
  if (af) a = amountFrom(af);
  if (!a?.amount) { const noBal = segs.filter((s) => !/(رصيد|الرصيد|balance|avail)/i.test(s)).join(' \n '); a = amountFrom(noBal.match(new RegExp(`(${CUR_RE}\\s*[\\d][\\d.,]*|[\\d][\\d.,]*\\s*${CUR_RE})`, 'i'))?.[0] || ''); }
  if (!a?.amount) return { ignore: 'no-amount' };
  let merchant = field(segs, L.merchant);
  if (!merchant) { // صيغة سطر واحد: «Purchase of SAR 45 at STARBUCKS on …» / «شراء بمبلغ 45 ريال من STARBUCKS»
    const m = text.match(/\b(?:at|لدى|عند)\s+([^\n|]+?)(?:\s+(?:on|في|بتاريخ|using|via|بطاقة|card)\b|[\n|]|$)/i);
    if (m) merchant = m[1];
  }
  if (!merchant && (kind === 'in' || kind === 'out' || kind === 'salary')) merchant = field(segs, L.merchantLoose);
  merchant = cleanMerchant(merchant || '');
  const card = cleanCard(field(segs, L.card) || (text.match(/(?:\*{2,}|x{2,}|••)\s?(\d{4})/i) ? '••' + text.match(/(?:\*{2,}|x{2,}|••)\s?(\d{4})/i)[1] : ''));
  const date = parseDate(field(segs, L.date) || text, today);
  return { kind, type, amount: a.amount, currency: a.currency || 'SAR', merchant, card, date, foreign: !!a.currency && a.currency !== 'SAR' };
}

// يقسم نص الملف/اللصق إلى رسائل. يدعم:
//  1) أسطر الاختصار: «folosi-sms|2026-12-04T10:20:00+03:00|نص الرسالة بأسطر مفصولة بـ |»
//  2) رسائل ملصوقة كما هي، مفصولة بسطر فارغ
export function splitMessages(text) {
  const t = String(text || '').replace(/\r/g, '');
  const out = [];
  const lines = t.split('\n');
  if (lines.some((l) => /^\s*folosi-sms\s*[|;]/i.test(l))) {
    for (const l of lines) {
      const m = l.match(/^\s*folosi-sms\s*[|;]\s*([^|;]*)[|;](.*)$/i); if (!m) continue;
      out.push({ raw: m[2].trim(), stamp: m[1].trim(), line: l.trim() });
    }
    return out;
  }
  for (const block of t.split(/\n\s*\n/)) { const b = block.trim(); if (b && !/^\s*folosi\s*[,;|\t]/i.test(b)) out.push({ raw: b, stamp: '', line: b }); }
  return out;
}
