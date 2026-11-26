/* Данные модуля «Задачник»: схема tasks (tasks.tasks). Замена FastAPI + tasks.json / localStorage.
   Приоритеты: high | medium | low. Шабурята за выполнение начисляет сервер (триггер), клиент их не пишет. */
(function () {
  'use strict';
  var C = window.CPC, SCHEMA = 'tasks';
  var demoTasks = [], demoId = 1, demoBalance = 0;
  var COLS = 'id,title,subject,priority,deadline,completed,completed_at';

  var D = window.TasksData = {
    prioLabels: { high: 'Высокий', medium: 'Средний', low: 'Низкий' },
    escapeHTML: function (s) { return C.esc(s); },
    /* порядок как в main.py: сначала текущие, внутри — по дедлайну */
    sort: function (tasks) {
      return tasks.slice().sort(function (a, b) {
        if (!!a.completed !== !!b.completed) return a.completed ? 1 : -1;
        var da = a.deadline ? new Date(a.deadline).getTime() : Infinity;
        var db = b.deadline ? new Date(b.deadline).getTime() : Infinity;
        return da - db;
      });
    },
    list: function () {
      if (C.demo) return Promise.resolve(D.sort(demoTasks));
      return C.get(SCHEMA, 'tasks?select=' + COLS + '&limit=2000').then(function (rows) { return D.sort(rows || []); });
    },
    create: function (t) {
      if (C.demo) { var n = { id: demoId++, title: t.title, subject: t.subject, priority: t.priority, deadline: t.deadline, completed: false }; demoTasks.push(n); return Promise.resolve(n); }
      return C.post(SCHEMA, 'tasks', { title: t.title, subject: t.subject, priority: t.priority, deadline: t.deadline }, 'return=representation')
        .then(function (r) { return r && r[0]; });
    },
    setCompleted: function (id, completed) {
      if (C.demo) { demoTasks.forEach(function (x) { if (x.id === id) { x.completed = completed; if (completed) demoBalance += 2; } }); return Promise.resolve(); }
      return C.patch(SCHEMA, 'tasks?id=eq.' + id, { completed: completed });
    },
    remove: function (id) {
      if (C.demo) { demoTasks = demoTasks.filter(function (x) { return x.id !== id; }); return Promise.resolve(); }
      return C.del(SCHEMA, 'tasks?id=eq.' + id);
    },
    balance: function () {
      if (C.demo) return Promise.resolve(demoBalance);
      return C.rpc('public', 'my_shab_balance', {}).then(function (v) { return typeof v === 'number' ? v : 0; });
    },
    /* локальная дата YYYY-MM-DD для сопоставления с днём календаря */
    dayKey: function (d) {
      var m = d.getMonth() + 1, day = d.getDate();
      return d.getFullYear() + '-' + (m < 10 ? '0' : '') + m + '-' + (day < 10 ? '0' : '') + day;
    },
    /* datetime-local ('2026-11-18T10:00') -> ISO с учётом часового пояса устройства */
    toIso: function (v) { var d = new Date(v); return isNaN(d.getTime()) ? null : d.toISOString(); },
    hoursLeft: function (iso) { return (new Date(iso).getTime() - Date.now()) / 3600000; }
  };
  if (C.demo) C.toast('Демо-режим: Supabase не настроен, задачи не сохраняются.');
})();
