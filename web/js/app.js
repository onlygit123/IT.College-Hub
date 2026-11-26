/* College Platform — портал: маршрутизация, вход, главная, каталог, профиль. */
(function (w) {
  'use strict';
  var CP = w.CP, esc = CP.esc, $ = CP.$;
  var ROLE = { student: 'Студент', teacher: 'Преподаватель', staff: 'Сотрудник', admin: 'Администратор' };
  var ST = { profile: null, modules: [], news: [], support: null, offline: false, route: 'home' };

  /* ---------- вспомогательное ---------- */
  function toast(msg) {
    var t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; document.body.appendChild(t);
    setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 3200);
  }
  function modal(title, text, acts) {
    var bg = document.createElement('div'); bg.className = 'modal-bg';
    bg.innerHTML = '<div class="modal" role="dialog"><h3>' + esc(title) + '</h3>' + (text ? '<p>' + esc(text) + '</p>' : '') + '<div class="mbody"></div><div class="acts"></div></div>';
    function close() { if (bg.parentNode) bg.parentNode.removeChild(bg); }
    (acts || [{ label: 'Закрыть', ghost: true }]).forEach(function (a) {
      var b = document.createElement('button'); b.className = 'btn' + (a.ghost ? ' ghost' : ''); b.textContent = a.label;
      b.onclick = function () { if (!a.fn || a.fn(bg) !== false) close(); }; $('.acts', bg).appendChild(b);
    });
    bg.addEventListener('click', function (e) { if (e.target === bg) close(); });
    document.body.appendChild(bg); return bg;
  }
  function fmtDate(iso) {
    var d = new Date(iso); if (isNaN(d)) return '';
    return d.getDate() + ' ' + ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'][d.getMonth()] + ' ' + d.getFullYear() + ' г.';
  }
  function safeExternal(u) { return /^https:\/\/[^\s]+$/i.test(u || ''); }
  function hideSplash() { var s = $('#splash'); if (s) s.style.display = 'none'; }

  /* ---------- модули ---------- */
  function visibleModules() {
    var hide = (CP.config.disabledMode || 'hide') === 'hide';
    return ST.modules.filter(function (m) { return !(hide && !m.is_enabled); }).sort(function (a, b) { return a.display_order - b.display_order; });
  }
  function openModule(id) {
    var m = ST.modules.filter(function (x) { return x.id === id; })[0]; if (!m) return;
    var st = CP.moduleState(m, ST.profile);
    if (st.code !== 'ok') { modal(m.name, st.msg); return; }
    if (!CP.safeRoute(m.route_path)) { modal(m.name, 'Адрес сервиса не прошёл проверку и заблокирован.'); return; }
    if (ST.offline && !navigator.onLine) { modal('Сеть недоступна', 'Проверьте подключение к Wi-Fi и повторите попытку.'); return; }
    w.location.href = m.route_path;      // тот же origin → WebView сохраняет общую сессию
  }
  function tileHtml(m) {
    var st = CP.moduleState(m, ST.profile), blocked = st.code !== 'ok';
    return '<button class="tile' + (blocked ? ' blocked' : '') + '" data-open="' + esc(m.id) + '"><span class="icon-sq">' + CP.icon(CP.moduleIcon(m)) + '</span><span class="chev">' + CP.icon('chevR', 20) + '</span><h3>' + esc(m.name) + '</h3><p>' + esc(m.description) + '</p>' + (blocked ? '<span class="badge warn">' + esc(st.label) + '</span>' : '') + '</button>';
  }
  function hasModule(id) { return ST.modules.some(function (m) { return m.id === id; }); }

  /* ---------- экраны ---------- */
  function profileCard(editable) {
    var p = ST.profile || {}, meta = [ROLE[p.role] || ''];
    if (p.course) meta.push(p.course + ' курс'); if (p.group_name) meta.push(p.group_name);
    var status = p.status ? esc(p.status) : (p.can_edit_status ? 'Добавить статус' : '');
    return '<div class="profile"><div class="avatar" style="background:' + CP.colorFor(p.display_name) + '">' + esc(CP.initials(p.display_name)) + (p.can_edit_status ? '<span class="edit" data-act="status" role="button" aria-label="Изменить статус">' + CP.icon('pencil') + '</span>' : '') + '</div>' +
      '<div class="name">' + esc(p.display_name || 'Пользователь') + '</div>' +
      (status ? (p.can_edit_status ? '<button class="status" data-act="status">' + status + '</button>' : '<div class="status">' + status + '</div>') : '') +
      '<div class="meta">' + esc(meta.filter(Boolean).join(' · ')) + '</div>' +
      (p.department ? '<div class="dept">' + esc(p.department) + '</div>' : '') + (p.specialty ? '<div class="spec">' + esc(p.specialty) + '</div>' : '') + '</div>';
  }
  function banner() {
    var h = '';
    if (CP.isDemo) h += '<div class="banner demo">Демонстрационный режим: Supabase не настроен, данные — тестовые.</div>';
    if (ST.offline) h += '<div class="banner"><span>Сеть недоступна или сервер не отвечает. Показаны сохранённые данные.</span><button data-act="retry">Повторить</button></div>';
    return h;
  }
  function newsHtml() {
    if (!ST.news || !ST.news.length) return '';   // нет источника — секция скрывается, ничего не выдумываем
    var h = ST.news.map(function (n, i) {
      var cover = n.image_path && safeExternal(n.image_path) ? 'background-image:url(\'' + esc(n.image_path) + '\')' : '';
      var link = n.url && safeExternal(n.url) ? '<a class="open" data-ext="' + esc(n.url) + '" href="' + esc(n.url) + '">Открыть пост ' + CP.icon('ext') + '</a>' : '<span class="open"></span>';
      return '<article class="card news"><div class="cover c' + (i % 3 + 1) + '" style="' + cover + '"></div><div class="body"><div class="date">' + fmtDate(n.published_at) + (n.demo ? '<span class="demo-tag">демо</span>' : '') + '</div><h3>' + esc(n.title) + '</h3><p>' + esc(n.body || '') + '</p>' + link + '</div></article>';
    }).join('');
    return '<section class="section wide"><div class="eyebrow">Новости</div><h2 class="title" style="margin-bottom:16px">Новости колледжа</h2><div class="hscroll">' + h + '</div></section>';
  }
  function supportHtml() {
    var s = ST.support, url = s && s.support_url && safeExternal(s.support_url) ? s.support_url : null;
    var lines = '';
    if (s && s.contact_email) lines += '<div class="line">' + CP.icon('mail') + esc(s.contact_email) + '</div>';
    if (s && s.contact_phone) lines += '<div class="line">' + CP.icon('chat') + esc(s.contact_phone) + '</div>';
    if (s && s.office_hours) lines += '<div class="line">' + CP.icon('pin') + esc(s.office_hours) + '</div>';
    var btn = url ? '<a class="btn" data-ext="' + esc(url) + '" href="' + esc(url) + '">' + CP.icon('ext') + 'Оставить заявку</a>' : (s && s.contact_email ? '<a class="btn" href="mailto:' + esc(s.contact_email) + '">' + CP.icon('mail') + 'Оставить заявку</a>' : '<span class="btn disabled" aria-disabled="true">Форма обращения не настроена</span>');
    if (!lines) lines = '<div class="line" style="color:var(--muted)">Контакты службы поддержки будут добавлены после утверждения колледжем.</div>';
    return '<section class="section wide" id="support"><div class="eyebrow">Поддержка</div><h2 class="title" style="margin-bottom:16px">Техническая поддержка</h2><div class="card support"><div class="info"><div class="head"><span class="icon-sq">' + CP.icon('chat') + '</span><div><b>' + esc(s && s.title || 'Служба поддержки') + '</b><span>' + esc(s && s.body || 'Технические проблемы и доступ к платформе') + '</span></div></div>' + lines + '</div>' + btn + '</div></section>';
  }
  function homeView() {
    var mods = visibleModules(), tiles = mods.slice(0, 6).map(tileHtml).join('');
    var g1 = hasModule('tasks') ? '<button class="gcard violet" data-open="tasks"><span class="gi">' + CP.icon('tasks', 28) + '</span><span class="gt"><b>Задачи и дедлайны</b><span>Открой Задачник: приоритеты, сроки и учебные задания в одном месте</span></span><span class="chev">' + CP.icon('chevR') + '</span></button>' : '';
    var g2 = hasModule('events') ? '<button class="gcard orange" data-open="events"><span class="gi">' + CP.icon('flag', 28) + '</span><span class="gt"><b>Мероприятия и хакатоны</b><span>Смотри ближайшие события и регистрируйся на участие</span></span><span class="chev">' + CP.icon('chevR') + '</span></button>' : '';
    var g3 = hasModule('chat') ? '<button class="gcard cyan" data-open="chat"><span class="gi">' + CP.icon('chat', 28) + '</span><span class="gt"><b class="it">Важное от вашей группы</b><span class="up">— Студ Чат · объявления</span></span><span class="chev">' + CP.icon('chevR') + '</span></button>' : '';
    return banner() + '<div class="home">' +
      '<div class="col">' + profileCard() + g3 + '<button class="quick" data-act="support"><span class="icon-sq">' + CP.icon('compass') + '</span><span class="tx"><b>Справка и поддержка</b><span class="s">Как пользоваться платформой</span></span><span class="chev">' + CP.icon('chevR', 20) + '</span></button></div>' +
      '<div class="col">' + ((g1 || g2) ? '<div class="row2">' + g1 + g2 + '</div>' : '') +
      '<div class="section" style="margin-top:24px"><div class="section-head"><div><div class="eyebrow">Сервисы</div><h2 class="title">Мои сервисы</h2></div><button class="link-btn" data-go="services">Все сервисы</button></div>' +
      (mods.length ? '<div class="tiles">' + tiles + '</div>' : '<div class="empty">Список сервисов пока недоступен</div>') + '</div></div>' +
      newsHtml() + supportHtml() + '</div>';
  }
  function servicesView() {
    var mods = visibleModules();
    return banner() + '<div class="page-head"><div class="eyebrow">Каталог</div><h1 class="title-xl">Сервисы</h1></div>' +
      (mods.length ? '<div class="tiles">' + mods.map(tileHtml).join('') + '</div>' : '<div class="empty">Список сервисов недоступен. <button class="link-btn" data-act="retry">Повторить</button></div>');
  }
  function profileView() {
    var p = ST.profile || {}, rm = CP.store.get('cp.reduceMotion') === '1', light = CP.theme.current() === 'light';
    return banner() + '<div class="page-head"><div class="eyebrow">Аккаунт</div><h1 class="title-xl">Профиль</h1></div><div class="home"><div class="col">' + profileCard() + '</div><div class="col list">' +
      '<button class="quick" data-act="theme" aria-pressed="' + light + '"><span class="icon-sq">' + CP.icon(light ? 'sun' : 'moon') + '</span><span class="tx"><b>Светлая тема</b><span class="s">Оформление интерфейса</span></span><span class="switch' + (light ? ' on' : '') + '"></span></button>' +
      '<button class="quick" data-act="motion"><span class="icon-sq">' + CP.icon('sport') + '</span><span class="tx"><b>Упрощённые анимации</b><span class="s">Для слабых планшетов</span></span><span class="switch' + (rm ? ' on' : '') + '"></span></button>' +
      (p.can_edit_status ? '<button class="quick" data-act="status"><span class="icon-sq">' + CP.icon('pencil') + '</span><span class="tx"><b>Изменить статус</b><span class="s">' + esc(p.status || 'Статус не задан') + '</span></span><span class="chev">' + CP.icon('chevR', 20) + '</span></button>' : '') +
      '<button class="quick" data-act="logout"><span class="icon-sq">' + CP.icon('logout') + '</span><span class="tx"><b>Выйти</b><span class="s">Завершить сессию на этом устройстве</span></span></button>' +
      '<div class="kv">College Platform · хаб ' + esc(CP.hubVersion || 'браузер') + ' · WebView/Chromium ' + esc(CP.webviewVersion) + (CP.isDemo ? ' · демо-режим' : '') + '</div></div></div>';
  }
  function loginView(msg, info) {
    return '<div class="login"><form class="panel" id="loginForm" autocomplete="on" novalidate>' + logo('logo') + '<h1>College Platform</h1><div class="sub">Единый вход</div>' +
      '<label class="field"><span>Email</span><input class="input" name="email" type="email" inputmode="email" autocomplete="username" required></label>' +
      '<label class="field"><span>Пароль</span><input class="input" name="password" type="password" autocomplete="current-password" required></label>' +
      (info ? '<div class="info-note">' + esc(info) + '</div>' : '') + '<div class="err' + (msg ? '' : ' hidden') + '" id="loginErr" role="alert">' + esc(msg || '') + '</div>' +
      '<button class="btn" type="submit" id="loginBtn">Войти</button>' +
      (CP.isDemo ? '<div class="info-note">Демо-режим. Тестовые аккаунты: student@demo.college / student123, teacher@demo.college / teacher123</div>' : '') + '</form></div>';
  }
  function logo(cls) {
    return '<svg class="' + cls + '" viewBox="0 0 88 88" aria-hidden="true"><rect width="88" height="88" rx="24" fill="#1F2A55"/><path d="M44 24 18 37l26 13 26-13z" fill="none" stroke="#5682FB" stroke-width="4" stroke-linejoin="round"/><path d="M30 46v12c8 6 20 6 28 0V46" fill="none" stroke="#5682FB" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  }

  /* ---------- рендер ---------- */
  var TABS = [['home', 'Главная', 'home'], ['calendar', 'Календарь', 'calendar'], ['services', 'Сервисы', 'grid'], ['profile', 'Профиль', 'user']];
  function render() {
    var app = $('#app'), r = ST.route;
    var nav = '<nav class="nav" aria-label="Основная навигация">' + TABS.map(function (t) { return '<button data-go="' + t[0] + '" class="' + (r === t[0] ? 'active' : '') + '">' + CP.icon(t[2]) + t[1] + '</button>'; }).join('') + '</nav>';
    app.innerHTML = nav + '<main class="main" id="main"></main>';
    var main = $('#main');
    if (r === 'calendar') { CP.calendar.render(main, ST.profile); return; }
    main.innerHTML = r === 'services' ? servicesView() : r === 'profile' ? profileView() : homeView();
  }
  function route() {
    var h = (w.location.hash || '#/home').replace(/^#\//, '');
    ST.route = ['home', 'calendar', 'services', 'profile'].indexOf(h) >= 0 ? h : 'home';
    if (!CP.session.get()) { showLogin(); return; }
    render(); w.scrollTo(0, 0);
  }
  function go(r) { if (w.location.hash === '#/' + r) route(); else w.location.hash = '#/' + r; }

  function showLogin(msg, info) {
    $('#app').innerHTML = loginView(msg, info); hideSplash();
    var f = $('#loginForm');
    f.onsubmit = function (e) {
      e.preventDefault();
      var em = f.email.value, pw = f.password.value, err = $('#loginErr'), btn = $('#loginBtn');
      if (!em || !pw) { err.textContent = 'Введите email и пароль'; err.className = 'err'; return; }
      btn.disabled = true; btn.textContent = 'Входим…'; err.className = 'err hidden';
      CP.auth.signIn(em, pw).then(function () { boot(); }, function (x) {
        err.textContent = (x && x.message) || 'Не удалось войти'; err.className = 'err'; btn.disabled = false; btn.textContent = 'Войти';
        f.password.value = '';
      });
    };
  }

  function load() {
    return Promise.all([CP.api.profile(), CP.api.modules(), CP.api.news(), CP.api.support()]).then(function (r) {
      ST.profile = r[0].data; ST.modules = r[1].data || []; ST.news = r[2].data || []; ST.support = r[3].data;
      ST.offline = !!(r[0].offline || r[1].offline || r[2].offline || r[3].offline);
      if (!ST.profile) ST.profile = { display_name: (CP.session.get().user.email || 'Пользователь'), role: 'student' };
      if (ST.profile.is_active === false) { return CP.auth.signOut().then(function () { throw { inactive: true }; }); }
    });
  }
  function boot() {
    var s = CP.session.get();
    if (!s) { showLogin(); return; }
    $('#splash').style.display = 'flex';
    load().then(function () { hideSplash(); route(); }, function (e) {
      hideSplash();
      if (e && e.inactive) { showLogin('Учётная запись отключена. Обратитесь в поддержку.'); return; }
      if (e && e.expired) { CP.session.clear(); showLogin('Сессия истекла. Войдите снова.'); return; }
      ST.offline = true; ST.profile = ST.profile || { display_name: 'Нет связи', role: 'student' }; route();
    });
  }

  /* ---------- события ---------- */
  document.addEventListener('click', function (e) {
    var n = e.target, a;
    while (n && n !== document && !(n.getAttribute && (n.getAttribute('data-open') || n.getAttribute('data-go') || n.getAttribute('data-act') || n.getAttribute('data-ext')))) n = n.parentNode;
    if (!n || n === document) return;
    if (n.getAttribute('data-ext')) { e.preventDefault(); w.open(n.getAttribute('data-ext'), '_blank'); return; }   // внешние ссылки → системный браузер (проверяет Android)
    if (n.getAttribute('data-open')) { openModule(n.getAttribute('data-open')); return; }
    if (n.getAttribute('data-go')) { go(n.getAttribute('data-go')); return; }
    a = n.getAttribute('data-act');
    if (a === 'retry') { boot(); }
    else if (a === 'support') { go('home'); setTimeout(function () { var s = $('#support'); if (s) s.scrollIntoView(); }, 50); }
    else if (a === 'theme') { CP.theme.set(CP.theme.current() === 'light' ? 'dark' : 'light'); route(); }
    else if (a === 'motion') { var on = CP.store.get('cp.reduceMotion') !== '1'; CP.store.set('cp.reduceMotion', on ? '1' : '0'); document.body.className = on ? 'reduce-motion' : ''; route(); }
    else if (a === 'logout') {
      modal('Выйти из аккаунта?', 'Сессия на этом устройстве будет завершена.', [{ label: 'Отмена', ghost: true }, { label: 'Выйти', fn: function () { CP.auth.signOut().then(function () { ST = { profile: null, modules: [], news: [], support: null, offline: false, route: 'home' }; w.location.hash = ''; showLogin(); }); } }]);
    }
    else if (a === 'status') {
      var bg = modal('Статус', '', [{ label: 'Отмена', ghost: true }, { label: 'Сохранить', fn: function (b) {
        var v = $('input', b).value.trim().slice(0, 80);
        CP.api.setStatus(v || null).then(function () { ST.profile.status = v || null; route(); toast('Статус сохранён'); }, function () { toast('Не удалось сохранить статус'); });
      } }]);
      $('.mbody', bg).innerHTML = '<input class="input" maxlength="80" placeholder="Например: на практике до пятницы" value="' + esc(ST.profile && ST.profile.status || '') + '" style="margin-top:16px">';
    }
  });
  w.addEventListener('hashchange', route);
  w.addEventListener('online', function () { if (ST.offline && CP.session.get()) boot(); });
  w.addEventListener('pageshow', function (e) { if (e.persisted && CP.session.get()) route(); });   // возврат из модуля

  /* ---------- старт ---------- */
  var rm = CP.store.get('cp.reduceMotion');
  if (rm === '1' || (rm === null && navigator.deviceMemory && navigator.deviceMemory <= 2)) document.body.className = 'reduce-motion';
  boot();
})(window);
