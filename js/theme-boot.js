// يطبق المظهر المحفوظ قبل رسم الصفحة لتجنب الوميض (المظهر واللون وحجم الخط والخط)
(function () {
  try {
    var r = document.documentElement, g = function (k) { return localStorage.getItem(k); };
    var t = g('folosi_ui_theme_v1');
    if (t === 'light' || t === 'dark') r.setAttribute('data-theme', t);
    var a = g('folosi_ui_accent_v1'); if (/^(green|violet|gold|slate)$/.test(a || '')) r.setAttribute('data-accent', a);
    var z = g('folosi_ui_fz_v1'); if (/^(1\.1|1\.2)$/.test(z || '')) r.style.setProperty('--fz', z);
    var f = g('folosi_ui_font_v1'); if (f === 'system' || f === 'tajawal') r.setAttribute('data-font', f);
  } catch (e) {}
})();
