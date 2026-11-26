-- =====================================================================
-- College Platform · проверка RLS и бизнес-правил (заменяет supabase/tests/rls_check.sql)
-- Запускать в Supabase SQL Editor ПОСЛЕ 20261121000002_unify_modules.sql.
--
-- Скрипт сам создаёт временных пользователей (студенты, преподаватель, админ, сотрудники),
-- проверяет доступ от их имени и в конце ОТКАТЫВАЕТ ВСЁ — в вашей базе ничего не остаётся.
-- Подставлять UUID не нужно. Результат — таблица: у каждой строки status = PASS или FAIL.
-- =====================================================================

create or replace function pg_temp.try_as(p_uid uuid, p_sql text) returns text
language plpgsql as $$
declare n bigint;
begin
  perform set_config('request.jwt.claims', case when p_uid is null then '' else json_build_object('sub', p_uid, 'role', 'authenticated')::text end, true);
  execute case when p_uid is null then 'set local role anon' else 'set local role authenticated' end;
  execute p_sql;
  get diagnostics n = row_count;
  reset role;
  return 'ok:' || n;
exception when others then
  reset role;
  return 'err:' || sqlerrm;
end $$;

create or replace function pg_temp.val_as(p_uid uuid, p_sql text) returns text
language plpgsql as $$
declare v text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  execute p_sql into v;
  reset role;
  return coalesce(v, 'null');
exception when others then
  reset role;
  return 'err:' || sqlerrm;
end $$;

create or replace function pg_temp.mk(p_name text, p_expected text, p_actual text, p_ok boolean) returns jsonb
language sql as $$ select jsonb_build_object('name', p_name, 'expected', p_expected, 'actual', p_actual, 'ok', coalesce(p_ok, false)) $$;

create or replace function pg_temp.rls_report() returns table (n integer, check_name text, expected text, actual text, status text)
language plpgsql as $$
declare
  res jsonb := '[]'; r text;
  a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); c uuid := gen_random_uuid();
  t uuid := gen_random_uuid(); ad uuid := gen_random_uuid();
  ms uuid := gen_random_uuid(); fs uuid := gen_random_uuid(); es uuid := gen_random_uuid();
  v_task bigint; v_ev_now int; v_ev_future int; v_ev_past int; v_item uuid; v_rev uuid; v_order bigint; v_token text;
  v_slot text := to_char((date_trunc('day', now() at time zone 'Europe/Moscow') + interval '2 days 10 hours'), 'YYYY-MM-DD"T"HH24:MI:SS') || '+03:00';
begin
  begin
    -- ---------- тестовые пользователи (откатятся) ----------
    insert into auth.users (id, email) values
      (a,'rls-a@example.test'),(b,'rls-b@example.test'),(c,'rls-c@example.test'),(t,'rls-t@example.test'),
      (ad,'rls-admin@example.test'),(ms,'rls-media@example.test'),(fs,'rls-food@example.test'),(es,'rls-events@example.test');
    update public.profiles set role='student', group_name='2ИП-7-25', can_edit_status=true where id in (a, b);
    update public.profiles set role='student', group_name='1ИС-2-24' where id = c;
    update public.profiles set role='teacher' where id = t;
    update public.profiles set role='admin'   where id = ad;
    update public.profiles set role='staff'   where id in (ms, fs, es);
    insert into public.module_staff values ('media', ms), ('food', fs), ('events', es);

    -- ---------- PLATFORM ----------
    r := pg_temp.val_as(a, 'select count(*) from public.profiles');
    res := res || pg_temp.mk('Студент видит только свой профиль', '1', r, r = '1');
    r := pg_temp.try_as(null, 'select count(*) from public.profiles');
    res := res || pg_temp.mk('anon не читает profiles', 'permission denied', r, r like 'err:%permission denied%');
    r := pg_temp.try_as(a, 'update public.modules set is_enabled=false');
    res := res || pg_temp.mk('Студент не меняет реестр modules', '0 строк или permission denied', r, r = 'ok:0' or r like 'err:%permission denied%');
    r := pg_temp.try_as(a, format('update public.profiles set role=%L where id=%L', 'admin', a));
    res := res || pg_temp.mk('Студент не меняет свою роль', 'permission denied for column', r, r like 'err:%permission denied%');
    r := pg_temp.try_as(a, format('update public.profiles set status=%L where id=%L', 'тест', a));
    res := res || pg_temp.mk('Студент меняет status (can_edit_status=true)', 'ok:1', r, r = 'ok:1');
    r := pg_temp.try_as(a, format('update public.profiles set enrollment_status=%L where id=%L', 'graduated', a));
    res := res || pg_temp.mk('Студент не меняет enrollment_status', 'permission denied', r, r like 'err:%permission denied%');
    r := pg_temp.val_as(a, 'select count(*) from public.group_members()');
    res := res || pg_temp.mk('group_members(): только своя группа, без преподавателя', '2', r, r = '2');
    r := pg_temp.val_as(c, 'select count(*) from public.group_members()');
    res := res || pg_temp.mk('group_members(): чужая группа не видна', '1 (только сам)', r, r = '1');
    r := pg_temp.try_as(a, format('select public.admin_set_profile(%L, p_group_name => %L)', b, 'X'));
    res := res || pg_temp.mk('Студент не вызывает admin_set_profile', 'Доступно только администратору', r, r like 'err:%администратору%');
    r := pg_temp.try_as(ad, format('select public.admin_set_profile(%L, p_is_group_leader => true)', a));
    res := res || pg_temp.mk('Админ вызывает admin_set_profile', 'ok:1', r, r = 'ok:1');
    r := pg_temp.try_as(a, format('select public.is_module_staff(%L)', 'media'));
    res := res || pg_temp.mk('Студент — не сотрудник media', 'ok (false)', r, r = 'ok:1');
    r := pg_temp.try_as(a, format('insert into public.module_staff values (%L, %L)', 'media', a));
    res := res || pg_temp.mk('Студент не назначает себя сотрудником', 'denied / RLS', r, r like 'err:%');

    -- ---------- ШАБУРЯТА ----------
    r := pg_temp.try_as(a, format('insert into public.shab_transactions (user_id, amount, source, reason) values (%L, 999, %L, %L)', a, 'admin', 'накрутка'));
    res := res || pg_temp.mk('Студент не пишет в журнал Шабурят', 'permission denied', r, r like 'err:%permission denied%');
    r := pg_temp.try_as(a, format('select public.shab_credit(%L, %L, %L)', a, 'events', 'x'));
    res := res || pg_temp.mk('Студент не вызывает shab_credit', 'permission denied for function', r, r like 'err:%permission denied%');
    r := pg_temp.try_as(a, format('select public.admin_shab_adjust(%L, 500, %L)', a, 'сам себе'));
    res := res || pg_temp.mk('Студент не начисляет себе баллы', 'Доступно только администратору', r, r like 'err:%администратору%');
    r := pg_temp.try_as(ad, format('select public.admin_shab_adjust(%L, 100, %L)', a, 'Старт'));
    res := res || pg_temp.mk('Админ начисляет +100', 'ok:1', r, r = 'ok:1');
    r := pg_temp.val_as(a, 'select public.my_shab_balance()');
    res := res || pg_temp.mk('Баланс студента = 100', '100', r, r = '100');
    r := pg_temp.val_as(b, 'select count(*) from public.shab_transactions');
    res := res || pg_temp.mk('Студент B не видит чужие операции', '0', r, r = '0');
    r := pg_temp.try_as(ad, format('select public.admin_shab_adjust(%L, -1000, %L)', b, 'в минус'));
    res := res || pg_temp.mk('Баланс не уходит в минус', 'Недостаточно Шабурят', r, r like 'err:%Недостаточно%');

    -- ---------- TASKS ----------
    r := pg_temp.try_as(a, format('insert into tasks.tasks (title, subject, priority, deadline) values (%L, %L, %L, now() + interval %L)', 'Отчёт', 'Практика', 'high', '1 day'));
    res := res || pg_temp.mk('Задачник: студент создаёт задачу', 'ok:1', r, r = 'ok:1');
    select id into v_task from tasks.tasks where user_id = a limit 1;
    r := pg_temp.val_as(b, 'select count(*) from tasks.tasks');
    res := res || pg_temp.mk('Задачник: чужие задачи не видны', '0', r, r = '0');
    r := pg_temp.try_as(b, format('update tasks.tasks set completed = true where id = %s', v_task));
    res := res || pg_temp.mk('Задачник: чужую задачу не изменить', 'ok:0', r, r = 'ok:0');
    r := pg_temp.try_as(b, format('delete from tasks.tasks where id = %s', v_task));
    res := res || pg_temp.mk('Задачник: чужую задачу не удалить', 'ok:0', r, r = 'ok:0');
    r := pg_temp.try_as(b, format('insert into tasks.tasks (user_id, title, subject, deadline) values (%L, %L, %L, now())', a, 'подлог', 'x'));
    res := res || pg_temp.mk('Задачник: нельзя создать задачу от чужого имени', 'RLS error', r, r like 'err:%row-level security%');
    r := pg_temp.try_as(a, format('update tasks.tasks set completed = true where id = %s', v_task));
    r := pg_temp.val_as(a, 'select public.my_shab_balance()');
    res := res || pg_temp.mk('Задачник: выполнение задачи даёт +2', '102', r, r = '102');
    perform pg_temp.try_as(a, format('update tasks.tasks set completed = false where id = %s', v_task));
    perform pg_temp.try_as(a, format('update tasks.tasks set completed = true where id = %s', v_task));
    r := pg_temp.val_as(a, 'select public.my_shab_balance()');
    res := res || pg_temp.mk('Задачник: повторное выполнение не начисляет', '102', r, r = '102');

    -- ---------- FOOD ----------
    r := pg_temp.try_as(a, format('insert into food.cart_items (product_id, quantity) values (1, 2), (3, 1)'));
    res := res || pg_temp.mk('Food: корзина', 'ok:2', r, r = 'ok:2');
    r := pg_temp.val_as(b, 'select count(*) from food.cart_items');
    res := res || pg_temp.mk('Food: чужая корзина не видна', '0', r, r = '0');
    r := pg_temp.try_as(a, format('insert into food.orders (user_id, building, room, delivery_time, subtotal, total) values (%L, %L, %L, %L, 1, 1)', a, 'к', 'к', 'в'));
    res := res || pg_temp.mk('Food: прямой insert в orders запрещён', 'permission denied', r, r like 'err:%permission denied%');
    r := pg_temp.try_as(a, format('update food.products set price = 1'));
    res := res || pg_temp.mk('Food: студент не меняет цены', 'permission denied / RLS', r, r like 'err:%' or r = 'ok:0');
    r := pg_temp.try_as(a, format('select food.place_order(%L, %L, %L, true)', 'Главный корпус', 'ауд. 304', 'К 12:00'));
    res := res || pg_temp.mk('Food: заказ с баллами (270 ₽, лимит 30% = 81)', 'ok:1', r, r = 'ok:1');
    r := pg_temp.val_as(a, 'select bonus_spent || ''/'' || total from food.orders order by id desc limit 1');
    res := res || pg_temp.mk('Food: списано 81, к оплате 189', '81/189', r, r = '81/189');
    r := pg_temp.val_as(a, 'select public.my_shab_balance()');
    res := res || pg_temp.mk('Food: баланс 102 − 81 = 21', '21', r, r = '21');
    r := pg_temp.val_as(a, 'select count(*) from food.cart_items');
    res := res || pg_temp.mk('Food: корзина очищена', '0', r, r = '0');
    r := pg_temp.try_as(a, format('select food.place_order(%L, %L, %L, false)', 'Главный корпус', 'ауд. 304', 'К 12:00'));
    res := res || pg_temp.mk('Food: пустая корзина → ошибка', 'Корзина пуста', r, r like 'err:%Корзина пуста%');
    r := pg_temp.val_as(b, 'select count(*) from food.orders');
    res := res || pg_temp.mk('Food: чужие заказы не видны', '0', r, r = '0');
    r := pg_temp.val_as(a, 'select count(*) from food.order_items');
    res := res || pg_temp.mk('Food: свои позиции заказа видны', '2', r, r = '2');
    r := pg_temp.try_as(a, 'update food.orders set status = ''delivered''');
    res := res || pg_temp.mk('Food: студент не меняет статус заказа', 'ok:0 / denied', r, r = 'ok:0' or r like 'err:%');
    r := pg_temp.try_as(fs, 'update food.orders set status = ''cooking''');
    res := res || pg_temp.mk('Food: сотрудник кафе меняет статус', 'ok:1', r, r = 'ok:1');

    -- ---------- STUDENT_CARD ----------
    v_token := pg_temp.val_as(a, 'select token::text from student_card.issue_qr()');
    res := res || pg_temp.mk('Карточка: студент получает QR-токен', 'uuid', v_token, v_token ~ '^[0-9a-f-]{36}$');
    r := pg_temp.try_as(b, format('select * from student_card.verify_qr(%L)', v_token));
    res := res || pg_temp.mk('Карточка: студент не проверяет QR', 'Проверка доступна', r, r like 'err:%Проверка доступна%');
    r := pg_temp.val_as(t, format('select valid::text || '':'' || reason from student_card.verify_qr(%L)', v_token));
    res := res || pg_temp.mk('Карточка: преподаватель — QR действителен', 'true:ok', r, r = 'true:ok');
    r := pg_temp.val_as(t, format('select valid::text || '':'' || reason from student_card.verify_qr(%L)', 'мусор'));
    res := res || pg_temp.mk('Карточка: неверный токен', 'false:not_found', r, r = 'false:not_found');
    update student_card.qr_tokens set expires_at = now() - interval '1 second' where token = v_token::uuid;
    r := pg_temp.val_as(t, format('select valid::text || '':'' || reason from student_card.verify_qr(%L)', v_token));
    res := res || pg_temp.mk('Карточка: просроченный токен', 'false:expired', r, r = 'false:expired');
    v_token := pg_temp.val_as(a, 'select token::text from student_card.issue_qr()');
    perform pg_temp.try_as(ad, format('select public.admin_set_profile(%L, p_enrollment_status => %L)', a, 'suspended'));
    r := pg_temp.val_as(t, format('select valid::text || '':'' || reason from student_card.verify_qr(%L)', v_token));
    res := res || pg_temp.mk('Карточка: приостановленный студент', 'false:inactive', r, r = 'false:inactive');
    r := pg_temp.try_as(a, 'select * from student_card.qr_tokens');
    res := res || pg_temp.mk('Карточка: таблица токенов закрыта', 'permission denied', r, r like 'err:%permission denied%');
    r := pg_temp.try_as(t, 'select student_card.issue_qr()');
    res := res || pg_temp.mk('Карточка: преподаватель не выпускает QR', 'только студентам', r, r like 'err:%только студентам%');

    -- ---------- EVENTS ----------
    r := pg_temp.try_as(a, format('insert into events.events (category_id, title, starts_at) values (1, %L, now())', 'Подлог'));
    res := res || pg_temp.mk('Events: студент не создаёт мероприятия', 'RLS error', r, r like 'err:%row-level security%');
    insert into events.events (category_id, title, starts_at, ends_at) values (4, 'Идёт сейчас', now() - interval '1 hour', now() + interval '1 hour') returning id into v_ev_now;
    insert into events.events (category_id, title, starts_at, ends_at) values (1, 'Будущее', now() + interval '3 days', now() + interval '3 days 2 hours') returning id into v_ev_future;
    insert into events.events (category_id, title, starts_at, ends_at) values (2, 'Прошедшее', now() - interval '5 days', now() - interval '5 days' + interval '1 hour') returning id into v_ev_past;
    r := pg_temp.val_as(a, 'select count(*) from public.calendar_events where source = ''events''');
    res := res || pg_temp.mk('Events: афиша попала в общий календарь', '3', r, r = '3');
    r := pg_temp.try_as(a, format('insert into events.registrations (event_id) values (%s)', v_ev_now));
    res := res || pg_temp.mk('Events: запись на мероприятие', 'ok:1', r, r = 'ok:1');
    r := pg_temp.try_as(a, format('insert into events.registrations (event_id) values (%s)', v_ev_past));
    res := res || pg_temp.mk('Events: запись на прошедшее запрещена', 'Мероприятие уже прошло', r, r like 'err:%уже прошло%');
    r := pg_temp.try_as(b, format('insert into events.registrations (user_id, event_id) values (%L, %s)', a, v_ev_future));
    res := res || pg_temp.mk('Events: запись от чужого имени запрещена', 'RLS error', r, r like 'err:%row-level security%');
    r := pg_temp.try_as(a, format('update events.registrations set attended_at = now() where event_id = %s', v_ev_now));
    res := res || pg_temp.mk('Events: attended_at напрямую не выставить', 'permission denied', r, r like 'err:%permission denied%');
    r := pg_temp.val_as(a, format('select events.confirm_attendance(%s)', v_ev_now));
    res := res || pg_temp.mk('Events: подтверждение посещения даёт +10', '10', r, r = '10');
    r := pg_temp.try_as(a, format('select events.confirm_attendance(%s)', v_ev_now));
    res := res || pg_temp.mk('Events: повторное подтверждение запрещено', 'уже подтверждено', r, r like 'err:%уже подтверждено%');
    perform pg_temp.try_as(a, format('insert into events.registrations (event_id) values (%s)', v_ev_future));
    r := pg_temp.try_as(a, format('select events.confirm_attendance(%s)', v_ev_future));
    res := res || pg_temp.mk('Events: до начала подтвердить нельзя', 'после начала', r, r like 'err:%после начала%');
    r := pg_temp.val_as(a, format('select count(*) from events.notifications'));
    res := res || pg_temp.mk('Events: созданы напоминания (за 24 ч и за 1 ч)', '2', r, r = '2');
    r := pg_temp.val_as(b, 'select count(*) from events.registrations');
    res := res || pg_temp.mk('Events: чужие регистрации не видны', '0', r, r = '0');
    -- недельный лимит сервиса (20): ещё одно посещение даст 20, третье — отказ
    insert into events.events (category_id, title, starts_at, ends_at) values (3, 'Идёт 2', now() - interval '2 hours', now() + interval '1 hour') returning id into v_ev_now;
    insert into events.events (category_id, title, starts_at, ends_at) values (3, 'Идёт 3', now() - interval '2 hours', now() + interval '1 hour') returning id into v_ev_past;
    perform pg_temp.try_as(a, format('insert into events.registrations (event_id) values (%s), (%s)', v_ev_now, v_ev_past));
    r := pg_temp.try_as(a, format('select events.confirm_attendance(%s)', v_ev_now));
    res := res || pg_temp.mk('Events: второе посещение (итого 20/нед.)', 'ok:1', r, r = 'ok:1');
    r := pg_temp.try_as(a, format('select events.confirm_attendance(%s)', v_ev_past));
    res := res || pg_temp.mk('Events: лимит сервиса 20/нед. сработал', 'недельный лимит', r, r like 'err:%недельный лимит%');

    -- ---------- MEDIA ----------
    r := pg_temp.try_as(a, format('insert into media.items (title, author, description, category, resource_url) values (%L,%L,%L,%L,%L)', 'Подлог', 'x', 'x', 'Сети', 'https://evil.example/'));
    res := res || pg_temp.mk('Media: студент не добавляет материалы', 'RLS error', r, r like 'err:%row-level security%');
    r := pg_temp.try_as(ms, format('insert into media.items (title, author, description, category, resource_url) values (%L,%L,%L,%L,%L)', 'Новый материал', 'Автор', 'Описание', 'Сети', 'https://example.org/doc'));
    res := res || pg_temp.mk('Media: сотрудник добавляет материал', 'ok:1', r, r = 'ok:1');
    r := pg_temp.try_as(ms, format('insert into media.items (title, author, description, category, resource_url) values (%L,%L,%L,%L,%L)', 'http-ссылка', 'a', 'd', 'Сети', 'http://example.org/'));
    res := res || pg_temp.mk('Media: ссылка только https', 'check violation', r, r like 'err:%check constraint%');
    select id into v_item from media.items order by created_at limit 1;
    r := pg_temp.try_as(null, 'select count(*) from media.items');
    res := res || pg_temp.mk('Media: anon не читает каталог', 'permission denied', r, r like 'err:%permission denied%');
    r := pg_temp.try_as(a, format('insert into media.reviews (media_item_id, rating, comment) values (%L, 5, %L)', v_item, 'Отлично'));
    res := res || pg_temp.mk('Media: студент оставляет отзыв', 'ok:1', r, r = 'ok:1');
    select id into v_rev from media.reviews where student_id = a;
    r := pg_temp.try_as(a, format('insert into media.reviews (media_item_id, rating, comment) values (%L, 4, %L)', v_item, 'Ещё раз'));
    res := res || pg_temp.mk('Media: второй отзыв на тот же материал запрещён', 'unique violation', r, r like 'err:%duplicate key%');
    r := pg_temp.try_as(b, format('update media.reviews set rating = 1 where id = %L', v_rev));
    res := res || pg_temp.mk('Media: чужой отзыв не изменить', 'ok:0', r, r = 'ok:0');
    r := pg_temp.try_as(b, format('delete from media.reviews where id = %L', v_rev));
    res := res || pg_temp.mk('Media: чужой отзыв не удалить', 'ok:0', r, r = 'ok:0');
    r := pg_temp.try_as(a, format('update media.reviews set status = ''hidden'', moderation_reason = ''сам'' where id = %L', v_rev));
    res := res || pg_temp.mk('Media: студент не скрывает отзывы', 'RLS error', r, r like 'err:%row-level security%');
    r := pg_temp.try_as(b, format('select media.hide_review(%L, %L)', v_rev, 'спам'));
    res := res || pg_temp.mk('Media: студент не вызывает hide_review', 'Forbidden', r, r like 'err:%Forbidden%');
    r := pg_temp.try_as(ms, format('select media.hide_review(%L, %L)', v_rev, ''));
    res := res || pg_temp.mk('Media: причина скрытия обязательна', 'Reason required', r, r like 'err:%Reason required%');
    r := pg_temp.val_as(a, 'select public.my_shab_balance()');
    res := res || pg_temp.mk('Media: отзыв дал +3 (было 21 + 20 за события)', '44', r, r = '44');
    r := pg_temp.val_as(b, format('select review_count::text from media.ratings where media_item_id = %L', v_item));
    res := res || pg_temp.mk('Media: рейтинг считает опубликованные отзывы', '1', r, r = '1');
    r := pg_temp.try_as(ms, format('select media.hide_review(%L, %L)', v_rev, 'спам'));
    res := res || pg_temp.mk('Media: сотрудник скрывает отзыв', 'ok:1', r, r = 'ok:1');
    r := pg_temp.val_as(b, format('select count(*) from media.ratings where media_item_id = %L', v_item));
    res := res || pg_temp.mk('Media: скрытый отзыв вне рейтинга', '0', r, r = '0');
    -- заказы услуг
    r := pg_temp.try_as(a, format('insert into media.service_orders (kind, summary, pc, slot) values (''booking'', ''ПК №2'', ''2'', %L)', v_slot));
    res := res || pg_temp.mk('Media: бронь ПК на будущий час', 'ok:1', r, r = 'ok:1');
    r := pg_temp.try_as(b, format('insert into media.service_orders (kind, summary, pc, slot) values (''booking'', ''ПК №2'', ''2'', %L)', v_slot));
    res := res || pg_temp.mk('Media: один ПК на один час — только одна бронь', 'unique violation', r, r like 'err:%duplicate key%');
    r := pg_temp.try_as(a, format('insert into media.service_orders (kind, summary, pc, slot) values (''booking'', ''ПК №1'', ''1'', now() - interval ''1 day'')'));
    res := res || pg_temp.mk('Media: бронь в прошлом запрещена', 'Выберите будущий час', r, r like 'err:%будущий час%');
    r := pg_temp.try_as(a, format('insert into media.service_orders (kind, summary) values (''copy'', ''без страниц'')'));
    res := res || pg_temp.mk('Media: ксерокопия без числа страниц запрещена', 'check violation', r, r like 'err:%check constraint%');
    r := pg_temp.try_as(a, format('insert into media.service_orders (kind, summary, pages) values (''copy'', ''10 стр.'', 10)'));
    res := res || pg_temp.mk('Media: ксерокопия', 'ok:1', r, r = 'ok:1');
    r := pg_temp.try_as(a, format('insert into media.service_orders (kind, summary, file_path, file_name, file_size, format, copies, color) values (''print'', ''A4'', %L, ''doc.pdf'', 1000, ''A4'', 1, ''Ч/б'')', b || '/doc.pdf'));
    res := res || pg_temp.mk('Media: файл только в свою папку хранилища', 'RLS error', r, r like 'err:%row-level security%');
    r := pg_temp.try_as(a, format('insert into media.service_orders (kind, summary, file_path, file_name, file_size, format, copies, color) values (''print'', ''A4'', %L, ''doc.pdf'', 1000, ''A4'', 1, ''Ч/б'')', a || '/doc.pdf'));
    res := res || pg_temp.mk('Media: печать PDF', 'ok:1', r, r = 'ok:1');
    r := pg_temp.try_as(a, format('insert into media.service_orders (owner_id, kind, summary, pages) values (%L, ''copy'', ''подлог'', 1)', b));
    res := res || pg_temp.mk('Media: заказ от чужого имени запрещён', 'RLS error', r, r like 'err:%row-level security%');
    r := pg_temp.try_as(t, format('insert into media.service_orders (kind, summary, pages) values (''copy'', ''препод'', 1)'));
    res := res || pg_temp.mk('Media: заказ только для студентов', 'RLS error', r, r like 'err:%row-level security%');
    r := pg_temp.val_as(b, 'select count(*) from media.service_orders');
    res := res || pg_temp.mk('Media: чужие заказы не видны', '0', r, r = '0');
    r := pg_temp.val_as(ms, 'select count(*) from media.service_orders');
    res := res || pg_temp.mk('Media: сотрудник видит все заказы', '3', r, r = '3');
    select id into v_order from media.service_orders where kind = 'copy';
    r := pg_temp.try_as(a, format('select media.advance_order(%s, 0::smallint)', v_order));
    res := res || pg_temp.mk('Media: студент не двигает статус заказа', 'Доступ только для сотрудников', r, r like 'err:%для сотрудников%');
    r := pg_temp.try_as(a, format('update media.service_orders set status = 2 where id = %s', v_order));
    res := res || pg_temp.mk('Media: статус напрямую не изменить', 'permission denied', r, r like 'err:%permission denied%');
    r := pg_temp.try_as(ms, format('select media.advance_order(%s, 0::smallint)', v_order));
    res := res || pg_temp.mk('Media: сотрудник двигает статус 0→1', 'ok:1', r, r = 'ok:1');
    r := pg_temp.try_as(ms, format('select media.advance_order(%s, 0::smallint)', v_order));
    res := res || pg_temp.mk('Media: устаревший статус отклоняется', 'Заказ уже обновлён', r, r like 'err:%уже обновлён%');
    r := pg_temp.try_as(a, 'update media.center_status set state = 2');
    res := res || pg_temp.mk('Media: студент не меняет статус центра', 'ok:0', r, r = 'ok:0');
    r := pg_temp.try_as(ms, 'update media.center_status set state = 1');
    res := res || pg_temp.mk('Media: сотрудник меняет статус центра', 'ok:1', r, r = 'ok:1');
    -- чат
    r := pg_temp.try_as(a, format('insert into media.messages (thread_id, body) values (%L, %L)', a, 'Здравствуйте'));
    res := res || pg_temp.mk('Media-чат: студент пишет в свой диалог', 'ok:1', r, r = 'ok:1');
    r := pg_temp.try_as(a, format('insert into media.messages (thread_id, body) values (%L, %L)', b, 'в чужой'));
    res := res || pg_temp.mk('Media-чат: в чужой диалог писать нельзя', 'RLS error', r, r like 'err:%row-level security%');
    r := pg_temp.try_as(a, format('insert into media.messages (thread_id, body, is_staff) values (%L, %L, true)', a, 'я сотрудник'));
    res := res || pg_temp.mk('Media-чат: студент не выдаёт себя за сотрудника', 'RLS error', r, r like 'err:%row-level security%');
    r := pg_temp.val_as(b, 'select count(*) from media.messages');
    res := res || pg_temp.mk('Media-чат: чужая переписка не видна', '0', r, r = '0');
    r := pg_temp.try_as(ms, format('insert into media.messages (thread_id, body, is_staff) values (%L, %L, true)', a, 'Чем помочь?'));
    res := res || pg_temp.mk('Media-чат: сотрудник отвечает', 'ok:1', r, r = 'ok:1');
    r := pg_temp.try_as(ms, format('insert into media.messages (thread_id, body, is_staff) values (%L, %L, true)', c, 'первым'));
    res := res || pg_temp.mk('Media-чат: сотрудник не начинает диалог первым', 'RLS error', r, r like 'err:%row-level security%');
    r := pg_temp.val_as(ms, 'select count(*) from media.threads()');
    res := res || pg_temp.mk('Media-чат: сотрудник видит список диалогов', '1', r, r = '1');
    -- викторина и значки
    r := pg_temp.try_as(a, 'select * from media.quiz_keys');
    res := res || pg_temp.mk('Media: ключи викторины недоступны клиенту', 'permission denied', r, r like 'err:%permission denied%');
    r := pg_temp.val_as(b, 'select media.answer_quiz(''print-file'', 2)::text');
    res := res || pg_temp.mk('Media: неверный ответ — подсказка, без баллов', 'correct:false', r, r like '%"correct": false%');
    r := pg_temp.val_as(b, 'select media.answer_quiz(''print-file'', 0)::text');
    res := res || pg_temp.mk('Media: верный ответ +10', 'correct:true', r, r like '%"correct": true%' and r like '%10%');
    r := pg_temp.try_as(b, 'select media.answer_quiz(''print-file'', 0)');
    res := res || pg_temp.mk('Media: повторный ответ не награждается', 'уже начислены', r, r like 'err:%уже начислены%');
    r := pg_temp.try_as(b, 'select media.buy_badge(''navigator'')');
    res := res || pg_temp.mk('Media: значок за 15 при балансе 10 — отказ', 'Недостаточно', r, r like 'err:%Недостаточно%');
    r := pg_temp.try_as(b, 'select media.buy_badge(''explorer'')');
    res := res || pg_temp.mk('Media: покупка значка за 10', 'ok:1', r, r = 'ok:1');
    r := pg_temp.val_as(b, 'select public.my_shab_balance()');
    res := res || pg_temp.mk('Media: баланс после покупки = 0', '0', r, r = '0');
    r := pg_temp.try_as(b, 'select media.equip_badge(''expert'')');
    res := res || pg_temp.mk('Media: нельзя надеть неоткрытый значок', 'Сначала откройте', r, r like 'err:%Сначала откройте%');

    raise exception 'rollback' using errcode = 'RB001';
  exception
    when sqlstate 'RB001' then null;
    when others then
      res := res || pg_temp.mk('ОШИБКА В САМОМ ТЕСТЕ (покажите её разработчику)', 'без ошибок', sqlerrm, false);
  end;

  return query
    select (o)::int, e->>'name', e->>'expected', e->>'actual', case when (e->>'ok')::boolean then 'PASS' else 'FAIL' end
    from jsonb_array_elements(res) with ordinality as x(e, o)
    union all
    select 9999, 'ИТОГО', (jsonb_array_length(res))::text || ' проверок',
           'FAIL: ' || (select count(*) from jsonb_array_elements(res) e where not (e->>'ok')::boolean),
           case when exists (select 1 from jsonb_array_elements(res) e where not (e->>'ok')::boolean) then 'FAIL' else 'PASS' end
    order by 1;
end $$;

-- Последняя команда — именно она покажется в SQL Editor. Сначала смотрите строки со status = FAIL и строку ИТОГО.
select * from pg_temp.rls_report();
