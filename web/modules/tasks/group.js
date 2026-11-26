/* Задачник — «Моя группа» (group.html). Состав группы: public.group_members() (только своя группа, RLS на сервере). */
(function () {
  'use strict';
  var C = window.CPC, D = window.TasksData, esc = C.esc;
  function $(id) { return document.getElementById(id); }
  var me = C.userId();

  function renderMembers(members) {
    var list = $('memberList');
    $('statMembers').textContent = members.length;
    if (!members.length) { list.innerHTML = '<div class="empty-state">Состав группы недоступен: список показывается студентам с указанной группой.</div>'; return; }
    list.innerHTML = '';
    members.forEach(function (m) {
      var li = document.createElement('li'); li.className = 'member-item';
      var initials = String(m.display_name || '').split(/\s+/).filter(Boolean).map(function (w) { return w.charAt(0); }).join('').slice(0, 2).toUpperCase() || '—';
      var role = (m.is_group_leader ? 'Староста' : 'Студент') + (m.id === me ? ' · это вы' : '');
      li.innerHTML = '<div class="member-avatar">' + esc(initials) + '</div><div class="member-info"><div class="member-name">' + esc(m.display_name) + '</div><div class="member-role">' + role + '</div></div>';
      list.appendChild(li);
    });
  }

  function loadStats() {
    D.list().then(function (tasks) {
      var today = D.dayKey(new Date()), active = 0, doneToday = 0;
      tasks.forEach(function (t) {
        if (!t.completed) active++;
        else if (t.completed_at && D.dayKey(new Date(t.completed_at)) === today) doneToday++;
      });
      $('statActive').textContent = active; $('statToday').textContent = doneToday;
    }, function () { $('statActive').textContent = '–'; $('statToday').textContent = '–'; });
  }

  C.profile().then(function (p) { $('groupChip').textContent = (p && p.group_name) || 'Без группы'; }, function () { $('groupChip').textContent = '—'; });
  loadStats();
  if (C.demo) { renderMembers([{ id: me, display_name: 'Демо-пользователь', is_group_leader: false }]); return; }
  C.rpc('public', 'group_members', {}).then(function (rows) { renderMembers(rows || []); },
    function (e) { $('memberList').innerHTML = '<div class="empty-state err">Не удалось загрузить состав: ' + esc(C.errText(e)) + '</div>'; });
})();
