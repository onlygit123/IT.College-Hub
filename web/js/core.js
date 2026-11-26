/* College Platform — ядро: утилиты, хранилище, иконки, API (Supabase REST / демо-режим).
   Синтаксис ограничен ES2015 без async/await — для Chromium WebView на Android 8. */
(function (w) {
  'use strict';
  var CP = w.CP = w.CP || {};
  var CFG = CP.config = w.CP_CONFIG || {};
  CP.isDemo = !CFG.supabaseUrl || !CFG.supabaseAnonKey;

  /* ---------- утилиты ---------- */
  CP.esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  CP.pad = function (n) { return n < 10 ? '0' + n : '' + n; };
  CP.$ = function (sel, root) { return (root || document).querySelector(sel); };
  CP.initials = function (name) {
    var p = String(name || '?').trim().split(/\s+/);
    return ((p[0] || '?').charAt(0) + (p[1] ? p[1].charAt(0) : '')).toUpperCase();
  };
  var PALETTE = ['#14B88A', '#F97316', '#22A7E8', '#8B5CF6', '#EF5B3A', '#4F7DF3'];
  CP.colorFor = function (s) {
    var h = 0, i; s = String(s || '');
    for (i = 0; i < s.length; i++) { h = (h * 31 + s.charCodeAt(i)) >>> 0; }
    return PALETTE[h % PALETTE.length];
  };
  CP.cmpVersion = function (a, b) {
    var x = String(a || '0').split('.'), y = String(b || '0').split('.'), i, d;
    for (i = 0; i < 3; i++) { d = (parseInt(x[i], 10) || 0) - (parseInt(y[i], 10) || 0); if (d) return d < 0 ? -1 : 1; }
    return 0;
  };
  var ua = navigator.userAgent || '';
  var m1 = /CollegePlatform\/([\d.]+)/.exec(ua), m2 = /Chrome\/([\d.]+)/.exec(ua);
  CP.hubVersion = m1 ? m1[1] : null;          // null — открыто не из APK (браузер/отладка)
  CP.webviewVersion = m2 ? m2[1] : 'н/д';

  /* ---------- безопасное хранилище ---------- */
  var mem = {};
  CP.store = {
    get: function (k) { try { var v = w.localStorage.getItem(k); return v === null ? (mem[k] || null) : v; } catch (e) { return mem[k] || null; } },
    set: function (k, v) { mem[k] = v; try { w.localStorage.setItem(k, v); } catch (e) { /* ignore */ } },
    del: function (k) { delete mem[k]; try { w.localStorage.removeItem(k); } catch (e) { /* ignore */ } },
    getJSON: function (k) { try { return JSON.parse(CP.store.get(k)); } catch (e) { return null; } },
    setJSON: function (k, v) { CP.store.set(k, JSON.stringify(v)); }
  };
  CP.clearUserData = function () {
    ['cp.session', 'cp.profile', 'cp.modules', 'cp.news', 'cp.support'].forEach(function (k) { CP.store.del(k); });
  };

  /* ---------- тема оформления (светлая / тёмная) ---------- */
  CP.theme = {
    get: function () { var v = CP.store.get('cp.theme'); return v === 'light' || v === 'dark' ? v : 'dark'; },
    current: function () { return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark'; },
    apply: function (t) {
      document.documentElement.setAttribute('data-theme', t);
      var m = document.querySelector('meta[name="theme-color"]');
      if (m) m.setAttribute('content', t === 'light' ? '#F4F6FB' : '#050510');
    },
    set: function (t) { CP.store.set('cp.theme', t); CP.theme.apply(t); }
  };
  CP.theme.apply(CP.theme.get());

  /* ---------- иконки (линейные, 24×24) ---------- */
  var P = {
    home: '<path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M9 22V12h6v10"/>',
    calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
    grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/>',
    user: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
    chevR: '<path d="m9 18 6-6-6-6"/>', chevL: '<path d="m15 18-6-6 6-6"/>',
    search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
    pencil: '<path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/>',
    chat: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
    tasks: '<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2M12 11h4M12 16h4M8 11h.01M8 16h.01"/>',
    booking: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18m-12 6 2 2 4-4"/>',
    food: '<path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2M7 2v20M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"/>',
    events: '<path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6M18 9h1.5a2.5 2.5 0 0 0 0-5H18M4 22h16M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22M18 2H6v7a6 6 0 0 0 12 0V2Z"/>',
    'student-card': '<rect x="2" y="5" width="20" height="14" rx="2"/><circle cx="8" cy="11" r="2"/><path d="M5 16c.5-1.5 1.7-2 3-2s2.5.5 3 2M14 10h4M14 14h4"/>',
    sport: '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
    media: '<circle cx="12" cy="12" r="10"/><path d="m10 8 6 4-6 4z"/>',
    practice: '<rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/>',
    flag: '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1zM4 22v-7"/>',
    mail: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 7L2 7"/>',
    pin: '<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>',
    ext: '<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
    logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
    compass: '<circle cx="12" cy="12" r="10"/><path d="m16.24 7.76-2.12 6.36-6.36 2.12 2.12-6.36z"/>',
    book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z"/><path d="M20 17v4H6.5a2.5 2.5 0 0 1 0-5"/>',
    cap: '<path d="M22 10 12 5 2 10l10 5z"/><path d="M6 12v5c3 2 9 2 12 0v-5"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
    wifi: '<path d="M2 2l20 20M8.5 16.4a5 5 0 0 1 7 0M12 20h.01M5 12.9a10 10 0 0 1 5.2-2.7M19 12.9a10 10 0 0 0-2.4-1.7"/>'
  };
  CP.icon = function (name, size) {
    var s = size ? ' style="width:' + size + 'px;height:' + size + 'px"' : '';
    return '<svg class="i" viewBox="0 0 24 24"' + s + ' aria-hidden="true">' + (P[name] || P.grid) + '</svg>';
  };
  CP.moduleIcon = function (m) { return P[m.id] ? m.id : (P[m.icon_path] ? m.icon_path : 'grid'); };

  /* ---------- демо-данные (используются ТОЛЬКО без настроенного Supabase) ---------- */
  var DEMO_USERS = {
    'student@demo.college': { password: 'student123', profile: { display_name: 'Иванов Иван', role: 'student', course: 2, group_name: '2ИП-7-25', department: 'Центр программирования и кибербезопасности', specialty: '09.02.07 Информационные системы и программирование', status: null, can_edit_status: true } },
    'teacher@demo.college': { password: 'teacher123', profile: { display_name: 'Петрова Анна Сергеевна', role: 'teacher', course: null, group_name: null, department: 'Центр программирования и кибербезопасности', specialty: null, status: 'На связи по будням', can_edit_status: true } }
  };
  var DEMO_MODULES = [
    ['tasks', 'Задачник', 'Учебные задачи, приоритеты и дедлайны', ['student', 'teacher']],
    ['booking', 'Бронь Кабинки', 'Поиск и бронирование свободных аудиторий', ['student', 'teacher']],
    ['food', 'Кампус Фуд', 'Меню, корзина и заказ еды', ['student', 'teacher']],
    ['events', 'Хакатон Хаб', 'Мероприятия, хакатоны и регистрации', ['student', 'teacher']],
    ['student-card', 'Электронный студенческий', 'Цифровой студенческий билет и профиль', ['student']],
    ['chat', 'Студ Чат', 'Общение и важные объявления группы', ['student', 'teacher']],
    ['sport', 'ИТ.Спорт', 'Спортивные секции и посещения', ['student', 'teacher']],
    ['media', 'Медиа центр', 'Каталог учебных материалов', ['student', 'teacher']],
    ['practice', 'Практика Контроль', 'Отметки практики и фотоотчёты', ['student', 'teacher']]
  ].map(function (r, i) {
    return { id: r[0], name: r[1], description: r[2], icon_path: r[0], route_path: '/modules/' + r[0] + '/', is_enabled: true, display_order: i + 1, allowed_roles: r[3], min_hub_version: '1.0.0', module_version: '1.0.0', maintenance_message: null };
  });
  function demoEvents() {
    var out = [], now = new Date(), d, i, k, titles = ['Учебная практика', 'Учебная практика', 'Учебная практика'], base;
    for (i = -14; i <= 45; i++) {
      d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
      if (d.getDay() === 0 || d.getDay() === 6) continue;
      for (k = 0; k < 3; k++) {
        base = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 8 + k * 2 + (k ? 1 : 0), 30);
        out.push({ id: 'demo-' + i + '-' + k, title: titles[k], starts_at: base.toISOString(), ends_at: new Date(base.getTime() + 90 * 60000).toISOString(), color: '#E8741E', location: 'Ауд. ' + (301 + k), description: 'Демонстрационное событие. Реальные данные подключаются через таблицу calendar_events или согласованный API.', group_name: '2ИП-7-25' });
      }
    }
    return out;
  }

  /* ---------- сессия ---------- */
  CP.session = {
    get: function () { return CP.store.getJSON('cp.session'); },
    set: function (s) { CP.store.setJSON('cp.session', s); },
    clear: function () { CP.store.del('cp.session'); }
  };

  /* ---------- HTTP ---------- */
  function http(method, url, headers, body) {
    return new Promise(function (resolve, reject) {
      var x = new XMLHttpRequest(), done = false;
      x.open(method, url, true);
      x.timeout = 20000;
      Object.keys(headers || {}).forEach(function (k) { x.setRequestHeader(k, headers[k]); });
      x.onload = function () {
        var data = null; try { data = x.responseText ? JSON.parse(x.responseText) : null; } catch (e) { /* not json */ }
        resolve({ status: x.status, data: data });
      };
      x.onerror = function () { if (!done) { done = true; reject({ network: true }); } };
      x.ontimeout = function () { if (!done) { done = true; reject({ network: true, timeout: true }); } };
      x.send(body ? JSON.stringify(body) : null);
    });
  }
  function baseHeaders(token) {
    // Publishable/anon key identifies the app via apikey; Authorization is reserved for a user's JWT.
    var h = { 'apikey': CFG.supabaseAnonKey, 'Content-Type': 'application/json' };
    if (token) h.Authorization = 'Bearer ' + token;
    return h;
  }

  /* ---------- Auth ---------- */
  function storeAuth(d) {
    var s = { access_token: d.access_token, refresh_token: d.refresh_token, expires_at: d.expires_at || (Math.floor(Date.now() / 1000) + (d.expires_in || 3600)), user: { id: d.user && d.user.id, email: d.user && d.user.email } };
    CP.session.set(s); return s;
  }
  CP.auth = {
    signIn: function (email, password) {
      email = String(email || '').trim().toLowerCase();
      if (CP.isDemo) {
        var u = DEMO_USERS[email];
        if (!u || u.password !== password) return Promise.reject({ message: 'Неверный email или пароль' });
        var s = { demo: true, access_token: 'demo', refresh_token: 'demo', expires_at: 9999999999, user: { id: 'demo-' + email, email: email } };
        CP.session.set(s); return Promise.resolve(s);
      }
      return http('POST', CFG.supabaseUrl + '/auth/v1/token?grant_type=password', baseHeaders(), { email: email, password: password }).then(function (r) {
        if (r.status === 200 && r.data && r.data.access_token) return storeAuth(r.data);
        if (r.status === 400 || r.status === 401) throw { message: 'Неверный email или пароль' };
        throw { message: 'Сервис входа вернул ошибку (' + r.status + '). Попробуйте позже.' };
      }, function () { throw { network: true, message: 'Нет соединения с сервером. Проверьте сеть и повторите.' }; });
    },
    refresh: function () {
      var s = CP.session.get();
      if (!s) return Promise.reject({ expired: true });
      if (s.demo) return Promise.resolve(s);
      return http('POST', CFG.supabaseUrl + '/auth/v1/token?grant_type=refresh_token', baseHeaders(), { refresh_token: s.refresh_token }).then(function (r) {
        if (r.status === 200 && r.data && r.data.access_token) return storeAuth(r.data);
        throw { expired: true };
      }, function () { throw { network: true }; });
    },
    signOut: function () {
      var s = CP.session.get();
      var p = (s && !s.demo && !CP.isDemo) ? http('POST', CFG.supabaseUrl + '/auth/v1/logout', baseHeaders(s.access_token)).catch(function () { /* офлайн: локальная очистка всё равно выполняется */ }) : Promise.resolve();
      return p.then(function () { CP.clearUserData(); });
    }
  };

  /* ---------- REST ---------- */
  function rest(path, opts) {
    opts = opts || {};
    var s = CP.session.get();
    if (!s) return Promise.reject({ expired: true });
    function go(sess) {
      return http(opts.method || 'GET', CFG.supabaseUrl + '/rest/v1/' + path, baseHeaders(sess.access_token), opts.body);
    }
    var needs = s.expires_at && (s.expires_at - 30) < Math.floor(Date.now() / 1000);
    return (needs ? CP.auth.refresh() : Promise.resolve(s)).then(go).then(function (r) {
      if (r.status === 401) { return CP.auth.refresh().then(go); }
      return r;
    }).then(function (r) {
      if (r.status >= 200 && r.status < 300) return r.data;
      if (r.status === 401) throw { expired: true };
      throw { status: r.status };
    });
  }

  function cached(key, loader) {
    return loader().then(function (d) { CP.store.setJSON(key, d); return { data: d, offline: false }; }, function (e) {
      if (e && e.expired) throw e;
      var c = CP.store.getJSON(key);
      return { data: c, offline: true, error: e };
    });
  }

  CP.api = {
    profile: function () {
      if (CP.isDemo) {
        var s = CP.session.get(), u = s && DEMO_USERS[s.user.email];
        return Promise.resolve({ data: u ? Object.assign({ id: s.user.id, is_active: true }, u.profile, CP.store.getJSON('cp.demo.profile.' + s.user.email) || {}) : null, offline: false });
      }
      var uid = CP.session.get().user.id;
      return cached('cp.profile', function () { return rest('profiles?select=*&id=eq.' + encodeURIComponent(uid)).then(function (a) { return a && a[0]; }); });
    },
    modules: function () {
      if (CP.isDemo) return Promise.resolve({ data: DEMO_MODULES, offline: false });
      return cached('cp.modules', function () { return rest('modules?select=*&order=display_order.asc'); });
    },
    news: function () {
      if (CP.isDemo) {
        var d = new Date().toISOString();
        return Promise.resolve({ data: [
          { id: 'd1', title: 'Демо-запись: так будет выглядеть новость', body: 'Это демонстрационный текст. В рабочем режиме объявления берутся из таблицы platform_announcements.', published_at: d, image_path: null, demo: true },
          { id: 'd2', title: 'Демо-запись: важное объявление колледжа', body: 'Лента прокручивается горизонтально, текст обрезается по строкам с многоточием.', published_at: d, image_path: null, demo: true },
          { id: 'd3', title: 'Демо-запись: третья карточка ленты', body: 'На планшете одновременно видны две–три карточки и часть следующей.', published_at: d, image_path: null, demo: true }
        ], offline: false });
      }
      return cached('cp.news', function () { return rest('platform_announcements?select=*&is_published=eq.true&order=published_at.desc&limit=10'); });
    },
    support: function () {
      if (CP.isDemo) return Promise.resolve({ data: { title: 'Служба поддержки', body: 'Технические проблемы и доступ к платформе', contact_email: null, contact_phone: null, office_hours: null, support_url: null }, offline: false });
      return cached('cp.support', function () { return rest('platform_support?select=*&limit=1').then(function (a) { return a && a[0] || null; }); });
    },
    events: function (from, to) {
      if (CP.isDemo) return Promise.resolve({ data: demoEvents(), offline: false });
      return rest('calendar_events?select=*&starts_at=gte.' + encodeURIComponent(from.toISOString()) + '&starts_at=lt.' + encodeURIComponent(to.toISOString()) + '&order=starts_at.asc&limit=2000')
        .then(function (d) { return { data: d || [], offline: false }; }, function (e) { if (e && e.expired) throw e; return { data: [], offline: true, error: e }; });
    },
    setStatus: function (text) {
      var s = CP.session.get();
      if (CP.isDemo) { CP.store.setJSON('cp.demo.profile.' + s.user.email, { status: text }); return Promise.resolve(); }
      return rest('profiles?id=eq.' + encodeURIComponent(s.user.id), { method: 'PATCH', body: { status: text } });
    }
  };

  /* ---------- логика доступа к модулю (раздел 5.3 ТЗ) ---------- */
  CP.moduleState = function (m, profile) {
    if (!m.is_enabled) return { code: 'disabled', label: 'Отключён', msg: 'Сервис «' + m.name + '» отключён.' };
    if (m.maintenance_message) return { code: 'maintenance', label: 'Технические работы', msg: m.maintenance_message };
    if (m.min_hub_version && CP.hubVersion && CP.cmpVersion(CP.hubVersion, m.min_hub_version) < 0)
      return { code: 'old', label: 'Нужно обновить приложение', msg: 'Для сервиса «' + m.name + '» требуется версия College Platform не ниже ' + m.min_hub_version + '. Установлена ' + CP.hubVersion + '.' };
    var roles = m.allowed_roles || [];
    if (roles.length && profile && roles.indexOf(profile.role) < 0) return { code: 'role', label: 'Недоступно для вашей роли', msg: 'Сервис «' + m.name + '» недоступен для вашей роли.' };
    return { code: 'ok' };
  };
  CP.safeRoute = function (p) { return typeof p === 'string' && /^\/modules\/[a-z0-9-]+\/?([a-z0-9\-_./]*)$/i.test(p) && p.indexOf('..') < 0 && p.indexOf('//') < 0; };
})(window);
