/* Электронный студенческий — модуль College Platform (index / checker / admin).
   Данные: public.profiles, public.shab_transactions, RPC issue_qr / verify_qr / admin_set_profile / admin_shab_adjust.
   Секретов в клиенте нет: QR-токен выдаёт сервер (одноразовый, 60 с). ES2015, без async/await. */
(function () {
  'use strict';
  var C = window.CPC, SCHEMA = 'student-card';
  var page = document.body.getAttribute('data-page');
  var STATUS_TEXT = { active: 'Статус: Активен', suspended: 'Статус: Приостановлен', graduated: 'Статус: Выпускник' };
  var ROLE_TEXT = { student: 'Студент', teacher: 'Преподаватель', staff: 'Сотрудник', admin: 'Администратор' };

  function $(id) { return document.getElementById(id); }
  function all(s) { return Array.prototype.slice.call(document.querySelectorAll(s)); }
  function setText(id, t) { var el = $(id); if (el) el.textContent = t; }
  function initials(name) {
    return String(name || '').split(/\s+/).filter(Boolean).map(function (w) { return w.charAt(0); }).join('').slice(0, 2).toUpperCase() || '—';
  }
  function fmtDate(iso) {
    var d = new Date(iso);
    return isNaN(d.getTime()) ? '' : d.toLocaleDateString('ru-RU', { day: '2-digit', month: 'short', year: 'numeric' });
  }
  function uuid4() {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      var r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
    });
  }
  function showNav(role) {
    var a = $('navAdmin');
    if (a && role === 'admin') a.hidden = false;
  }

  /* ================= МОЯ КАРТОЧКА ================= */
  var qrTimer = null, qrLeft = 0, qrBusy = false, qrDemoTok = null;

  function renderProfile(p) {
    if (!p) { setText('studentName', 'Профиль не найден'); setText('statusBadge', 'Статус: —'); return; }
    setText('studentName', p.display_name || '—');
    var roleTxt = ROLE_TEXT[p.role] || 'Пользователь';
    setText('group', roleTxt + (p.course ? ' · ' + p.course + ' курс' : '') + (p.group_name ? ' · ' + p.group_name : ''));
    setText('specialty', p.specialty || '');
    setText('program', p.department || '');
    setText('avatar', initials(p.display_name));
    var st = p.enrollment_status || 'active';
    var b = $('statusBadge');
    setText('statusBadge', STATUS_TEXT[st] || 'Статус: ' + st);
    if (b) b.className = 'status-badge ' + (st === 'active' ? 'ok' : 'bad');
  }

  function drawQr(token) {
    var box = $('qrcode');
    box.innerHTML = '';
    var cv = document.createElement('canvas');
    var w = window.innerWidth, size = w < 380 ? 160 : (w < 640 ? 180 : 220);
    box.appendChild(cv);
    window.CPQR.draw(cv, token, size, { dark: '#000000', light: '#ffffff', margin: 4 });
  }

  function updTimer() {
    var el = $('timer');
    if (!el) return;
    el.textContent = 'Обновление через: ' + qrLeft + ' сек';
    el.className = 'timer' + (qrLeft < 15 ? ' warning' : '');
  }

  function issueQr() {
    if (qrBusy) return;
    qrBusy = true;
    var p;
    if (C.demo) {
      qrDemoTok = uuid4();
      p = Promise.resolve([{ token: qrDemoTok, expires_at: new Date(Date.now() + 60000).toISOString() }]);
    } else {
      p = C.rpc(SCHEMA, 'issue_qr', {});
    }
    p.then(function (rows) {
      var r = Array.isArray(rows) ? rows[0] : rows;
      if (!r || !r.token) throw { message: 'Сервер не выдал пропуск' };
      drawQr(r.token);
      qrLeft = Math.max(1, Math.round((new Date(r.expires_at).getTime() - Date.now()) / 1000));
      updTimer();
      $('qrWrap').hidden = false; $('qrError').hidden = true;
    }).catch(function (e) {
      $('qrWrap').hidden = true;
      var m = $('qrError'); m.textContent = C.errText(e); m.hidden = false;
      stopQr();
    }).then(function () { qrBusy = false; });
  }

  function startQr() {
    stopQr();
    issueQr();
    qrTimer = setInterval(function () {
      if (document.hidden) return;
      qrLeft--; updTimer();
      if (qrLeft <= 0) issueQr();
    }, 1000);
  }
  function stopQr() { if (qrTimer) { clearInterval(qrTimer); qrTimer = null; } }

  function renderWallet(balance, rows) {
    setText('shaburyataBalance', balance);
    var h = $('walletHistory');
    if (!rows || !rows.length) { h.innerHTML = '<p class="empty-history">Пока нет операций</p>'; return; }
    h.innerHTML = rows.map(function (tx) {
      var cr = tx.amount > 0;
      return '<div class="tx-item ' + (cr ? 'credit' : 'debit') + '"><div class="tx-main"><span class="tx-reason">' + C.esc(tx.reason) +
        '</span><span class="tx-date">' + fmtDate(tx.created_at) + '</span></div><div class="tx-amount">' + (cr ? '+' : '−') + Math.abs(tx.amount) + '</div></div>';
    }).join('');
  }

  function loadWallet() {
    if (C.demo) { renderWallet(0, []); return Promise.resolve(); }
    return Promise.all([
      C.rpc('public', 'my_shab_balance', {}),
      C.get('public', 'shab_transactions?select=amount,reason,created_at&order=created_at.desc&limit=8')
    ]).then(function (r) { renderWallet(typeof r[0] === 'number' ? r[0] : 0, r[1]); },
      function (e) { C.toast('Кошелёк: ' + C.errText(e), true); });
  }

  function initCard() {
    var wrap = $('qrWrap'), err = $('qrError');

    C.profile().then(function (p) {
      renderProfile(p);
      showNav(p && p.role);
      if (p && p.role === 'student') {
        startQr();
      } else {
        wrap.hidden = true;
        err.textContent = 'Пропуск выдаётся студентам. Для проверки используйте страницу «Проверка».';
        err.hidden = false;
      }
    }, function (e) {
      renderProfile(null);
      err.textContent = C.errText(e); err.hidden = false; wrap.hidden = true;
    });
    loadWallet();
    document.addEventListener('visibilitychange', function () { if (!document.hidden) { loadWallet(); if (qrTimer && qrLeft <= 0) issueQr(); } });
  }

  /* ================= ПРОВЕРКА ================= */
  function showResult(cls, html) {
    var r = $('result');
    r.className = 'result ' + cls;
    r.innerHTML = html;
  }

  function verify() {
    var token = $('tokenInput').value.trim();
    if (!token) { showResult('invalid', 'Введите токен'); return; }
    if (C.demo) { showResult('invalid', 'Демо-режим: проверка на сервере не настроена'); return; }
    var btn = $('verifyBtn'); btn.disabled = true;
    C.rpc(SCHEMA, 'verify_qr', { p_token: token }).then(function (rows) {
      var r = Array.isArray(rows) ? rows[0] : rows;
      if (!r) { showResult('invalid', '❌ Ответ сервера пуст'); return; }
      var name = C.esc(r.display_name || '—'), grp = C.esc(r.group_name || '—');
      if (r.reason === 'ok') {
        showResult('valid', '✅ Действителен<br>Студент: ' + name + '<br>Группа: ' + grp + '<br>Истекает через ' + Math.max(0, r.seconds_left) + ' сек');
      } else if (r.reason === 'expired') {
        showResult('invalid', '❌ Токен просрочен<br>Студент: ' + name);
      } else if (r.reason === 'inactive') {
        showResult('invalid', '❌ Статус студента неактивен<br>Студент: ' + name + '<br>Группа: ' + grp);
      } else {
        showResult('invalid', '❌ Токен не найден или повреждён');
      }
    }, function (e) {
      showResult('invalid', '❌ ' + C.esc(C.errText(e)));
    }).then(function () { btn.disabled = false; });
  }

  function initChecker() {
    C.profile().then(function (p) { showNav(p && p.role); });
    $('verifyBtn').addEventListener('click', verify);
    $('tokenInput').addEventListener('keydown', function (e) { if (e.key === 'Enter') verify(); });
  }

  /* ================= АДМИН ================= */
  var users = [], sel = null, balances = {};

  function renderTable() {
    var tb = document.querySelector('#profilesTable tbody');
    if (!users.length) { tb.innerHTML = '<tr><td colspan="5" class="muted-p">Нет профилей</td></tr>'; return; }
    tb.innerHTML = users.map(function (u) {
      var on = sel && sel.id === u.id;
      return '<tr class="' + (on ? 'selected-row' : '') + '"><td>' + C.esc(u.display_name) + '</td><td>' + C.esc(u.group_name || '—') +
        '</td><td>' + C.esc(u.enrollment_status) + '</td><td><strong>' + (balances[u.id] || 0) + '</strong> Ш</td>' +
        '<td><button class="btn secondary small" type="button" data-pick="' + C.esc(u.id) + '">' + (on ? 'Выбран' : 'Выбрать') + '</button></td></tr>';
    }).join('');
  }

  function pick(id) {
    sel = users.filter(function (u) { return u.id === id; })[0] || null;
    if (!sel) return;
    setText('selName', sel.display_name);
    $('editName').value = sel.display_name || '';
    $('editGroup').value = sel.group_name || '';
    $('editStatus').value = sel.enrollment_status || 'active';
    setText('adminBalance', balances[sel.id] || 0);
    renderTable();
  }

  function loadAdmin() {
    if (C.demo) { $('profilesTable').querySelector('tbody').innerHTML = '<tr><td colspan="5" class="muted-p">Демо-режим: подключите Supabase</td></tr>'; return; }
    Promise.all([
      C.get('public', 'profiles?select=id,display_name,group_name,enrollment_status,role&order=display_name.asc&limit=1000'),
      C.get('public', 'shab_transactions?select=user_id,amount&limit=100000')
    ]).then(function (r) {
      users = r[0] || [];
      balances = {};
      (r[1] || []).forEach(function (t) { balances[t.user_id] = (balances[t.user_id] || 0) + t.amount; });
      renderTable();
      if (sel) pick(sel.id);
    }, function (e) { C.toast('Не удалось загрузить: ' + C.errText(e), true); });
  }

  function saveProfile() {
    if (!sel) { C.toast('Сначала выберите студента в таблице', true); return; }
    var name = $('editName').value.trim();
    if (!name) { C.toast('Укажите ФИО', true); return; }
    var btn = $('saveProfileBtn'); btn.disabled = true;
    C.rpc('public', 'admin_set_profile', {
      p_user: sel.id, p_display_name: name, p_group_name: $('editGroup').value.trim(), p_enrollment_status: $('editStatus').value
    }).then(function () {
      C.toast('Профиль сохранён');
      loadAdmin();
    }, function (e) { C.toast(C.errText(e), true); }).then(function () { btn.disabled = false; });
  }

  function award() {
    if (!sel) { C.toast('Сначала выберите студента в таблице', true); return; }
    var amount = parseInt($('awardAmount').value, 10), reason = $('awardReason').value.trim();
    if (isNaN(amount) || amount === 0) { C.toast('Укажите ненулевое количество баллов', true); return; }
    if (!reason) { C.toast('Укажите причину начисления', true); return; }
    var btn = $('awardBtn'); btn.disabled = true;
    C.rpc('public', 'admin_shab_adjust', { p_user: sel.id, p_amount: amount, p_reason: reason }).then(function (bal) {
      $('awardAmount').value = ''; $('awardReason').value = '';
      C.toast((amount > 0 ? 'Начислено +' : 'Списано ') + amount + ' Ш. Новый баланс: ' + bal);
      loadAdmin();
    }, function (e) { C.toast(C.errText(e), true); }).then(function () { btn.disabled = false; });
  }

  function initAdmin() {
    C.profile().then(function (p) {
      showNav(p && p.role);
      if (!p || p.role !== 'admin') {
        $('adminContent').hidden = true; $('denied').hidden = false; return;
      }
      $('profilesTable').addEventListener('click', function (e) {
        var b = e.target.closest('[data-pick]'); if (b) pick(b.getAttribute('data-pick'));
      });
      $('saveProfileBtn').addEventListener('click', saveProfile);
      $('awardBtn').addEventListener('click', award);
      loadAdmin();
    }, function (e) { C.toast(C.errText(e), true); });
  }

  if (C.demo) C.toast('Демо-режим: Supabase не настроен.');
  if (page === 'card') initCard();
  else if (page === 'checker') initChecker();
  else if (page === 'admin') initAdmin();
})();
