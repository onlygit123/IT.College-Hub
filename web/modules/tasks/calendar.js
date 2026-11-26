/* Задачник — календарь (calendar.html). Те же задачи из Supabase, сетка месяца и список задач выбранного дня. */
(function () {
  'use strict';
  var C = window.CPC, D = window.TasksData, esc = C.esc;
  var allTasks = [], currentDate = new Date(), selectedDate = new Date(), loadError = '';
  var monthNames = ['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь'];
  var dayNames = ['Пн','Вт','Ср','Чт','Пт','Сб','Вс'];
  function $(id) { return document.getElementById(id); }

  function dateString(y, m, d) { return y + '-' + (m + 1 < 10 ? '0' : '') + (m + 1) + '-' + (d < 10 ? '0' : '') + d; }
  function tasksOn(key) {
    return allTasks.filter(function (t) { return t.deadline && D.dayKey(new Date(t.deadline)) === key; });
  }
  function dotClass(task) {
    if (task.completed) return 'done';
    var h = D.hoursLeft(task.deadline);
    return h < 0 ? 'overdue' : (h <= 24 ? 'soon' : '');
  }

  function renderCalendar() {
    var grid = $('calendarGrid'), year = currentDate.getFullYear(), month = currentDate.getMonth();
    grid.innerHTML = '';
    $('calendarMonth').textContent = monthNames[month] + ' ' + year;
    dayNames.forEach(function (n) {
      var el = document.createElement('div'); el.className = 'calendar-weekday'; el.textContent = n; grid.appendChild(el);
    });
    var start = new Date(year, month, 1).getDay(); if (start === 0) start = 7;
    var dim = new Date(year, month + 1, 0).getDate(), prevDim = new Date(year, month, 0).getDate();
    for (var i = start - 1; i > 0; i--) {
      var m = document.createElement('div'); m.className = 'calendar-day muted'; m.textContent = prevDim - i + 1; grid.appendChild(m);
    }
    var now = new Date();
    var todayKey = dateString(now.getFullYear(), now.getMonth(), now.getDate());
    var selKey = dateString(selectedDate.getFullYear(), selectedDate.getMonth(), selectedDate.getDate());
    var byDay = {};
    allTasks.forEach(function (t) { if (t.deadline) { var k = D.dayKey(new Date(t.deadline)); (byDay[k] = byDay[k] || []).push(t); } });
    for (var d = 1; d <= dim; d++) {
      (function (day) {
        var el = document.createElement('div'); el.className = 'calendar-day';
        var span = document.createElement('span'); span.textContent = day; el.appendChild(span);
        var key = dateString(year, month, day);
        if (key === todayKey) el.classList.add('today');
        if (key === selKey) el.classList.add('selected');
        var list = byDay[key];
        if (list && list.length) { var dot = document.createElement('div'); dot.className = 'calendar-dot'; el.appendChild(dot); }
        el.addEventListener('click', function () { selectedDate = new Date(year, month, day); renderCalendar(); renderDayTasks(); });
        grid.appendChild(el);
      })(d);
    }
  }

  function renderDayTasks() {
    var list = $('calendarTaskList'), title = $('calendarDayTitle');
    list.innerHTML = '';
    var selKey = D.dayKey(selectedDate), todayKey = D.dayKey(new Date());
    title.textContent = selectedDate.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' }) + ' — ' + (selKey === todayKey ? 'сегодня' : 'выбранный день');
    if (loadError) { $('calendarDayCount').textContent = ''; list.innerHTML = '<div class="empty-state err">Не удалось загрузить задачи: ' + esc(loadError) + '</div>'; return; }
    var day = tasksOn(selKey);
    $('calendarDayCount').textContent = day.length ? 'Задач: ' + day.length : '';
    if (!day.length) { list.innerHTML = '<div class="empty-state">На этот день задач нет</div>'; return; }
    day.forEach(function (task) {
      var li = document.createElement('li');
      li.className = 'task-card prio-' + task.priority + (task.completed ? ' completed-status' : '');
      var time = new Date(task.deadline).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
      var tc = '';
      if (!task.completed) { var h = D.hoursLeft(task.deadline); if (h < 0) tc = 'overdue'; else if (h <= 24) tc = 'soon'; }
      li.innerHTML = '<div class="task-main-content"><div class="task-title">' + esc(task.title) + '</div><div class="task-subject">' + esc(task.subject) + '</div>' +
        '<div class="task-footer"><span class="prio-tag prio-' + task.priority + '">' + D.prioLabels[task.priority] + '</span><span class="task-time-badge ' + tc + '">' + time + '</span></div></div>';
      list.appendChild(li);
    });
  }

  $('prevMonth').addEventListener('click', function () { currentDate = new Date(currentDate.getFullYear(), currentDate.getMonth() - 1, 1); renderCalendar(); });
  $('nextMonth').addEventListener('click', function () { currentDate = new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 1); renderCalendar(); });
  $('todayBtn').addEventListener('click', function () { currentDate = new Date(); selectedDate = new Date(); renderCalendar(); renderDayTasks(); });

  renderCalendar(); renderDayTasks();
  D.list().then(function (rows) { allTasks = rows; loadError = ''; }, function (e) { allTasks = []; loadError = C.errText(e); })
    .then(function () { renderCalendar(); renderDayTasks(); });
})();
