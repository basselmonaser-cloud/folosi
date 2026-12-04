// فلوسي 4.1 — «الاستوديو»: باقي اليوم، إضافة سريعة، ميزانيات، تقرير الشهر، استيراد CSV ودفعات Apple Pay.
// لا يغيّر شكل بياناتك: كل الإضافات تُحفظ داخل settings.studio (مشفرة مع بقية بياناتك) ولا يُحذف أو يُعدّل أي شيء قديم.
import { HOME_STYLES } from './ui-home.js';

// ---------- قاموس التجار (يتعلم من تصنيفاتك أيضًا) ----------
const RULES = [
  ['مطاعم وتوصيل', /starbucks|ستاربكس|dunkin|دانكن|mcdonald|ماكدونالد|kfc|كنتاكي|burger|برجر|albaik|البيك|hungerstation|هنقرستيشن|jahez|جاهز|mrsool|مرسول|toyou|talabat|طلبات|keeta|كيتا|cafe|coffee|كافيه|قهوه|مطعم|restaurant|pizza|بيتزا|dr\.? ?cafe|half million|نصف مليون|barns|tim hortons|herfy|هرفي|shawarma|شاورما|kudu|كودو|baskin|باسكن|krispy|ماما نوره/i],
  ['مقاضي', /panda|بنده|danube|الدانوب|tamimi|التميمي|othaim|العثيم|carrefour|كارفور|lulu|لولو|nesto|نستو|المزرعه|bin dawood|بن داود|ninja|نينجا|grocery|بقاله|supermarket|سوبرماركت|هايبر/i],
  ['مواصلات', /uber|اوبر|careem|كريم|bolt|jeeny|جيني|taxi|تاكسي|aramco|ارامكو|petrol|بنزين|sasco|ساسكو|adnoc|metro|مترو|بترول|موقف|parking/i],
  ['اتصالات وإنترنت', /\bstc\b|اس تي سي|\bzain\b|زين|mobily|موبايلي|salam|سلام|virgin|فيرجن|lebara|ليبارا|اتصالات/i],
  ['ترفيه', /netflix|نتفلكس|spotify|سبوتيفاي|shahid|شاهد|youtube|disney|osn|cinema|سينما|vox|muvi|موفي|boulevard|بوليفارد|playstation|steam|itunes|apple\.com|anghami|انغامي|prime video/i],
  ['صحة', /pharmacy|صيدليه|nahdi|النهدي|dawaa|الدواء|hospital|مستشفي|clinic|عياده|مختبر/i],
  ['معدات وشغل', /adobe|ادوبي|b&h|sony|سوني|canon|كانون|dji|blackmagic|bhphoto|envato|artlist|epidemic|frame\.io|capcut|lightroom|storyblocks|rode|sandisk/i],
  ['تسوق', /amazon|امازون|noon|نون|shein|شي ان|namshi|نمشي|ikea|ايكيا|zara|زارا|h&m|extra|اكسترا|jarir|جرير|centrepoint|سنتربوينت|ounass|اناس|nike|adidas|temu/i],
  ['فواتير', /electricity|الكهرباء|nwc|المياه|\bsec\b|سداد|sadad|فاتوره/i],
];
const DOW = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const DOW_S = ['ح', 'ن', 'ث', 'ر', 'خ', 'ج', 'س'];

export function register(ctx) {
  const { S, $, esc, nf, sym, toast, sheet, closeSheet, confirmBox, commit, head, icon, acc, accountOptions, dateLabel, monthLabel, C, Store, pick, setPick } = ctx;
  HOME_STYLES.studio = { name: 'استوديو — باقي اليوم (الجديدة)', desc: 'حلقة كبيرة تعرض كم باقي لك اليوم، ميزانيات، وإدخال سريع بضغطة.' };

  // ---------- إعدادات الاستوديو ----------
  const blankSt = () => ({ monthly: 0, budgets: {}, merchants: {}, cards: {}, imported: [], hide: false });
  const st = () => ({ ...blankSt(), ...(S.data?.settings?.studio || {}) });
  const mut = (d) => { d.settings.studio = { ...blankSt(), ...(d.settings.studio || {}) }; return d.settings.studio; };
  const disp = () => S.data.settings.displayCurrency;
  const n0 = (v) => Math.round(v).toLocaleString('en-US');
  const n2 = (v, c) => nf(c || disp()).format(v);
  const num = (v) => `<span class="num">${v}</span>`;
  const SYMB = (c) => esc(sym(c || disp()));

  // ---------- تطبيع أسماء التجار والتصنيف الذكي ----------
  const norm = (s) => String(s || '').toLowerCase().replace(/[\u064B-\u0652\u0640]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
    .replace(/[^\p{L}\p{N}\s&.]/gu, ' ').replace(/\d+/g, ' ').replace(/\s+/g, ' ').trim();
  // مفتاح التاجر: بدون نطاقات المواقع (netflix.com = Netflix) والأرقام، أول كلمتين فقط
  const mkey = (s) => norm(s).replace(/\.(com|net|org|sa|co|io|ae)\b/g, ' ').replace(/\./g, ' ').replace(/\s+/g, ' ').trim().split(' ').slice(0, 2).join(' ');
  function suggestCat(merchant, type = 'expense') {
    const m = norm(merchant); if (!m || type !== 'expense') return null;
    const cats = S.data.categories.expense, learned = st().merchants;
    for (const k of Object.keys(learned).sort((a, b) => b.length - a.length)) if (k && m.startsWith(k) && cats.includes(learned[k])) return learned[k];
    for (const [cat, re] of RULES) if (re.test(m) && cats.includes(cat)) return cat;
    return null;
  }
  function freqCats(type) {
    const cnt = {}; for (const t of S.data.transactions) if (t.type === type) cnt[t.category] = (cnt[t.category] || 0) + 1;
    const cats = [...S.data.categories[type]];
    return cats.map((c, i) => [c, i]).sort((a, b) => (cnt[b[0]] || 0) - (cnt[a[0]] || 0) || a[1] - b[1]).map((x) => x[0]);
  }
  // آخر التجار: ضغطة وحدة تعبّي التاجر والتصنيف (والمبلغ إن كان فاضي)
  function recentMerchants(max = 6) {
    const out = [], seen = new Set();
    for (const t of [...S.data.transactions].sort((a, b) => (b.created || 0) - (a.created || 0))) {
      if (t.type !== 'expense' || !t.merchant || t.link) continue;
      const k = mkey(t.merchant); if (!k || seen.has(k)) continue; seen.add(k);
      out.push({ merchant: t.merchant, amount: t.origAmount ?? t.amount, category: t.category });
      if (out.length >= max) break;
    }
    return out;
  }
  const merchantsList = () => { const m = {}; for (const t of S.data.transactions) if (t.merchant) m[t.merchant] = (m[t.merchant] || 0) + 1; return Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, 40).map((x) => x[0]); };

  // ---------- حسابات الصرف ----------
  const toDisp = (t) => (t.currency === disp() ? Number(t.amount) : C.convert(Number(t.amount), t.currency, disp(), S.rates));
  function expenses(from, to) {
    const out = [];
    for (const t of S.data.transactions) {
      if (t.type !== 'expense' || t.excludeFromReports || t.link || t.date < from || t.date > to) continue;
      const v = toDisp(t); if (v == null || !Number.isFinite(v)) continue; out.push({ t, v });
    }
    return out;
  }
  const sum = (l) => l.reduce((s, x) => s + x.v, 0);
  const pad = (n) => String(n).padStart(2, '0');
  const monthBounds = (m) => { const [y, mo] = m.split('-').map(Number); return [`${m}-01`, `${m}-${pad(new Date(y, mo, 0).getDate())}`]; };
  const shiftMonth = (m, k) => { const [y, mo] = m.split('-').map(Number); const d = new Date(y, mo - 1 + k, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
  const byCat = (l) => { const r = {}; for (const x of l) r[x.t.category] = (r[x.t.category] || 0) + x.v; return r; };

  function today() {
    const t = C.today(), m = t.slice(0, 7), [from, to] = monthBounds(m), s = st();
    const monthList = expenses(from, t), spentMonth = sum(monthList), spentToday = sum(monthList.filter((x) => x.t.date === t));
    const day = Number(t.slice(8)), dim = Number(to.slice(8)), daysLeft = dim - day + 1, limit = Number(s.monthly) || 0;
    const r = { t, m, spentMonth, spentToday, day, dim, daysLeft, limit };
    if (!limit) return { ...r, mode: 'nolimit' };
    const before = spentMonth - spentToday, avail = Math.max(0, limit - before), allowance = avail / daysLeft;
    const left = allowance - spentToday, frac = allowance > 0 ? Math.max(0, Math.min(1, left / allowance)) : 0;
    const monthLeft = limit - spentMonth;
    return { ...r, mode: 'limit', allowance, left, frac, monthLeft, overMonth: monthLeft < 0, state: left < 0 || frac < 0.1 ? 'bad' : frac < 0.4 ? 'warn' : 'good' };
  }
  function budgetRows() {
    const [from, to] = monthBounds(C.today().slice(0, 7)), cs = byCat(expenses(from, to)), b = st().budgets;
    return Object.entries(b).filter(([, v]) => Number(v) > 0).map(([cat, lim]) => ({ cat, lim: Number(lim), spent: cs[cat] || 0, pct: (cs[cat] || 0) / Number(lim) }));
  }
  const catPct = (cat) => { const lim = Number(st().budgets[cat]) || 0; if (!lim) return 0; const [f, t] = monthBounds(C.today().slice(0, 7)); return (byCat(expenses(f, t))[cat] || 0) / lim; };

  // ---------- الرئيسية: استوديو ----------
  let lastHero = null;
  function ringSVG(frac, state, ready) {
    const R = 104, CIRC = 2 * Math.PI * R, lit = Math.round(frac * 60);
    let ticks = '';
    for (let i = 0; i < 60; i++) {
      const a = (i / 60) * 2 * Math.PI - Math.PI / 2, long = i % 5 === 0, r1 = 118, r2 = long ? 130 : 125;
      ticks += `<line x1="${(130 + r1 * Math.cos(a)).toFixed(1)}" y1="${(130 + r1 * Math.sin(a)).toFixed(1)}" x2="${(130 + r2 * Math.cos(a)).toFixed(1)}" y2="${(130 + r2 * Math.sin(a)).toFixed(1)}" class="st-tick ${i < lit ? 'on' : ''}"/>`;
    }
    return `<svg class="st-ring ${state}" viewBox="0 0 260 260" aria-hidden="true"><g>${ticks}</g>
      <circle cx="130" cy="130" r="${R}" class="st-track"/>
      <circle cx="130" cy="130" r="${R}" class="st-arc" transform="rotate(-90 130 130)" stroke-dasharray="${CIRC.toFixed(2)}" stroke-dashoffset="${CIRC.toFixed(2)}" data-off="${(CIRC * (1 - (ready ? frac : 0))).toFixed(2)}"/></svg>`;
  }
  function weekBars() {
    const days = []; for (let i = 6; i >= 0; i--) days.push(C.dateStr(new Date(Date.now() - i * 864e5)));
    const l = expenses(days[0], days[6]), vals = days.map((d) => sum(l.filter((x) => x.t.date === d))), mx = Math.max(...vals, 1);
    return `<div class="st-week" role="img" aria-label="صرف آخر ٧ أيام">${days.map((d, i) => `<div class="st-wcol ${i === 6 ? 'now' : ''}"><span class="st-wbar" style="--h:${Math.max(4, Math.round((vals[i] / mx) * 100))}%" title="${esc(d)}: ${n0(vals[i])}"></span><small>${DOW_S[new Date(d + 'T12:00:00').getDay()]}</small></div>`).join('')}</div>`;
  }
  function homeStudio() {
    const d = S.data, cur = disp(), T = today(), s = st(), now = new Date();
    const phrase = T.mode === 'nolimit' ? 'حدد ميزانية الشهر لتشوف كم باقي لك كل يوم' : T.left < 0 ? 'تجاوزت حد اليوم' : T.state === 'bad' ? 'قربت تخلص ميزانية اليوم' : T.state === 'warn' ? 'انتبه، أكثر من نص اليوم راح' : 'على المسار، كمّل';
    const heroVal = T.mode === 'nolimit' ? T.spentToday : Math.abs(T.left);
    const heroLabel = T.mode === 'nolimit' ? 'صرفت اليوم' : T.left < 0 ? 'تجاوزت اليوم بـ' : 'باقي لك اليوم';
    const sub = T.mode === 'nolimit' ? `${n0(T.spentMonth)} ${SYMB()} هذا الشهر` : `من ${n0(T.allowance)} ${SYMB()} لليوم`;
    const alerts = budgetRows().filter((r) => r.pct >= 0.8).sort((a, b) => b.pct - a.pct);
    const recent = [...d.transactions].sort((a, b) => b.date.localeCompare(a.date) || (b.created || 0) - (a.created || 0)).slice(0, 5);
    const byCur = {}; for (const a of d.accounts) if (!a.archived) byCur[a.currency] = (byCur[a.currency] || 0) + C.balance(d, a);
    const curs = Object.entries(byCur).sort((a, b) => (a[0] === cur ? -1 : b[0] === cur ? 1 : 0));
    const s_hide_slash = s.hide ? '<path d="M3 3l18 18"/>' : '';
    const row = (t) => `<li><button class="st-row" data-action="open-tx" data-id="${esc(t.id)}"><span class="st-dot ${t.type === 'income' ? 'in' : 'out'}"></span><span class="st-rt"><b>${esc(t.merchant || t.category)}</b><small>${esc(t.merchant ? t.category : (acc(t.accountId)?.name || ''))} · ${esc(dateLabel(t.date))}</small></span><span class="st-rv ${t.type === 'income' ? 'in' : ''}">${t.type === 'income' ? '+' : '−'}${num(n2(t.amount, t.currency))} <small>${esc(sym(t.currency))}</small></span></button></li>`;
    return `<div class="st ${s.hide ? 'hide' : ''}">
      <div class="st-top"><div><span class="st-rec"><i></i>${esc(DOW[now.getDay()])}</span><h2 class="st-h">لقطة اليوم</h2></div>
        <div class="st-tools"><button class="hbtn" data-action="st-hide" aria-label="إخفاء المبالغ" title="إخفاء المبالغ"><svg class="i" viewBox="0 0 24 24"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>${s_hide_slash}</svg></button><button class="hbtn" data-action="home-style" aria-label="تغيير الواجهة" title="تغيير الواجهة">${icon('i-gear')}</button></div></div>
      <section class="st-hero ${T.state || 'idle'}">
        <div class="st-ringbox">${ringSVG(T.frac || 0, T.state || 'idle', T.mode === 'limit')}
          <div class="st-center"><small>${heroLabel}</small><div class="st-big"><span class="num st-count" data-val="${heroVal.toFixed(2)}" data-prev="${lastHero == null ? 0 : lastHero}">${n0(heroVal)}</span><span class="sym">${SYMB()}</span></div><small class="st-sub">${sub}</small></div></div>
        <p class="st-phrase">${phrase}</p>
        ${T.mode === 'nolimit' ? `<button class="st-cta" data-action="st-budget-total">حدد ميزانية الشهر</button>` : `<div class="st-mini"><div><small>صرف الشهر</small><b>${num(n0(T.spentMonth))}</b></div><div><small>${T.overMonth ? 'تجاوز الشهر' : 'باقي الشهر'}</small><b class="${T.overMonth ? 'bad' : ''}">${num(n0(Math.abs(T.monthLeft)))}</b></div><div><small>أيام باقية</small><b>${num(T.daysLeft)}</b></div></div>`}
      </section>
      ${startCard()}
      ${alerts.length ? `<section class="st-alerts">${alerts.slice(0, 3).map((a) => `<button class="st-alert ${a.pct >= 1 ? 'bad' : 'warn'}" data-nav-to="budgets"><span>${a.pct >= 1 ? 'تجاوزت' : 'وصلت ' + Math.round(a.pct * 100) + '٪ من'} ميزانية «${esc(a.cat)}»</span><b>${num(n0(a.spent))} من ${num(n0(a.lim))}</b></button>`).join('')}</section>` : ''}
      <section class="st-card"><div class="st-head"><h3>آخر ٧ أيام</h3><small>${num(n0(sum(expenses(C.dateStr(new Date(Date.now() - 6 * 864e5)), T.t))))} ${SYMB()}</small></div>${weekBars()}</section>
      <section class="st-grid">
        <button class="st-tile" data-nav-to="budgets"><span>${icon('i-target')}</span>الميزانيات</button>
        <button class="st-tile" data-nav-to="monthreport"><span>${icon('i-chart')}</span>تقرير الشهر</button>
        <button class="st-tile" data-action="st-import"><span>${icon('i-arrow-in')}</span>استيراد</button>
        <button class="st-tile" data-action="st-guide"><span>${icon('i-wallet')}</span>ربط Apple Pay</button>
      </section>
      <section class="st-card"><div class="st-head"><h3>آخر العمليات</h3><button class="link-btn" data-nav-to="history">الكل</button></div>
        ${recent.length ? `<ul class="st-list">${recent.map(row).join('')}</ul>` : '<div class="empty">لا توجد عمليات بعد.<br><button class="btn primary" style="margin-top:12px" data-action="quick-add">أضف أول عملية</button></div>'}</section>
      <button class="st-total" data-nav-to="detail/balances"><small>أرصدتك${curs.length > 1 ? ' — كل عملة منفصلة' : ''}</small><b>${curs.map(([c, v]) => `${num(n2(v, c))} <span class="sym">${esc(sym(c))}</span>`).join(' · ') || '—'}</b><span aria-hidden="true">‹</span></button>
    </div>`;
  }
  // بطاقة «ابدأ هنا»: ٣ خطوات وتختفي لما تكتمل
  function startCard() {
    const s = st(), d = S.data, nTx = d.transactions.filter((t) => !t.link).length;
    const steps = [
      { done: Number(s.monthly) > 0, label: 'حدد ميزانية الشهر', act: 'data-action="st-budget-total"' },
      { done: nTx > 0, label: 'سجّل أول مصروف (زر + بالأسفل)', act: 'data-action="quick-add"' },
      { done: (s.imported || []).length > 0, label: 'اربط Apple Pay (اختياري)', act: 'data-action="st-guide"' },
    ];
    if (steps[0].done && nTx >= 3) return '';
    return `<section class="st-card st-start"><div class="st-head"><h3>ابدأ هنا</h3><small>${steps.filter((x) => x.done).length} من ${steps.length}</small></div>
      <ol class="st-startlist">${steps.map((x) => `<li><button class="st-step ${x.done ? 'done' : ''}" ${x.act}><span class="st-check" aria-hidden="true">${x.done ? '✓' : ''}</span><span>${x.label}</span></button></li>`).join('')}</ol></section>`;
  }
  function animate() {
    const arc = document.querySelector('#v-home .st-arc');
    if (arc) requestAnimationFrame(() => requestAnimationFrame(() => { arc.style.strokeDashoffset = arc.dataset.off; }));
    const el = document.querySelector('#v-home .st-count');
    if (el) {
      const to = Number(el.dataset.val), from = Number(el.dataset.prev) || 0; lastHero = to;
      if (from === to || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      const t0 = performance.now(), dur = 700;
      const step = (t) => { const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3); el.textContent = n0(from + (to - from) * e); if (k < 1 && el.isConnected) requestAnimationFrame(step); };
      requestAnimationFrame(step);
    }
  }
  const prevHome = ctx.renderHomeStyle;
  ctx.renderHomeStyle = () => {
    const sty = S.data.settings.homeStyle;
    if (sty && sty !== 'studio') return prevHome ? prevHome() : false;
    try { $('v-home').innerHTML = homeStudio(); return true; } catch (e) { console.warn('[folosi] studio', e?.name, e?.message); return false; }
  };
  const prevAfter = ctx.afterRender;
  ctx.afterRender = () => {
    prevAfter?.();
    if (S.view === 'home') animate();
    if (S.view === 'more' && !document.getElementById('stMore')) {
      $('v-more').insertAdjacentHTML('beforeend', `<div id="stMore" class="more-grid" style="margin-top:12px">
        <button class="shortcut" data-nav-to="budgets"><span class="ico">${icon('i-target')}</span><span>الميزانيات</span></button>
        <button class="shortcut" data-nav-to="monthreport"><span class="ico">${icon('i-chart')}</span><span>تقرير الشهر</span></button>
        <button class="shortcut" data-nav-to="dataio"><span class="ico">${icon('i-arrow-in')}</span><span>استيراد وتصدير</span></button>
        <button class="shortcut" data-action="st-guide"><span class="ico">${icon('i-wallet')}</span><span>ربط Apple Pay</span></button></div>`);
    }
  };

  // ---------- الإضافة السريعة ----------
  function quickAdd(preset = {}) {
    const d = S.data, active = d.accounts.filter((a) => !a.archived);
    if (!active.length) { toast('أضف حسابًا أولًا'); return ctx.go('accounts'); }
    const lastAcc = Store.lsGet('folosi_last_account');
    const accountId = preset.accountId || (active.some((a) => a.id === lastAcc) ? lastAcc : active[0].id);
    const type = preset.type || 'expense';
    let manual = !!preset.category;
    sheet('إضافة سريعة', `
      <div class="seg" role="group" aria-label="نوع العملية">${pick('type', 'expense', 'مصروف', 'out')}${pick('type', 'income', 'دخل', 'in')}</div>
      <input type="hidden" name="type" value="${type}">
      <div class="st-amt"><input id="stAmount" name="amount" class="st-amount" inputmode="decimal" enterkeyhint="done" placeholder="0" autocomplete="off" value="${esc(preset.amount || '')}" aria-label="المبلغ"><span class="st-cur" id="stCur">${esc(sym(acc(accountId)?.currency))}</span></div>
      <input id="stMerchant" name="merchant" list="stMerchants" maxlength="80" placeholder="التاجر أو الوصف (اختياري) مثل: ستاربكس" autocomplete="off" value="${esc(preset.merchant || '')}">
      <datalist id="stMerchants">${merchantsList().map((m) => `<option value="${esc(m)}"></option>`).join('')}</datalist>
      ${(() => { const rm = recentMerchants(); return rm.length ? `<div class="st-recent" id="stRecent" aria-label="آخر التجار">${rm.map((r, i) => `<button type="button" class="st-rchip" data-ri="${i}"><b>${esc(r.merchant)}</b><small class="num">${esc(n0(r.amount))}</small></button>`).join('')}</div>` : ''; })()}
      <input type="hidden" name="category" value="${esc(preset.category || '')}">
      <div class="st-hint" id="stHint"></div>
      <div class="chips st-chips" id="stChips"></div>
      ${active.length > 1 ? `<label>الحساب</label><select name="accountId">${accountOptions(accountId)}</select>` : `<input type="hidden" name="accountId" value="${esc(accountId)}">`}
      <input type="hidden" name="date" value="${esc(preset.date || C.today())}">
      <input type="hidden" name="note" value="${esc(preset.note || '')}">
      <button type="button" class="link-btn" id="stMoreBtn" style="margin-top:8px">تفاصيل أكثر (تاريخ، عملة أخرى، ملاحظة)</button>`, {
      submit: 'حفظ',
      onReady: (body, form) => {
        setTimeout(() => $('stAmount')?.focus(), 250);
        $('stChips').addEventListener('click', (e) => { if (e.target.closest('[data-pick]')) { manual = true; $('stHint').textContent = ''; } });
        const rm = recentMerchants();
        $('stRecent')?.addEventListener('click', (e) => {
          const b = e.target.closest('[data-ri]'); if (!b) return; const r = rm[Number(b.dataset.ri)];
          form.elements.merchant.value = r.merchant; if (!form.elements.amount.value.trim()) form.elements.amount.value = String(r.amount);
          if (form.elements.type.value !== 'expense') setPick(form, 'type', 'expense');
          form.elements.category.value = r.category; manual = true; $('stHint').textContent = '✓ نفس تصنيف آخر مرة';
          form.dispatchEvent(new Event('change', { bubbles: true })); $('stAmount').focus();
        });
        $('stMoreBtn').onclick = () => { const E = form.elements, m = E.merchant.value.trim(); closeSheet(); setTimeout(() => ctx.openTx({ type: E.type.value, amount: E.amount.value, accountId: E.accountId.value, category: E.category.value, merchant: m, note: m, date: E.date.value }), 260); };
        setPick(form, 'type', type);
      },
      onChange: (form) => {
        const ty = form.elements.type.value, ch = $('stChips'), cats = freqCats(ty);
        let cat = form.elements.category.value;
        if (!manual && ty === 'expense') { const sug = suggestCat(form.elements.merchant.value, ty); if (sug) { cat = sug; $('stHint').textContent = '✓ تصنيف تلقائي حسب التاجر'; } else if ($('stHint').textContent.startsWith('✓')) $('stHint').textContent = ''; }
        if (!cats.includes(cat)) cat = cats[0] || '';
        if ($('stRecent')) $('stRecent').hidden = ty !== 'expense';
        if (ch.dataset.ty !== ty) { ch.innerHTML = cats.map((x) => pick('category', x, esc(x), 'chip')).join(''); ch.dataset.ty = ty; }
        setPick(form, 'category', cat);
        const a = acc(form.elements.accountId.value); if (a) $('stCur').textContent = sym(a.currency);
      },
      onSubmit: async (v) => {
        const input = { type: v.type, amount: v.amount, accountId: v.accountId, category: v.category, note: (v.note || v.merchant || '').trim(), date: v.date, merchant: (v.merchant || '').trim() };
        const dup = C.findDuplicate(d, input);
        if (dup && !(await confirmBox({ title: 'عملية مشابهة', text: 'سجلت قبل قليل عملية بنفس المبلغ والتصنيف والحساب. تسجلها مرة ثانية؟', ok: 'سجّلها' }))) return false;
        const before = input.type === 'expense' ? { cat: catPct(input.category), left: today() } : null;
        await commit((data) => {
          C.addTransaction(data, input);
          if (input.merchant && input.type === 'expense') { const k = mkey(input.merchant); if (k) mut(data).merchants[k] = input.category; }
        }, null);
        Store.lsSet('folosi_last_account', v.accountId);
        pulse(before, input);
      },
    });
  }
  function pulse(before, input) {
    let msg = 'تم الحفظ', err = false;
    if (before) {
      const after = catPct(input.category), T = today();
      if (before.cat < 1 && after >= 1) { msg = `تجاوزت ميزانية «${input.category}»`; err = true; }
      else if (before.cat < 0.8 && after >= 0.8) { msg = `انتبه: وصلت ${Math.round(after * 100)}٪ من ميزانية «${input.category}»`; err = true; }
      else if (T.mode === 'limit' && before.left.mode === 'limit' && before.left.left >= 0 && T.left < 0) { msg = 'تجاوزت حد اليوم'; err = true; }
      else if (T.mode === 'limit' && T.left >= 0) msg = `تم الحفظ · باقي لك اليوم ${n0(T.left)} ${sym(disp())}`;
    }
    toast(msg, err);
  }

  // ---------- الميزانيات ----------
  function viewBudgets() {
    const d = S.data, s = st(), T = today(), rows = new Map(budgetRows().map((r) => [r.cat, r]));
    const [f, t] = monthBounds(T.m), cs = byCat(expenses(f, t));
    const cats = [...new Set([...Object.keys(s.budgets), ...d.categories.expense])];
    cats.sort((a, b) => (rows.has(b) ? 1 : 0) - (rows.has(a) ? 1 : 0) || (cs[b] || 0) - (cs[a] || 0));
    const bar = (pct) => `<div class="st-bar ${pct >= 1 ? 'bad' : pct >= 0.8 ? 'warn' : ''}"><span style="width:${Math.min(100, Math.round(pct * 100))}%"></span></div>`;
    $('v-budgets').innerHTML = `${head('الميزانيات', 'home')}
      <div class="st-card"><div class="st-head"><h3>ميزانية الشهر الكلية</h3><button class="link-btn" data-action="st-budget-total">${s.monthly ? 'تعديل' : 'تحديد'}</button></div>
        ${s.monthly ? `<div class="st-kv"><span>${esc(monthLabel(T.m))}</span><b>${num(n0(T.spentMonth))} من ${num(n0(s.monthly))} ${SYMB()}</b></div>${bar(T.spentMonth / s.monthly)}<small class="muted">منها يطلع لك «باقي اليوم» في الرئيسية.</small>` : '<p class="muted">حدد كم تبي تصرف هذا الشهر، وفلوسي يحسب لك كم باقي كل يوم.</p>'}</div>
      <div class="st-card"><div class="st-head"><h3>ميزانية كل تصنيف</h3><small>تنبيه عند ٨٠٪</small></div>
        <ul class="st-list">${cats.map((c) => { const r = rows.get(c), sp = cs[c] || 0; return `<li><button class="st-brow" data-action="st-budget-cat" data-id="${esc(c)}"><div class="st-kv"><span>${esc(c)}</span><b>${r ? `${num(n0(sp))} من ${num(n0(r.lim))}` : (sp ? `${num(n0(sp))} <small>· بدون حد</small>` : '<small>بدون حد</small>')}</b></div>${r ? bar(r.pct) : ''}</button></li>`; }).join('')}</ul></div>`;
  }
  function budgetTotal() {
    const a3 = [1, 2, 3].map((k) => { const [a, b] = monthBounds(shiftMonth(C.today().slice(0, 7), -k)); return sum(expenses(a, b)); }).filter((x) => x > 0);
    const avg = a3.length ? Math.round(a3.reduce((x, y) => x + y, 0) / a3.length) : 0;
    sheet('ميزانية الشهر', `<p class="muted">كم تبي تصرف هذا الشهر كله؟ (بعملة العرض: ${esc(disp())})</p>
      <input name="amount" class="st-amount" inputmode="decimal" placeholder="0" value="${st().monthly || ''}" autocomplete="off">
      ${avg ? `<div class="st-hint">متوسط صرفك آخر ${a3.length === 1 ? 'شهر' : a3.length + ' شهور'}: <b>${n0(avg)}</b> ${SYMB()}</div>` : ''}`, {
      submit: 'حفظ', onReady: () => setTimeout(() => document.querySelector('#sheet [name=amount]')?.focus(), 250),
      onSubmit: async (v) => { const n = v.amount.trim() === '' ? 0 : Number(C.parseAmount(v.amount)); if (!(n >= 0)) throw new C.ValidationError('اكتب مبلغًا صحيحًا'); await commit((d) => { mut(d).monthly = n; }, n ? 'تم حفظ الميزانية' : 'تم حذف الميزانية', { history: false }); },
    });
  }
  function budgetCat(cat) {
    const cur = Number(st().budgets[cat]) || 0;
    sheet(`ميزانية «${cat}»`, `<p class="muted">الحد الشهري لهذا التصنيف. أترك الخانة فاضية لحذف الحد.</p><input name="amount" class="st-amount" inputmode="decimal" placeholder="0" value="${cur || ''}" autocomplete="off">`, {
      submit: 'حفظ', onReady: () => setTimeout(() => document.querySelector('#sheet [name=amount]')?.focus(), 250),
      onSubmit: async (v) => { const n = v.amount.trim() === '' ? 0 : Number(C.parseAmount(v.amount)); if (!(n >= 0)) throw new C.ValidationError('اكتب مبلغًا صحيحًا'); await commit((d) => { const s = mut(d); if (n > 0) s.budgets[cat] = n; else delete s.budgets[cat]; }, 'تم الحفظ', { history: false }); },
    });
  }

  // ---------- تقرير الشهر والاشتراكات ----------
  function subscriptions() {
    const t = C.today(), from = `${shiftMonth(t.slice(0, 7), -5)}-01`, groups = {};
    for (const x of expenses(from, t)) { const key = mkey(x.t.merchant || x.t.note || ''); if (!key || key.length < 3) continue; (groups[key] ||= { key, name: x.t.merchant || x.t.note, items: [] }).items.push(x); }
    const rec = S.data.recurring.map((r) => mkey(r.name)), out = [];
    for (const g of Object.values(groups)) {
      const months = {}; for (const x of g.items) (months[x.t.date.slice(0, 7)] ||= []).push(x);
      const vals = Object.keys(months).sort().map((m) => months[m]).filter((a) => a.length <= 2).map((a) => sum(a) / a.length); if (vals.length < 2) continue;
      const med = [...vals].sort((a, b) => a - b)[Math.floor(vals.length / 2)], close = vals.filter((v) => Math.abs(v - med) <= med * 0.12);
      if (close.length < 2) continue;
      const last = g.items.reduce((a, b) => (b.t.date > a.t.date ? b : a));
      out.push({ ...g, amount: med, months: close.length, lastTx: last.t, tracked: rec.includes(g.key) });
    }
    return out.sort((a, b) => b.amount - a.amount);
  }
  function viewReport() {
    const T = today(), m = /^\d{4}-\d{2}$/.test(S.param) ? S.param : T.m, [f, to] = monthBounds(m), l = expenses(f, to), exp = sum(l);
    const [pf, pt] = monthBounds(shiftMonth(m, -1)), prev = sum(expenses(pf, pt));
    let inc = 0; for (const t of S.data.transactions) if (t.type === 'income' && !t.excludeFromReports && !t.link && t.date >= f && t.date <= to) { const v = toDisp(t); if (v) inc += v; }
    const dim = Number(to.slice(8)), days = m === T.m ? T.day : dim, avg = exp / Math.max(1, days);
    const cs = Object.entries(byCat(l)).sort((a, b) => b[1] - a[1]), bud = st().budgets;
    const mer = {}; for (const x of l) { const k = (x.t.merchant || x.t.note || '').trim(); if (k) mer[k] = (mer[k] || 0) + x.v; }
    const topM = Object.entries(mer).sort((a, b) => b[1] - a[1]).slice(0, 5);
    const big = [...l].sort((a, b) => b.v - a.v).slice(0, 3);
    const dayTot = {}; for (const x of l) dayTot[x.t.date] = (dayTot[x.t.date] || 0) + x.v; const peak = Object.entries(dayTot).sort((a, b) => b[1] - a[1])[0];
    const delta = prev > 0 ? Math.round(((exp - prev) / prev) * 100) : null, subs = subscriptions(), mx = cs[0]?.[1] || 1;
    $('v-monthreport').innerHTML = `${head('تقرير الشهر', 'home')}
      <div class="st-monthnav"><button class="hbtn" data-nav-to="monthreport/${shiftMonth(m, -1)}" aria-label="الشهر السابق">${icon('i-back')}</button><b>${esc(monthLabel(m))}</b><button class="hbtn" data-nav-to="monthreport/${shiftMonth(m, 1)}" aria-label="الشهر التالي" style="transform:scaleX(-1)">${icon('i-back')}</button></div>
      <section class="st-hero idle st-rep"><small>إجمالي الصرف</small><div class="st-big">${num(n0(exp))}<span class="sym">${SYMB()}</span></div>
        <p class="st-phrase">${delta == null ? 'لا توجد بيانات للشهر السابق للمقارنة' : delta === 0 ? 'نفس الشهر السابق' : delta > 0 ? `أعلى من الشهر السابق بـ ${delta}٪` : `أقل من الشهر السابق بـ ${-delta}٪`}</p>
        <div class="st-mini"><div><small>الدخل</small><b>${num(n0(inc))}</b></div><div><small>الصافي</small><b class="${inc - exp < 0 ? 'bad' : ''}">${num(n0(inc - exp))}</b></div><div><small>معدل اليوم</small><b>${num(n0(avg))}</b></div></div></section>
      ${l.length ? `<section class="st-card"><div class="st-head"><h3>وين راحت فلوسك</h3></div>${cs.map(([c, v]) => { const b = Number(bud[c]) || 0; return `<div class="st-kv"><span>${esc(c)}</span><b>${num(n0(v))} <small>${Math.round((v / exp) * 100)}٪</small></b></div><div class="st-bar ${b && v / b >= 1 ? 'bad' : b && v / b >= 0.8 ? 'warn' : ''}"><span style="width:${Math.round((v / mx) * 100)}%"></span></div>`; }).join('')}</section>
      ${topM.length ? `<section class="st-card"><div class="st-head"><h3>أكثر التجار</h3></div>${topM.map(([k, v]) => `<div class="st-kv"><span>${esc(k)}</span><b>${num(n0(v))} ${SYMB()}</b></div>`).join('')}</section>` : ''}
      <section class="st-card"><div class="st-head"><h3>أكبر المصاريف</h3></div>${big.map((x) => `<div class="st-kv"><span>${esc(x.t.merchant || x.t.category)} <small>${esc(dateLabel(x.t.date))}</small></span><b>${num(n0(x.v))} ${SYMB()}</b></div>`).join('')}${peak ? `<small class="muted">أكثر يوم صرفًا: ${esc(dateLabel(peak[0]))} (${n0(peak[1])} ${esc(sym(disp()))})</small>` : ''}</section>` : '<div class="empty">لا مصروفات في هذا الشهر.</div>'}
      <section class="st-card"><div class="st-head"><h3>اشتراكات ومدفوعات متكررة</h3></div>
        ${subs.length ? `<p class="muted">اكتشفتها من عملياتك (نفس التاجر بمبلغ قريب في أكثر من شهر). تكلفتها: <b>${n0(subs.reduce((a, b) => a + b.amount, 0))}</b> ${SYMB()} شهريًا.</p>${subs.slice(0, 8).map((s) => `<div class="st-kv"><span>${esc(s.name)} <small>${s.months} شهور</small></span><b>${num(n0(s.amount))} ${s.tracked ? '<small>✓ مسجّل</small>' : `<button class="btn small" data-action="st-sub-add" data-id="${esc(s.key)}">أضف للمتكرر</button>`}</b></div>`).join('')}` : '<p class="muted">ما لقيت اشتراكات بعد. تظهر هنا لما يتكرر نفس التاجر بنفس المبلغ تقريبًا في شهرين.</p>'}</section>
      <button class="btn block" data-action="st-share" data-id="${esc(m)}" style="margin-top:12px">مشاركة ملخص الشهر</button>`;
  }
  async function subAdd(key) {
    const s = subscriptions().find((x) => x.key === key); if (!s) return;
    if (!(await confirmBox({ title: 'إضافة للمتكرر؟', text: `«${s.name}» بمبلغ ${n0(s.amount)} ${sym(disp())} شهريًا. تنضاف لقائمة المتكرر وتذكّرك قبل الموعد، ولا تخصم شيئًا قبل تأكيدك.`, ok: 'أضف' }))) return;
    const lt = s.lastTx;
    await commit((d) => { C.addRecurring(d, { type: 'expense', name: s.name, category: lt.category, amount: lt.amount, accountId: lt.accountId, next: C.addPeriod(lt.date, 'monthly'), frequency: 'monthly', kind: 'other' }); }, 'تمت الإضافة للمتكرر');
  }
  async function share(m) {
    const [f, to] = monthBounds(m), l = expenses(f, to), exp = sum(l), cs = Object.entries(byCat(l)).sort((a, b) => b[1] - a[1]).slice(0, 5);
    const text = `فلوسي — ${monthLabel(m)}\nإجمالي الصرف: ${n0(exp)} ${sym(disp())}\n` + cs.map(([c, v]) => `• ${c}: ${n0(v)}`).join('\n');
    try { if (navigator.share) return await navigator.share({ text }); await navigator.clipboard.writeText(text); toast('تم النسخ'); } catch { /* إلغاء */ }
  }

  // ---------- CSV ودفعات Apple Pay ----------
  const AR_DIG = '٠١٢٣٤٥٦٧٨٩';
  const latin = (s) => String(s ?? '').replace(/[٠-٩]/g, (c) => AR_DIG.indexOf(c)).replace(/٫/g, '.').replace(/٬/g, ',');
  function parseCSV(text) {
    text = text.replace(/^\uFEFF/, '');
    const first = text.split(/\r?\n/, 1)[0] || '', delim = [',', ';', '\t'].map((d) => [d, first.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
    const rows = []; let row = [], cell = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
      else if (ch === '"') q = true;
      else if (ch === delim) { row.push(cell); cell = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); cell = ''; if (row.some((c) => c.trim())) rows.push(row); row = []; }
      else cell += ch;
    }
    row.push(cell); if (row.some((c) => c.trim())) rows.push(row);
    return rows;
  }
  function parseAmountText(s) {
    let x = latin(s).replace(/[^\d.,\-]/g, ''); if (!x || !/\d/.test(x)) return null;
    const neg = x.startsWith('-') || /^\(.*\)$/.test(String(s).trim()); x = x.replace(/-/g, '');
    const lc = x.lastIndexOf(','), ld = x.lastIndexOf('.');
    if (lc > -1 && ld > -1) x = lc > ld ? x.replace(/\./g, '').replace(',', '.') : x.replace(/,/g, '');
    else if (lc > -1) x = /,\d{1,2}$/.test(x) && x.split(',').length === 2 ? x.replace(',', '.') : x.replace(/,/g, '');
    const n = Number(x); return Number.isFinite(n) ? (neg ? -n : n) : null;
  }
  function parseDate(s) {
    s = latin(s).trim(); let m;
    if ((m = s.match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/))) return `${m[1]}-${pad(+m[2])}-${pad(+m[3])}`;
    if ((m = s.match(/(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/))) return +m[2] > 12 ? `${m[3]}-${pad(+m[1])}-${pad(+m[2])}` : `${m[3]}-${pad(+m[2])}-${pad(+m[1])}`;
    return null;
  }
  const HDR = {
    date: /^(التاريخ|تاريخ|date|posting date|transaction date|booking date)/i, type: /^(النوع|نوع|type)/i, account: /^(الحساب|حساب|account)/i, category: /^(التصنيف|تصنيف|الفئة|category)/i,
    amount: /^(المبلغ|مبلغ|amount|value|القيمه|القيمة)/i, debit: /^(مدين|سحب|debit|withdrawal|paid out)/i, credit: /^(دائن|ايداع|إيداع|credit|deposit|paid in)/i,
    note: /^(ملاحظة|ملاحظه|الوصف|وصف|بيان|التفاصيل|description|details|note|memo|narration)/i, merchant: /^(التاجر|merchant|payee)/i,
  };
  const SKIPH = /^(المبلغ الأصلي|العملة الأصلية|ضمن التقارير|العملة|currency)/i;
  function csvRows(text) {
    const rows = parseCSV(text); if (rows.length < 2) return { rows: [], warn: 'الملف فاضي أو ما فيه عناوين أعمدة' };
    const head = rows[0].map((h) => h.trim()), col = {};
    head.forEach((h, i) => { if (SKIPH.test(h)) return; for (const k of Object.keys(HDR)) if (!(k in col) && HDR[k].test(h)) { col[k] = i; break; } });
    if (!('date' in col) || !('amount' in col || 'debit' in col || 'credit' in col)) return { rows: [], warn: 'ما قدرت أتعرف على أعمدة التاريخ والمبلغ. تأكد أن السطر الأول فيه عناوين مثل: التاريخ، المبلغ' };
    const out = []; let transfers = 0;
    for (const r of rows.slice(1)) {
      const g = (k) => (k in col ? (r[col[k]] || '').trim() : '');
      const date = parseDate(g('date')); if (!date) continue;
      let amount = null, type = null;
      if ('debit' in col || 'credit' in col) { const dv = parseAmountText(g('debit')), cv = parseAmountText(g('credit')); if (dv) { amount = Math.abs(dv); type = 'expense'; } else if (cv) { amount = Math.abs(cv); type = 'income'; } }
      if (amount == null) { amount = parseAmountText(g('amount')); if (amount == null) continue; }
      const ts = g('type');
      if (/تحويل|transfer/i.test(ts)) { transfers++; continue; }
      if (/^(دخل|income|credit|ايداع|إيداع|\+)/i.test(ts)) type = 'income'; else if (/^(مصروف|expense|debit|سحب|شراء)/i.test(ts)) type = 'expense';
      if (!type) type = amount < 0 ? 'expense' : 'income';
      amount = Math.abs(amount); if (!(amount > 0)) continue;
      const note = g('note'), merchant = g('merchant') || note;
      out.push({ date, type, amount, merchant, note: note || merchant, category: g('category'), accName: g('account'), src: 'csv' });
    }
    return { rows: out, warn: transfers ? `تجاهلت ${transfers} تحويل بين الحسابات (للأمان)` : '' };
  }
  const hash = (s) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };
  function paymentRows(text) {
    const out = [], seen = new Set(st().imported);
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trim(); if (!/^folosi\s*[,;|\t]/i.test(line)) continue;
      const key = hash(line.toLowerCase()); if (seen.has(key)) continue; seen.add(key);
      const p = line.split(/[,;|\t]/).map((x) => x.trim()), amtRaw = p[1] || '';
      const cur = (latin(amtRaw).match(/[A-Za-z]{3}/) || [])[0]?.toUpperCase();
      const amount = parseAmountText(amtRaw), merchant = p[2] || '', card = p[3] || '', date = parseDate(p[4] || '') || C.today();
      out.push({ date, type: 'expense', amount: amount ? Math.abs(amount) : null, cur, merchant, note: merchant, category: suggestCat(merchant) || '', card, key, src: 'pay' });
    }
    return out;
  }
  function reviewImport(rows, warn = '') {
    const d = S.data, active = d.accounts.filter((a) => !a.archived), s = st();
    if (!active.length) return toast('أضف حسابًا أولًا', true);
    if (!rows.length) return toast(warn || 'ما لقيت عمليات جديدة للاستيراد');
    const defAcc = (() => { const l = Store.lsGet('folosi_last_account'); return active.some((a) => a.id === l) ? l : active[0].id; })();
    const findAcc = (n) => { const k = norm(n); return k ? active.find((a) => norm(a.name) === k) : null; };
    rows.forEach((r) => {
      r.accountId = (r.src === 'pay' && s.cards[r.card] && active.some((a) => a.id === s.cards[r.card]) && s.cards[r.card]) || findAcc(r.accName)?.id || defAcc;
      if (!r.category && r.merchant) r.category = suggestCat(r.merchant, r.type) || '';
    });
    const exist = new Set(d.transactions.map((t) => `${t.date}|${t.type}|${Number(t.origAmount ?? t.amount).toFixed(2)}`));
    const seenRow = new Set();
    for (const r of rows) { const k = `${r.date}|${r.type}|${(r.amount || 0).toFixed(2)}|${norm(r.note || r.merchant)}`; r.dupFile = r.src === 'csv' && seenRow.has(k); seenRow.add(k); }
    const isDup = (r) => r.src === 'csv' && r.amount && (r.dupFile || exist.has(`${r.date}|${r.type}|${r.amount.toFixed(2)}`));
    const SHOW = 150;
    const cat = (r) => { const cs = d.categories[r.type]; const v = cs.includes(r.category) ? r.category : cs.includes('أخرى') && r.type === 'expense' ? 'أخرى' : cs[0]; return `<select data-f="category" aria-label="التصنيف">${cs.map((c) => `<option ${c === v ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>`; };
    const line = (r, i) => `<div class="st-imp" data-i="${i}"><label class="st-imp-h"><input type="checkbox" data-f="on" ${r.amount && !isDup(r) ? 'checked' : ''}> <b>${esc(r.merchant || r.note || 'بدون وصف')}</b> <small>${esc(dateLabel(r.date))}${r.card ? ' · ' + esc(r.card) : ''}${isDup(r) ? ' · يبدو مكرر' : ''}</small></label>
      <div class="st-imp-f"><input data-f="amount" inputmode="decimal" placeholder="المبلغ" value="${r.amount ?? ''}" aria-label="المبلغ">${r.cur ? `<small>${esc(r.cur)}</small>` : ''}<select data-f="type" aria-label="النوع"><option value="expense" ${r.type === 'expense' ? 'selected' : ''}>مصروف</option><option value="income" ${r.type === 'income' ? 'selected' : ''}>دخل</option></select>${cat(r)}${active.length > 1 ? `<select data-f="acc" aria-label="الحساب">${active.map((a) => `<option value="${esc(a.id)}" ${a.id === r.accountId ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select>` : ''}</div></div>`;
    const miss = rows.filter((r) => !r.amount).length;
    sheet(`مراجعة قبل الاستيراد (${rows.length})`, `${warn ? `<div class="notice">${esc(warn)}</div>` : ''}${miss ? `<div class="notice">${miss} عملية وصلت بدون مبلغ (يحصل أحيانًا من أبل). اكتب المبلغ أو ألغِ التحديد.</div>` : ''}
      ${rows.some((r) => r.key) ? '<p class="muted">الدفعات غير المحددة ما تظهر مرة ثانية في الاستيراد القادم.</p>' : ''}${rows.some(isDup) ? '<p class="muted">العمليات التي تبدو مكررة غير محددة؛ حددها إن كانت فعلًا جديدة.</p>' : ''}<div class="st-imp-list">${rows.slice(0, SHOW).map(line).join('')}${rows.length > SHOW ? `<p class="muted">و ${rows.length - SHOW} عملية أخرى تُستورد كما هي (بدون المكرر).</p>` : ''}</div>`, {
      submit: 'استيراد المحدد',
      onSubmit: async () => {
        const picked = [];
        document.querySelectorAll('#sheet .st-imp').forEach((el) => {
          const r = rows[Number(el.dataset.i)], g = (f) => el.querySelector(`[data-f=${f}]`);
          if (!g('on').checked) return;
          r.amount = parseAmountText(g('amount').value); r.type = g('type').value; r.category = g('category').value; if (g('acc')) r.accountId = g('acc').value; picked.push(r);
        });
        rows.slice(SHOW).forEach((r) => { if (r.amount && !isDup(r)) picked.push(r); });
        const ok = picked.filter((r) => r.amount > 0); if (!ok.length) throw new C.ValidationError('ما في عمليات محددة');
        let added = 0, failed = 0;
        const reviewed = rows.filter((r) => r.key).map((r) => r.key);
        await commit((data) => {
          // كل دفعة Apple Pay عُرضت في المراجعة تُعلَّم «مقروءة» حتى لا تتكرر في الاستيراد القادم (المحددة وغير المحددة)
          if (reviewed.length) { const s0 = mut(data); s0.imported = [...new Set([...s0.imported, ...reviewed])].slice(-2000); }
          for (const r of ok) {
            try {
              const a = data.accounts.find((x) => x.id === r.accountId); let rate;
              if (r.cur && r.cur !== a.currency) { rate = C.convert(1, r.cur, a.currency, S.rates); if (!rate) { failed++; continue; } }
              C.addTransaction(data, { type: r.type, amount: r.amount, currency: rate ? r.cur : undefined, rate, accountId: r.accountId, category: r.category, note: r.note || r.merchant || '', date: r.date, merchant: r.merchant || '' });
              added++;
              const s2 = mut(data);
              if (r.src === 'pay' && r.card) s2.cards[r.card] = r.accountId;
              if (r.merchant && r.type === 'expense') { const k = mkey(r.merchant); if (k) s2.merchants[k] = r.category; }
            } catch { failed++; }
          }
        }, null);
        toast(`تم استيراد ${added} عملية${failed ? ` (تعذر ${failed})` : ''}`, failed > 0 && !added);
      },
    });
  }
  function importSheet() {
    sheet('استيراد', `<p class="muted">اختر نوع الملف. بعد الاختيار تراجع العمليات قبل ما تنحفظ، ولا ينضاف شيء بدون موافقتك.</p>
      <label class="btn block st-file">ملف CSV (من البنك أو من فلوسي)<input type="file" id="stFileCsv" accept=".csv,.txt,text/csv,text/plain" hidden></label>
      <label class="btn block st-file">ملف دفعات Apple Pay (من الاختصار)<input type="file" id="stFilePay" accept=".txt,.csv,text/plain" hidden></label>
      <label for="stPaste" style="margin-top:12px">أو الصق نص الدفعات هنا</label><textarea id="stPaste" rows="3" placeholder="folosi,45.50,Starbucks,Visa,2026-12-04T15:20:00"></textarea>
      <button class="btn block" id="stPasteGo" style="margin-top:8px">راجع الدفعات الملصوقة</button>`, {
      onReady: () => {
        const read = (el, fn) => (el.onchange = async () => { const f = el.files[0]; if (!f) return; try { const txt = await f.text(); closeSheet(); fn(txt); } catch { toast('ما قدرت أقرأ الملف', true); } });
        read($('stFileCsv'), (t) => { if (/^\s*folosi\s*[,;|\t]/im.test(t) && !/التاريخ|date/i.test(t.split(/\r?\n/, 1)[0])) return reviewImport(paymentRows(t)); const r = csvRows(t); reviewImport(r.rows, r.warn); });
        read($('stFilePay'), (t) => reviewImport(paymentRows(t)));
        $('stPasteGo').onclick = () => { const t = $('stPaste').value; closeSheet(); reviewImport(paymentRows(t)); };
      },
    });
  }
  function viewDataIO() {
    $('v-dataio').innerHTML = `${head('استيراد وتصدير', 'more')}
      <div class="st-card"><div class="st-head"><h3>تصدير</h3></div><p class="muted">كل عملياتك بصيغة CSV تفتح في Excel وNumbers.</p><button class="btn block" data-action="export-csv">تنزيل ملف CSV</button></div>
      <div class="st-card"><div class="st-head"><h3>استيراد</h3></div><p class="muted">ملف CSV من البنك أو من فلوسي، أو دفعات Apple Pay من الاختصار.</p><button class="btn primary block" data-action="st-import">استيراد</button></div>
      <div class="st-card"><div class="st-head"><h3>ربط Apple Pay</h3></div><p class="muted">خطوات تسجيل كل دفعة تلقائيًا.</p><button class="btn block" data-action="st-guide">اعرض الخطوات</button></div>`;
  }
  function guide() {
    sheet('ربط Apple Pay', `<ol class="st-steps">
      <li>افتح تطبيق <b>الاختصارات</b> ثم <b>الأتمتة</b> ثم <b>+</b>.</li>
      <li>اختر <b>Transaction</b> (في iOS 26 اسمها <b>Wallet</b>). حدد البطاقات، وفعّل <b>تشغيل فوري</b>.</li>
      <li>أضف إجراء <b>Text</b> وركّب فيه بالترتيب: <code>folosi,</code> ثم متغير <b>Amount</b> ثم <code>,</code> ثم <b>Merchant</b> ثم <code>,</code> ثم <b>Card</b> ثم <code>,</code> ثم <b>Current Date</b> (صيغة ISO 8601).</li>
      <li>أضف إجراء <b>Append to File</b> (إضافة إلى ملف): المجلد <b>Shortcuts</b> في iCloud Drive، واسم الملف <code>folosi-inbox.txt</code>. فعّل <b>Make New Line</b>.</li>
      <li>في فلوسي اضغط <b>استيراد</b> ثم <b>ملف دفعات Apple Pay</b> واختر الملف. تراجع الدفعات وتحفظها. ما تتكرر لو استوردت نفس الملف مرة ثانية.</li></ol>
      <div class="notice">أبل أحيانًا ترسل الدفعة بدون مبلغ أو اسم تاجر. لهذا فلوسي يعرض لك الدفعات للمراجعة بدل ما يحفظها بدون ما تشوفها. وما يلتقط إلا مدفوعات Apple Pay.</div>
      <p class="muted">مثال سطر: <code>folosi,45.50,Starbucks,Visa,2026-12-04T15:20:00</code></p>`);
  }

  // ---------- إضافة سريعة عبر رابط ----------
  (ctx.onStart ||= []).push(() => {
    try {
      const p = new URLSearchParams(location.search), a = p.get('amount') || p.get('a'), m = p.get('merchant') || p.get('m');
      if (!a && !m) return;
      history.replaceState(null, '', location.pathname + location.hash);
      setTimeout(() => quickAdd({ amount: a ? String(parseAmountText(a) ?? '') : '', merchant: m || '', category: suggestCat(m || '') || '' }), 400);
    } catch { /* تجاهل */ }
  });

  return {
    views: { budgets: viewBudgets, monthreport: viewReport, dataio: viewDataIO },
    nav: { budgets: 'home', monthreport: 'home', dataio: 'more' },
    actions: {
      'quick-add': () => quickAdd(),
      'st-hide': async () => { await commit((d) => { const s = mut(d); s.hide = !s.hide; }, null, { history: false }); },
      'st-budget-total': () => budgetTotal(),
      'st-budget-cat': (b, id) => budgetCat(id),
      'st-sub-add': (b, id) => subAdd(id),
      'st-share': (b, id) => share(id),
      'st-import': () => importSheet(),
      'st-guide': () => guide(),
    },
  };
}
