// فلوسي 4.0 — واجهة «ثروتي»: صافي الثروة، الذهب، الأسهم والصناديق، الاستثمارات الأخرى، الأسعار.
import * as Wm from './wealth.js';
import * as P from './prices.js';

export function register(ctx) {
  const { S, $, esc, money, plain, toast, sheet, closeSheet, confirmBox, commit, go, head, acc, dt, C, pick, setPick, currencyOptions } = ctx;
  const disp = () => S.data.settings.displayCurrency;
  const nwNow = () => Wm.netWorth(S.data, S.rates);
  const pct = (a, b) => (b ? `${a >= 0 ? '+' : ''}${((a / b) * 100).toFixed(1)}%` : '');
  const gl = (v, cur) => (v === null || v === undefined ? '<span class="muted">—</span>' : `<span class="${v >= 0 ? 'good' : 'bad'}">${money(v, cur, { sign: true })}</span>`);
  const accOpts = (sel, { none = 'بدون — لم تُدفع من حساباتي في فلوسي' } = {}) => `<option value="">${esc(none)}</option>` + S.data.accounts.filter((a) => !a.archived).map((a) => `<option value="${esc(a.id)}"${a.id === sel ? ' selected' : ''}>${esc(a.name)} — ${a.currency} (${plain(C.balance(S.data, a), a.currency)})</option>`).join('');
  ctx.extraDiagnostics.push((d, r) => Wm.diagnoseWealth(d, r));
  Object.assign(ctx.fixers, Wm.FIXERS);

  // ---------- الأسعار ----------
  // الأسهم: تلقائي (عند الفتح، كل 15 دقيقة، يدويًا) فقط إن أضفت مفتاحك. الذهب: لا تحديث تلقائي أبدًا — اقتراح عند الطلب داخل الحاسبة فقط.
  const heldSecurities = () => { const { holdings } = Wm.replayHoldings(S.data, { strict: false }); const ids = new Set(holdings.filter((h) => h.qty > 0).map((h) => h.securityId)); return S.data.wealth.securities.filter((s) => ids.has(s.id)); };
  async function refreshPrices(manual = false) {
    if (!S.data || S.priceBusy) return;
    const key = S.data.settings.twelveDataKey, secs = heldSecurities();
    if (!key || !secs.length) { if (manual) toast(key ? 'لا توجد أسهم مملوكة لتحديثها' : 'أضف مفتاح Twelve Data من «مصدر الأسعار» أو استخدم السعر اليدوي', !key); return; }
    if (navigator.onLine === false) { if (manual) toast('لا يوجد اتصال — تُعرض آخر أسعار محفوظة', true); return; }
    S.priceBusy = true; renderIfWealth();
    try {
      const r = await P.refreshQuotes(S.data.market || {}, secs, key);
      if (!S.data) return;
      S.data.market = r.market; Wm.recordNetWorth(S.data, nwNow()); S.data.updatedAt = new Date().toISOString();
      await ctx.save();
      if (manual) toast(r.ok ? `تم تحديث ${r.ok} من ${r.tried} أسهم` : 'تعذر تحديث الأسعار — بقيت آخر أسعار محفوظة', !r.ok);
    } finally { S.priceBusy = false; renderIfWealth(); }
  }
  async function suggestGoldOnline() {
    if (navigator.onLine === false) throw new C.ValidationError('لا يوجد اتصال');
    const r = await P.refreshMetals(S.data.market || {});
    S.data.market = r.market; await ctx.save();
    if (!r.ok) throw new C.ValidationError('تعذر جلب السعر العالمي — أدخل السعر يدويًا');
    return r.market.gold;
  }
  const renderIfWealth = () => { if (['wealth', 'gold', 'stocks', 'investments', 'zakat', 'performance', 'gold-calc'].includes(S.view)) ctx.render(); };
  ctx.onStart = (ctx.onStart || []);
  ctx.onStart.push(() => {
    try { const before = JSON.stringify(S.data.netWorthHistory?.at(-1) || null); Wm.recordNetWorth(S.data, nwNow()); if (JSON.stringify(S.data.netWorthHistory.at(-1)) !== before) ctx.save(); } catch {}
    const q = Object.values(S.data.market?.quotes || {}), stale = !q.length || q.some((x) => Date.now() - Date.parse(x.fetchedAt) > 36e5);
    if (stale) refreshPrices(false);
    clearInterval(S.priceTimer);
    S.priceTimer = setInterval(() => { if (document.visibilityState === 'visible' && S.data) refreshPrices(false); }, 15 * 60 * 1000);
  });
  window.addEventListener('online', () => { if (S.data) refreshPrices(false); });

  // ---------- رسوم بيانية (SVG بلا مكتبات) ----------
  function allocBars(parts, cur) {
    const L = { liquidity: 'السيولة', gold: 'الذهب', stocks: 'الأسهم', funds: 'الصناديق', other: 'استثمارات أخرى', receivables: 'مستحقات لي' };
    const rows = Object.entries(L).map(([k, l]) => ({ k, l, v: Math.max(0, parts[k] || 0) })).filter((r) => r.v > 0);
    const total = rows.reduce((s, r) => s + r.v, 0);
    if (!total) return '<div class="empty">لا توجد أصول بعد</div>';
    return `<div class="alloc" role="table" aria-label="توزيع الأصول">${rows.sort((a, b) => b.v - a.v).map((r) => `<div class="alloc-row" role="row"><span role="cell">${r.l}</span><span class="alloc-bar" role="cell" aria-hidden="true"><i style="width:${Math.max(1.5, (r.v / total) * 100)}%"></i></span><b role="cell">${((r.v / total) * 100).toFixed(1)}%</b><small role="cell">${plain(r.v, cur)}</small></div>`).join('')}</div>`;
  }
  function trendChart(hist, cur) {
    const pts = hist.filter((h) => h.currency === cur);
    if (pts.length < 2) return '<p class="hint">يظهر الرسم بعد يومين على الأقل من التسجيل — يُحفظ صافي الثروة مرة يوميًا عند فتح التطبيق.</p>';
    const W0 = 340, H0 = 150, pad = { l: 8, r: 8, t: 12, b: 22 };
    const xs = pts.map((p) => Date.parse(p.date)), ys = pts.map((p) => p.value);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), yr = y1 - y0 || Math.abs(y1) || 1;
    const X = (x) => pad.l + ((x - x0) / (x1 - x0 || 1)) * (W0 - pad.l - pad.r), Y = (y) => pad.t + (1 - (y - (y0 - yr * 0.08)) / (yr * 1.16)) * (H0 - pad.t - pad.b);
    const d = pts.map((p, i) => `${i ? 'L' : 'M'}${X(xs[i]).toFixed(1)},${Y(p.value).toFixed(1)}`).join('');
    const ch = pts[pts.length - 1].value - pts[0].value;
    return `<div class="trend" data-trend='${esc(JSON.stringify(pts.map((p) => [p.date, p.value])))}' data-cur="${esc(cur)}">
      <p class="hint" style="margin:0 0 6px">منذ ${esc(pts[0].date)}: ${gl(ch, cur)} ${pts[0].value ? `(${pct(ch, Math.abs(pts[0].value))})` : ''}</p>
      <svg viewBox="0 0 ${W0} ${H0}" class="trend-svg" role="img" aria-label="تغير صافي الثروة عبر الزمن">
        <line x1="${pad.l}" x2="${W0 - pad.r}" y1="${H0 - pad.b}" y2="${H0 - pad.b}" class="axis"/>
        <path d="${d}" class="line"/>
        <circle class="dot" r="4" cx="${X(xs.at(-1)).toFixed(1)}" cy="${Y(ys.at(-1)).toFixed(1)}"/>
        <text x="${W0 - pad.r}" y="${H0 - 6}" text-anchor="start" class="tick">${esc(pts.at(-1).date)}</text><text x="${pad.l}" y="${H0 - 6}" text-anchor="end" class="tick">${esc(pts[0].date)}</text>
        <line class="cross" y1="${pad.t}" y2="${H0 - pad.b}" x1="-10" x2="-10"/>
      </svg><div class="trend-tip" hidden></div></div>`;
  }
  // تلميح عند اللمس/المرور على الرسم
  document.addEventListener('pointermove', (e) => {
    const svg = e.target.closest?.('.trend-svg'); if (!svg) return;
    const box = svg.closest('.trend'), pts = JSON.parse(box.dataset.trend), r = svg.getBoundingClientRect();
    const fx = (e.clientX - r.left) / r.width, i = Math.max(0, Math.min(pts.length - 1, Math.round(fx * (pts.length - 1))));
    const vb = svg.viewBox.baseVal, x = 8 + (i / (pts.length - 1 || 1)) * (vb.width - 16);
    const cr = svg.querySelector('.cross'); cr.setAttribute('x1', x); cr.setAttribute('x2', x);
    const tip = box.querySelector('.trend-tip'); tip.hidden = false; tip.textContent = `${pts[i][0]}: ${plain(pts[i][1], box.dataset.cur)}`;
  });

  // ---------- ثروتي ----------
  const curL = (c) => `${ctx.sym(c)}`;
  const costsText = (costs) => Object.entries(costs).map(([c, v]) => plain(v, c)).join(' + ') || '—';
  function renderWealth() {
    const n = nwNow(), cur = disp(), p = n.parts, g = n.gold;
    // 4.11: صفوف مضغوطة بدل بلاطات نصف عرض، وكل صف صفري يختفي، وجملة تنبيه واحدة بدل ثلاث
    const row = (ico, label, sub, value, nav) => `<li><button class="item" ${nav}><span class="ico">${ctx.icon(ico)}</span><div class="body"><div class="title">${label}</div>${sub ? `<div class="sub">${sub}</div>` : ''}</div><div class="amt">${value}</div></button></li>`;
    const m = (v, cls = '') => `<span class="${cls}">${money(v, cur)}</span>`;
    const w = S.data.wealth || {}, hasGold = !!(w.gold?.lots?.length), hasInv = !!(w.trades?.length || w.investments?.length || p.stocks || p.funds || p.other);
    const hasObl = !!(p.receivables || p.liabilities || S.data.obligations.length), hasGL = !!(n.realized || n.unrealized) || hasInv;
    const addLinks = [!hasGold && `<button class="link-btn" data-action="gold-add">ذهب</button>`, !hasInv && `<button class="link-btn" data-nav-to="stocks">أسهم وصناديق</button>`, !hasInv && `<button class="link-btn" data-action="inv-add">استثمار آخر</button>`].filter(Boolean);
    const whole = (v) => { const o = ctx.nf(cur).resolvedOptions(); return new Intl.NumberFormat(o.locale, { ...o, minimumFractionDigits: Number.isInteger(v) ? 0 : o.minimumFractionDigits }).format(v); };
    const goldSub = g.valuation ? `مقيّم: ${plain(g.valueDisplay, cur)} (${esc(g.valuation.date)})` : `${g.lots} قطعة · غير مقيّم`;
    const own = [
      row('i-wallet', 'النقد والبنوك والمحافظ', '', m(p.liquidity), 'data-nav-to="accounts"'),
      hasGold && row('i-gold', 'الذهب', goldSub, `<span class="num">${+g.grams.toFixed(3)}</span> <span class="sym">غ</span>`, 'data-nav-to="gold"'),
      p.stocks > 0 && row('i-chart', 'الأسهم', '', m(p.stocks), 'data-nav-to="stocks"'),
      p.funds > 0 && row('i-chart', 'الصناديق وETF', '', m(p.funds), 'data-nav-to="stocks"'),
      p.other > 0 && row('i-target', 'استثمارات أخرى', '', m(p.other), 'data-nav-to="investments"'),
      p.receivables > 0 && row('i-users', 'مستحقات لي', '', m(p.receivables), 'data-action="wealth-debts" data-type="receivable"'),
    ].filter(Boolean).join('');
    const owe = (p.liabilities > 0 || S.data.obligations.length) ? row('i-bill', 'ديون والتزامات عليّ', '', m(p.liabilities, 'bad'), 'data-action="wealth-debts" data-type="debt"') : '';
    const goldNote = n.partial && g.grams > 0 && !g.valuation ? ` الذهب (${+g.grams.toFixed(3)} غ) غير مقيَّم، <button class="link-btn" data-nav-to="gold-calc">قيّمه بنفسك</button>` : '';
    const hist = (S.data.netWorthHistory || []).filter((h) => h.currency === cur);
    $('v-wealth').innerHTML = `<div class="view-head"><h2>ثروتي</h2></div>
      <div class="card hero"><small>صافي الثروة${n.partial ? ' <span class="tag warn">جزئي</span>' : ''}</small><div class="big"><span class="num">${n.net < 0 ? '-' : ''}${whole(Math.abs(n.net))}</span><span class="cur">${esc(ctx.sym(cur))}</span></div>
        <div class="hero-groups"><span><small>الأصول المقيّمة</small><b class="num">${whole(n.assets)}</b></span><span><small>الالتزامات</small><b class="num">${whole(p.liabilities)}</b></span></div>
        ${n.partial ? `<small>لا يشمل أصولًا غير مقيّمة.${goldNote}</small>` : ''}</div>
      ${n.notes.filter((x) => !(goldNote && /الذهب/.test(x))).length ? `<div class="notice">${n.notes.filter((x) => !(goldNote && /الذهب/.test(x))).map((x) => `<div>• ${esc(x)}</div>`).join('')}</div>` : ''}
      <h3 class="sec-h">ما أملكه</h3><div class="card flush"><ul class="list">${own}</ul></div>
      ${owe ? `<h3 class="sec-h">ما عليّ</h3><div class="card flush"><ul class="list">${owe}</ul></div>` : ''}
      ${addLinks.length ? `<p class="wealth-add">أضف إلى ثروتك: ${addLinks.join('<span aria-hidden="true"> · </span>')}</p>` : ''}
      ${hasGL ? `<div class="card"><div class="kpis"><div><small>أرباح/خسائر محققة</small><b>${gl(n.realized, cur)}</b></div><div><small>غير محققة</small><b>${gl(n.unrealized, cur)}</b></div></div>
        <p class="hint" style="margin-bottom:0">المحققة: من البيع والتوزيعات. غير المحققة: الأسهم والاستثمارات المسعّرة فقط.</p></div>` : ''}
      ${n.assets > 0 ? `<div class="card"><h3>توزيع الأصول المقيّمة</h3>${allocBars(p, cur)}</div>` : ''}
      ${hist.length >= 2 ? `<div class="card"><h3>تغيّر صافي الثروة</h3>${trendChart(S.data.netWorthHistory || [], cur)}</div>` : ''}
      <div class="more-grid">
        ${hasGold ? `<button class="shortcut" data-nav-to="gold-calc"><span class="ico">${ctx.icon('i-gold')}</span><span>حاسبة الذهب</span></button>` : ''}
        <button class="shortcut" data-nav-to="performance"><span class="ico">${ctx.icon('i-chart')}</span><span>الأداء الاستثماري</span></button>
        <button class="shortcut" data-nav-to="zakat"><span class="ico">${ctx.icon('i-hand')}</span><span>حاسبة الزكاة</span></button>
        <button class="shortcut" data-nav-to="reports"><span class="ico">${ctx.icon('i-chart')}</span><span>التقارير</span></button>
      </div>`;
  }

  // ---------- الذهب: كميات أولًا، بلا تقييم تلقائي ----------
  const lotRow = (l) => `<li><button class="item" data-action="gold-open" data-id="${esc(l.id)}"><span class="ico">${ctx.icon('i-gold')}</span><div class="body"><div class="title">${esc(l.name)} ${l.ownership && l.ownership !== 'owned' ? `<span class="tag ${l.ownership === 'owned-elsewhere' ? '' : 'warn'}">${esc(Wm.OWNERSHIP[l.ownership])}</span>` : ''}${l.remaining <= 0 ? '<span class="tag">مُباع</span>' : l.remaining < l.grams ? '<span class="tag">بيع جزئي</span>' : ''}</div>
    <div class="sub">${esc(l.kind === 'custom' ? l.kindLabel || Wm.GOLD_KINDS.custom : Wm.GOLD_KINDS[l.kind])} · ${esc(Wm.karatLabel(l))}${(l.pieces || 1) > 1 ? ` · ${l.pieces} قطع` : ''}${l.location ? ' · ' + esc(l.location) : ''}</div></div>
    <div class="amt"><span class="num">${+l.remaining.toFixed(3)}</span> <span class="sym">غ</span>${l.costBasis !== null ? `<small>${plain(l.costBasis, l.currency)}</small>` : '<small>تكلفة مجهولة</small>'}</div></button></li>`;
  function renderGold() {
    const h = Wm.goldHoldings(S.data), lots = S.data.wealth.gold.lots, v = Wm.approvedValuation(S.data);
    const active = lots.filter((l) => !l.archived && l.remaining > 0), sold = lots.filter((l) => !l.archived && l.remaining <= 0), archived = lots.filter((l) => l.archived);
    const own = active.filter(Wm.isOwnedGold), other = active.filter((l) => !Wm.isOwnedGold(l));
    $('v-gold').innerHTML = `${head('الذهب', 'wealth')}
      <div class="card"><div class="kpis"><div><small>الوزن المملوك</small><b>${+h.grams.toFixed(3)} غ</b></div><div><small>عدد القطع</small><b>${h.pieces}</b></div><div><small>مكافئ الذهب الخالص</small><b>${+h.pureGrams.toFixed(3)} غ</b></div></div>
        ${Object.keys(h.byKarat).length ? `<div class="chip-row" style="margin-top:8px">${Object.entries(h.byKarat).map(([k, x]) => `<span class="tag">${esc(k)}: ${+x.toFixed(3)} غ</span>`).join('')}</div>` : ''}
        ${Object.keys(h.byLocation).length ? `<p class="hint" style="margin:8px 0 0">أماكن الحفظ: ${Object.entries(h.byLocation).map(([k, x]) => `${esc(k)} (${+x.toFixed(3)} غ)`).join('، ')}</p>` : ''}
        <p class="hint" style="margin:6px 0 0">تكلفة الشراء للمتبقي بعملاتها الأصلية: ${esc(costsText(h.costs))}${h.unknownCost ? ` · ${h.unknownCost} قطعة بتكلفة مجهولة` : ''}</p>
        ${h.trust.lots || h.claim.lots ? `<p class="hint" style="margin:6px 0 0">${h.trust.lots ? `أمانات لديك (لا تملكها): ${+h.trust.grams.toFixed(3)} غ · ` : ''}${h.claim.lots ? `مطالبات لم تستلمها: ${+h.claim.grams.toFixed(3)} غ` : ''} — غير محسوبة ضمن ملكيتك.</p>` : ''}
        <div class="notice info" style="margin-bottom:0">${v ? `قيمة ذهبك المعتمدة في «ثروتي»: ${plain(Wm.goldSummary(S.data, S.rates).value, v.currency)} بأسعارك بتاريخ ${esc(v.date)} (${esc(v.marketLabel)}).` : 'الذهب يُعرض بالجرامات فقط. فلوسي لا يحسب قيمته ولا يضيفه لصافي ثروتك إلا إذا قيّمته بنفسك من «حاسبة الذهب».'}</div></div>
      <div class="actions"><button class="btn primary" data-action="gold-add">إضافة ذهب</button><button class="btn" data-nav-to="gold-calc">حاسبة الذهب</button></div>
      <div class="card"><h3>ذهبي</h3>${own.length ? `<ul class="list">${own.map(lotRow).join('')}</ul>` : '<div class="empty">لم تسجل أي ذهب بعد</div>'}</div>
      ${other.length ? `<div class="card"><h3>أمانات ومطالبات (ليست ملكًا حاضرًا)</h3><ul class="list">${other.map(lotRow).join('')}</ul></div>` : ''}
      ${sold.length ? `<div class="card"><h3>مُباع بالكامل</h3><ul class="list">${sold.map(lotRow).join('')}</ul></div>` : ''}
      ${archived.length ? `<details class="card"><summary>الأرشيف (${archived.length})</summary><ul class="list">${archived.map(lotRow).join('')}</ul></details>` : ''}`;
  }
  function goldForm(id) {
    const l = id ? S.data.wealth.gold.lots.find((x) => x.id === id) : null;
    const sold = l && S.data.wealth.gold.sales.some((s) => s.lotId === l.id);
    const lastCur = S.data.settings.lastGoldCurrency || '';
    const curSel = (name, sel) => `<select name="${name}" required><option value="">— اختر العملة —</option>${currencyOptions(sel)}</select>`;
    sheet(l ? 'تعديل قطعة ذهب' : 'إضافة ذهب', `
      <label for="gN">اسم القطعة</label><input id="gN" name="name" required maxlength="90" placeholder="سبيكة 10 غ، طقم الزفاف، ليرة…" value="${esc(l?.name || '')}">
      <div class="grid2"><div><label>النوع</label><select name="kind">${Object.entries(Wm.GOLD_KINDS).map(([k, v]) => `<option value="${k}"${(l?.kind || 'jewelry') === k ? ' selected' : ''}>${v}</option>`).join('')}</select></div>
        <div><label>العيار</label><select name="karat" ${sold ? 'disabled' : ''}>${Wm.KARATS.map((k) => `<option value="${k}"${(l?.karat ?? 21) === k ? ' selected' : ''}>عيار ${k}</option>`).join('')}<option value="custom"${l?.karat === 'custom' ? ' selected' : ''}>عيار/نقاء مخصص</option></select></div></div>
      <div id="gKL" hidden><label>اسم النوع</label><input name="kindLabel" maxlength="40" value="${esc(l?.kindLabel || '')}"></div>
      <div id="gPu" hidden><label>النقاء (عيار مثل 14، أو نسبة 0.585، أو بالألف 585)</label><input name="purity" inputmode="decimal" value="${l?.karat === 'custom' ? esc(l.purity) : ''}"></div>
      <div class="grid2"><div><label>الوزن الصافي للذهب (غ)</label><input name="grams" inputmode="decimal" required value="${esc(l?.grams ?? '')}" ${sold ? 'disabled' : ''}></div>
        <div><label>الوزن الإجمالي (غ) — مع الأحجار</label><input name="grossGrams" inputmode="decimal" placeholder="اختياري" value="${esc(l && l.grossGrams !== l.grams ? l.grossGrams : '')}"></div></div>
      <div class="grid2"><div><label>عدد القطع</label><input name="pieces" inputmode="numeric" value="${esc(l?.pieces ?? 1)}"></div>
        <div><label>الحيازة</label><select name="ownership">${Object.entries(Wm.OWNERSHIP).map(([k, v]) => `<option value="${k}"${(l?.ownership || 'owned') === k ? ' selected' : ''}>${v}</option>`).join('')}</select></div></div>
      <div id="gHolder" hidden><label id="gHolderL">اسم الشخص</label><input name="holder" maxlength="90" value="${esc(l?.holder || '')}"></div>
      ${l ? '' : `<label>كيف حصلت عليه؟</label><div class="seg">${pick('acquisition', 'owned', 'أصل أملكه من قبل')}${pick('acquisition', 'purchase', 'شراء جديد الآن')}</div><input type="hidden" name="acquisition" value="owned">
        <p class="hint" id="gAcqH"></p>
        <div id="gOwned"><label>هل تعرف تكلفة اقتنائه؟</label><div class="seg">${pick('costKnown', 'yes', 'نعم')}${pick('costKnown', 'no', 'لا — مجهولة')}</div><input type="hidden" name="costKnown" value="no"></div>
        <div id="gCost" hidden><div class="grid2" style="grid-template-columns:3fr 2fr"><div><label>سعر الشراء (دون المصنعية)</label><input name="cost" inputmode="decimal"></div><div><label>عملة الشراء</label>${curSel('currency', lastCur)}</div></div>
          <div class="grid2"><div><label>المصنعية</label><input name="making" inputmode="decimal" placeholder="0"></div><div><label>رسوم إضافية</label><input name="fees" inputmode="decimal" placeholder="0"></div></div>
          <div class="cur-echo" id="gEcho" hidden></div>
          <div id="gAccBox" hidden><label>دُفع من حساب</label><select name="accountId">${accOpts('', { none: 'بدون — دفعت من خارج حساباتي في فلوسي' })}</select><div id="gPaid" hidden><label id="gPaidL"></label><input name="paid" inputmode="decimal"></div>
          <p class="hint">يُخصم من الحساب مرة واحدة (تبادل نقد بذهب — لا يُحتسب مصروفًا).</p></div></div>
        <label>تاريخ الشراء/الاقتناء</label><input type="date" name="date" value="${C.today()}">`}
      ${l?.acquisition === 'owned' && !l.txId ? `<label>تكلفة الاقتناء</label><div class="seg">${pick('costKnown', 'yes', 'معروفة')}${pick('costKnown', 'no', 'مجهولة')}</div><input type="hidden" name="costKnown" value="${l.costKnown ? 'yes' : 'no'}">
        <div id="gOwnCost" ${l.costKnown ? '' : 'hidden'}><div class="grid2" style="grid-template-columns:3fr 2fr"><div><label>التكلفة</label><input name="cost" inputmode="decimal" value="${esc(l.cost || '')}"></div><div><label>عملة الشراء</label>${curSel('currency', l.currency || lastCur)}</div></div>
        <div class="grid2"><div><label>المصنعية</label><input name="making" inputmode="decimal" value="${esc(l.making || '')}"></div><div><label>رسوم</label><input name="fees" inputmode="decimal" value="${esc(l.fees || '')}"></div></div><div class="cur-echo" id="gEcho" hidden></div></div>` : ''}
      ${l ? '' : `<label>مكان الحفظ</label><input name="location" maxlength="90" placeholder="الخزنة، البنك، عند الوالدة…">`}
      <label>البائع (اختياري)</label><input name="seller" maxlength="90" value="${esc(l?.seller || '')}">
      <label>ملاحظات</label><input name="note" maxlength="300" value="${esc(l?.note || '')}">`, {
      submit: l ? 'حفظ' : 'إضافة',
      onReady: (b, form) => { if (!l) { setPick(form, 'acquisition', 'owned'); setPick(form, 'costKnown', 'no'); } else if (form.elements.costKnown) setPick(form, 'costKnown', form.elements.costKnown.value); },
      onChange: (form) => {
        const E = form.elements;
        $('gKL').hidden = E.kind.value !== 'custom'; $('gPu').hidden = E.karat.value !== 'custom';
        const own = E.ownership.value; $('gHolder').hidden = own === 'owned';
        $('gHolderL').textContent = own === 'trust' ? 'صاحب الذهب (الأمانة له)' : own === 'claim' ? 'المطالَب (من سيسلمك الذهب)' : 'الشخص المحفوظ عنده';
        const showCost = l ? E.costKnown?.value === 'yes' : (E.acquisition.value === 'purchase' || E.costKnown.value === 'yes');
        if (!l) {
          const purchase = E.acquisition.value === 'purchase';
          $('gOwned').hidden = purchase; $('gCost').hidden = !showCost; $('gAccBox').hidden = !purchase;
          $('gAcqH').textContent = purchase ? 'شراء ينفذ اليوم: يمكن خصمه من حساب. التكلفة مطلوبة.' : 'ذهب تملكه منذ مدة: لا يُخصم أي مبلغ من حساباتك الحالية.';
          const a = acc(E.accountId.value), diff = a && E.currency.value && a.currency !== E.currency.value;
          $('gPaid').hidden = !diff; if (diff) $('gPaidL').textContent = `المبلغ المدفوع فعلًا بـ ${a.currency} (شامل المصنعية والرسوم)`;
        } else if ($('gOwnCost')) $('gOwnCost').hidden = !showCost;
        // صدى العملة: يرى المستخدم المبلغ كما سيُحفظ حرفيًا
        const echo = $('gEcho');
        if (echo && E.cost) { const n = C.parseAmount(E.cost.value), c = E.currency?.value; echo.hidden = !(n > 0); echo.innerHTML = !c ? '<b class="bad">اختر عملة الشراء</b>' : `سيُحفظ سعر الشراء: <b>${plain(n, c)}</b> (${esc(ctx.curName(c))}) — ولن يتغير بتغيير عملة العرض.`; }
      },
      onSubmit: async (v) => {
        if (v.currency) await commit((d) => { d.settings.lastGoldCurrency = v.currency; }, null, { history: false });
        if (l) return commit((d) => Wm.updateGoldLot(d, l.id, { ...v, grams: sold ? undefined : v.grams, karat: sold ? undefined : v.karat, purity: sold ? undefined : v.purity }), 'تم الحفظ', { label: `تعديل ذهب «${l.name}»` });
        const purchase = v.acquisition === 'purchase';
        await commit((d) => Wm.addGoldLot(d, { ...v, accountId: purchase ? v.accountId : '' }), 'تمت إضافة الذهب', { label: `إضافة ذهب «${v.name}» ${v.grams}غ` });
      },
    });
  }
  function goldOpen(id) {
    const l = S.data.wealth.gold.lots.find((x) => x.id === id); if (!l) return;
    const sales = S.data.wealth.gold.sales.filter((s) => s.lotId === id).sort((a, b) => b.date.localeCompare(a.date));
    const li = (k, v) => `<li class="item"><div class="body"><div class="sub">${k}</div><div class="title">${v}</div></div></li>`;
    sheet(l.name, `
      <div class="kpis"><div><small>المتبقي</small><b>${+l.remaining.toFixed(3)} غ</b></div><div><small>${esc(Wm.karatLabel(l))}</small><b>${+(l.remaining * l.purity).toFixed(3)} غ خالص</b></div><div><small>القطع</small><b>${l.pieces || 1}</b></div></div>
      <ul class="list" style="margin-top:8px">
        ${li('الحيازة', `${esc(Wm.OWNERSHIP[l.ownership || 'owned'])}${l.holder ? ' — ' + esc(l.holder) : ''}`)}
        ${li('الاقتناء', `${l.acquisition === 'owned' ? 'أصل مملوك سابقًا (لم يُخصم من أي حساب)' : 'شراء'} · ${esc(l.date)}${l.accountId ? ' · من ' + esc(acc(l.accountId)?.name || '؟') : ''}`)}
        ${li('سعر الشراء بعملته الأصلية', l.costBasis === null ? 'مجهول' : `<b>${plain(l.costBasis, l.currency)}</b> <small>(${esc(ctx.curName(l.currency))}: سعر ${plain(l.cost, l.currency)} + مصنعية ${plain(l.making, l.currency)} + رسوم ${plain(l.fees, l.currency)})</small>`)}
        ${l.grossGrams && l.grossGrams !== l.grams ? li('الوزن الإجمالي مع الإضافات', `${l.grossGrams} غ`) : ''}
        ${li('مكان الحفظ', esc(l.location || 'غير محدد'))}
        ${(l.moves || []).length ? li('سجل النقل', l.moves.map((m) => `${esc(m.date)}: ${esc(m.from || '—')} ← ${esc(m.to)}`).join('<br>')) : ''}
        ${l.seller ? li('البائع', esc(l.seller)) : ''}${l.note ? li('ملاحظات', esc(l.note)) : ''}
        ${(l.fixes || []).length ? li('تصحيحات', l.fixes.map((f) => `${esc(f.at.slice(0, 10))}: العملة ${esc(f.from)} ← ${esc(f.to)}`).join('<br>')) : ''}
      </ul>
      ${ctx.attachList ? ctx.attachList('gold', l.id) : ''}
      <div class="actions">${l.remaining > 0 && Wm.isOwnedGold(l) ? `<button class="btn primary" data-action="gold-sell" data-id="${esc(l.id)}">بيع</button>` : ''}<button class="btn" data-action="gold-move" data-id="${esc(l.id)}">نقل مكان الحفظ</button><button class="btn" data-action="gold-edit" data-id="${esc(l.id)}">تعديل</button><button class="btn" data-action="gold-calc-lot" data-id="${esc(l.id)}">احسب قيمتها</button></div>
      <h3 style="margin-top:14px">سجل البيع</h3>${sales.length ? `<ul class="list">${sales.map((s) => `<li class="item"><div class="body"><div class="title">${+s.grams.toFixed(3)} غ بـ ${plain(s.net, s.currency)}</div><div class="sub">${esc(s.date)}${s.accountId ? ' · إلى ' + esc(acc(s.accountId)?.name || '؟') : ''} · ${s.realized === null ? (l.costBasis === null ? 'ربح غير معروف (تكلفة مجهولة)' : 'ربح غير محسوب (عملة البيع ≠ عملة الشراء)') : `ربح محقق ${plain(s.realized, s.currency)}`}</div></div><button class="btn small ghost-danger" data-action="gold-cancel-sale" data-id="${esc(s.id)}">إلغاء</button></li>`).join('')}</ul>` : '<div class="empty">لا مبيعات</div>'}
      <div class="actions">${!l.txId && l.costBasis !== null ? `<button class="btn small" data-action="gold-relabel" data-id="${esc(l.id)}">تصحيح عملة الشراء</button>` : ''}${l.remaining <= 0 ? `<button class="btn small" data-action="gold-archive" data-id="${esc(l.id)}">${l.archived ? 'إلغاء الأرشفة' : 'أرشفة'}</button>` : ''}<button class="btn small ghost-danger" data-action="gold-delete" data-id="${esc(l.id)}">حذف القطعة…</button></div>`);
  }
  function goldRelabel(id) {
    const l = S.data.wealth.gold.lots.find((x) => x.id === id); if (!l) return;
    sheet('تصحيح عملة سعر الشراء', `<p class="muted">المسجل حاليًا: <b>${plain(l.costBasis, l.currency)}</b></p>
      <p class="hint">إذا أدخلت الرقم بعملة غير صحيحة (مثلًا 2,000,000 وهي بالريال اليمني لكنها حُفظت بالريال السعودي أو الدولار)، اختر العملة الصحيحة. <b>الرقم لا يتغير ولا يُحوَّل</b> — تتغير العملة فقط. يُسجل في سجل التعديلات ويمكن التراجع.</p>
      <label>العملة الصحيحة</label><select name="currency" required><option value="">— اختر —</option>${currencyOptions('')}</select><div class="cur-echo" id="rlEcho"></div>`, {
      submit: 'تصحيح العملة', onChange: (f) => { const c = f.elements.currency.value; $('rlEcho').innerHTML = c ? `سيصبح: <b>${plain(l.costBasis, c)}</b>` : ''; },
      onSubmit: async (v) => { if (!v.currency) throw new C.ValidationError('اختر العملة'); await commit((d) => Wm.relabelGoldCurrency(d, id, v.currency), 'صُححت العملة', { label: `تصحيح عملة ذهب «${l.name}» ${l.currency} ← ${v.currency}` }); goldOpen(id); return false; },
    });
  }
  function goldMove(id) {
    const l = S.data.wealth.gold.lots.find((x) => x.id === id); if (!l) return;
    sheet(`نقل «${l.name}»`, `<p class="muted">المكان الحالي: ${esc(l.location || 'غير محدد')}</p><label>المكان الجديد</label><input name="to" required maxlength="90">
      <label>عند شخص (اختياري)</label><input name="holder" maxlength="90" value="${esc(l.holder || '')}"><label>التاريخ</label><input type="date" name="date" value="${C.today()}"><label>ملاحظة</label><input name="note" maxlength="160">`, {
      submit: 'نقل', onSubmit: async (v) => { await commit((d) => Wm.moveGold(d, id, v), 'تم النقل', { label: `نقل ذهب «${l.name}» إلى ${v.to}` }); goldOpen(id); return false; },
    });
  }
  function goldSell(id) {
    const l = S.data.wealth.gold.lots.find((x) => x.id === id); if (!l) return;
    sheet(`بيع من «${l.name}»`, `
      <p class="muted">المتبقي ${+l.remaining.toFixed(3)} غ ${esc(Wm.karatLabel(l))}</p>
      <label>الوزن المباع (غ)</label><input name="grams" inputmode="decimal" value="${esc(l.remaining)}" required>
      <div class="grid2" style="grid-template-columns:3fr 2fr"><div><label>مبلغ البيع</label><input name="proceeds" class="amount-input" inputmode="decimal" required></div><div><label>العملة</label><select name="currency" required><option value="">— اختر —</option>${currencyOptions(l.currency || '')}</select></div></div>
      <label>رسوم البيع (اختياري)</label><input name="fees" inputmode="decimal" placeholder="0">
      <label>استُلم في حساب</label><select name="accountId">${accOpts('', { none: 'بدون — لم يدخل حساباتي في فلوسي' })}</select>
      <div id="gsR" hidden><label id="gsRL"></label><input name="received" inputmode="decimal"></div>
      <label>التاريخ</label><input type="date" name="date" value="${C.today()}"><label>ملاحظة</label><input name="note" maxlength="200">
      <div class="hint" id="gsH"></div>`, {
      submit: 'تسجيل البيع',
      onChange: (form) => {
        const E = form.elements, gm = C.parseAmount(E.grams.value), pr = C.parseAmount(E.proceeds.value), fe = C.parseAmount(E.fees.value) || 0, c = E.currency.value;
        const a = acc(E.accountId.value), diff = a && c && a.currency !== c;
        $('gsR').hidden = !diff; if (diff) $('gsRL').textContent = `المبلغ المستلم فعلًا بـ ${a.currency}`;
        $('gsH').innerHTML = !c ? '' : l.costBasis !== null && c === l.currency && gm > 0 && pr > 0 ? `تكلفة هذا الجزء ${plain(l.costBasis * (gm / l.grams), c)} ← ربح محقق ${plain(pr - fe - l.costBasis * (gm / l.grams), c)}.` : l.costBasis !== null && c !== l.currency ? 'عملة البيع تختلف عن عملة الشراء — لن يُحسب ربح محقق (لا تحويل ضمني).' : '';
      },
      onSubmit: async (v) => { await commit((d) => Wm.sellGold(d, l.id, v), 'تم تسجيل البيع', { label: `بيع ${v.grams}غ من «${l.name}»` }); goldOpen(l.id); return false; },
    });
  }
  async function goldDelete(id) {
    const l = S.data.wealth.gold.lots.find((x) => x.id === id); if (!l) return;
    const eff = Wm.goldDeleteEffects(S.data, id);
    if (!eff.linked) { if (await confirmBox({ title: 'حذف القطعة؟', text: `«${l.name}» ليست مرتبطة بأي حركة على حساباتك. يمكنك التراجع.`, ok: 'حذف', danger: true })) { await commit((d) => Wm.deleteGoldLot(d, id), 'تم الحذف', { label: `حذف ذهب «${l.name}»` }); closeSheet(); } return; }
    sheet(`حذف «${l.name}»`, `<div class="notice">لهذه القطعة ${eff.linked} حركة على حساباتك (شراء${eff.sales ? ` و${eff.sales} بيع` : ''}). اختر مصيرها:</div>
      <button class="btn block" id="gdKeep">حذف القطعة فقط — إبقاء الحركات والأرصدة كما هي</button><p class="hint">مناسب إن كانت القطعة سُجلت مرتين بالخطأ والمال خرج فعلًا.</p>
      <button class="btn ghost-danger block" id="gdRev" style="margin-top:10px">حذف القطعة وحركاتها (يعود المال للحساب)</button><p class="hint">فقط إن لم يحدث الشراء/البيع فعلًا.</p>`);
    $('gdKeep').onclick = async () => { await commit((d) => Wm.deleteGoldLot(d, id, { mode: 'keep' }), 'تم الحذف', { label: `حذف ذهب «${l.name}» (مع إبقاء الحركات)` }); closeSheet(); };
    $('gdRev').onclick = async () => { if (!(await confirmBox({ title: 'حذف مع عكس الحركات؟', text: 'ستُحذف حركات الشراء والبيع المرتبطة وتعود الأرصدة كما كانت قبلها.', ok: 'حذف وعكس', danger: true }))) return; await commit((d) => Wm.deleteGoldLot(d, id, { mode: 'reverse' }), 'تم الحذف', { label: `حذف ذهب «${l.name}» مع حركاته`, snapshot: 'pre-fix' }); closeSheet(); };
  }

  // ---------- حاسبة الذهب (يدوية، لا تغيّر أي بيانات) ----------
  S.gcalc ||= { scope: 'all', lotId: '', grams: '', karat: '21', purity: '', market: 'SA', marketLabel: '', currency: '', basis: 'karat', side: 'sell', prices: {}, fees: '', discountPct: '' };
  function calcItems(st) {
    const lots = S.data.wealth.gold.lots.filter((l) => Wm.isOwnedGold(l) && l.remaining > 0);
    if (st.scope === 'manual') { const g = C.parseAmount(st.grams); if (!(g > 0)) return []; let purity; try { purity = Wm.purityOf({ karat: st.karat, purity: st.purity }); } catch { return []; } return [{ name: 'وزن يدوي', grams: g, karat: st.karat === 'custom' ? 'custom' : Number(st.karat), purity }]; }
    if (st.scope === 'lot') return Wm.lotItems(lots.filter((l) => l.id === st.lotId));
    if (st.scope.startsWith('k:')) return Wm.lotItems(lots.filter((l) => (Wm.KARATS.includes(Number(l.karat)) ? String(l.karat) : 'p' + Math.round(l.purity * 1000)) === st.scope.slice(2)));
    return Wm.lotItems(lots);
  }
  function renderGoldCalc() {
    const st = S.gcalc, lots = S.data.wealth.gold.lots.filter((l) => Wm.isOwnedGold(l) && l.remaining > 0);
    const items = calcItems(st), keys = st.basis === '24' ? ['24'] : [...new Set(items.map((i) => (Wm.KARATS.includes(Number(i.karat)) ? String(i.karat) : 'p' + Math.round(i.purity * 1000))))];
    let res = null, err = '';
    if (st.currency && items.length) { try { res = Wm.goldCalc(items, { prices: st.prices, basis: st.basis, currency: st.currency, fees: st.fees, discountPct: st.discountPct }); } catch (e) { err = ctx.errText(e); } }
    const yemen = st.market.startsWith('YE'), online = !!S.data.settings.goldOnline, g = S.data.market?.gold;
    const kl = (k) => (k.startsWith('p') ? `نقاء ${Number(k.slice(1)) / 10}%` : `عيار ${k}`);
    $('v-gold-calc').innerHTML = `${head('حاسبة الذهب', 'gold')}
      <div class="notice info">حاسبة يدوية: تدخل سعر الجرام بنفسك فتظهر القيمة التقديرية. <b>لا تغيّر أي بيانات</b> — لا الكميات ولا أسعار الشراء ولا الأرصدة — إلا إذا اخترت «حفظ التقييم».</div>
      <div class="card"><label>ماذا تحسب؟</label><select id="gcScope"><option value="all">كل ذهبي المملوك (${lots.length} قطعة)</option>${[...new Set(lots.map((l) => (Wm.KARATS.includes(Number(l.karat)) ? String(l.karat) : 'p' + Math.round(l.purity * 1000))))].map((k) => `<option value="k:${k}">كل قطع ${kl(k)}</option>`).join('')}<option value="lot">قطعة واحدة</option><option value="manual">وزن أدخله يدويًا</option></select>
        <div id="gcLot" ${st.scope === 'lot' ? '' : 'hidden'}><label>القطعة</label><select id="gcLotSel">${lots.map((l) => `<option value="${esc(l.id)}"${l.id === st.lotId ? ' selected' : ''}>${esc(l.name)} — ${+l.remaining.toFixed(3)} غ ${esc(Wm.karatLabel(l))}</option>`).join('')}</select></div>
        <div id="gcMan" class="grid2" ${st.scope === 'manual' ? '' : 'hidden'}><div><label>الوزن (غ)</label><input id="gcGrams" inputmode="decimal" value="${esc(st.grams)}"></div><div><label>العيار</label><select id="gcKarat">${Wm.KARATS.map((k) => `<option${String(k) === st.karat ? ' selected' : ''}>${k}</option>`).join('')}<option value="custom"${st.karat === 'custom' ? ' selected' : ''}>مخصص</option></select></div></div>
        <div id="gcPur" ${st.scope === 'manual' && st.karat === 'custom' ? '' : 'hidden'}><label>النقاء</label><input id="gcPurity" inputmode="decimal" value="${esc(st.purity)}"></div>
        <div class="grid2"><div><label>السوق</label><select id="gcMarket">${Object.entries(Wm.GOLD_MARKETS).map(([k, v]) => `<option value="${k}"${k === st.market ? ' selected' : ''}>${v.label}</option>`).join('')}</select></div>
          <div><label>العملة</label><select id="gcCur"><option value="">— اختر —</option>${currencyOptions(st.currency)}</select></div></div>
        <div id="gcML" ${st.market === 'custom' ? '' : 'hidden'}><label>اسم السوق/البلد</label><input id="gcMarketLabel" maxlength="60" value="${esc(st.marketLabel)}"></div>
        <label>السعر الذي ستدخله</label><div class="seg"><button data-gc-basis="karat" aria-pressed="${st.basis === 'karat'}">لنفس العيار</button><button data-gc-basis="24" aria-pressed="${st.basis === '24'}">سعر عيار 24</button></div>
        <label>نوع السعر</label><div class="seg"><button data-gc-side="sell" aria-pressed="${st.side === 'sell'}">سعر البيع للمحل</button><button data-gc-side="buy" aria-pressed="${st.side === 'buy'}">سعر الشراء من المحل</button></div>
        <p class="hint" style="margin-top:4px">${st.side === 'sell' ? 'كم سيدفع لك المحل إن بعت.' : 'كم ستدفع لو اشتريت نفس الذهب اليوم.'}</p>
        ${keys.map((k) => `<label>سعر جرام ${kl(k)}${st.currency ? ` (${esc(st.currency)})` : ''}</label><input data-gc-price="${k}" inputmode="decimal" value="${esc(st.prices[k] || '')}">`).join('')}
        <div class="grid2"><div><label>${st.side === 'sell' ? 'خصم المحل %' : 'زيادة/خصم %'}</label><input id="gcDisc" inputmode="decimal" placeholder="0" value="${esc(st.discountPct)}"></div><div><label>رسوم ثابتة</label><input id="gcFees" inputmode="decimal" placeholder="0" value="${esc(st.fees)}"></div></div>
        ${yemen ? '<p class="hint">لا يوجد سعر موحد لكل اليمن: أدخل سعر سوق ' + esc(Wm.GOLD_MARKETS[st.market].label.split('— ')[1]) + ' الذي تتعامل به، بالريال اليمني عادة.</p>' : ''}
        <details style="margin-top:10px"${online ? ' open' : ''}><summary class="muted">اقتراح سعر من الإنترنت (مغلق افتراضيًا)</summary>
          <label class="check"><input type="checkbox" id="gcOnline" ${online ? 'checked' : ''}> السماح باقتراح سعر عالمي من الإنترنت</label>
          ${online ? `<button class="btn small" id="gcSuggest" ${st.currency ? '' : 'disabled'}>اقترح سعر جرام 24 بالسعر العالمي</button>
            ${g?.usdPerOz ? `<p class="hint">آخر سعر عالمي: ${plain(g.usdPerOz, 'USD')} للأونصة — ${esc(g.sourceName || 'Gold API')} — ${esc(dt(g.fetchedAt))}</p>` : ''}
            <p class="hint"><b>سعر عالمي نظري (Spot)</b> للذهب الخالص، وليس سعر محلات ${yemen ? 'صنعاء أو عدن' : 'السوق المحلي'}، ولا يشمل المصنعية، ولا يميز بين سعر البيع والشراء. الاقتراح يملأ الخانة فقط ولا يُحفظ.</p>` : '<p class="hint">عند التفعيل يُجلب السعر العالمي من gold-api.com عند ضغطك فقط.</p>'}</details></div>
      <div class="card"><h3>النتيجة التقديرية</h3>
        ${!items.length ? '<div class="empty">لا يوجد ذهب للحساب</div>' : !st.currency ? '<div class="empty">اختر العملة</div>' : err ? `<p class="bad">${esc(err)}</p>` : `
          <ul class="list">${res.lines.map((x) => `<li class="item"><div class="body"><div class="title">${esc(x.name)}</div><div class="sub">${+x.grams.toFixed(3)} غ × ${x.pricePerGram === null ? '<span class="bad">بلا سعر</span>' : plain(x.pricePerGram, st.currency)}${x.how ? ' · ' + esc(x.how) : ''}</div></div><div class="amt">${x.value === null ? '—' : money(x.value, st.currency)}</div></li>`).join('')}</ul>
          <div class="kpis" style="margin-top:8px"><div><small>الإجمالي</small><b>${money(res.gross, st.currency)}</b></div><div><small>خصم/رسوم</small><b>${money(res.discount + res.fees, st.currency)}</b></div><div><small>${st.side === 'sell' ? 'صافي البيع التقديري' : 'قيمة الشراء التقديرية'}</small><b class="good">${money(res.net, st.currency)}</b></div></div>
          ${res.missing.length ? `<p class="hint bad">بعض العيارات بلا سعر ولم تُحسب.</p>` : ''}
          <div class="actions"><button class="btn" id="gcCopy">نسخ النتيجة</button><button class="btn primary" id="gcSave">حفظ كتقييم بتاريخ اليوم…</button></div>`}</div>
      ${(S.data.wealth.gold.valuations || []).length ? `<div class="card"><h3>تقييمات محفوظة</h3><ul class="list">${[...S.data.wealth.gold.valuations].reverse().map((v) => `<li class="item"><div class="body"><div class="title">${esc(v.date)} — ${esc(v.marketLabel)} ${v.approved ? '<span class="tag">معتمد في ثروتي</span>' : ''}</div><div class="sub">${Object.entries(v.prices).map(([k, p]) => `${kl(k)}: ${plain(p, v.currency)}`).join(' · ')} · ${v.basis === '24' ? 'على أساس 24' : 'لنفس العيار'}${v.source === 'online' ? ' · اقتراح عالمي' : ''}</div></div><button class="btn small" data-action="gval-approve" data-id="${esc(v.id)}">${v.approved ? 'إلغاء الاعتماد' : 'اعتماد'}</button><button class="btn small ghost-danger" data-action="gval-del" data-id="${esc(v.id)}">حذف</button></li>`).join('')}</ul>
        <p class="hint">التقييم المعتمد فقط يدخل في «ثروتي» وحاسبة الزكاة، بأسعاره وتاريخه، ويُطبق على الكميات الحالية.</p></div>` : ''}`;
    const set = (k, v, re = true) => { S.gcalc = { ...S.gcalc, [k]: v }; if (re) { const fid = document.activeElement?.id || document.activeElement?.dataset?.gcPrice, pos = document.activeElement?.selectionStart; renderGoldCalc(); const el = $(fid) || document.querySelector(`[data-gc-price="${fid}"]`); if (el) { el.focus(); try { el.setSelectionRange(pos, pos); } catch {} } } };
    $('gcScope').value = st.scope; $('gcScope').onchange = (e) => set('scope', e.target.value);
    $('gcLotSel') && ($('gcLotSel').onchange = (e) => set('lotId', e.target.value)); if (st.scope === 'lot' && !st.lotId && lots[0]) S.gcalc.lotId = lots[0].id;
    $('gcGrams').oninput = (e) => set('grams', e.target.value); $('gcKarat').onchange = (e) => set('karat', e.target.value); $('gcPurity').oninput = (e) => set('purity', e.target.value);
    $('gcMarket').onchange = (e) => { const m = Wm.GOLD_MARKETS[e.target.value]; S.gcalc.market = e.target.value; if (m.currency && !S.gcalc.currency) S.gcalc.currency = m.currency; renderGoldCalc(); };
    $('gcCur').onchange = (e) => set('currency', e.target.value); $('gcMarketLabel').oninput = (e) => set('marketLabel', e.target.value, false);
    $('v-gold-calc').querySelectorAll('[data-gc-basis]').forEach((b) => (b.onclick = () => set('basis', b.dataset.gcBasis)));
    $('v-gold-calc').querySelectorAll('[data-gc-side]').forEach((b) => (b.onclick = () => set('side', b.dataset.gcSide)));
    $('v-gold-calc').querySelectorAll('[data-gc-price]').forEach((i) => (i.oninput = () => set('prices', { ...S.gcalc.prices, [i.dataset.gcPrice]: i.value })));
    $('gcDisc').oninput = (e) => set('discountPct', e.target.value); $('gcFees').oninput = (e) => set('fees', e.target.value);
    $('gcOnline').onchange = (e) => commit((d) => { d.settings.goldOnline = e.target.checked; }, null, { history: false });
    $('gcSuggest') && ($('gcSuggest').onclick = async () => {
      try {
        // في سوق يمني بالريال اليمني: التحويل بسعر صرف ذلك السوق (صنعاء/عدن) كما أدخلته، لا بسعر الصرف العام
        let r = S.rates;
        if (st.currency === 'YER' && st.market.startsWith('YE')) { const k = st.market === 'YE-ADEN' ? 'aden' : 'sanaa'; if (!(Number(S.rates?.yer?.[k]?.value) > 0)) throw new C.ValidationError(`أدخل سعر الريال اليمني في ${k === 'aden' ? 'عدن' : 'صنعاء'} أولًا (الإعدادات ← سعر الريال اليمني) — لا نستخدم سعرًا عامًا لليمن`); r = C.withYerMarket(S.rates, k); }
        const gq = await suggestGoldOnline(); const p = Wm.gramPrice({ gold: gq }, st.currency, r); if (p === null) throw new C.ValidationError(`لا يوجد سعر صرف لـ ${st.currency}`); S.gcalc.basis = '24'; S.gcalc.prices = { ...S.gcalc.prices, 24: String(+p.toFixed(2)) }; S.gcalc.suggested = true; renderGoldCalc(); toast('اقتراح عالمي نظري — راجعه قبل الاعتماد'); }
      catch (e) { toast(ctx.errText(e), true); }
    });
    $('gcCopy') && ($('gcCopy').onclick = () => { const t = `حاسبة الذهب — ${C.today()} — ${Wm.GOLD_MARKETS[st.market].label}${st.marketLabel ? ' ' + st.marketLabel : ''}\n` + res.lines.map((x) => `${x.name}: ${x.grams} غ × ${x.pricePerGram ?? '—'} = ${x.value ?? '—'} ${st.currency}`).join('\n') + `\nالصافي التقديري: ${res.net} ${st.currency} (تقدير وليس سعرًا رسميًا)`; navigator.clipboard?.writeText(t).then(() => toast('تم النسخ'), () => toast('تعذر النسخ', true)); });
    $('gcSave') && ($('gcSave').onclick = async () => {
      const approve = await confirmBox({ title: 'حفظ التقييم', text: `سيُحفظ تقييم بأسعارك بتاريخ ${C.today()} (${Wm.GOLD_MARKETS[st.market].label}، ${st.currency}). هل تريد اعتماده ليظهر في «ثروتي» وحاسبة الزكاة؟ لن يغيّر أي قطعة أو سعر شراء أو رصيد.`, ok: 'حفظ واعتماد', cancel: 'حفظ فقط' });
      await commit((d) => Wm.saveGoldValuation(d, { ...st, source: st.suggested ? 'online' : 'manual', approve }), approve ? 'حُفظ التقييم واعتُمد' : 'حُفظ التقييم (غير معتمد)', { label: `تقييم ذهب ${C.today()}` }); renderGoldCalc();
    });
  }

  // ---------- الأسهم والصناديق ----------
  function renderStocks() {
    const cur = disp(), s = Wm.securitiesSummary(S.data, S.rates), w = S.data.wealth;
    const key = S.data.settings.twelveDataKey, errs = S.data.market?.quoteErrors || {};
    const byPf = {}; for (const r of s.rows) if (r.qty > 0 || r.realized || r.dividends) (byPf[r.portfolioId] ||= []).push(r);
    $('v-stocks').innerHTML = `${head('الأسهم والصناديق', 'wealth')}
      <div class="card"><div class="kpis"><div><small>القيمة السوقية</small><b>${money(s.stocksValue + s.fundsValue, cur)}</b></div><div><small>غير محقق</small><b>${gl(s.unrealized, cur)}</b></div><div><small>محقق</small><b>${gl(s.realized, cur)}</b></div></div>
        <div class="kpis" style="margin-top:8px"><div><small>توزيعات الأرباح</small><b>${money(s.dividends, cur)}</b></div><div><small>العمولات والرسوم</small><b>${money(s.fees, cur)}</b></div></div>
        ${s.unpriced.length ? `<p class="hint bad">بلا سعر (غير محسوبة): ${s.unpriced.map((x) => esc(x.symbol)).join('، ')} — أدخل سعرًا يدويًا أو فعّل مصدر الأسعار.</p>` : ''}</div>
      <div class="actions"><button class="btn primary" data-action="trade-add">عملية جديدة</button><button class="btn" data-action="portfolio-add">محفظة جديدة</button><button class="btn" data-action="stock-source">مصدر الأسعار</button>${key && heldSecurities().length ? `<button class="btn" data-action="refresh-prices" ${S.priceBusy ? 'disabled' : ''}>${S.priceBusy ? 'جارٍ…' : 'تحديث الأسعار'}</button>` : ''}</div>
      <p class="hint">${key ? 'أسعار تلقائية من Twelve Data بمفتاحك — قد تكون متأخرة حسب خطتك والسوق (الخطة المجانية: لا تشمل السوق السعودي).' : 'لا يوجد مصدر أسعار تلقائي للأسهم بعد — تُستخدم الأسعار اليدوية الموثقة بتاريخها.'}</p>
      ${w.portfolios.length ? w.portfolios.map((pf) => `<div class="card"><div class="card-head"><h3 style="margin:0">${esc(pf.name)}${pf.broker ? ` <small>· ${esc(pf.broker)}</small>` : ''}</h3><button class="link-btn" data-action="portfolio-edit" data-id="${esc(pf.id)}">تعديل</button></div>
        ${(byPf[pf.id] || []).length ? `<ul class="list">${byPf[pf.id].map((r) => `<li><button class="item" data-action="holding-open" data-pf="${esc(pf.id)}" data-id="${esc(r.securityId)}"><div class="body"><div class="title">${esc(r.security?.symbol)} <small>${esc(r.security?.name)}</small> ${r.qty <= 0 ? '<span class="tag">مغلق</span>' : ''}</div>
          <div class="sub">${esc(Wm.EXCHANGES[r.security?.exchange]?.name || r.security?.market || '')} · ${+r.qty.toFixed(6)} × ${r.quote ? `${plain(r.quote.price, r.security.currency)} <span class="tag ${r.quote.kind === 'manual' ? '' : 'warn'}">${r.quote.kind === 'manual' ? 'يدوي ' + esc(r.quote.date) : 'سوقي ' + esc(r.quote.date || '')}</span>` : '<span class="tag bad">بلا سعر</span>'}${errs[r.securityId] ? ' <span class="tag bad">فشل التحديث</span>' : ''}</div></div>
          <div class="amt">${r.value !== null ? money(r.value, r.security.currency) : '—'}<small>${r.unrealized !== null ? gl(r.unrealized, r.security.currency) : ''}</small></div></button></li>`).join('')}</ul>` : '<div class="empty">لا حيازات في هذه المحفظة</div>'}</div>`).join('')
      : '<div class="card"><div class="empty">أنشئ محفظة (مثل: الراجحي المالية، دراهم، إنتر أكتيف) ثم سجّل عمليات الشراء.</div></div>'}`;
  }
  function portfolioForm(id) {
    const p = id ? S.data.wealth.portfolios.find((x) => x.id === id) : null;
    sheet(p ? 'تعديل المحفظة' : 'محفظة جديدة', `<label>اسم المحفظة</label><input name="name" required maxlength="80" value="${esc(p?.name || '')}">
      <label>الوسيط أو المنصة</label><input name="broker" maxlength="80" placeholder="الراجحي المالية، دراهم، Interactive Brokers…" value="${esc(p?.broker || '')}">
      <label>ملاحظة</label><input name="note" maxlength="200" value="${esc(p?.note || '')}">`, {
      onSubmit: (v) => commit((d) => (p ? Wm.updatePortfolio(d, p.id, v) : Wm.addPortfolio(d, v)), 'تم الحفظ', { label: p ? `تعديل محفظة «${p.name}»` : `محفظة جديدة «${v.name}»` }),
    });
  }
  const TT = { buy: 'شراء', sell: 'بيع', dividend: 'توزيع أرباح', split: 'تقسيم/دمج', transfer: 'تحويل لمحفظة' };
  function tradeForm(pre = {}) {
    const w = S.data.wealth;
    if (!w.portfolios.length) { toast('أنشئ محفظة أولًا'); return portfolioForm(); }
    sheet('عملية استثمار', `
      <div class="seg seg-wrap">${Object.entries(TT).map(([k, l]) => pick('type', k, l)).join('')}</div><input type="hidden" name="type" value="${pre.type || 'buy'}">
      <label>المحفظة</label><select name="portfolioId">${w.portfolios.filter((p) => !p.archived).map((p) => `<option value="${esc(p.id)}"${p.id === pre.portfolioId ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select>
      <label>الورقة المالية</label><select name="securityId">${w.securities.map((s) => `<option value="${esc(s.id)}"${s.id === pre.securityId ? ' selected' : ''}>${esc(s.symbol)} — ${esc(s.name)} (${esc(Wm.EXCHANGES[s.exchange]?.name || s.market)})</option>`).join('')}<option value="__new"${w.securities.length ? '' : ' selected'}>+ ورقة جديدة…</option></select>
      <div id="tNew" hidden>
        <div class="grid2"><div><label>رمز التداول</label><input name="symbol" maxlength="20" dir="ltr" placeholder="2222 أو AAPL"></div><div><label>النوع</label><select name="kind">${Object.entries(Wm.SECURITY_KINDS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div></div>
        <label>اسم الشركة/الصندوق</label><input name="name" maxlength="90">
        <label>السوق</label><select name="exchange">${Object.entries(Wm.EXCHANGES).map(([k, v]) => `<option value="${k}">${v.name}</option>`).join('')}</select>
        <div id="tMk" hidden><label>اسم السوق</label><input name="market" maxlength="60"><label>العملة</label><select name="currency">${currencyOptions('USD')}</select></div>
        <p class="hint">الرمز وحده لا يكفي: نفس الرمز قد يوجد في أكثر من سوق، لذا يُحفظ مع السوق.</p></div>
      <div id="tQty"><div class="grid2"><div><label id="tQL">عدد الأسهم</label><input name="qty" inputmode="decimal"></div><div id="tPr"><label>السعر للسهم</label><input name="price" inputmode="decimal"></div></div>
        <div id="tFe"><label>العمولة والرسوم</label><input name="fees" inputmode="decimal" placeholder="0"></div></div>
      <div id="tAm" hidden><label>مبلغ التوزيع (صافي)</label><input name="amount" inputmode="decimal"></div>
      <div id="tRa" hidden><label>نسبة التقسيم (2 = كل سهم يصبح سهمين، 0.5 = دمج)</label><input name="ratio" inputmode="decimal"></div>
      <div id="tTo" hidden><label>إلى محفظة</label><select name="toPortfolioId">${w.portfolios.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}</select></div>
      <div id="tAcc"><label id="tAL">الحساب</label><select name="accountId">${accOpts('', { none: 'بدون — عملية تاريخية أو من خارج حساباتي' })}</select>
        <div id="tCash" hidden><label id="tCL"></label><input name="cash" inputmode="decimal"></div></div>
      <label>التاريخ</label><input type="date" name="date" value="${C.today()}"><label>ملاحظة</label><input name="note" maxlength="200">
      <div class="hint" id="tH"></div>`, {
      submit: 'تسجيل العملية',
      onReady: (b, form) => setPick(form, 'type', pre.type || 'buy'),
      onChange: (form) => {
        const ty = form.elements.type.value, isNew = form.elements.securityId.value === '__new';
        $('tNew').hidden = !isNew || ty !== 'buy'; $('tMk').hidden = form.elements.exchange.value !== 'OTHER';
        $('tQty').hidden = !['buy', 'sell', 'transfer'].includes(ty); $('tPr').hidden = $('tFe').hidden = ty === 'transfer';
        $('tAm').hidden = ty !== 'dividend'; $('tRa').hidden = ty !== 'split'; $('tTo').hidden = ty !== 'transfer';
        $('tAcc').hidden = !['buy', 'sell', 'dividend'].includes(ty);
        $('tAL').textContent = ty === 'buy' ? 'دُفع من حساب' : 'استُلم في حساب';
        const sec = isNew ? { currency: form.elements.exchange.value === 'OTHER' ? form.elements.currency.value : Wm.EXCHANGES[form.elements.exchange.value].currency } : w.securities.find((s) => s.id === form.elements.securityId.value);
        const a = acc(form.elements.accountId.value), diff = a && sec && a.currency !== sec.currency;
        $('tCash').hidden = !diff; if (diff) $('tCL').textContent = `المبلغ ${ty === 'buy' ? 'المدفوع' : 'المستلم'} فعلًا بـ ${a.currency}`;
        const q = C.parseAmount(form.elements.qty.value), pr = C.parseAmount(form.elements.price.value), fe = C.parseAmount(form.elements.fees.value) || 0;
        $('tH').textContent = ty === 'buy' && q > 0 && pr > 0 ? `الإجمالي ${plain(q * pr + fe, sec?.currency || 'SAR')} — يُخصم من الحساب مرة واحدة ولا يُحتسب مصروفًا.` : ty === 'sell' && q > 0 && pr > 0 ? `الصافي ${plain(q * pr - fe, sec?.currency || 'SAR')} — الربح المحقق يُحسب بمتوسط التكلفة.` : ty === 'dividend' ? 'التوزيعات تُحتسب دخلًا في التقارير.' : ty === 'split' ? 'التقسيم يغيّر عدد الأسهم ولا يغيّر التكلفة الإجمالية.' : '';
      },
      onSubmit: async (v) => {
        const sec0 = w.securities.find((s) => s.id === v.securityId);
        const label = `${TT[v.type]} ${sec0 ? sec0.symbol : String(v.symbol || '').toUpperCase()}${v.qty && v.type !== 'dividend' && v.type !== 'split' ? ' × ' + v.qty : ''}`;
        await commit((d) => {
          let secId = v.securityId;
          if (secId === '__new') { if (v.type !== 'buy') throw new C.ValidationError('أضف الورقة الجديدة بعملية شراء'); secId = Wm.addSecurity(d, v).id; }
          return Wm.addTrade(d, { ...v, securityId: secId });
        }, 'تم تسجيل العملية', { label });
        if (S.data.settings.twelveDataKey) setTimeout(() => refreshPrices(false), 300);
      },
    });
  }
  function holdingOpen(pfId, secId) {
    const w = S.data.wealth, sec = w.securities.find((s) => s.id === secId), pf = w.portfolios.find((p) => p.id === pfId); if (!sec) return;
    const r = Wm.securitiesSummary(S.data, S.rates).rows.find((x) => x.portfolioId === pfId && x.securityId === secId);
    const trades = w.trades.filter((t) => t.securityId === secId && (t.portfolioId === pfId || t.toPortfolioId === pfId)).sort((a, b) => b.date.localeCompare(a.date));
    const err = S.data.market?.quoteErrors?.[secId], cur = sec.currency;
    sheet(`${sec.symbol} — ${sec.name}`, `
      <p class="muted">${esc(Wm.EXCHANGES[sec.exchange]?.name || sec.market)} · ${esc(Wm.SECURITY_KINDS[sec.kind])} · ${esc(cur)} · ${esc(pf?.name || '')}</p>
      <div class="kpis"><div><small>الكمية</small><b>${+(r?.qty || 0).toFixed(6)}</b></div><div><small>متوسط التكلفة</small><b>${money(r?.avg || 0, cur)}</b></div><div><small>القيمة</small><b>${r?.value !== null && r ? money(r.value, cur) : '—'}</b></div></div>
      <div class="kpis" style="margin-top:8px"><div><small>غير محقق</small><b>${gl(r?.unrealized ?? null, cur)}</b></div><div><small>محقق</small><b>${gl(r?.realized || 0, cur)}</b></div><div><small>توزيعات</small><b>${money(r?.dividends || 0, cur)}</b></div></div>
      <p class="hint">${r?.quote ? `السعر ${plain(r.quote.price, cur)} — ${r.quote.kind === 'manual' ? `تقييم يدوي بتاريخ ${esc(r.quote.date)}` : `من ${esc(r.quote.source)} بتاريخ ${esc(r.quote.date || '')} (قد يكون متأخرًا)`}` : 'لا يوجد سعر لهذه الورقة.'}${err ? `<br><span class="bad">آخر محاولة تحديث: ${esc(err.message)}</span>` : ''}</p>
      <div class="actions"><button class="btn primary" data-action="trade-add" data-type="buy" data-pf="${esc(pfId)}" data-id="${esc(secId)}">شراء</button>${r?.qty > 0 ? `<button class="btn" data-action="trade-add" data-type="sell" data-pf="${esc(pfId)}" data-id="${esc(secId)}">بيع</button><button class="btn" data-action="trade-add" data-type="dividend" data-pf="${esc(pfId)}" data-id="${esc(secId)}">توزيع</button><button class="btn" data-action="trade-add" data-type="split" data-pf="${esc(pfId)}" data-id="${esc(secId)}">تقسيم</button><button class="btn" data-action="trade-add" data-type="transfer" data-pf="${esc(pfId)}" data-id="${esc(secId)}">تحويل</button>` : ''}<button class="btn" data-action="manual-price" data-id="${esc(secId)}">سعر يدوي</button></div>
      <h3 style="margin-top:14px">العمليات</h3><ul class="list">${trades.map((t) => `<li class="item"><div class="body"><div class="title">${TT[t.type]}${t.type === 'transfer' ? (t.portfolioId === pfId ? ' (صادر)' : ' (وارد)') : ''} ${t.qty ? '× ' + t.qty : ''}${t.price ? ' @ ' + plain(t.price, cur) : ''}${t.amount ? ' ' + plain(t.amount, cur) : ''}${t.ratio ? ' نسبة ' + t.ratio : ''}</div><div class="sub">${esc(t.date)}${t.fees ? ' · عمولة ' + plain(t.fees, cur) : ''}${t.accountId ? ' · ' + esc(acc(t.accountId)?.name || '') : ''}</div></div><button class="btn small ghost-danger" data-action="trade-delete" data-id="${esc(t.id)}" data-pf="${esc(pfId)}" data-sec="${esc(secId)}">حذف</button></li>`).join('')}</ul>`);
  }
  function manualPrice(id) {
    const sec = S.data.wealth.securities.find((s) => s.id === id); if (!sec) return;
    sheet(`سعر يدوي — ${sec.symbol}`, `<p class="hint">للأسهم التي لا يتوفر لها سعر إلكتروني. يُعرض دائمًا كـ«تقييم يدوي» مع تاريخه، ولا يُعرض كسعر مباشر.</p>
      <label>السعر للسهم (${esc(sec.currency)})</label><input name="price" inputmode="decimal" value="${esc(sec.manualPrice?.price || '')}">
      <label>تاريخ السعر</label><input type="date" name="date" value="${esc(sec.manualPrice?.date || C.today())}"><label>المصدر/ملاحظة</label><input name="note" maxlength="120" value="${esc(sec.manualPrice?.note || '')}" placeholder="تطبيق الوسيط، موقع تداول…">`, {
      onSubmit: (v) => commit((d) => Wm.setManualPrice(d, id, v), 'تم حفظ السعر', { label: `سعر يدوي ${sec.symbol}` }),
    });
  }
  function stockSource() {
    const key = S.data.settings.twelveDataKey || '';
    sheet('مصدر أسعار الأسهم', `
      <p class="muted" style="font-size:14px;line-height:1.8">فلوسي لا يحتوي مفتاحًا مشتركًا (لا مفاتيح سرية في الكود). يمكنك استخدام حسابك المجاني في <a href="https://twelvedata.com" target="_blank" rel="noopener noreferrer">Twelve Data</a> وإدخال مفتاحك هنا؛ يُحفظ داخل بياناتك على هذا الجهاز (مشفرًا عند تفعيل القفل) ولا يُرسل إلا إلى Twelve Data.</p>
      <div class="notice" style="font-size:13px">قيود معروفة (أكتوبر 2026): الخطة المجانية 8 طلبات/دقيقة و800/يوم، وتشمل الأسهم الأمريكية، وترخيصها للاستخدام الداخلي. <b>السوق السعودي (XSAU) يتطلب خطة Pro مدفوعة</b> وبيانات نهاية اليوم — للأسهم السعودية استخدم «سعر يدوي» من تطبيق الوسيط.</div>
      <label>مفتاح Twelve Data (اختياري)</label><input name="key" type="password" autocomplete="off" dir="ltr" value="${esc(key)}" placeholder="اتركه فارغًا لإيقاف التحديث التلقائي">`, {
      onSubmit: async (v) => { await commit((d) => { d.settings.twelveDataKey = String(v.key || '').trim().slice(0, 80); }, v.key ? 'تم حفظ المفتاح' : 'تم إيقاف التحديث التلقائي', { history: false }); if (v.key) refreshPrices(true); },
    });
  }

  // ---------- الاستثمارات الأخرى ----------
  function renderInvestments() {
    const cur = disp(), s = Wm.investmentsSummary(S.data, S.rates);
    $('v-investments').innerHTML = `${head('استثمارات أخرى', 'wealth')}
      <div class="card"><div class="kpis"><div><small>القيمة</small><b>${money(s.fundsValue + s.otherValue, cur)}</b></div><div><small>غير محقق</small><b>${gl(s.unrealized, cur)}</b></div><div><small>أرباح موزعة</small><b>${money(s.realized, cur)}</b></div></div>
        ${s.estimated ? `<p class="hint">${s.estimated} استثمار بلا تقييم — قيمته المعروضة = رأس المال القائم (تقديرية، ليست سعرًا سوقيًا).</p>` : ''}</div>
      <button class="btn primary block" data-action="inv-add">إضافة استثمار</button>
      <div class="card">${s.rows.length ? `<ul class="list">${s.rows.map((r) => `<li><button class="item" data-action="inv-open" data-id="${esc(r.inv.id)}"><div class="body"><div class="title">${esc(r.inv.name)} ${r.inv.archived ? '<span class="tag">مؤرشف</span>' : ''}${r.estimated ? '<span class="tag warn">تقديري</span>' : ''}</div><div class="sub">${esc(Wm.INVEST_KINDS[r.inv.kind])}${r.inv.platform ? ' · ' + esc(r.inv.platform) : ''}${r.inv.ownership ? ` · ملكية ${r.inv.ownership}%` : ''}${r.valuation ? ' · تقييم ' + esc(r.valuation.date) : ''}</div></div><div class="amt">${money(r.value, r.inv.currency)}<small>${gl(r.totalReturn, r.inv.currency)}</small></div></button></li>`).join('')}</ul>` : '<div class="empty">صناديق، مشاريع خاصة، شراكات، عقارات استثمارية…</div>'}</div>`;
  }
  function invForm(id) {
    const inv = id ? S.data.wealth.investments.find((x) => x.id === id) : null;
    sheet(inv ? 'تعديل الاستثمار' : 'استثمار جديد', `
      <label>الاسم</label><input name="name" required maxlength="90" value="${esc(inv?.name || '')}">
      <div class="grid2"><div><label>النوع</label><select name="kind">${Object.entries(Wm.INVEST_KINDS).map(([k, v]) => `<option value="${k}"${inv?.kind === k ? ' selected' : ''}>${v}</option>`).join('')}</select></div><div><label>الجهة أو المنصة</label><input name="platform" maxlength="90" value="${esc(inv?.platform || '')}"></div></div>
      <div class="grid2"><div><label>نسبة الملكية % (اختياري)</label><input name="ownership" inputmode="decimal" value="${esc(inv?.ownership ?? '')}"></div>${inv ? '' : `<div><label>العملة</label><select name="currency">${currencyOptions(disp())}</select></div>`}</div>
      ${inv ? '' : `<div class="grid2"><div><label>رأس المال</label><input name="capital" inputmode="decimal"></div><div><label>تاريخ البداية</label><input type="date" name="start" value="${C.today()}"></div></div>
        <label>دُفع من حساب</label><select name="accountId">${accOpts('', { none: 'بدون — رأس مال سابق أو من خارج حساباتي' })}</select><div id="iCash" hidden><label id="iCL"></label><input name="cash" inputmode="decimal"></div>
        <div class="grid2"><div><label>القيمة الحالية (اختياري)</label><input name="value" inputmode="decimal"></div><div><label>تاريخ التقييم</label><input type="date" name="valueDate" value="${C.today()}"></div></div>
        <p class="hint">إن لم يوجد سعر سوقي: أدخل تقييمًا تحدده أنت مع تاريخه ومصدره (تقرير الصندوق، اتفاق الشركاء…). يُعرض دائمًا كتقييم وليس سعرًا مباشرًا.</p>`}
      <label>ملاحظات</label><input name="note" maxlength="300" value="${esc(inv?.note || '')}">`, {
      onChange: (form) => { if (inv) return; const a = acc(form.elements.accountId.value), diff = a && a.currency !== form.elements.currency.value; $('iCash').hidden = !diff; if (diff) $('iCL').textContent = `المبلغ المدفوع فعلًا بـ ${a.currency}`; },
      onSubmit: (v) => commit((d) => (inv ? Wm.updateInvestment(d, inv.id, v) : Wm.addInvestment(d, v)), 'تم الحفظ', { label: inv ? `تعديل استثمار «${inv.name}»` : `استثمار جديد «${v.name}»` }),
    });
  }
  function invOpen(id) {
    const inv = S.data.wealth.investments.find((x) => x.id === id); if (!inv) return;
    const st = Wm.investmentStats(inv), cur = inv.currency;
    sheet(inv.name, `
      <div class="kpis"><div><small>القيمة ${st.estimated ? '(تقديرية)' : ''}</small><b>${money(st.value, cur)}</b></div><div><small>رأس المال القائم</small><b>${money(st.capital, cur)}</b></div><div><small>العائد الكلي</small><b>${gl(st.totalReturn, cur)}</b></div></div>
      <div class="kpis" style="margin-top:8px"><div><small>المساهمات</small><b>${money(st.contributed, cur)}</b></div><div><small>أرباح موزعة</small><b>${money(st.distributed, cur)}</b></div><div><small>رسوم</small><b>${money(st.fees, cur)}</b></div></div>
      <p class="hint">${st.valuation ? `آخر تقييم ${plain(st.valuation.amount, cur)} بتاريخ ${esc(st.valuation.date)}${st.valuation.note ? ' — ' + esc(st.valuation.note) : ''} (تقييم يحدده المستخدم، ليس سعرًا مباشرًا).` : 'لا يوجد تقييم بعد — القيمة = رأس المال القائم.'}</p>
      ${ctx.attachList ? ctx.attachList('investment', inv.id) : ''}
      <div class="actions"><button class="btn primary" data-action="inv-event" data-id="${esc(inv.id)}">حركة / تقييم</button><button class="btn" data-action="inv-edit" data-id="${esc(inv.id)}">تعديل</button><button class="btn" data-action="inv-archive" data-id="${esc(inv.id)}">${inv.archived ? 'إلغاء الأرشفة' : 'أرشفة'}</button></div>
      <h3 style="margin-top:14px">السجل</h3><ul class="list">${[...inv.events].sort((a, b) => b.date.localeCompare(a.date)).map((e) => `<li class="item"><div class="body"><div class="title">${esc(Wm.INVEST_EVENTS[e.type])} ${plain(e.amount, cur)}</div><div class="sub">${esc(e.date)}${e.accountId ? ' · ' + esc(acc(e.accountId)?.name || '') : ''}${e.note ? ' · ' + esc(e.note) : ''}</div></div><button class="btn small ghost-danger" data-action="inv-event-del" data-id="${esc(inv.id)}" data-eid="${esc(e.id)}">حذف</button></li>`).join('') || '<li class="empty">لا حركات</li>'}</ul>
      <div class="actions"><button class="btn small ghost-danger" data-action="inv-delete" data-id="${esc(inv.id)}">حذف الاستثمار…</button></div>`);
  }
  function invEvent(id) {
    const inv = S.data.wealth.investments.find((x) => x.id === id); if (!inv) return;
    sheet(`حركة — ${inv.name}`, `<div class="seg seg-wrap">${Object.entries(Wm.INVEST_EVENTS).map(([k, l]) => pick('type', k, l)).join('')}</div><input type="hidden" name="type" value="valuation">
      <label id="ieL">القيمة (${esc(inv.currency)})</label><input name="amount" class="amount-input" inputmode="decimal" required>
      <div id="ieAcc" hidden><label>الحساب</label><select name="accountId">${accOpts('', { none: 'بدون — خارج حساباتي في فلوسي' })}</select><div id="ieCash" hidden><label id="ieCL"></label><input name="cash" inputmode="decimal"></div></div>
      <label>التاريخ</label><input type="date" name="date" value="${C.today()}"><label>ملاحظة / مصدر التقييم</label><input name="note" maxlength="200">
      <p class="hint" id="ieH"></p>`, {
      onReady: (b, form) => setPick(form, 'type', 'valuation'),
      onChange: (form) => {
        const ty = form.elements.type.value; $('ieAcc').hidden = ty === 'valuation';
        $('ieL').textContent = ty === 'valuation' ? `القيمة الحالية (${inv.currency})` : `المبلغ (${inv.currency})`;
        const a = acc(form.elements.accountId.value), diff = a && a.currency !== inv.currency; $('ieCash').hidden = !diff || ty === 'valuation'; if (diff) $('ieCL').textContent = `المبلغ الفعلي بـ ${a.currency}`;
        $('ieH').textContent = { valuation: 'تقييم موثق بتاريخه — لا يحرك أي حساب.', contribution: 'أموال جديدة تضاف للاستثمار (يُخصم من الحساب، لا يُحتسب مصروفًا).', withdrawal: 'استرداد جزء من رأس المال (يدخل الحساب، لا يُحتسب دخلًا).', distribution: 'أرباح مستلمة — تُحتسب دخلًا.', fee: 'رسوم إدارة أو غيرها.' }[ty];
      },
      onSubmit: async (v) => { await commit((d) => Wm.addInvestmentEvent(d, id, v), 'تم الحفظ', { label: `${Wm.INVEST_EVENTS[v.type]} — «${inv.name}»` }); invOpen(id); return false; },
    });
  }
  async function invDelete(id) {
    const inv = S.data.wealth.investments.find((x) => x.id === id); if (!inv) return;
    const linked = inv.events.filter((e) => e.txId).length;
    if (!linked) { if (await confirmBox({ title: 'حذف الاستثمار؟', text: 'ليس له حركات على حساباتك. يمكنك التراجع.', ok: 'حذف', danger: true })) { await commit((d) => Wm.deleteInvestment(d, id), 'تم الحذف', { label: `حذف استثمار «${inv.name}»` }); closeSheet(); } return; }
    sheet(`حذف «${inv.name}»`, `<div class="notice">له ${linked} حركة على حساباتك.</div><button class="btn primary block" data-action="inv-archive" data-id="${esc(id)}">أرشفة بدل الحذف (موصى به)</button>
      <button class="btn block" id="idKeep" style="margin-top:10px">حذف وإبقاء الحركات والأرصدة</button><button class="btn ghost-danger block" id="idRev" style="margin-top:10px">حذف مع عكس الحركات</button>`);
    $('idKeep').onclick = async () => { await commit((d) => Wm.deleteInvestment(d, id, { mode: 'keep' }), 'تم الحذف', { label: `حذف استثمار «${inv.name}»` }); closeSheet(); };
    $('idRev').onclick = async () => { if (!(await confirmBox({ title: 'عكس الحركات؟', text: 'ستعود الأرصدة كما كانت قبل حركات هذا الاستثمار.', ok: 'حذف وعكس', danger: true }))) return; await commit((d) => Wm.deleteInvestment(d, id, { mode: 'reverse' }), 'تم الحذف', { label: `حذف استثمار «${inv.name}» مع حركاته`, snapshot: 'pre-fix' }); closeSheet(); };
  }

  // ---------- الأداء الاستثماري ----------
  const TYPE_L = { gold: 'الذهب', stocks: 'الأسهم', funds: 'الصناديق', other: 'استثمارات أخرى' };
  function renderPerformance() {
    const cur = disp(), p = Wm.performance(S.data, S.rates);
    const y = C.today().slice(0, 4), fl = Wm.investmentFlows(S.data, C.yearRange(y), S.rates);
    const table = (m, lab) => Object.keys(m).length ? `<ul class="list">${Object.entries(m).map(([k, v]) => `<li class="item"><div class="body"><div class="title">${esc(lab ? lab[k] || k : k)}</div><div class="sub">القيمة ${plain(v.value, cur)} · التكلفة ${plain(v.cost, cur)} · محقق ${plain(v.realized, cur)}</div></div><div class="amt">${gl(v.gain, cur)}<small>${v.cost ? pct(v.gain, v.cost) : ''}</small></div></li>`).join('')}</ul>` : '<div class="empty">لا بيانات</div>';
    $('v-performance').innerHTML = `${head('الأداء الاستثماري', 'wealth')}
      <div class="card"><div class="kpis"><div><small>إجمالي المستثمر</small><b>${money(p.invested, cur)}</b></div><div><small>القيمة الحالية</small><b>${money(p.marketValue, cur)}</b></div></div>
        <div class="kpis" style="margin-top:8px"><div><small>محقق</small><b>${gl(p.realized, cur)}</b></div><div><small>غير محقق</small><b>${gl(p.unrealized, cur)}</b></div><div><small>توزيعات</small><b>${money(p.dividends, cur)}</b></div><div><small>رسوم</small><b>${money(p.fees, cur)}</b></div></div>
        ${p.notes.length ? `<p class="hint">${p.notes.map(esc).join(' ')}</p>` : ''}</div>
      <div class="card"><h3>أموال جديدة مقابل نمو القيمة (${y})</h3><p class="hint" style="margin-top:0">حتى لا يبدو إيداع مال جديد كأنه ربح.</p><div class="kpis"><div><small>أموال جديدة استُثمرت</small><b>${money(fl.newMoney, cur)}</b></div><div><small>أموال سُحبت/بيعت</small><b>${money(fl.withdrawn, cur)}</b></div></div></div>
      <div class="card"><h3>حسب نوع الأصل</h3>${table(p.byType, TYPE_L)}</div>
      <div class="card"><h3>حسب الوسيط</h3>${table(p.byBroker)}</div>
      <div class="card"><h3>حسب العملة</h3>${table(p.byCurrency)}</div>
      <div class="card"><div class="card-head"><h3 style="margin:0">سجل الرسوم والضرائب والالتزامات</h3><button class="link-btn" data-action="liab-add">+ إضافة</button></div>
        ${S.data.wealth.liabilities.length ? `<ul class="list">${[...S.data.wealth.liabilities].sort((a, b) => b.date.localeCompare(a.date)).map((e) => `<li class="item"><div class="body"><div class="title">${esc(e.note)} <span class="tag">${esc(Wm.LIABILITY_KINDS[e.kind])}</span>${e.paid ? '' : ' <span class="tag warn">غير مدفوع</span>'}</div><div class="sub">${esc(e.date)}${e.due ? ' · يستحق ' + esc(e.due) : ''}</div></div><div class="amt">${money(e.amount, e.currency)}</div><button class="btn small ghost-danger" data-action="liab-del" data-id="${esc(e.id)}">حذف</button></li>`).join('')}</ul>` : '<p class="hint">للتوثيق فقط: رسوم حفظ، ضرائب أرباح أجنبية، زكاة مدفوعة… لا يحرك أي حساب ولا يُعد حسابًا ضريبيًا رسميًا.</p>'}</div>`;
  }
  function liabForm() {
    sheet('رسوم / ضريبة / التزام', `<label>النوع</label><select name="kind">${Object.entries(Wm.LIABILITY_KINDS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>
      <label>الوصف</label><input name="note" required maxlength="200" placeholder="ضريبة توزيعات أمريكية 15%…">
      <div class="grid2" style="grid-template-columns:2fr 1fr"><div><label>المبلغ</label><input name="amount" inputmode="decimal" required></div><div><label>العملة</label><select name="currency">${currencyOptions(disp())}</select></div></div>
      <div class="grid2"><div><label>التاريخ</label><input type="date" name="date" value="${C.today()}"></div><div><label>الاستحقاق (اختياري)</label><input type="date" name="due"></div></div>
      <label class="check"><input type="checkbox" name="paid" value="yes" checked> مدفوع</label>
      <p class="hint">توثيقي فقط: لا يخصم من أي حساب. إن دفعته من حساب فسجّله أيضًا كمصروف.</p>`, {
      onSubmit: (v) => commit((d) => Wm.addInvestLiability(d, v), 'تمت الإضافة', { label: `سجل: ${v.note}` }),
    });
  }

  // ---------- الزكاة ----------
  function renderZakat() {
    const o = { ...Wm.ZAKAT_DEFAULTS, ...(S.data.settings.zakat || {}) };
    const z = Wm.zakatEstimate(S.data, o, S.rates), cur = disp();
    const sel = (name, opts) => `<select data-zk="${name}">${opts.map(([v, l]) => `<option value="${v}"${String(o[name]) === String(v) ? ' selected' : ''}>${l}</option>`).join('')}</select>`;
    $('v-zakat').innerHTML = `${head('حاسبة الزكاة (تقديرية)', 'wealth')}
      <div class="notice"><b>تقدير للمساعدة فقط وليس فتوى.</b> أحكام الزكاة تختلف بحسب نوع الأصل والغرض من امتلاكه والمذهب. راجع الحساب يدويًا واستشر جهة شرعية موثوقة.</div>
      <div class="card"><div class="kpis"><div><small>الوعاء الزكوي</small><b>${money(z.base, cur)}</b></div><div><small>النصاب (${z.nisabBasis === 'gold' ? '85 غ ذهب' : '595 غ فضة'})</small><b>${z.nisab === null ? '—' : money(z.nisab, cur)}</b></div><div><small>الزكاة التقديرية</small><b class="good">${money(z.due, cur)}</b></div></div>
        <p class="hint" style="margin-bottom:0">${z.nisab === null ? 'النصاب غير محسوب: أدخل سعر جرام ' + (o.nisabBasis === 'silver' ? 'الفضة' : 'الذهب 24') + ' أدناه (أو اعتمد تقييمًا بسعر عيار 24 من حاسبة الذهب).' : z.reached ? `بلغ النصاب. النسبة ${z.rate}%.` : 'لم يبلغ النصاب.'} ${o.hawlDate ? (z.hawlDone ? `اكتمل الحول (بدأ ${esc(o.hawlDate)}).` : `يكتمل الحول في ${esc(z.hawlEnds)} تقريبًا (سنة هجرية ≈ 354 يومًا).`) : 'حدد تاريخ بداية الحول.'}${z.deducted ? ` خُصمت ديون ${plain(z.deducted, cur)}.` : ''}</p></div>
      <div class="card"><h3>الإعدادات</h3>
        <label>بداية الحول</label><input type="date" data-zk="hawlDate" value="${esc(o.hawlDate || '')}">
        <label>أساس النصاب</label>${sel('nisabBasis', [['gold', 'الذهب (85 غ)'], ['silver', 'الفضة (595 غ)']])}
        <label>سعر جرام ${o.nisabBasis === 'silver' ? 'الفضة' : 'الذهب 24'} للنصاب (${esc(cur)}) ${z.nisabSource === 'valuation' ? '— مأخوذ حاليًا من تقييمك المعتمد' : ''}</label><input data-zk="nisabPrice" inputmode="decimal" placeholder="أدخل السعر يدويًا" value="${esc(o.nisabPrice || '')}">
        <label>قيمة الذهب في الزكاة</label>${sel('goldPricing', [['valuation', 'من التقييم المعتمد في حاسبة الذهب'], ['manual', 'أسعار أدخلها هنا للزكاة فقط']])}
        ${o.goldPricing === 'manual' ? `<div class="grid2"><div><label>عملة الأسعار</label><select data-zkm="currency"><option value="">— اختر —</option>${currencyOptions(o.manualGold?.currency || '')}</select></div><div></div></div>
          ${[...new Set(S.data.wealth.gold.lots.filter((l) => Wm.isOwnedGold(l) && l.remaining > 0).map((l) => (Wm.KARATS.includes(Number(l.karat)) ? String(l.karat) : 'p' + Math.round(l.purity * 1000))))].map((k) => `<label>سعر جرام ${k.startsWith('p') ? 'نقاء ' + Number(k.slice(1)) / 10 + '%' : 'عيار ' + k}</label><input data-zkp="${k}" inputmode="decimal" value="${esc(o.manualGold?.prices?.[k] || '')}">`).join('')}` : !Wm.approvedValuation(S.data) && S.data.wealth.gold.lots.some((l) => l.remaining > 0) ? '<p class="hint">لا يوجد تقييم معتمد: الذهب لن يُحسب في الزكاة حتى تقيّمه أو تدخل أسعارًا هنا.</p>' : ''}
        ${z.unvaluedGold ? `<p class="hint bad">${z.unvaluedGold} قطعة ذهب غير مقيمة ولم تُحسب.</p>` : ''}
        <label>الذهب المستعمل للزينة (مشغولات)</label>${sel('jewelry', [['exclude', 'لا يُزكى (رأي الجمهور)'], ['include', 'يُزكى (رأي الحنفية)']])}
        <label>الأسهم</label>${sel('stocks', [['market', 'للمتاجرة: كامل القيمة السوقية'], ['ratio', 'للاستثمار الطويل: نسبة الأصول الزكوية'], ['exclude', 'لا أُزكيها (تُخرج الشركة الزكاة)']])}
        <div ${o.stocks === 'ratio' ? '' : 'hidden'}><label>نسبة الأصول الزكوية التقريبية %</label><input data-zk="stocksRatio" inputmode="decimal" value="${esc(o.stocksRatio)}"></div>
        <label>الصناديق</label>${sel('funds', [['market', 'كامل القيمة'], ['ratio', 'نفس نسبة الأسهم'], ['exclude', 'مستثناة']])}
        <label>الاستثمارات الأخرى (مشاريع، عقار…)</label>${sel('investments', [['value', 'بالقيمة (عروض تجارة)'], ['profits', 'الأرباح فقط'], ['exclude', 'مستثناة (أصول غير معدة للبيع)']])}
        <label>الديون التي لك</label>${sel('receivables', [['strong', 'تُزكى (مرجوة السداد)'], ['none', 'لا تُزكى (متعثرة)']])}
        <label>الديون التي عليك</label>${sel('debts', [['due', 'تُخصم المستحقة خلال سنة'], ['all', 'تُخصم كلها'], ['none', 'لا تُخصم']])}</div>
      <div class="card"><h3>تفصيل الحساب</h3><ul class="list">${z.lines.map((l) => `<li class="item"><div class="body"><div class="title">${esc(l.label)} ${l.included ? '' : '<span class="tag">غير محسوب</span>'}</div><div class="sub" style="white-space:normal">${esc(l.note)}</div></div><div class="amt">${money(l.amount, cur)}</div></li>`).join('') || '<li class="empty">لا أصول</li>'}</ul></div>`;
    $('v-zakat').querySelectorAll('[data-zk]').forEach((el) => (el.onchange = () => {
      const z2 = { ...(S.data.settings.zakat || {}) }; z2[el.dataset.zk] = el.type === 'date' ? el.value : el.dataset.zk === 'stocksRatio' ? Math.min(100, Math.max(0, C.parseAmount(el.value) || 0)) : el.dataset.zk === 'nisabPrice' ? (C.parseAmount(el.value) > 0 ? C.parseAmount(el.value) : null) : el.value;
      commit((d) => { d.settings.zakat = z2; }, null, { history: false }).then(renderZakat);
    }));
    const saveManual = (fn) => { const z2 = { ...(S.data.settings.zakat || {}) }; const m = { currency: '', basis: 'karat', prices: {}, ...(z2.manualGold || {}) }; m.prices = { ...m.prices }; fn(m); z2.manualGold = m; commit((d) => { d.settings.zakat = z2; }, null, { history: false }).then(renderZakat); };
    $('v-zakat').querySelectorAll('[data-zkm]').forEach((el) => (el.onchange = () => saveManual((m) => { m.currency = el.value; })));
    $('v-zakat').querySelectorAll('[data-zkp]').forEach((el) => (el.onchange = () => saveManual((m) => { const n = C.parseAmount(el.value); if (n > 0) m.prices[el.dataset.zkp] = n; else delete m.prices[el.dataset.zkp]; })));
  }

  return {
    views: { wealth: renderWealth, gold: renderGold, 'gold-calc': renderGoldCalc, stocks: renderStocks, investments: renderInvestments, performance: renderPerformance, zakat: renderZakat },
    nav: { wealth: 'wealth', gold: 'wealth', 'gold-calc': 'wealth', stocks: 'wealth', investments: 'wealth', performance: 'wealth', zakat: 'wealth' },
    actions: {
      'refresh-prices': () => refreshPrices(true),
      'wealth-debts': (b) => { S.debtTab = b.dataset.type; go('debts'); },
      'gold-add': () => goldForm(), 'gold-open': (b, id) => goldOpen(id), 'gold-edit': (b, id) => goldForm(id), 'gold-sell': (b, id) => goldSell(id), 'gold-delete': (b, id) => goldDelete(id),
      'gold-move': (b, id) => goldMove(id), 'gold-relabel': (b, id) => goldRelabel(id),
      'gold-archive': async (b, id) => { const l = S.data.wealth.gold.lots.find((x) => x.id === id); await commit((d) => Wm.setGoldArchived(d, id, !l.archived), l.archived ? 'أُلغيت الأرشفة' : 'تمت الأرشفة', { label: `${l.archived ? 'إلغاء أرشفة' : 'أرشفة'} ذهب «${l.name}»` }); goldOpen(id); },
      'gold-calc-lot': (b, id) => { S.gcalc = { ...S.gcalc, scope: 'lot', lotId: id }; closeSheet(); go('gold-calc'); },
      'gval-approve': async (b, id) => { const v = S.data.wealth.gold.valuations.find((x) => x.id === id); await commit((d) => Wm.setValuationApproved(d, id, !v.approved), v.approved ? 'أُلغي الاعتماد' : 'اعتُمد التقييم في ثروتي', { label: `${v.approved ? 'إلغاء اعتماد' : 'اعتماد'} تقييم ذهب ${v.date}` }); },
      'gval-del': async (b, id) => { if (await confirmBox({ title: 'حذف التقييم؟', text: 'لا يؤثر على الذهب أو الأرصدة. يمكنك التراجع.', ok: 'حذف', danger: true })) await commit((d) => Wm.deleteGoldValuation(d, id), 'تم الحذف', { label: 'حذف تقييم ذهب' }); },
      'gold-cancel-sale': async (b, id) => {
        const s = S.data.wealth.gold.sales.find((x) => x.id === id); if (!s) return;
        if (!(await confirmBox({ title: 'إلغاء البيع؟', text: `يعود ${s.grams} غ للقطعة${s.txId ? `، وتُحذف حركة المتحصل (${plain(s.net, s.currency)}) من «${acc(s.accountId)?.name || ''}»` : ''}. يمكنك التراجع.`, ok: 'إلغاء البيع', cancel: 'رجوع', danger: true }))) return;
        await commit((d) => Wm.cancelGoldSale(d, id), 'أُلغي البيع', { label: `إلغاء بيع ${s.grams}غ ذهب` }); goldOpen(s.lotId);
      },
      'portfolio-add': () => portfolioForm(), 'portfolio-edit': (b, id) => portfolioForm(id),
      'trade-add': (b, id) => tradeForm({ type: b.dataset.type, portfolioId: b.dataset.pf, securityId: id }),
      'holding-open': (b, id) => holdingOpen(b.dataset.pf, id),
      'trade-delete': async (b, id) => {
        const t = S.data.wealth.trades.find((x) => x.id === id); if (!t) return;
        if (!(await confirmBox({ title: 'حذف العملية؟', text: `${t.txId ? 'ستُحذف حركتها النقدية المرتبطة ويتحدث رصيد الحساب. ' : ''}تُرفض إن كانت عمليات لاحقة تعتمد عليها. يمكنك التراجع.`, ok: 'حذف', danger: true }))) return;
        await commit((d) => Wm.deleteTrade(d, id), 'تم الحذف', { label: `حذف عملية ${TT[t.type]}` }); holdingOpen(b.dataset.pf, b.dataset.sec);
      },
      'manual-price': (b, id) => manualPrice(id), 'stock-source': () => stockSource(),
      'liab-add': () => liabForm(), 'liab-del': async (b, id) => { if (await confirmBox({ title: 'حذف الإدخال؟', text: 'يمكنك التراجع.', ok: 'حذف', danger: true })) await commit((d) => Wm.deleteInvestLiability(d, id), 'تم الحذف', { label: 'حذف إدخال من سجل الرسوم' }); },
      'inv-add': () => invForm(), 'inv-open': (b, id) => invOpen(id), 'inv-edit': (b, id) => invForm(id), 'inv-event': (b, id) => invEvent(id), 'inv-delete': (b, id) => invDelete(id),
      'inv-archive': async (b, id) => { const inv = S.data.wealth.investments.find((x) => x.id === id); await commit((d) => Wm.updateInvestment(d, id, { ...inv, archived: !inv.archived }), inv.archived ? 'أُلغيت الأرشفة' : 'تمت الأرشفة', { label: `${inv.archived ? 'إلغاء أرشفة' : 'أرشفة'} «${inv.name}»` }); invOpen(id); },
      'inv-event-del': async (b, id) => { if (!(await confirmBox({ title: 'حذف الحركة؟', text: 'تُحذف حركتها النقدية المرتبطة إن وجدت. يمكنك التراجع.', ok: 'حذف', danger: true }))) return; await commit((d) => Wm.deleteInvestmentEvent(d, id, b.dataset.eid), 'تم الحذف', { label: 'حذف حركة استثمار' }); invOpen(id); },
    },
  };
}
