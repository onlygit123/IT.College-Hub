/* Экран «Календарь»: День / Месяц / Год / Список, поиск, лента недели, временная шкала. */
(function (w) {
  'use strict';
  var CP = w.CP, esc = CP.esc, pad = CP.pad;
  var MONTHS = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];
  var MONTHS_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
  var DOW = ['ПН', 'ВТ', 'СР', 'ЧТ', 'ПТ', 'СБ', 'ВС'];
  var DOW_FULL = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'];
  var H0 = 7, H1 = 21, HH = 64;     // шкала 07:00–21:00, 64 px на час

  var S = { mode: 'day', date: new Date(), q: '', events: null, offline: false, timer: null, year: 0 };
  function day0(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
  function sameDay(a, b) { return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate(); }
  function key(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function addDays(d, n) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); }
  function hhmm(d) { return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function monday(d) { var x = day0(d), k = (x.getDay() + 6) % 7; return addDays(x, -k); }
  function isoWeek(d) {
    var t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())), n = t.getUTCDay() || 7;
    t.setUTCDate(t.getUTCDate() + 4 - n);
    return Math.ceil((((t - new Date(Date.UTC(t.getUTCFullYear(), 0, 1))) / 86400000) + 1) / 7);
  }
  function rgba(hex, a) {
    var m = /^#?([0-9a-f]{6})$/i.exec(hex || ''); if (!m) return 'rgba(232,116,30,' + a + ')';
    var n = parseInt(m[1], 16); return 'rgba(' + (n >> 16) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
  }
  function color(e) { return /^#[0-9a-f]{6}$/i.test(e.color || '') ? e.color : '#E8741E'; }

  function prep(list) {
    return (list || []).map(function (e) {
      var s = new Date(e.starts_at), f = e.ends_at ? new Date(e.ends_at) : new Date(s.getTime() + 3600000);
      return { raw: e, id: e.id, title: e.title || 'Без названия', s: s, e: f, color: color(e), location: e.location, description: e.description, group: e.group_name };
    });
  }
  function filtered() {
    var q = S.q.trim().toLowerCase();
    return (S.events || []).filter(function (e) { return !q || (e.title + ' ' + (e.location || '') + ' ' + (e.description || '')).toLowerCase().indexOf(q) >= 0; });
  }
  function forDay(d) { var k = key(d); return filtered().filter(function (e) { return key(e.s) === k; }); }

  /* ---------- Представления ---------- */
  function weekStrip() {
    var m = monday(S.date), i, d, h = '';
    for (i = 0; i < 7; i++) {
      d = addDays(m, i);
      h += '<button class="d' + (sameDay(d, new Date()) ? ' today' : '') + (sameDay(d, S.date) ? ' sel' : '') + '" data-cal="pick" data-k="' + key(d) + '"><small>' + DOW[i] + '</small><b>' + d.getDate() + '</b></button>';
    }
    return '<div class="week"><button class="nv" data-cal="prev" aria-label="Предыдущая неделя">' + CP.icon('chevL') + '</button><div class="days">' + h + '</div><button class="nv" data-cal="next" aria-label="Следующая неделя">' + CP.icon('chevR') + '</button></div>';
  }
  function layout(list) {   // раскладка пересекающихся событий по колонкам
    var cols = [], res = [];
    list.slice().sort(function (a, b) { return a.s - b.s; }).forEach(function (e) {
      var c = 0; while (cols[c] && cols[c] > e.s) c++;
      cols[c] = e.e; res.push({ e: e, col: c });
      // ширина = макс. число одновременных колонок в группе
    });
    res.forEach(function (r) {
      var max = 1; res.forEach(function (o) { if (o.e.s < r.e.e && o.e.e > r.e.s) max = Math.max(max, o.col + 1); });
      r.n = max;
    });
    return res;
  }
  function dayView() {
    var evs = forDay(S.date), h, html = '', top, ht, L = layout(evs), now = new Date();
    for (h = H0; h <= H1; h++) html += '<div class="hr" style="top:' + (h - H0) * HH + 'px"><span>' + pad(h) + ':00</span></div>';
    L.forEach(function (r) {
      var sM = r.e.s.getHours() * 60 + r.e.s.getMinutes(), eM = sM + Math.max(30, (r.e.e - r.e.s) / 60000);
      top = Math.max(0, (sM - H0 * 60)) * HH / 60; ht = Math.max(40, (Math.min(eM, H1 * 60) - Math.max(sM, H0 * 60)) * HH / 60 - 2);
      html += '<button class="ev" data-cal="ev" data-id="' + esc(r.e.id) + '" style="top:' + top + 'px;height:' + ht + 'px;left:' + (r.col * 100 / r.n) + '%;width:' + (100 / r.n - 1) + '%;background:' + rgba(r.e.color, .28) + ';border-color:' + r.e.color + '"><b>' + esc(r.e.title) + '</b><small>' + hhmm(r.e.s) + '–' + hhmm(r.e.e) + (r.e.location ? ' · ' + esc(r.e.location) : '') + '</small></button>';
    });
    if (sameDay(S.date, now) && now.getHours() >= H0 && now.getHours() < H1) {
      html += '<div class="now" style="top:' + ((now.getHours() * 60 + now.getMinutes() - H0 * 60) * HH / 60) + 'px"><span>' + hhmm(now) + '</span></div>';
    }
    var empty = evs.length ? '' : '<div class="empty" style="margin-top:16px">На выбранную дату событий нет</div>';
    return weekStrip() + '<div class="tl"><div class="inner" style="height:' + (H1 - H0) * HH + 'px">' + html + '</div></div>' + empty;
  }
  function monthCells(y, mo) {
    var first = new Date(y, mo, 1), start = monday(first), cells = [], i;
    for (i = 0; i < 42; i++) cells.push(addDays(start, i));
    if (cells[35].getMonth() !== mo) cells.length = 35;
    return cells;
  }
  function monthView() {
    var y = S.date.getFullYear(), mo = S.date.getMonth(), cells = monthCells(y, mo), h = '', i, evs = filtered(), idx = {};
    evs.forEach(function (e) { var k = key(e.s); (idx[k] = idx[k] || []).push(e); });
    DOW.forEach(function (n) { h += '<div class="h">' + n + '</div>'; });
    cells.forEach(function (d) {
      var l = idx[key(d)] || [], dots = '';
      for (i = 0; i < Math.min(3, l.length); i++) dots += '<i style="background:' + l[i].color + '"></i>';
      h += '<button class="c' + (d.getMonth() !== mo ? ' out' : '') + (sameDay(d, new Date()) ? ' today' : '') + (sameDay(d, S.date) ? ' sel' : '') + '" data-cal="pickday" data-k="' + key(d) + '"><b>' + d.getDate() + '</b>' + dots + '</button>';
    });
    return '<div class="mgrid">' + h + '</div>';
  }
  function yearView() {
    var y = S.date.getFullYear(), mo, h = '', idx = {};
    filtered().forEach(function (e) { idx[key(e.s)] = 1; });
    for (mo = 0; mo < 12; mo++) {
      var g = '', cells = monthCells(y, mo);
      cells.forEach(function (d) {
        if (d.getMonth() !== mo) { g += '<i></i>'; return; }
        g += '<i class="' + (sameDay(d, new Date()) ? 't' : (idx[key(d)] ? 'has' : '')) + '">' + d.getDate() + '</i>';
      });
      h += '<button class="ymon" data-cal="pickmonth" data-m="' + mo + '"><h3>' + MONTHS[mo] + '</h3><div class="g">' + g + '</div></button>';
    }
    return '<div class="years">' + h + '</div>';
  }
  function listView() {
    var from = S.q.trim() ? new Date(1970, 0, 1) : day0(S.date), evs = filtered().filter(function (e) { return e.s >= from; }).sort(function (a, b) { return a.s - b.s; }).slice(0, 200), last = '', h = '';
    if (!evs.length) return '<div class="empty" style="margin-top:16px">' + (S.q.trim() ? 'По запросу ничего не найдено' : 'На выбранный период событий нет') + '</div>';
    evs.forEach(function (e) {
      var k = key(e.s);
      if (k !== last) { last = k; h += '<h3 class="dh">' + e.s.getDate() + ' ' + MONTHS_GEN[e.s.getMonth()] + ', ' + DOW_FULL[e.s.getDay()] + '</h3>'; }
      h += '<button class="evcard" data-cal="ev" data-id="' + esc(e.id) + '"><span class="bar" style="background:' + e.color + '"></span><span><b>' + esc(e.title) + '</b><small>' + hhmm(e.s) + '–' + hhmm(e.e) + (e.location ? ' · ' + esc(e.location) : '') + '</small></span></button>';
    });
    return '<div class="evlist" style="margin-top:16px">' + h + '</div>';
  }
  function periodHead() {
    var d = S.date, name, small = '';
    if (S.mode === 'year') name = String(d.getFullYear());
    else { name = MONTHS[d.getMonth()]; name = name.charAt(0).toUpperCase() + name.slice(1); if (S.mode === 'day') small = '<small>' + isoWeek(d) + '-я неделя</small>'; else small = '<small>' + d.getFullYear() + '</small>'; }
    var g = S.profile && S.profile.group_name ? '<span class="grp">' + esc(S.profile.group_name) + '</span>' : '';
    var nav = (S.mode === 'month' || S.mode === 'year') ? '<span><button class="link-btn" data-cal="prev" aria-label="Назад" style="padding:0 12px">' + CP.icon('chevL', 20) + '</button><button class="link-btn" data-cal="next" aria-label="Вперёд" style="padding:0 12px">' + CP.icon('chevR', 20) + '</button></span>' : g;
    return '<div class="period"><h2>' + name + small + '</h2>' + nav + '</div>';
  }

  function body() {
    var el = CP.$('#calBody'); if (!el) return;
    var h = periodHead();
    h += S.mode === 'day' ? dayView() : S.mode === 'month' ? monthView() : S.mode === 'year' ? yearView() : listView();
    if (S.offline) h = '<div class="banner" style="margin-top:12px">Не удалось загрузить события. Показаны сохранённые данные.</div>' + h;
    el.innerHTML = h;
    var seg = document.querySelectorAll('.seg button'), i;
    for (i = 0; i < seg.length; i++) seg[i].className = seg[i].getAttribute('data-mode') === S.mode ? 'on' : '';
    if (S.mode === 'day' && sameDay(S.date, new Date())) {   // прокрутка к текущему времени
      var n = CP.$('.tl .now'); if (n && !S.scrolled) { S.scrolled = true; var y = n.getBoundingClientRect().top + w.pageYOffset - 260; w.scrollTo(0, Math.max(0, y)); }
    }
  }

  function move(dir) {
    var d = S.date;
    if (S.mode === 'day' || S.mode === 'list') S.date = addDays(d, 7 * dir);
    else if (S.mode === 'month') S.date = new Date(d.getFullYear(), d.getMonth() + dir, 1);
    else S.date = new Date(d.getFullYear() + dir, d.getMonth(), 1);
    ensureRange().then(body);
  }
  function parseKey(k) { var p = k.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function ensureRange() {
    var y = S.date.getFullYear();
    if (S.events && S.year && Math.abs(y - S.year) <= 0) return Promise.resolve();
    return CP.api.events(new Date(y - 1, 0, 1), new Date(y + 2, 0, 1)).then(function (r) { S.events = prep(r.data); S.offline = r.offline; S.year = y; });
  }
  function modal(e) {
    var bg = document.createElement('div'); bg.className = 'modal-bg';
    bg.innerHTML = '<div class="modal" role="dialog"><h3>' + esc(e.title) + '</h3><p>' + e.s.getDate() + ' ' + MONTHS_GEN[e.s.getMonth()] + ' · ' + hhmm(e.s) + '–' + hhmm(e.e) + '</p>' +
      (e.location ? '<p>' + esc(e.location) + '</p>' : '') + (e.group ? '<p>Группа: ' + esc(e.group) + '</p>' : '') + (e.description ? '<p>' + esc(e.description) + '</p>' : '') +
      '<div class="acts"><button class="btn ghost" data-close>Закрыть</button></div></div>';
    bg.addEventListener('click', function (ev) { if (ev.target === bg || ev.target.hasAttribute('data-close')) document.body.removeChild(bg); });
    document.body.appendChild(bg);
  }

  CP.calendar = {
    render: function (el, profile) {
      S.profile = profile; S.scrolled = false;
      el.innerHTML = '<div class="eyebrow">Расписание и события</div><h1 class="title-xl">Календарь</h1>' +
        '<div class="cal-top"><div class="seg" role="tablist"><button data-mode="day" data-cal="mode">День</button><button data-mode="month" data-cal="mode">Месяц</button><button data-mode="year" data-cal="mode">Год</button><button data-mode="list" data-cal="mode">Список</button></div>' +
        '<label class="search">' + CP.icon('search') + '<input class="input" id="calQ" type="search" placeholder="Поиск событий" autocomplete="off" value="' + esc(S.q) + '"></label></div><div id="calBody"></div>';
      var q = CP.$('#calQ'), t;
      q.addEventListener('input', function () { clearTimeout(t); t = setTimeout(function () { S.q = q.value; body(); }, 200); });
      el.onclick = function (ev) {
        var b = ev.target; while (b && b !== el && !b.getAttribute('data-cal')) b = b.parentNode;
        if (!b || b === el) return;
        var a = b.getAttribute('data-cal');
        if (a === 'mode') { S.mode = b.getAttribute('data-mode'); S.scrolled = false; body(); }
        else if (a === 'prev') move(-1); else if (a === 'next') move(1);
        else if (a === 'pick') { S.date = parseKey(b.getAttribute('data-k')); body(); }
        else if (a === 'pickday') { S.date = parseKey(b.getAttribute('data-k')); S.mode = 'day'; S.scrolled = true; body(); w.scrollTo(0, 0); }
        else if (a === 'pickmonth') { S.date = new Date(S.date.getFullYear(), +b.getAttribute('data-m'), 1); S.mode = 'month'; body(); }
        else if (a === 'ev') { var id = b.getAttribute('data-id'); (S.events || []).forEach(function (e) { if (String(e.id) === id) modal(e); }); }
      };
      CP.$('#calBody').innerHTML = '<div class="empty">Загрузка…</div>';
      ensureRange().then(body, body);
      clearInterval(S.timer);
      S.timer = setInterval(function () { if (CP.$('#calBody') && S.mode === 'day') { var sy = w.pageYOffset; body(); w.scrollTo(0, sy); } else if (!CP.$('#calBody')) clearInterval(S.timer); }, 60000);
    }
  };
})(window);
