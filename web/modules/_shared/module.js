/* Заглушка модуля. Проверяет общую сессию (тот же origin) и показывает карточку-шаблон. */
(function () {
  var s = null;
  try { s = JSON.parse(localStorage.getItem('cp.session')); } catch (e) {}
  if (!s) { location.replace('/'); return; }
  var el = document.getElementById('who');
  if (el) el.textContent = (s.user && s.user.email) || '';
})();
