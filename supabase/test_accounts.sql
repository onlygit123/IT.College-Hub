-- Тестовые учётные записи. 1) Создайте пользователей в Dashboard → Authentication → Users (Add user, без открытой регистрации):
--    student@test.college / teacher@test.college / admin@test.college  (пароли задайте сами и храните вне репозитория)
-- 2) Затем выполните этот скрипт — он выставит профили.
update public.profiles p set display_name='Тестов Студент', role='student', group_name='2ИП-7-25', course=2, can_edit_status=true,
  department='Центр программирования и кибербезопасности', specialty='09.02.07 Информационные системы и программирование'
 from auth.users u where u.id=p.id and u.email='student@test.college';
update public.profiles p set display_name='Тестов Преподаватель', role='teacher', can_edit_status=true
 from auth.users u where u.id=p.id and u.email='teacher@test.college';
update public.profiles p set display_name='Тестов Админ', role='admin'
 from auth.users u where u.id=p.id and u.email='admin@test.college';
