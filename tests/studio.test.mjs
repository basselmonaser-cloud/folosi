// 4.1 «الاستوديو»: حقل التاجر اختياري ولا يغيّر شكل البيانات القديمة
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as C from '../js/core.js';

test('التاجر حقل اختياري: يُحفظ إن وُجد فقط، والعمليات القديمة لا تتغير', () => {
  const d = C.blank('SAR'); const a = C.addAccount(d, { name: 'بنك', opening: '100' });
  const t0 = C.addTransaction(d, { type: 'expense', amount: '10', accountId: a.id, category: 'أخرى' });
  assert.equal('merchant' in t0, false, 'لا حقل جديد إن لم يُكتب تاجر');
  const t1 = C.addTransaction(d, { type: 'expense', amount: '45.5', accountId: a.id, category: 'مطاعم وتوصيل', merchant: '  Starbucks  ' });
  assert.equal(t1.merchant, 'Starbucks');
  C.updateTransaction(d, t1.id, { type: 'expense', amount: '50', accountId: a.id, category: 'مطاعم وتوصيل' });
  assert.equal(d.transactions[1].merchant, 'Starbucks', 'تعديل من النموذج العادي لا يمسح التاجر');
  assert.equal(C.balance(d, a), 40);
  const up = C.upgrade(JSON.parse(JSON.stringify(d)));
  assert.deepEqual(up.transactions, d.transactions, 'الترقية لا تمس العمليات');
  assert.deepEqual(C.upgrade(JSON.parse(JSON.stringify(up))), up, 'الترقية ثابتة');
  assert.equal(C.APP_VERSION, '4.10.0');
});

test('تصدير CSV: عمود التاجر في النهاية دون تغيير ترتيب الأعمدة القديمة', () => {
  const d = C.blank('SAR'); const a = C.addAccount(d, { name: 'بنك', opening: '0' });
  C.addTransaction(d, { type: 'income', amount: '1000', accountId: a.id, category: 'راتب' });
  C.addTransaction(d, { type: 'expense', amount: '12.5', accountId: a.id, category: 'مواصلات', merchant: '=UBER' });
  const lines = C.toCSV(d).replace(/^﻿/, '').split('\r\n');
  assert.equal(lines[0], '"التاريخ","النوع","الحساب","التصنيف","المبلغ","العملة","المبلغ الأصلي","العملة الأصلية","ملاحظة","ضمن التقارير","التاجر"');
  assert.match(lines[2], /"'=UBER"$/, 'حماية من حقن الصيغ في عمود التاجر أيضًا');
});

test('Service Worker 4.10.0 يخزن وحدة الاستوديو، ولا صوت في الواجهة', () => {
  const sw = fs.readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  assert.match(sw, /const VERSION = '4\.10\.0'/);
  assert.match(sw, /'\.\/js\/ui-studio\.js'/);
  const src = fs.readFileSync(new URL('../js/ui-studio.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /AudioContext|new Audio|\.play\(/);
});

test('تقسيم عملية على تصنيفات: الرصيد لا يتغير، والمجموع يجب أن يطابق، ويُرفض للمرتبطة والعملة الأجنبية', () => {
  const d = C.blank('SAR'); const a = C.addAccount(d, { name: 'بنك', opening: '1000' });
  const t = C.addTransaction(d, { type: 'expense', amount: '300', accountId: a.id, category: 'مقاضي', merchant: 'كارفور' });
  assert.throws(() => C.splitTransaction(d, t.id, [{ category: 'مقاضي', amount: '200' }, { category: 'تسوق', amount: '50' }]), /لا يساوي/);
  assert.throws(() => C.splitTransaction(d, t.id, [{ category: 'مقاضي', amount: '300' }]), /جزأين/);
  assert.equal(d.transactions.length, 1); assert.equal(d.transactions[0].amount, 300, 'الرفض لا يغيّر شيئًا');
  const parts = C.splitTransaction(d, t.id, [{ category: 'مقاضي', amount: '200' }, { category: 'تسوق', amount: '75.5' }, { category: 'أخرى', amount: '24.5' }]);
  assert.equal(parts.length, 3); assert.equal(C.balance(d, a), 700);
  assert.deepEqual(d.transactions.map((x) => [x.category, x.amount]), [['مقاضي', 200], ['تسوق', 75.5], ['أخرى', 24.5]]);
  assert.ok(d.transactions.slice(1).every((x) => x.splitOf === t.id && x.merchant === 'كارفور' && x.date === t.date && x.accountId === a.id));
  assert.equal(new Set(d.transactions.map((x) => x.id)).size, 3);
  const f = C.addTransaction(d, { type: 'expense', amount: '10', currency: 'USD', rate: '3.75', accountId: a.id, category: 'أخرى' });
  assert.throws(() => C.splitTransaction(d, f.id, [{ category: 'أخرى', amount: '20' }, { category: 'تسوق', amount: '17.5' }]), /عملة/);
});
