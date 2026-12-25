// يطبق المظهر المحفوظ قبل رسم الصفحة لتجنب الوميض (المظهر واللون وحجم الخط والخط)
(function () {
  try {
    var r = document.documentElement, g = function (k) { return localStorage.getItem(k); };
    var t = g('folosi_ui_theme_v1');
    if (t === 'light' || t === 'dark') r.setAttribute('data-theme', t);
    var a = g('folosi_ui_accent_v1'); if (/^(green|violet|gold|slate)$/.test(a || '')) r.setAttribute('data-accent', a);
    var z = g('folosi_ui_fz_v1'); if (/^(1\.1|1\.2)$/.test(z || '')) r.style.setProperty('--fz', z);
    var f = g('folosi_ui_font_v1'); if (f === 'system' || f === 'tajawal') r.setAttribute('data-font', f);
    if (g('folosi_ui_hide_v1') === '1') r.classList.add('hide-amounts');
    var c = g('folosi_ui_accent_custom_v1');
    if (/^#[0-9a-f]{6}$/i.test(c || '')) {
      var n = parseInt(c.slice(1), 16), L = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
      r.setAttribute('data-accent', 'custom');
      r.style.setProperty('--accent', c); r.style.setProperty('--accent-ink', L > 0.6 ? '#10151d' : '#ffffff');
      r.style.setProperty('--accent-soft', 'color-mix(in srgb, ' + c + ' 16%, var(--surface))');
      r.style.setProperty('--hero-a', 'color-mix(in srgb, ' + c + ' 70%, #000)'); r.style.setProperty('--hero-b', c);
    }
  } catch (e) {}
})();
