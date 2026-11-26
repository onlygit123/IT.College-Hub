/* Задачник — список задач (index.html). Данные: Supabase (tasks.tasks) через TasksData. ES2015, без async/await. */
(function () {
  'use strict';
  var C = window.CPC, D = window.TasksData, esc = C.esc;
  var activeFilter = 'all', allTasks = [], selectedPriority = 'medium', openedId = null, busy = false, balance = null;

  function $(id) { return document.getElementById(id); }
  function all(s) { return Array.prototype.slice.call(document.querySelectorAll(s)); }
  var taskList = $('taskList'), modalOverlay = $('modalOverlay'), detailOverlay = $('detailOverlay'), detailBody = $('detailBody'), priorityGroup = $('priorityGroup');

  function updateCounters() {
    var cur = 0, done = 0;
    allTasks.forEach(function (t) { if (t.completed) done++; else cur++; });
    $('currentCount').textContent = cur; $('completedCount').textContent = done;
  }

  function renderTasks() {
    updateCounters();
    var filtered = allTasks.filter(function (t) {
      return activeFilter === 'all' || (activeFilter === 'current' ? !t.completed : t.completed);
    });
    if (!filtered.length) { taskList.innerHTML = '<div class="empty-state">Задач в этом разделе нет</div>'; return; }
    taskList.innerHTML = '';
    filtered.forEach(function (task) {
      var li = document.createElement('li');
      li.className = 'task-card prio-' + task.priority + (task.completed ? ' completed-status' : '');
      li.setAttribute('data-open', task.id);
      var timeClass = '', timeText;
      if (!task.completed) {
        var hrs = D.hoursLeft(task.deadline);
        if (hrs < 0) { li.classList.add('deadline-danger'); timeClass = 'overdue'; }
        else if (hrs <= 24) { li.classList.add('deadline-warning'); timeClass = 'soon'; }
        timeText = new Date(task.deadline).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
      } else { timeText = 'Выполнено'; }
      li.innerHTML =
        '<input type="checkbox" class="task-checkbox" data-toggle="' + task.id + '"' + (task.completed ? ' checked' : '') + ' aria-label="Отметить выполненной">' +
        '<div class="task-main-content"><div class="task-title">' + esc(task.title) + '</div><div class="task-subject">' + esc(task.subject) + '</div>' +
        '<div class="task-footer"><span class="prio-tag prio-' + task.priority + '">' + D.prioLabels[task.priority] + '</span><span class="task-time-badge ' + timeClass + '">' + timeText + '</span></div></div>' +
        '<button class="del-btn" type="button" data-delete="' + task.id + '" aria-label="Удалить">&times;</button>';
      taskList.appendChild(li);
    });
  }

  function reload() {
    return D.list().then(function (rows) { allTasks = rows; renderTasks(); },
      function (e) { taskList.innerHTML = '<div class="empty-state err">Не удалось загрузить задачи: ' + esc(C.errText(e)) + '<br><button class="btn btn-primary" id="retryBtn" type="button" style="margin-top:12px">Повторить</button></div>'; var r = $('retryBtn'); if (r) r.addEventListener('click', reload); });
  }

  function find(id) { for (var i = 0; i < allTasks.length; i++) if (allTasks[i].id === id) return allTasks[i]; return null; }

  function openDetails(id) {
    var task = find(id); if (!task) return;
    openedId = id;
    var formatted = new Date(task.deadline).toLocaleString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    detailBody.innerHTML =
      '<div class="detail-row"><span>Приоритет</span><span class="prio-tag prio-' + task.priority + '">' + D.prioLabels[task.priority] + '</span></div>' +
      '<div class="detail-row"><span>Дедлайн</span><span>' + formatted + '</span></div>' +
      '<div class="detail-row"><span>Статус</span><span>' + (task.completed ? 'Выполнено' : 'В работе') + '</span></div>' +
      '<div class="detail-row"><span>Описание</span><span class="detail-text">' + esc(task.subject) + '</span></div>' +
      '<button class="btn btn-primary" type="button" data-detail-toggle="' + task.id + '">' + (task.completed ? 'Вернуть в работу' : 'Отметить выполненной') + '</button>' +
      '<button class="btn btn-cancel" type="button" data-detail-delete="' + task.id + '">Удалить задачу</button>';
    detailOverlay.classList.add('open');
  }
  function closeDetails() { detailOverlay.classList.remove('open'); openedId = null; }

  function toggleTask(id) {
    var task = find(id); if (!task || busy) return;
    busy = true;
    var next = !task.completed;
    D.setCompleted(id, next).then(function () {
      task.completed = next; allTasks = D.sort(allTasks); renderTasks();
      if (!next) return null;
      return D.balance().then(function (b) {      // сервер мог начислить Шабурята за выполнение (+2, лимит 10/нед.)
        if (balance !== null && b > balance) C.toast('Задача выполнена: +' + (b - balance) + ' Шабурят');
        balance = b;
      }, function () { /* не критично */ });
    }).catch(function (e) { C.toast(C.errText(e), true); reload(); })
      .then(function () { busy = false; });
  }

  function deleteTask(id) {
    if (busy) return; busy = true;
    D.remove(id).then(function () {
      allTasks = allTasks.filter(function (t) { return t.id !== id; }); closeDetails(); renderTasks();
    }, function (e) { C.toast(C.errText(e), true); }).then(function () { busy = false; });
  }

  /* ---------- события ---------- */
  $('openModalBtn').addEventListener('click', function () { modalOverlay.classList.add('open'); });
  $('closeModalBtn').addEventListener('click', function () { modalOverlay.classList.remove('open'); });
  $('closeDetailBtn').addEventListener('click', closeDetails);
  $('deleteDetailBtn').addEventListener('click', function () { if (openedId !== null) deleteTask(openedId); });
  $('notifBtn').addEventListener('click', function () {
    var n = allTasks.filter(function (t) { return !t.completed && D.hoursLeft(t.deadline) <= 24; }).length;
    C.toast(n ? 'Срочных задач (дедлайн в течение суток или просрочен): ' + n : 'Срочных задач нет');
  });

  priorityGroup.addEventListener('click', function (e) {
    var btn = e.target.closest('.prio-btn'); if (!btn) return;
    all('#priorityGroup .prio-btn').forEach(function (b) { b.classList.remove('active'); });
    btn.classList.add('active'); selectedPriority = btn.getAttribute('data-prio');
  });

  $('taskForm').addEventListener('submit', function (e) {
    e.preventDefault();
    if (busy) return;
    var title = $('taskTitle').value.trim(), subject = $('taskSubject').value.trim(), dl = $('taskDeadline').value;
    if (!title || !subject || !dl) return;
    var iso = D.toIso(dl);
    if (!iso) { C.toast('Укажите корректный дедлайн', true); return; }
    busy = true; var btn = $('submitTaskBtn'); btn.disabled = true;
    D.create({ title: title, subject: subject, priority: selectedPriority, deadline: iso }).then(function () {
      modalOverlay.classList.remove('open'); $('taskForm').reset(); selectedPriority = 'medium';
      all('#priorityGroup .prio-btn').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-prio') === 'medium'); });
      return reload();
    }, function (err) { C.toast(C.errText(err), true); }).then(function () { busy = false; btn.disabled = false; });
  });

  taskList.addEventListener('click', function (e) {
    var t = e.target;
    var cb = t.closest('[data-toggle]');
    if (cb) { e.stopPropagation(); toggleTask(+cb.getAttribute('data-toggle')); return; }
    var del = t.closest('[data-delete]');
    if (del) { e.stopPropagation(); deleteTask(+del.getAttribute('data-delete')); return; }
    var card = t.closest('[data-open]');
    if (card) openDetails(+card.getAttribute('data-open'));
  });
  detailBody.addEventListener('click', function (e) {
    var tg = e.target.closest('[data-detail-toggle]'), dl = e.target.closest('[data-detail-delete]');
    if (tg) { var id = +tg.getAttribute('data-detail-toggle'); closeDetails(); toggleTask(id); }
    if (dl) deleteTask(+dl.getAttribute('data-detail-delete'));
  });

  all('.tab-btn').forEach(function (btn) {
    btn.addEventListener('click', function () {
      all('.tab-btn').forEach(function (b) { b.classList.remove('active'); });
      btn.classList.add('active'); activeFilter = btn.getAttribute('data-filter'); renderTasks();
    });
  });

  D.balance().then(function (b) { balance = b; }, function () {});
  reload();
})();
