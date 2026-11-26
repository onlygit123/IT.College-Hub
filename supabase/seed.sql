-- Реестр девяти модулей (ТЗ 7, 8). Безопасно запускать повторно.
insert into public.modules (id, name, description, icon_path, route_path, display_order, allowed_roles) values
 ('tasks','Задачник','Учебные задачи, приоритеты и дедлайны','tasks','/modules/tasks/',1,'["student","teacher"]'),
 ('booking','Бронь Кабинки','Поиск и бронирование свободных аудиторий','booking','/modules/booking/',2,'["student","teacher"]'),
 ('food','Кампус Фуд','Меню, корзина и заказ еды','food','/modules/food/',3,'["student","teacher"]'),
 ('events','Хакатон Хаб','Мероприятия, хакатоны и регистрации','events','/modules/events/',4,'["student","teacher"]'),
 ('student-card','Электронный студенческий','Цифровой студенческий билет и профиль','student-card','/modules/student-card/',5,'["student"]'),
 ('chat','Студ Чат','Общение и важные объявления группы','chat','/modules/chat/',6,'["student","teacher"]'),
 ('sport','ИТ.Спорт','Спортивные секции и посещения','sport','/modules/sport/',7,'["student","teacher"]'),
 ('media','Медиа центр','Каталог учебных материалов','media','/modules/media/',8,'["student","teacher"]'),
 ('practice','Практика Контроль','Отметки практики и фотоотчёты','practice','/modules/practice/',9,'["student","teacher"]')
on conflict (id) do update set name=excluded.name, description=excluded.description, route_path=excluded.route_path, display_order=excluded.display_order, allowed_roles=excluded.allowed_roles;
-- Новости, поддержка и события НЕ заполняются: контент утверждает колледж (ТЗ 4.2 «не выдумывать контакты»).
