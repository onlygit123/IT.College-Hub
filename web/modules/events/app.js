/* Хакатон Хаб — афиша и регистрации (модуль College Platform).
   Данные: схема events (events, registrations, organizers, categories) + public.my_shab_balance / my_shab_week / shab_transactions.
   Посещение подтверждает сервер (events.confirm_attendance), он же начисляет +10 Шабурят и применяет недельные лимиты. ES2015. */
(function () {
  'use strict';
  var C = window.CPC, SCHEMA = 'events', TZ = 'Europe/Moscow';
  var EVENT_COLS = 'id,title,short_desc,full_desc,starts_at,ends_at,location,location_full,address,entry,featured,tag_full,organizers(name),categories(name)';

  var events = [], regs = {}, balance = 0, week = [], history = [], profile = null;
  var currentCategory = 'all', searchQuery = '', selectedEventId = null, regTab = 'upcoming', busy = false, loaded = false, loadErr = '';

  function $(id) { return document.getElementById(id); }
  function all(s) { return Array.prototype.slice.call(document.querySelectorAll(s)); }
  function createEl(tag, cls, text) { var el = document.createElement(tag); if (cls) el.className = cls; if (text !== undefined && text !== null) el.textContent = text; return el; }
  function toast(m, err) { C.toast(m, err); }

  /* ---------- данные ---------- */
  function fmt(d, o) { o.timeZone = TZ; return d.toLocaleString('ru-RU', o); }
  function mapEvent(r) {
    var s = new Date(r.starts_at), e = r.ends_at ? new Date(r.ends_at) : null;
    var dateOnly = fmt(s, { day: 'numeric', month: 'long' }), t1 = fmt(s, { hour: '2-digit', minute: '2-digit' });
    var cat = (r.categories && r.categories.name) || '';
    return {
      id: r.id, category: cat, tagFull: r.tag_full || cat.toUpperCase(), title: r.title, shortDesc: r.short_desc || '', fullDesc: r.full_desc || r.short_desc || '',
      start: s, end: e, dateList: dateOnly + ' • ' + t1, dateOnly: dateOnly, dateFull: dateOnly + ', ' + fmt(s, { weekday: 'long' }),
      timeRange: t1 + (e ? '–' + fmt(e, { hour: '2-digit', minute: '2-digit' }) : ''), shortDate: fmt(s, { day: '2-digit', month: '2-digit' }),
      location: r.location || '', locationFull: r.location_full || r.location || '', address: r.address || '',
      organizer: (r.organizers && r.organizers.name) || '', entry: r.entry || 'Вход свободный', featured: !!r.featured,
      isPast: (e || s).getTime() < Date.now()
    };
  }
  function demoRows() {
    var d = Date.now(), H = 3600000;
    return [
      { id: 1, title: 'Демо: лекция об ИИ', short_desc: 'Пример события (демо-режим).', full_desc: 'Supabase не настроен — показано демонстрационное событие.', starts_at: new Date(d + 26 * H).toISOString(), ends_at: new Date(d + 28 * H).toISOString(), location: 'Корпус А, ауд. 301', entry: 'Вход свободный', featured: true, organizers: { name: 'IT-клуб' }, categories: { name: 'Лекция' } }
    ];
  }
  function loadEvents() {
    if (C.demo) return Promise.resolve(demoRows());
    return C.get(SCHEMA, 'events?select=' + EVENT_COLS + '&is_published=eq.true&order=starts_at.asc&limit=500');
  }
  function loadRegs() {
    if (C.demo) return Promise.resolve([]);
    return C.get(SCHEMA, 'registrations?select=event_id,status,attended_at&limit=1000');
  }
  function loadWallet() {
    if (C.demo) return Promise.resolve({ balance: 0, week: [], history: [] });
    return Promise.all([
      C.rpc('public', 'my_shab_balance', {}),
      C.rpc('public', 'my_shab_week', {}),
      C.get('public', 'shab_transactions?select=reason,amount,created_at&amount=gt.0&order=created_at.desc&limit=15')
    ]).then(function (r) { return { balance: typeof r[0] === 'number' ? r[0] : 0, week: r[1] || [], history: r[2] || [] }; });
  }
  function refreshWallet() {
    return loadWallet().then(function (w) { balance = w.balance; week = w.week; history = w.history; renderUserPanel(); }, function () { /* не критично */ });
  }
  function refreshRegs() {
    return loadRegs().then(function (rows) { regs = {}; (rows || []).forEach(function (r) { regs[r.event_id] = r; }); });
  }

  function isReg(id) { return !!(regs[id] && regs[id].status === 'active'); }
  function isAttended(id) { return !!(regs[id] && regs[id].attended_at); }
  function eventById(id) { for (var i = 0; i < events.length; i++) if (events[i].id === id) return events[i]; return null; }

  /* ---------- шапка: аккаунт и баланс ---------- */
  function renderUserPanel() {
    var p = $('user-panel'); if (!p) return;
    p.innerHTML = '';
    var pill = createEl('button', 'bonus-pill', '🪙 ' + balance + ' Шабурят');
    pill.type = 'button'; pill.title = 'Открыть кошелёк Шабурят';
    pill.addEventListener('click', openWalletModal);
    p.appendChild(pill);
    if (profile) {
      var chip = createEl('div', 'user-chip');
      chip.appendChild(createEl('span', 'user-name-text', profile.display_name + (profile.group_name ? ' (' + profile.group_name + ')' : '')));
      p.appendChild(chip);
    }
  }
  function updateCounters() {
    var n = events.filter(function (e) { return !e.isPast && isReg(e.id); }).length;
    var nav = $('nav-reg-count');
    if (nav) { nav.textContent = n; nav.style.display = n > 0 ? 'inline-block' : 'none'; }
    var seg = $('seg-upcoming'); if (seg) seg.textContent = 'Предстоящие • ' + n;
  }

  /* ---------- кошелёк ---------- */
  function weekRow(rule) { for (var i = 0; i < week.length; i++) if (week[i].rule === rule) return week[i]; return null; }
  function openWalletModal() {
    $('wallet-balance-num').textContent = balance + ' 🪙';
    var ev = weekRow('events'), gl = weekRow('_global');
    $('wallet-service-limit').textContent = (ev ? ev.earned + ' / ' + ev.weekly_cap : '0 / 20') + ' Шабурят';
    $('wallet-total-limit').textContent = (gl ? gl.earned + ' / ' + gl.weekly_cap : '0 / 60') + ' Шабурят';
    var list = $('wallet-history-list'); list.innerHTML = '';
    if (!history.length) list.appendChild(createEl('div', 'empty-state', 'Пока нет начислений. Посетите мероприятие, чтобы получить +10 Шабурят!'));
    history.forEach(function (it) {
      var row = createEl('div', 'history-item'), left = createEl('div');
      left.appendChild(createEl('div', 'history-item-title', it.reason));
      left.appendChild(createEl('div', 'history-item-date', fmt(new Date(it.created_at), { day: 'numeric', month: 'long' })));
      row.appendChild(left); row.appendChild(createEl('div', 'history-item-amount', '+' + it.amount + ' 🪙'));
      list.appendChild(row);
    });
    $('wallet-modal').classList.add('open');
    refreshWallet().then(function () { if ($('wallet-modal').classList.contains('open')) { /* значения обновятся при следующем открытии */ } });
  }
  function closeWalletModal() { $('wallet-modal').classList.remove('open'); }

  /* ---------- навигация афиша <-> детали ---------- */
  function switchFeedOrDetails(name) {
    var f = $('view-feed'), d = $('view-details'); if (!f || !d) return;
    f.classList.toggle('active', name === 'feed'); d.classList.toggle('active', name === 'details');
    try { window.scrollTo(0, 0); } catch (e) { /* ignore */ }
  }

  /* ---------- запись / посещение ---------- */
  function setBusy(v) { busy = v; all('.btn-card, .btn-cta, .btn-confirm-visit').forEach(function (b) { if (v) b.setAttribute('data-was', b.disabled ? '1' : '0'); }); }
  function toggleRegistration(eventId, ev) {
    if (ev) ev.stopPropagation();
    if (busy) return;
    var e = eventById(eventId); if (!e) return;
    if (isAttended(eventId)) { toast('Посещение подтверждено — запись изменить нельзя'); return; }
    var cur = regs[eventId], p;
    busy = true;
    if (C.demo) { regs[eventId] = { event_id: eventId, status: isReg(eventId) ? 'cancelled' : 'active', attended_at: null }; p = Promise.resolve(); }
    else if (cur) p = C.patch(SCHEMA, 'registrations?event_id=eq.' + eventId, { status: cur.status === 'active' ? 'cancelled' : 'active' });
    else p = C.post(SCHEMA, 'registrations', { event_id: eventId }, 'return=minimal');
    p.then(function () { return refreshRegs(); }).then(function () {
      toast(isReg(eventId) ? 'Вы записаны! Подтвердите посещение, чтобы получить +10 Шабурят' : 'Регистрация на «' + e.title + '» отменена');
      refreshAllUI();
      var dv = $('view-details'); if (dv && dv.classList.contains('active') && selectedEventId === eventId) openEventDetails(eventId);
    }, function (err) { toast(C.errText(err), true); }).then(function () { busy = false; });
  }

  function confirmAttendance(eventId, ev) {
    if (ev) ev.stopPropagation();
    if (busy) return;
    var e = eventById(eventId); if (!e) return;
    if (isAttended(eventId)) { toast('Посещение этого события уже подтверждено'); return; }
    if (e.start.getTime() > Date.now()) { toast('Подтвердить посещение можно после начала мероприятия', true); return; }
    busy = true;
    var p = C.demo ? Promise.resolve(10) : C.rpc(SCHEMA, 'confirm_attendance', { p_event_id: eventId });
    p.then(function (pts) {
      return Promise.all([refreshRegs(), refreshWallet()]).then(function () {
        refreshAllUI(); toast('Посещение подтверждено! Начислено +' + (typeof pts === 'number' ? pts : 10) + ' Шабурят 🪙');
      });
    }, function (err) { toast(C.errText(err), true); }).then(function () { busy = false; });
  }

  /* ---------- карточки ---------- */
  function buildFeedCard(e) {
    var reg = isReg(e.id);
    var card = createEl('article', e.featured ? 'event-card featured' : 'event-card');
    card.addEventListener('click', function () { openEventDetails(e.id); });
    var top = createEl('div'), row = createEl('div', 'card-top-row');
    row.appendChild(createEl('span', 'card-tag', e.category.toUpperCase())); row.appendChild(createEl('span', 'card-bonus-badge', '+10 🪙'));
    top.appendChild(row); top.appendChild(createEl('h2', 'card-title', e.title)); top.appendChild(createEl('p', 'card-desc', e.shortDesc));
    var meta = createEl('div', 'card-meta-list');
    meta.appendChild(createEl('div', 'meta-item', '📅 ' + e.dateList)); meta.appendChild(createEl('div', 'meta-item', '📍 ' + e.location));
    top.appendChild(meta);
    var foot = createEl('div', 'card-footer'); foot.appendChild(createEl('span', 'organizer', e.organizer));
    var cls = e.featured ? 'btn-card btn-card-light' : 'btn-card btn-card-primary', txt = 'Записаться';
    if (reg) { cls = 'btn-card btn-card-registered'; txt = 'Вы записаны'; }
    var btn = createEl('button', cls, txt); btn.type = 'button';
    btn.addEventListener('click', function (ev) { toggleRegistration(e.id, ev); });
    foot.appendChild(btn); card.appendChild(top); card.appendChild(foot);
    return card;
  }

  function renderFeed() {
    var list = $('events-list'); if (!list) return;
    list.innerHTML = '';
    if (!loaded) { list.appendChild(createEl('div', 'empty-state', 'Загрузка афиши…')); return; }
    if (loadErr) {
      var box = createEl('div', 'empty-state err', 'Не удалось загрузить афишу: ' + loadErr);
      var retry = createEl('button', 'btn-login-nav', 'Повторить'); retry.type = 'button'; retry.style.marginTop = '14px'; retry.addEventListener('click', init);
      box.appendChild(createEl('br')); box.appendChild(retry); list.appendChild(box); return;
    }
    var up = events.filter(function (e) { return !e.isPast; });
    var filtered = up.filter(function (e) {
      var okC = currentCategory === 'all' || e.category === currentCategory;
      var q = searchQuery;
      return okC && (e.title.toLowerCase().indexOf(q) !== -1 || e.shortDesc.toLowerCase().indexOf(q) !== -1 || e.organizer.toLowerCase().indexOf(q) !== -1);
    });
    var range = $('feed-range');
    if (range) range.textContent = up.length ? (up[0].dateOnly === up[up.length - 1].dateOnly ? up[0].dateOnly : up[0].dateOnly + ' — ' + up[up.length - 1].dateOnly) : '';
    if (!filtered.length) { list.appendChild(createEl('div', 'empty-state', up.length ? 'По вашему запросу событий не найдено' : 'Ближайших событий пока нет')); return; }
    filtered.forEach(function (e) { list.appendChild(buildFeedCard(e)); });
  }

  function openEventDetails(id) {
    var dv = $('view-details');
    if (!dv) { window.location.href = 'index.html?event=' + id; return; }
    var e = eventById(id); if (!e) { toast('Событие не найдено', true); return; }
    selectedEventId = id;
    var reg = isReg(id);
    var set = function (k, v) { $(k).textContent = v; };
    set('detail-tag', e.tagFull); set('detail-title', e.title); set('detail-entry', e.entry); set('detail-short-date', e.shortDate);
    set('detail-date', e.dateFull); set('detail-time', e.timeRange); set('detail-location', e.locationFull); set('detail-address', e.address);
    set('detail-organizer', e.organizer); set('detail-description', e.fullDesc);
    var cta = $('detail-cta-btn');
    cta.classList.toggle('registered', reg);
    set('detail-cta-text', reg ? '✓ Вы записаны (нажмите для отмены)' : 'Записаться');
    $('detail-cta-arrow').style.display = reg ? 'none' : 'inline';
    set('detail-cta-caption', reg ? 'Подтвердите посещение во вкладке «Мои регистрации» для получения +10 Шабурят' : 'Бонус +10 Шабурят начислится после подтверждения посещения');
    switchFeedOrDetails('details');
  }

  function buildRegistrationCard(e) {
    var attended = isAttended(e.id);
    var card = createEl('article', 'event-card');
    card.addEventListener('click', function () { openEventDetails(e.id); });
    var top = createEl('div'), head = createEl('div', 'reg-card-header');
    head.appendChild(createEl('span', 'card-tag', e.category.toUpperCase()));
    var status = attended ? '✓ Посещение подтверждено' : (isReg(e.id) ? '✓ Вы записаны' : 'Не записаны');
    head.appendChild(createEl('span', 'status-pill-green', status));
    top.appendChild(head); top.appendChild(createEl('h2', 'card-title', e.title)); top.appendChild(createEl('p', 'card-desc', e.shortDesc));
    var meta = createEl('div', 'card-meta-list compact');
    meta.appendChild(createEl('div', 'meta-item', '📅 ' + e.dateOnly + ' • ' + e.timeRange)); meta.appendChild(createEl('div', 'meta-item', '📍 ' + e.location));
    top.appendChild(meta); top.appendChild(createEl('div', 'organizer reg-organizer', e.organizer));
    if (!e.isPast && isReg(e.id)) {
      if (attended) {
        var done = createEl('button', 'btn-confirm-visit done', '🪙 +10 Шабурят начислено'); done.type = 'button';
        done.addEventListener('click', function (ev) { ev.stopPropagation(); }); top.appendChild(done);
      } else {
        var started = e.start.getTime() <= Date.now();
        var cb = createEl('button', 'btn-confirm-visit', started ? 'Подтвердить посещение (+10 Шабурят 🪙)' : 'Подтверждение откроется после начала');
        cb.type = 'button'; cb.disabled = !started;
        cb.addEventListener('click', function (ev) { confirmAttendance(e.id, ev); }); top.appendChild(cb);
      }
    }
    var actions = createEl('div', 'reg-actions');
    if (!e.isPast && isReg(e.id) && !attended) {
      var cancel = createEl('span', 'link-cancel', 'Отменить регистрацию');
      cancel.addEventListener('click', function (ev) { toggleRegistration(e.id, ev); }); actions.appendChild(cancel);
    } else actions.appendChild(createEl('span'));
    var det = createEl('span', 'link-details', 'Подробнее');
    det.addEventListener('click', function (ev) { ev.stopPropagation(); openEventDetails(e.id); });
    actions.appendChild(det); card.appendChild(top); card.appendChild(actions);
    return card;
  }

  function renderRegistrations() {
    var list = $('registrations-list'); if (!list) return;
    list.innerHTML = '';
    var ml = $('reg-month-label'); if (ml) ml.textContent = fmt(new Date(), { month: 'long', year: 'numeric' }).toUpperCase().replace(' Г.', '');
    if (!loaded) { list.appendChild(createEl('div', 'empty-state', 'Загрузка…')); return; }
    if (loadErr) {
      var box = createEl('div', 'empty-state err', 'Не удалось загрузить регистрации: ' + loadErr);
      var retry = createEl('button', 'btn-login-nav', 'Повторить'); retry.type = 'button'; retry.style.marginTop = '14px'; retry.addEventListener('click', init);
      box.appendChild(createEl('br')); box.appendChild(retry); list.appendChild(box); return;
    }
    var rows = regTab === 'upcoming'
      ? events.filter(function (e) { return !e.isPast && isReg(e.id); })
      : events.filter(function (e) { return e.isPast; }).reverse();
    if (!rows.length) { list.appendChild(createEl('div', 'empty-state', regTab === 'upcoming' ? 'У вас пока нет предстоящих регистраций' : 'Прошедших событий пока нет')); return; }
    rows.forEach(function (e) { list.appendChild(buildRegistrationCard(e)); });
  }

  function refreshAllUI() { renderUserPanel(); updateCounters(); renderFeed(); renderRegistrations(); }

  /* ---------- инициализация ---------- */
  function init() {
    loaded = false; loadErr = ''; refreshAllUI();
    C.profile().then(function (p) { profile = p; renderUserPanel(); }, function () {});
    refreshWallet();
    return Promise.all([loadEvents(), loadRegs()]).then(function (r) {
      events = (r[0] || []).map(mapEvent); regs = {}; (r[1] || []).forEach(function (x) { regs[x.event_id] = x; });
    }, function (e) { loadErr = C.errText(e); events = []; }).then(function () {
      loaded = true; refreshAllUI();
      var ep = Number(new URLSearchParams(window.location.search).get('event'));
      if (ep && $('view-details')) openEventDetails(ep);
    });
  }

  function bind() {
    var el;
    if ((el = $('close-wallet-modal'))) el.addEventListener('click', closeWalletModal);
    if ((el = $('wallet-modal'))) el.addEventListener('click', function (e) { if (e.target === el) closeWalletModal(); });
    if ((el = $('search-input'))) el.addEventListener('input', function (e) { searchQuery = e.target.value.trim().toLowerCase(); renderFeed(); });
    all('#category-chips .chip').forEach(function (chip) {
      chip.addEventListener('click', function () {
        all('#category-chips .chip').forEach(function (c) { c.classList.remove('active'); });
        chip.classList.add('active'); currentCategory = chip.getAttribute('data-category'); renderFeed();
      });
    });
    if ((el = $('btn-back'))) el.addEventListener('click', function () {
      try { window.history.replaceState({}, '', 'index.html'); } catch (e) { /* ignore */ }
      switchFeedOrDetails('feed');
    });
    if ((el = $('detail-cta-btn'))) el.addEventListener('click', function () { toggleRegistration(selectedEventId); });
    var tg = $('detail-reminder-toggle'), note = $('reminder-status-text');
    if (tg && note) tg.addEventListener('change', function () {
      note.textContent = tg.checked ? 'Напоминания за день и за час создаются при записи' : 'Уведомления отключены';
      toast(tg.checked ? 'Напоминания включены (за день и за час)' : 'Напоминания отключены');
    });
    all('.segment-btn').forEach(function (b) {
      b.addEventListener('click', function () {
        all('.segment-btn').forEach(function (x) { x.classList.remove('active'); });
        b.classList.add('active'); regTab = b.getAttribute('data-tab'); renderRegistrations();
      });
    });
  }

  if (C.demo) toast('Демо-режим: Supabase не настроен, данные не сохраняются.');
  bind(); init();
})();
