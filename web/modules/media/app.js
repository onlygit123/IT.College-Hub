/* Медиацентр (Библиотека 24): каталог и отзывы, услуги (бронь ПК, печать, фото, копии), заказы, чат,
   Шабурята: викторина и значки, панель сотрудника. ES2015, без async/await. */
(function (w) {
  'use strict';
  var C = w.CPC, A = w.MediaApi, esc = C.esc;
  var root = document.getElementById('app');
  var S = { profile: null, staff: false, student: false, items: [], center: 0, orders: [], wallet: null,
    myReviews: [], threads: [], thread: null, messages: [], query: '', category: '', loaded: {} };
  var CATS = ['Программирование', 'Дизайн', 'Базы данных', 'Сети'];
  var CENTER = ['Свободно', 'Есть очередь', 'Закрыто на перерыв'];
  var ORDER = ['В очереди', 'В работе', 'Готово'];
  var SERVICES = [['booking', '▣', 'Бронь ПК', 'Выберите компьютер и свободный час'],
    ['print', '▤', 'Печать документов', 'PDF или DOCX, формат и цветность'],
    ['photo', '◉', 'Фото на документы', 'Загрузите фото или сделайте снимок'],
    ['copy', '▧', 'Ксерокопия', 'Укажите количество страниц']];
  var busy = false, pollT = null;

  var ICONS = {
    home: 'M3 10L12 3l9 7v10H3z M9 20v-7h6v7', catalog: 'M4 4h5v16H4z M10 4h5v16h-5z M17 4l4 1-1 15-4-1z',
    orders: 'M6 3h12v18H6z M9 8h6 M9 12h6 M9 16h4', chat: 'M3 5h18v12H9l-6 4z M7 10h10 M7 13h7',
    bonuses: 'M12 2l2.6 6.5L21 11l-6.4 2.5L12 20l-2.6-6.5L3 11l6.4-2.5z', staff: 'M12 3l8 3v6c0 4-4 7-8 9-4-2-8-5-8-9V6z M9 12l2 2 4-4'
  };
  function icon(n) { return '<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="' + ICONS[n] + '"/></svg>'; }
  function route() { var h = (location.hash || '').replace(/^#\/?/, ''); var p = h.split('/'); return { name: p[0] || 'home', id: p[1] || '' }; }
  function go(h) { location.hash = '#/' + h; }
  function fmt(d) { try { return new Date(d).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; } }
  function heading(t, p) { return '<div class="heading"><h1 tabindex="-1">' + t + '</h1>' + (p ? '<p>' + p + '</p>' : '') + '</div>'; }
  function status(l, n) { return '<span class="service-status status-' + n + '">' + esc(l) + '</span>'; }
  function opts(list, sel) { return list.map(function (v) { return '<option' + (v === sel ? ' selected' : '') + '>' + esc(v) + '</option>'; }).join(''); }
  function submitBtn(l) { return '<button class="button" type="submit">' + l + '</button><p role="alert" class="form-error"></p>'; }
  function studentOnly() { return '<div class="panel"><p>Эта возможность доступна студентам. Сотрудники работают в разделе «Сотрудник».</p></div>'; }

  /* Встроенный диалог подтверждения (window.confirm/prompt в WebView недоступны) */
  function dialog(title, text, withReason, cb) {
    var ov = document.createElement('div'); ov.className = 'confirm-overlay';
    ov.innerHTML = '<section class="confirm-dialog" role="dialog" aria-modal="true"><h2>' + esc(title) + '</h2><p>' + esc(text) + '</p>' +
      (withReason ? '<label class="visually-hidden" for="dlg-reason">Причина</label><textarea id="dlg-reason" rows="2" maxlength="300" placeholder="Причина"></textarea>' : '') +
      '<p class="form-error" role="alert"></p><div class="actions"><button type="button" class="button secondary" data-no>Отмена</button><button type="button" class="button danger" data-yes>Подтвердить</button></div></section>';
    document.body.appendChild(ov);
    var yes = ov.querySelector('[data-yes]'); yes.focus();
    ov.addEventListener('click', function (e) {
      if (e.target === ov || e.target.hasAttribute('data-no')) { document.body.removeChild(ov); return; }
      if (e.target.hasAttribute('data-yes')) {
        var val = '';
        if (withReason) { val = ov.querySelector('textarea').value.trim(); if (!val) { ov.querySelector('.form-error').textContent = 'Укажите причину.'; return; } }
        document.body.removeChild(ov); cb(val);
      }
    });
  }
  function flash(msg, err) { C.toast(msg, !!err); }
  function fail(e) { flash(C.errText(e), true); }

  /* ---------- экраны ---------- */
  function card(i) {
    return '<article class="material"><a class="cover ' + esc(i.color || 'blue') + '" href="#/item/' + esc(i.id) + '"><span>УЧЕБНЫЙ МАТЕРИАЛ</span><b>' + esc(i.symbol || 'IT') + '</b><small>МЕДИАЦЕНТР · БИБЛИОТЕКА 24</small></a>' +
      '<div class="card-body"><div class="meta">' + esc(i.category) + '<span>' + (i.count ? '★ ' + i.avg.toFixed(1) + ' (' + i.count + ')' : '☆ Нет оценок') + '</span></div>' +
      '<h3>' + esc(i.title) + '</h3><p>' + esc(i.description) + '</p><a class="card-link" href="#/item/' + esc(i.id) + '">Подробнее →</a></div></article>';
  }
  function filtered() {
    var q = S.query.trim().toLowerCase();
    return S.items.filter(function (i) {
      if (S.category && i.category !== S.category) return false;
      return !q || (i.title + ' ' + i.author + ' ' + i.description + ' ' + i.keywords).toLowerCase().indexOf(q) >= 0;
    });
  }
  function results() {
    var r = filtered();
    return '<p class="result-count" aria-live="polite">Найдено материалов: ' + r.length + '</p>' +
      (r.length ? '<div class="grid">' + r.map(card).join('') + '</div>' : '<div class="empty">Ничего не найдено.<br><button class="button secondary" type="button" data-reset>Сбросить поиск</button></div>');
  }
  function home() {
    return heading('Услуги медиацентра', 'Забронируйте компьютер, оформите заказ или найдите учебный материал.') +
      '<section class="center-banner panel"><div><small>СТАТУС МЕДИАЦЕНТРА</small><h2>' + CENTER[S.center] + '</h2></div>' + status(CENTER[S.center], S.center) + '</section>' +
      '<div class="svc-grid">' + SERVICES.map(function (s) {
        return '<a class="panel service-card" href="#/' + s[0] + '"><span class="quick-icon">' + s[1] + '</span><h2>' + s[2] + '</h2><p>' + s[3] + '</p><span class="service-arrow">Открыть →</span></a>';
      }).join('') + '</div>' +
      '<div class="section-head"><h2>Новые материалы</h2><a href="#/catalog">Весь каталог →</a></div>' +
      '<section class="grid">' + S.items.slice(0, 3).map(card).join('') + '</section>' +
      '<div class="svc-grid"><a class="panel service-card" href="#/reviews"><span class="quick-icon">☆</span><h2>Мои отзывы</h2><p>Ваши оценки материалов</p><span class="service-arrow">Открыть →</span></a>' +
      (S.staff ? '<a class="panel service-card" href="#/new-item"><span class="quick-icon">＋</span><h2>Добавить материал</h2><p>Пополнение каталога</p><span class="service-arrow">Открыть →</span></a>' : '') + '</div>';
  }
  function catalog() {
    return heading('Каталог материалов', 'Всё для следующего проекта и новых открытий.') +
      '<form class="search" id="search-form" role="search"><input name="q" type="search" placeholder="Название, автор или тема" value="' + esc(S.query) + '" aria-label="Поиск"></form>' +
      '<div class="filters" role="group" aria-label="Категории"><button type="button" class="chip' + (S.category ? '' : ' selected') + '" data-category="" aria-pressed="' + (!S.category) + '">Все</button>' +
      CATS.map(function (c) { return '<button type="button" class="chip' + (S.category === c ? ' selected' : '') + '" data-category="' + c + '" aria-pressed="' + (S.category === c) + '">' + c + '</button>'; }).join('') + '</div>' +
      '<div id="results">' + results() + '</div>';
  }
  function itemPage(id) {
    var i = S.items.filter(function (x) { return x.id === id; })[0];
    if (!i) return heading('Материал не найден') + '<a class="button" href="#/catalog">В каталог</a>';
    var revs = S.loaded['rev:' + id];
    var own = null;
    if (revs) revs.forEach(function (r) { if (r.student_id === C.userId()) own = r; });
    var html = '<a class="back" href="#/catalog">← Каталог</a>' + heading(esc(i.title), esc(i.author) + ' · ' + esc(i.category)) +
      '<section class="panel"><p class="description">' + esc(i.description) + '</p><p class="rating">' + (i.count ? '★ ' + i.avg.toFixed(1) + ' · отзывов: ' + i.count : '☆ Нет оценок') + '</p>' +
      '<a class="button" href="' + esc(i.resource_url) + '" target="_blank" rel="noopener noreferrer">Открыть материал в браузере</a>' +
      (S.staff ? ' <button class="button danger" type="button" data-del-item="' + esc(i.id) + '">Удалить материал</button>' : '') + '</section>';
    if (S.student) {
      html += '<h2>' + (own ? 'Ваш отзыв' : 'Оставить отзыв') + '</h2><form class="panel form" data-form="review" data-id="' + esc(id) + '" data-own="' + (own ? esc(own.id) : '') + '">' +
        '<label>Оценка<select name="rating">' + [5, 4, 3, 2, 1].map(function (n) { return '<option value="' + n + '"' + (own && own.rating === n ? ' selected' : '') + '>' + n + ' ' + '★'.repeat(n) + '</option>'; }).join('') + '</select></label>' +
        '<label>Комментарий<textarea name="comment" rows="3" maxlength="2000" required>' + esc(own ? own.comment : '') + '</textarea></label>' + submitBtn(own ? 'Сохранить отзыв' : 'Отправить отзыв (+Шабурята)') +
        (own ? '<button class="button danger" type="button" data-del-review="' + esc(own.id) + '">Удалить отзыв</button>' : '') + '</form>';
    }
    html += '<h2>Отзывы</h2>' + (revs ? (revs.filter(function (r) { return r.status === 'published' || S.staff; }).map(function (r) {
      return '<article class="panel review"><span class="rating">' + '★'.repeat(r.rating) + '</span><p>' + esc(r.comment) + (r.status === 'hidden' ? ' <i>(скрыт)</i>' : '') + '</p><small class="muted">' + fmt(r.created_at) + '</small>' +
        (S.staff && r.status === 'published' ? '<button class="button secondary" type="button" data-hide-review="' + esc(r.id) + '">Скрыть</button>' : '') + '</article>';
    }).join('') || '<p class="muted">Отзывов пока нет.</p>') : '<p class="muted">Загрузка…</p>');
    return html;
  }
  function myReviews() {
    var rows = S.myReviews;
    return heading('Мои отзывы', 'Ваши впечатления помогают другим выбирать материалы.') + (rows.length ? rows.map(function (r) {
      var it = S.items.filter(function (x) { return x.id === r.media_item_id; })[0];
      return '<article class="panel review"><span class="rating">' + '★'.repeat(r.rating) + '</span><h3>' + esc(it ? it.title : 'Материал') + '</h3><p>' + esc(r.comment) + '</p><a class="card-link" href="#/item/' + esc(r.media_item_id) + '">Изменить →</a></article>';
    }).join('') : '<div class="empty">Отзывов пока нет.<br><a class="button" href="#/catalog">В каталог</a></div>');
  }
  function newItem() {
    if (!S.staff) return heading('Доступ для сотрудников') + '<a class="button" href="#/home">На главную</a>';
    return heading('Новый материал', 'Добавление материала в общий каталог.') + '<form class="panel form" data-form="item">' +
      '<label>Название<input name="title" minlength="3" maxlength="140" required></label><label>Автор или источник<input name="author" maxlength="200" required></label>' +
      '<label>Категория<select name="category">' + opts(CATS) + '</select></label><label>Описание<textarea name="description" rows="3" maxlength="5000" required></textarea></label>' +
      '<label>Ссылка (https://…)<input name="resource_url" type="url" pattern="https://.*" required></label><label>Ключевые слова<input name="keywords" maxlength="500"></label>' +
      submitBtn('Добавить материал') + '</form>';
  }
  function orderForm(kind) {
    if (!S.student) return studentOnly();
    var t = SERVICES.filter(function (s) { return s[0] === kind; })[0];
    var hours = []; for (var h = 9; h <= 17; h++) hours.push((h < 10 ? '0' : '') + h + ':00');
    var parts = {
      booking: '<label>Дата (Москва)<input name="date" type="date" required></label><label>Начало часового слота<select name="time">' + opts(hours) + '</select></label><label>Номер компьютера<select name="pc">' + opts(['1', '2', '3', '4']) + '</select></label>',
      print: '<label>Файл PDF или DOCX (до 10 МБ)<input name="file" type="file" accept=".pdf,.docx" required></label><label>Формат<select name="format">' + opts(['A4', 'A3']) + '</select></label><label>Количество копий<input name="copies" type="number" min="1" max="100" value="1" required></label><label>Цветность<select name="color">' + opts(['Ч/б', 'Цветная']) + '</select></label>',
      photo: '<label>Фото с устройства (JPEG, PNG, WebP)<input name="file" type="file" accept="image/jpeg,image/png,image/webp"></label><label>Или снимок камерой<input name="camera" type="file" accept="image/*" capture="user"></label><label>Формат фото<select name="format">' + opts(['3×4', '4×6']) + '</select></label>',
      copy: '<label>Количество страниц<input name="pages" type="number" min="1" max="500" value="1" required></label>'
    };
    return '<a class="back" href="#/home">← Услуги</a>' + heading(t[2], t[3]) + '<form class="panel form" data-form="order" data-kind="' + kind + '">' + parts[kind] +
      submitBtn(kind === 'photo' ? 'Отправить на ретушь' : kind === 'booking' ? 'Забронировать' : 'Отправить в очередь') + '</form>';
  }
  function queue() {
    var rows = S.orders;
    return rows.length ? rows.map(function (o) {
      var kind = SERVICES.filter(function (s) { return s[0] === o.kind; })[0];
      return '<article class="panel service-order"><div>' + status(ORDER[o.status], o.status) + '<h3>№' + o.id + ' · ' + esc(kind ? kind[2] : o.kind) + '</h3><p>' + esc(o.summary) + '</p>' +
        (o.file_path ? '<button type="button" class="button secondary" data-open-file="' + esc(o.file_path) + '">Открыть ' + esc(o.file_name || 'файл') + '</button>' : '') + '</div>' +
        (S.staff && o.status < 2 ? '<button class="button" type="button" data-advance="' + o.id + '" data-status="' + o.status + '">' + (o.status ? 'Отметить готовым' : 'Взять в работу') + '</button>' : '') + '</article>';
    }).join('') : '<p class="empty">Заказов пока нет.</p>';
  }
  function orders() { return heading(S.staff ? 'Очередь заказов' : 'Мои заказы') + '<div id="orders-list">' + queue() + '</div>'; }
  function staffPage() {
    if (!S.staff) return heading('Доступ для сотрудников') + '<a class="button" href="#/home">На главную</a>';
    return heading('Панель сотрудника') + '<form class="panel form staff-form" data-form="center"><label>Статус медиацентра<select name="center">' +
      CENTER.map(function (c, i) { return '<option value="' + i + '"' + (i === S.center ? ' selected' : '') + '>' + c + '</option>'; }).join('') + '</select></label>' + submitBtn('Обновить статус') + '</form>' +
      '<h2>Очередь заказов</h2><div id="orders-list">' + queue() + '</div>';
  }
  function chat() {
    var peer = null; if (S.staff) S.threads.forEach(function (t) { if (t.thread_id === S.thread) peer = t; });
    var list = S.staff ? '<aside class="chat-inbox"><h2>Диалоги</h2><div id="chat-threads">' + threadList() + '</div></aside>' : '';
    var can = S.staff ? !!S.thread : S.student;
    return heading('Чат') + '<div class="chat-layout' + (S.staff ? ' chat-staff' : '') + '">' + list + '<section class="panel chat-panel"><header class="chat-head"><span class="chat-avatar">' + icon('chat') + '</span><div><strong>' +
      esc(S.staff ? (peer ? peer.display_name : 'Выберите диалог') : 'Медиацентр') + '</strong><small>' + (S.staff ? 'Студент' : 'Сотрудники медиацентра') + '</small></div></header>' +
      '<div class="conversation" id="conversation" role="log" aria-label="История переписки">' + conversation() + '</div>' +
      (can ? '<form class="chat-compose" data-form="chat"><label><span class="visually-hidden">Сообщение</span><textarea name="message" rows="2" maxlength="1000" placeholder="Напишите сообщение…" required></textarea></label><button class="button" type="submit">Отправить ↑</button><p role="alert" class="form-error"></p></form>' : '') + '</section></div>';
  }
  function threadList() {
    return S.threads.map(function (t) { return '<button type="button" data-thread="' + esc(t.thread_id) + '" aria-pressed="' + (S.thread === t.thread_id) + '">' + esc(t.display_name) + '</button>'; }).join('') || '<p class="muted">Новые обращения появятся здесь.</p>';
  }
  function conversation() {
    return S.messages.map(function (m) {
      return '<article class="bubble' + (m.is_staff === S.staff ? ' own' : '') + '"><p>' + esc(m.body) + '</p><time>' + fmt(m.created_at) + '</time></article>';
    }).join('') || '<p class="chat-empty">Сообщений пока нет.</p>';
  }
  function bonuses() {
    var wl = S.wallet;
    if (!S.student) return heading('Шабурята', 'Бонусы за ответы на вопросы о медиацентре') + studentOnly();
    if (!wl) return heading('Шабурята') + '<p class="muted">Загрузка…</p>';
    var answered = wl.questions.filter(function (q) { return q.done; }).length;
    return heading('Шабурята', 'Бонусы медиацентра') +
      '<section class="panel bonus-balance"><div><h2>Баланс</h2><p class="bonus-amount">' + wl.balance + '</p><p>Правильных ответов: ' + answered + ' из ' + wl.questions.length + '</p></div><div class="bonus-token" aria-hidden="true">' + icon('bonuses') + '</div></section>' +
      '<section class="bonus-section"><h2>Викторина о медиацентре</h2><p>За каждый правильный ответ начисляются Шабурята (по правилам платформы, с недельным лимитом).</p><div class="bonus-grid">' +
      wl.questions.map(function (q) {
        return '<article class="panel bonus-card"><h3>' + esc(q.title) + '</h3>' + (q.done ? '<p class="bonus-complete">✓ Бонусы начислены</p>' :
          '<form data-form="quiz" data-id="' + esc(q.id) + '"><fieldset><legend class="visually-hidden">' + esc(q.title) + '</legend>' +
          q.options.map(function (o, k) { return '<label class="bonus-option"><input name="option" type="radio" value="' + k + '" required><span>' + esc(o) + '</span></label>'; }).join('') + '</fieldset>' + submitBtn('Проверить ответ') + '</form>') + '</article>';
      }).join('') + '</div></section>' +
      '<section class="bonus-section"><h2>Значки профиля</h2><p>Открытый значок показывается рядом с вашим именем. Менять купленные значки можно бесплатно.</p><div class="bonus-grid">' +
      wl.badges.map(function (b) {
        return '<article class="panel bonus-card"><span class="bonus-badge-mark" aria-hidden="true">' + esc(b.mark) + '</span><h3>' + esc(b.title) + '</h3>' + (b.active ? '<p class="bonus-complete">✓ Активный значок</p>' :
          '<form data-form="badge" data-id="' + esc(b.id) + '" data-act="' + (b.owned ? 'equip' : 'buy') + '">' + (b.owned ? submitBtn('Выбрать значок') :
            '<p>Цена: ' + b.price + ' Шабурят</p>' + (wl.balance >= b.price ? submitBtn('Открыть за ' + b.price) : '<p class="bonus-shortfall">Не хватает ' + (b.price - wl.balance) + '</p>')) + '</form>') + '</article>';
      }).join('') + '</div></section>' +
      '<section class="panel"><h2>История операций</h2>' + (wl.history.length ? '<ul class="bonus-history-list">' + wl.history.map(function (h) {
        return '<li><div>' + esc(h.reason) + '<time>' + fmt(h.created_at) + '</time></div><strong class="' + (h.amount > 0 ? 'bonus-complete' : '') + '">' + (h.amount > 0 ? '+' : '') + h.amount + '</strong></li>';
      }).join('') + '</ul>' : '<p class="muted">Операций пока нет</p>') + '</section>';
  }

  var NAV = [['home', 'Главная'], ['catalog', 'Каталог'], ['orders', 'Заказы'], ['chat', 'Чат'], ['bonuses', 'Шабурята'], ['staff', 'Сотрудник']];
  function render() {
    var r = route(), n = r.name, body;
    var navActive = { booking: 'home', print: 'home', photo: 'home', copy: 'home', item: 'catalog', reviews: 'home', 'new-item': 'home' }[n] || n;
    var screens = { home: home, catalog: catalog, item: function () { return itemPage(r.id); }, reviews: myReviews, 'new-item': newItem, orders: orders, staff: staffPage, chat: chat, bonuses: bonuses };
    if (screens[n]) body = screens[n](); else if (['booking', 'print', 'photo', 'copy'].indexOf(n) >= 0) body = orderForm(n); else body = home();
    var badge = ''; if (S.wallet) S.wallet.badges.forEach(function (b) { if (b.active) badge = '<span class="profile-bonus-badge">' + esc(b.mark + ' ' + b.title) + '</span>'; });
    root.innerHTML = '<header class="topbar"><a class="cp-back" href="/#/services" aria-label="Вернуться в хаб">' + C.backIcon + '</a><a class="brand" href="#/home"><span class="brand-symbol">24</span><span class="brand-copy">Медиацентр<small>IT КОЛЛЕДЖ · БИБЛИОТЕКА 24</small></span></a>' +
      '<span class="account-chip">' + esc(S.profile ? S.profile.display_name : '') + (S.staff ? ' · Сотрудник' : '') + badge + '</span></header>' +
      '<div class="workspace"><nav class="sidebar" aria-label="Разделы">' + NAV.filter(function (x) { return x[0] !== 'staff' || S.staff; }).map(function (x) {
        return '<a href="#/' + x[0] + '"' + (x[0] === navActive ? ' class="active" aria-current="page"' : '') + '>' + icon(x[0]) + '<span>' + x[1] + '</span></a>';
      }).join('') + '</nav><main>' + body + '</main></div>';
    var lg = document.getElementById('conversation'); if (lg) lg.scrollTop = lg.scrollHeight;
  }

  /* ---------- загрузка данных по экрану ---------- */
  function loadRoute() {
    var r = route(), p = [];
    if (r.name === 'item' && r.id) p.push(A.reviews(r.id).then(function (v) { S.loaded['rev:' + r.id] = v; }));
    if (r.name === 'reviews') p.push(A.myReviews().then(function (v) { S.myReviews = v; }));
    if (r.name === 'orders' || r.name === 'staff') p.push(A.orders().then(function (v) { S.orders = v; }));
    if (r.name === 'bonuses' && S.student) p.push(A.wallet().then(function (v) { S.wallet = v; }));
    if (r.name === 'chat') p.push(loadChat());
    if (r.name === 'home' || r.name === 'staff') p.push(A.center().then(function (v) { S.center = v; }));
    return Promise.all(p).then(render, function (e) { fail(e); render(); });
  }
  function loadChat() {
    if (S.staff) return A.threads().then(function (t) { S.threads = t || []; if (!S.thread && S.threads.length) S.thread = S.threads[0].thread_id; return S.thread ? A.messages(S.thread).then(function (m) { S.messages = m; }) : (S.messages = []); });
    return A.messages(C.userId()).then(function (m) { S.messages = m; });
  }
  function refreshWallet() { if (!S.student) return Promise.resolve(); return A.wallet().then(function (v) { S.wallet = v; }); }
  function poll() {
    clearTimeout(pollT);
    pollT = setTimeout(function () {
      var r = route().name;
      if (document.hidden || busy || (r !== 'chat' && r !== 'orders' && r !== 'staff')) { poll(); return; }
      var p = r === 'chat' ? loadChat() : A.orders().then(function (v) { S.orders = v; });
      p.then(function () {
        if (r === 'chat') { var lg = document.getElementById('conversation'); if (lg) { var near = lg.scrollHeight - lg.clientHeight - lg.scrollTop < 40; lg.innerHTML = conversation(); if (near) lg.scrollTop = lg.scrollHeight; var tl = document.getElementById('chat-threads'); if (tl) tl.innerHTML = threadList(); } }
        else { var ol = document.getElementById('orders-list'); if (ol) ol.innerHTML = queue(); }
      }).then(poll, poll);
    }, 6000);
  }

  /* ---------- действия ---------- */
  function lock(btn, on) { if (btn) btn.disabled = !!on; busy = !!on; }
  function formVals(f) { var o = {}, i, el; for (i = 0; i < f.elements.length; i++) { el = f.elements[i]; if (el.name && el.type !== 'file' && el.type !== 'radio') o[el.name] = el.value; } return o; }
  function onSubmit(ev) {
    var f = ev.target, kind = f.getAttribute('data-form'); if (!kind) return; ev.preventDefault(); if (busy) return;
    var btn = f.querySelector('[type=submit]'), err = f.querySelector('.form-error'); if (err) err.textContent = '';
    var v = formVals(f), p;
    function bad(e) { if (err) err.textContent = C.errText(e); fail(e); }
    lock(btn, true);
    if (kind === 'order') {
      var k = f.getAttribute('data-kind'), cam = f.elements.camera, fl = f.elements.file;
      var file = (cam && cam.files && cam.files[0]) || (fl && fl.files && fl.files[0]) || null;
      p = A.createOrder(k, v, file).then(function () { flash('Заявка сохранена.'); go('orders'); });
    } else if (kind === 'review') {
      var rid = f.getAttribute('data-id'), own = f.getAttribute('data-own');
      p = A.saveReview(rid, Number(v.rating), v.comment.trim(), own || null).then(function () { flash(own ? 'Отзыв обновлён.' : 'Отзыв сохранён. Шабурята начисляются автоматически (по правилам и лимитам).'); return Promise.all([A.items().then(function (x) { S.items = x; }), loadRoute()]); });
    } else if (kind === 'item') {
      v.resource_url = v.resource_url.trim();
      p = A.addItem({ title: v.title.trim(), author: v.author.trim(), description: v.description.trim(), category: v.category, keywords: v.keywords || '', resource_url: v.resource_url, symbol: v.title.trim().slice(0, 2).toUpperCase(), color: 'blue' })
        .then(function () { flash('Материал добавлен.'); return A.items().then(function (x) { S.items = x; go('catalog'); }); });
    } else if (kind === 'center') {
      p = A.setCenter(Number(v.center)).then(function () { S.center = Number(v.center); flash('Статус обновлён.'); render(); });
    } else if (kind === 'chat') {
      var tid = S.staff ? S.thread : C.userId();
      p = A.send(tid, v.message.trim(), S.staff).then(function () { return loadChat(); }).then(function () { render(); var t = document.querySelector('textarea'); if (t) t.focus(); });
    } else if (kind === 'quiz') {
      var chosen = f.querySelector('input[name=option]:checked'); if (!chosen) { lock(btn, false); return; }
      var bal = S.wallet ? S.wallet.balance : 0;
      p = A.answer(f.getAttribute('data-id'), Number(chosen.value)).then(function (res) {
        return refreshWallet().then(function () {
          if (res && res.correct) { var d = S.wallet.balance - bal; flash(d > 0 ? 'Верно! +' + d + ' Шабурят.' : 'Верно! Недельный лимит Шабурят исчерпан — бонусы не начислены.'); }
          else flash((res && res.hint) || 'Неверно, попробуйте ещё раз.', true);
          render();
        });
      });
    } else if (kind === 'badge') {
      var act = f.getAttribute('data-act'), bid = f.getAttribute('data-id');
      p = (act === 'buy' ? A.buyBadge(bid) : A.equipBadge(bid)).then(refreshWallet).then(function () { flash(act === 'buy' ? 'Значок открыт и показан рядом с вашим именем.' : 'Значок профиля обновлён.'); render(); });
    } else { lock(btn, false); return; }
    p.then(function () { lock(btn, false); }, function (e) { lock(btn, false); bad(e); });
  }
  function onClick(ev) {
    var t = ev.target, b = t.closest ? t.closest('button,[data-category]') : null; if (!b) return;
    if (b.hasAttribute('data-reset')) { S.query = ''; S.category = ''; render(); return; }
    if (b.hasAttribute('data-category') && b.tagName === 'BUTTON') { S.category = b.getAttribute('data-category'); render(); return; }
    if (b.getAttribute('data-thread')) { S.thread = b.getAttribute('data-thread'); loadChat().then(render, fail); return; }
    if (busy) return;
    var id;
    if ((id = b.getAttribute('data-open-file'))) {
      lock(b, true);
      A.openAttachment(id).then(function () { lock(b, false); flash('Вложение открыто в браузере'); }, function (e) { lock(b, false); fail(e); });
    } else if ((id = b.getAttribute('data-advance'))) {
      lock(b, true);
      A.advance(Number(id), Number(b.getAttribute('data-status'))).then(function () { flash('Статус заказа обновлён.'); return A.orders().then(function (v) { S.orders = v; }); }).then(function () { lock(null, false); render(); }, function (e) { lock(b, false); fail(e); });
    } else if ((id = b.getAttribute('data-del-review'))) {
      dialog('Удалить отзыв?', 'Отзыв будет удалён без возможности восстановления.', false, function () {
        lock(b, true);
        A.deleteReview(id).then(function () { flash('Отзыв удалён.'); return A.items().then(function (x) { S.items = x; }); }).then(function () { lock(b, false); return loadRoute(); }, function (e) { lock(b, false); fail(e); });
      });
    } else if ((id = b.getAttribute('data-hide-review'))) {
      dialog('Скрыть отзыв?', 'Отзыв перестанет быть виден студентам.', true, function (reason) {
        lock(b, true);
        A.hideReview(id, reason).then(function () { flash('Отзыв скрыт.'); lock(b, false); return loadRoute(); }, function (e) { lock(b, false); fail(e); });
      });
    } else if ((id = b.getAttribute('data-del-item'))) {
      dialog('Удалить материал?', 'Материал и все отзывы к нему будут удалены.', false, function () {
        lock(b, true);
        A.deleteItem(id).then(function () { flash('Материал удалён.'); return A.items().then(function (x) { S.items = x; }); }).then(function () { lock(b, false); go('catalog'); }, function (e) { lock(b, false); fail(e); });
      });
    }
  }
  root.addEventListener('submit', onSubmit);
  root.addEventListener('click', onClick);
  root.addEventListener('input', function (ev) {
    var t = ev.target;
    if (t.name === 'q' && t.form && t.form.id === 'search-form') { S.query = t.value; var el = document.getElementById('results'); if (el) el.innerHTML = results(); }
  });
  root.addEventListener('keydown', function (ev) {
    if (ev.target.name === 'message' && ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) { ev.preventDefault(); if (ev.target.form.requestSubmit) ev.target.form.requestSubmit(); }
  });
  w.addEventListener('hashchange', function () { loadRoute(); w.scrollTo(0, 0); });

  /* ---------- старт ---------- */
  root.innerHTML = '<p class="muted" style="padding:24px">Загрузка…</p>';
  C.profile().then(function (p) {
    S.profile = p || {};
    S.student = S.profile.role === 'student';
    return A.checkStaff();
  }).then(function (st) {
    S.staff = !!st;
    return Promise.all([A.items().then(function (x) { S.items = x; }), A.center().then(function (c) { S.center = c; }), S.student ? A.wallet().then(function (x) { S.wallet = x; }, function () { }) : null]);
  }).then(function () { loadRoute(); poll(); }, function (e) { root.innerHTML = '<main><h1>Медиацентр</h1><p role="alert">' + esc(C.errText(e)) + '</p><a class="button" href="/#/services">В хаб</a></main>'; });
})(window);
