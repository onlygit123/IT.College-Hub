-- =====================================================================
-- College Platform · миграция 2: единая БД для 5 проектов
-- Запускать ПОСЛЕ 20261117000001_platform.sql и seed.sql.
-- Идемпотентна: можно запускать повторно, ничего не ломает и не дублирует.
--
-- Что добавляется:
--   public  : кошелёк «Шабурята» (общий для всех модулей), module_staff
--             (кто модератор/сотрудник модуля), group_members(), admin_*-функции,
--             поля profiles (enrollment_status, is_group_leader)
--   tasks   : Задачник          (To-Do-menedzher)
--   food    : Кампус Фуд        (CampusFood)
--   student_card : Электронный студенческий (student-card)
--   events  : Хакатон Хаб       (Команда 4)
--   media   : Медиа центр       (Библиотека 24)
-- =====================================================================

do $$ begin
  if to_regclass('public.profiles') is null or to_regclass('public.modules') is null then
    raise exception 'Сначала выполните 20261117000001_platform.sql и seed.sql';
  end if;
end $$;

-- =====================================================================
-- 1. PUBLIC: расширение профиля и календаря
-- =====================================================================
alter table public.profiles
  add column if not exists enrollment_status text not null default 'active',
  add column if not exists is_group_leader   boolean not null default false;

do $$ begin
  alter table public.profiles add constraint profiles_enrollment_status_chk
    check (enrollment_status in ('active','suspended','graduated'));
exception when duplicate_object then null; end $$;

alter table public.calendar_events add column if not exists source_ref text;
create unique index if not exists calendar_events_source_ref_uidx
  on public.calendar_events (source, source_ref) where source_ref is not null;

-- =====================================================================
-- 2. PUBLIC: сотрудники модулей (вместо media_staff и «ролей» в каждом проекте)
-- =====================================================================
create table if not exists public.module_staff (
  module_id text not null references public.modules(id) on delete cascade,
  user_id   uuid not null references public.profiles(id) on delete cascade,
  primary key (module_id, user_id)
);
alter table public.module_staff enable row level security;
revoke all on public.module_staff from anon, authenticated;
grant select, insert, update, delete on public.module_staff to authenticated;
drop policy if exists module_staff_select_own on public.module_staff;
drop policy if exists module_staff_admin on public.module_staff;
create policy module_staff_select_own on public.module_staff for select to authenticated using (user_id = auth.uid());
create policy module_staff_admin on public.module_staff for all to authenticated using (public.is_admin()) with check (public.is_admin());

create or replace function public.is_module_staff(p_module text) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_admin() or exists (
    select 1 from public.module_staff ms join public.profiles p on p.id = ms.user_id
    where ms.module_id = p_module and ms.user_id = auth.uid() and p.is_active)
$$;
revoke all on function public.is_module_staff(text) from public, anon;
grant execute on function public.is_module_staff(text) to authenticated;

-- =====================================================================
-- 3. PUBLIC: список одногруппников (Задачник → group.html) и правка профиля админом
-- =====================================================================
create or replace function public.group_members()
returns table (id uuid, display_name text, is_group_leader boolean)
language sql stable security definer set search_path = '' as $$
  select p.id, p.display_name, p.is_group_leader
  from public.profiles p
  where public.current_user_role() is not null
    and p.is_active and p.role = 'student'
    and p.group_name is not null and p.group_name = public.current_user_group()
  order by p.is_group_leader desc, p.display_name
$$;
revoke all on function public.group_members() from public, anon;
grant execute on function public.group_members() to authenticated;

create or replace function public.admin_set_profile(
  p_user uuid,
  p_display_name text default null, p_group_name text default null,
  p_enrollment_status text default null, p_course smallint default null,
  p_department text default null, p_specialty text default null,
  p_is_group_leader boolean default null, p_can_edit_status boolean default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Доступно только администратору' using errcode = '42501'; end if;
  update public.profiles set
    display_name      = coalesce(nullif(trim(p_display_name), ''), display_name),
    group_name        = coalesce(nullif(trim(p_group_name), ''), group_name),
    enrollment_status = coalesce(p_enrollment_status, enrollment_status),
    course            = coalesce(p_course, course),
    department        = coalesce(nullif(trim(p_department), ''), department),
    specialty         = coalesce(nullif(trim(p_specialty), ''), specialty),
    is_group_leader   = coalesce(p_is_group_leader, is_group_leader),
    can_edit_status   = coalesce(p_can_edit_status, can_edit_status)
  where id = p_user;
  if not found then raise exception 'Пользователь не найден'; end if;
end $$;
revoke all on function public.admin_set_profile(uuid,text,text,text,smallint,text,text,boolean,boolean) from public, anon;
grant execute on function public.admin_set_profile(uuid,text,text,text,smallint,text,text,boolean,boolean) to authenticated;

-- =====================================================================
-- 4. PUBLIC: единый кошелёк «Шабурята» (CampusFood, student-card, Хакатон Хаб, медиацентр)
--    Баланс = сумма операций. Клиент НЕ может писать в журнал: только через функции ниже.
-- =====================================================================
create table if not exists public.shab_rules (
  rule       text primary key,
  title      text not null,
  points     integer not null check (points > 0),
  weekly_cap integer check (weekly_cap is null or weekly_cap > 0)
);
insert into public.shab_rules (rule, title, points, weekly_cap) values
  ('tasks',        'Задачник: выполненная задача',              2, 10),
  ('booking',      'Бронь Кабинки: отмена брони за 2 часа',     2,  4),
  ('events',       'Хакатон Хаб: подтверждённое посещение',    10, 20),
  ('sport',        'ИТ.Спорт: тренировка',                      8, 24),
  ('media_review', 'Медиацентр: отзыв',                         3,  6),
  ('media_quiz',   'Медиацентр: верный ответ викторины',       10, null)
on conflict (rule) do nothing;

create table if not exists public.shab_transactions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles(id) on delete cascade,
  amount     integer not null check (amount <> 0),
  source     text not null,                 -- ключ правила | food | media_badge | admin
  ref        text,                          -- идентификатор действия (защита от повторного начисления)
  reason     text not null check (char_length(trim(reason)) between 1 and 200),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index if not exists shab_tx_ref_uidx on public.shab_transactions (user_id, source, ref) where ref is not null;
create index if not exists shab_tx_user_idx on public.shab_transactions (user_id, created_at desc);

alter table public.shab_rules        enable row level security;
alter table public.shab_transactions enable row level security;
revoke all on public.shab_rules, public.shab_transactions from anon, authenticated;
grant select on public.shab_rules, public.shab_transactions to authenticated;
grant insert, update, delete on public.shab_rules to authenticated;
drop policy if exists shab_rules_select on public.shab_rules;
drop policy if exists shab_rules_admin  on public.shab_rules;
drop policy if exists shab_tx_select_own on public.shab_transactions;
drop policy if exists shab_tx_select_admin on public.shab_transactions;
create policy shab_rules_select on public.shab_rules for select to authenticated using (public.current_user_role() is not null);
create policy shab_rules_admin  on public.shab_rules for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy shab_tx_select_own   on public.shab_transactions for select to authenticated using (user_id = auth.uid() and public.current_user_role() is not null);
create policy shab_tx_select_admin on public.shab_transactions for select to authenticated using (public.is_admin());

-- константы платформы (ТЗ): общий недельный потолок и доля оплаты баллами в «Кампус Фуд»
create or replace function public.shab_global_weekly_cap() returns integer language sql immutable as $$ select 60 $$;
create or replace function public.shab_food_max_percent()  returns integer language sql immutable as $$ select 30 $$;
-- начало текущей недели (понедельник 00:00 по Москве)
create or replace function public.shab_week_start() returns timestamptz language sql stable as
$$ select date_trunc('week', now() at time zone 'Europe/Moscow') at time zone 'Europe/Moscow' $$;

create or replace function public.shab_balance(p_user uuid) returns integer
language sql stable security definer set search_path = '' as
$$ select coalesce(sum(amount), 0)::int from public.shab_transactions where user_id = p_user $$;
revoke all on function public.shab_balance(uuid) from public, anon, authenticated;

-- служебная запись операции (только из других security definer-функций)
create or replace function public.shab_post(p_user uuid, p_amount integer, p_source text, p_reason text,
                                            p_ref text default null, p_by uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended('shab:' || p_user::text, 0));
  if p_amount < 0 and public.shab_balance(p_user) + p_amount < 0 then
    raise exception 'Недостаточно Шабурят на балансе' using errcode = 'P0001', detail = 'shab_insufficient';
  end if;
  insert into public.shab_transactions (user_id, amount, source, ref, reason, created_by)
  values (p_user, p_amount, p_source, p_ref, p_reason, p_by) returning id into v_id;
  return v_id;
end $$;
revoke all on function public.shab_post(uuid,integer,text,text,text,uuid) from public, anon, authenticated;

-- начисление по правилу с недельными лимитами. p_strict=false: при лимите/повторе тихо вернёт 0.
create or replace function public.shab_credit(p_user uuid, p_rule text, p_ref text, p_reason text default null, p_strict boolean default false)
returns integer language plpgsql security definer set search_path = '' as $$
declare r public.shab_rules; v_ws timestamptz := public.shab_week_start(); v_src int; v_tot int;
begin
  select * into r from public.shab_rules where rule = p_rule;
  if not found then raise exception 'Неизвестное правило начисления: %', p_rule; end if;
  perform pg_advisory_xact_lock(hashtextextended('shab:' || p_user::text, 0));
  if p_ref is not null and exists (select 1 from public.shab_transactions where user_id = p_user and source = p_rule and ref = p_ref) then
    if p_strict then raise exception 'Бонус за это действие уже начислен' using detail = 'shab_duplicate'; end if;
    return 0;
  end if;
  select coalesce(sum(amount) filter (where source = p_rule), 0),
         coalesce(sum(amount) filter (where source in (select rule from public.shab_rules)), 0)
    into v_src, v_tot
  from public.shab_transactions where user_id = p_user and amount > 0 and created_at >= v_ws;
  if r.weekly_cap is not null and v_src + r.points > r.weekly_cap then
    if p_strict then raise exception 'Достигнут недельный лимит сервиса (% Шабурят)', r.weekly_cap using detail = 'shab_service_cap'; end if;
    return 0;
  end if;
  if v_tot + r.points > public.shab_global_weekly_cap() then
    if p_strict then raise exception 'Достигнут общий недельный лимит начислений (% Шабурят)', public.shab_global_weekly_cap() using detail = 'shab_global_cap'; end if;
    return 0;
  end if;
  perform public.shab_post(p_user, r.points, p_rule, coalesce(p_reason, r.title), p_ref);
  return r.points;
end $$;
revoke all on function public.shab_credit(uuid,text,text,text,boolean) from public, anon, authenticated;

-- для клиента: свой баланс и прогресс недельных лимитов
create or replace function public.my_shab_balance() returns integer
language sql stable security definer set search_path = '' as
$$ select case when public.current_user_role() is null then 0 else public.shab_balance(auth.uid()) end $$;
revoke all on function public.my_shab_balance() from public, anon;
grant execute on function public.my_shab_balance() to authenticated;

create or replace function public.my_shab_week()
returns table (rule text, title text, earned integer, weekly_cap integer)
language sql stable security definer set search_path = '' as $$
  select r.rule, r.title,
         coalesce((select sum(t.amount) from public.shab_transactions t
                    where t.user_id = auth.uid() and t.source = r.rule and t.amount > 0 and t.created_at >= public.shab_week_start()), 0)::int,
         r.weekly_cap
  from public.shab_rules r where public.current_user_role() is not null
  union all
  select '_global', 'Общий недельный лимит',
         coalesce((select sum(t.amount) from public.shab_transactions t
                    where t.user_id = auth.uid() and t.amount > 0 and t.source in (select rule from public.shab_rules)
                      and t.created_at >= public.shab_week_start()), 0)::int,
         public.shab_global_weekly_cap()
  where public.current_user_role() is not null
$$;
revoke all on function public.my_shab_week() from public, anon;
grant execute on function public.my_shab_week() to authenticated;

-- ручное начисление/списание администратором (student-card/admin.html)
create or replace function public.admin_shab_adjust(p_user uuid, p_amount integer, p_reason text) returns integer
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Доступно только администратору' using errcode = '42501'; end if;
  if p_amount is null or p_amount = 0 then raise exception 'Укажите ненулевое количество баллов'; end if;
  if p_reason is null or char_length(trim(p_reason)) = 0 then raise exception 'Укажите причину начисления'; end if;
  if not exists (select 1 from public.profiles where id = p_user) then raise exception 'Пользователь не найден'; end if;
  perform public.shab_post(p_user, p_amount, 'admin', left(trim(p_reason), 200), null, auth.uid());
  return public.shab_balance(p_user);
end $$;
revoke all on function public.admin_shab_adjust(uuid,integer,text) from public, anon;
grant execute on function public.admin_shab_adjust(uuid,integer,text) to authenticated;

-- =====================================================================
-- 5. СХЕМЫ МОДУЛЕЙ: доступ (usage) для API
-- =====================================================================
do $$
declare s text;
begin
  foreach s in array array['tasks','food','student_card','events','media'] loop
    execute format('create schema if not exists %I', s);
    execute format('grant usage on schema %I to authenticated, service_role', s);
  end loop;
end $$;

-- =====================================================================
-- 6. TASKS · Задачник (To-Do-menedzher: tasks.json / localStorage → БД)
--    subject = «Описание» (имя поля оставлено как в исходном проекте)
-- =====================================================================
create table if not exists tasks.tasks (
  id           bigint generated by default as identity primary key,
  user_id      uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  title        text not null check (char_length(trim(title)) between 1 and 200),
  subject      text not null check (char_length(trim(subject)) between 1 and 2000),
  priority     text not null default 'medium' check (priority in ('high','medium','low')),
  deadline     timestamptz not null,
  completed    boolean not null default false,
  completed_at timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists tasks_user_idx on tasks.tasks (user_id, completed, deadline);

create or replace function tasks.before_write() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    new.user_id := old.user_id;
    new.created_at := old.created_at;
    new.updated_at := now();
    if new.completed and not old.completed then new.completed_at := now();
    elsif not new.completed then new.completed_at := null; end if;
  elsif new.completed then new.completed_at := now(); end if;
  return new;
end $$;
create or replace function tasks.after_complete() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.completed and not old.completed then
    perform public.shab_credit(new.user_id, 'tasks', 'task:' || new.id, 'Задачник: ' || left(new.title, 120), false);
  end if;
  return null;
end $$;
revoke all on function tasks.after_complete() from public, anon, authenticated;
drop trigger if exists tasks_before_write on tasks.tasks;
create trigger tasks_before_write before insert or update on tasks.tasks for each row execute function tasks.before_write();
drop trigger if exists tasks_after_complete on tasks.tasks;
create trigger tasks_after_complete after update of completed on tasks.tasks for each row execute function tasks.after_complete();

alter table tasks.tasks enable row level security;
revoke all on all tables in schema tasks from anon, authenticated;
grant select, insert, update, delete on tasks.tasks to authenticated;
grant all on all tables in schema tasks to service_role;
drop policy if exists tasks_own on tasks.tasks;
create policy tasks_own on tasks.tasks for all to authenticated
  using (user_id = auth.uid() and public.current_user_role() is not null)
  with check (user_id = auth.uid() and public.current_user_role() is not null);

-- =====================================================================
-- 7. FOOD · Кампус Фуд (CampusFood: массив products + корзина в памяти → БД)
-- =====================================================================
create table if not exists food.products (
  id          integer generated by default as identity primary key,
  name        text not null check (char_length(trim(name)) between 1 and 120),
  category    text not null check (category in ('Выпечка','Горячее','Напитки')),
  description text not null default '',
  weight      text,
  price       integer not null check (price >= 0),
  emoji       text,
  image_url   text check (image_url is null or image_url ~ '^https://'),
  is_available boolean not null default true,
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create table if not exists food.cart_items (
  user_id    uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  product_id integer not null references food.products(id) on delete cascade,
  quantity   integer not null check (quantity between 1 and 99),
  updated_at timestamptz not null default now(),
  primary key (user_id, product_id)
);
create table if not exists food.orders (
  id             bigint generated by default as identity (start with 102) primary key,
  user_id        uuid not null references public.profiles(id) on delete restrict,
  building       text not null check (char_length(trim(building)) between 1 and 80),
  room           text not null check (char_length(trim(room)) between 1 and 24),
  delivery_time  text not null check (char_length(trim(delivery_time)) between 1 and 80),
  subtotal       integer not null check (subtotal >= 0),
  bonus_spent    integer not null default 0 check (bonus_spent >= 0),
  total          integer not null check (total >= 0),            -- к оплате картой
  payment_method text not null default 'card' check (payment_method in ('card','cash','bonus')),
  status         text not null default 'accepted' check (status in ('accepted','cooking','delivering','delivered','cancelled')),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  check (total = subtotal - bonus_spent)
);
create index if not exists food_orders_user_idx on food.orders (user_id, created_at desc);
create table if not exists food.order_items (
  order_id     bigint  not null references food.orders(id) on delete cascade,
  product_id   integer not null references food.products(id) on delete restrict,
  product_name text    not null,
  quantity     integer not null check (quantity > 0),
  unit_price   integer not null check (unit_price >= 0),
  primary key (order_id, product_id)
);

create or replace function food.touch() returns trigger language plpgsql set search_path = '' as
$$ begin new.updated_at := now(); return new; end $$;
drop trigger if exists food_products_touch on food.products;
create trigger food_products_touch before update on food.products for each row execute function food.touch();
drop trigger if exists food_orders_touch on food.orders;
create trigger food_orders_touch before update on food.orders for each row execute function food.touch();
drop trigger if exists food_cart_touch on food.cart_items;
create trigger food_cart_touch before update on food.cart_items for each row execute function food.touch();

alter table food.products    enable row level security;
alter table food.cart_items  enable row level security;
alter table food.orders      enable row level security;
alter table food.order_items enable row level security;
revoke all on all tables in schema food from anon, authenticated;
grant select on food.products, food.orders, food.order_items to authenticated;
grant insert, update, delete on food.products to authenticated;               -- ограничено политикой «сотрудник food/админ»
grant select, insert, update, delete on food.cart_items to authenticated;
grant update (status) on food.orders to authenticated;                        -- только сотрудники (политика ниже)
grant all on all tables in schema food to service_role;

drop policy if exists food_products_select on food.products;
drop policy if exists food_products_staff  on food.products;
drop policy if exists food_cart_own        on food.cart_items;
drop policy if exists food_orders_select   on food.orders;
drop policy if exists food_orders_staff_upd on food.orders;
drop policy if exists food_items_select    on food.order_items;
create policy food_products_select on food.products for select to authenticated
  using (public.current_user_role() is not null and (is_available or public.is_module_staff('food')));
create policy food_products_staff on food.products for all to authenticated
  using (public.is_module_staff('food')) with check (public.is_module_staff('food'));
create policy food_cart_own on food.cart_items for all to authenticated
  using (user_id = auth.uid() and public.current_user_role() is not null)
  with check (user_id = auth.uid() and public.current_user_role() is not null);
create policy food_orders_select on food.orders for select to authenticated
  using ((user_id = auth.uid() and public.current_user_role() is not null) or public.is_module_staff('food'));
create policy food_orders_staff_upd on food.orders for update to authenticated
  using (public.is_module_staff('food')) with check (public.is_module_staff('food'));
create policy food_items_select on food.order_items for select to authenticated
  using (exists (select 1 from food.orders o where o.id = order_id
                 and ((o.user_id = auth.uid() and public.current_user_role() is not null) or public.is_module_staff('food'))));

-- Оформление заказа ТОЛЬКО на сервере: цены берутся из каталога, бонусы — из кошелька (до 30% суммы).
create or replace function food.place_order(p_building text, p_room text, p_delivery_time text,
                                            p_use_bonus boolean default false, p_payment_method text default 'card')
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_sub integer; v_bonus integer := 0; v_id bigint;
begin
  if v_uid is null or public.current_user_role() is null then raise exception 'Нет доступа' using errcode = '42501'; end if;
  if p_room is null or char_length(trim(p_room)) = 0 then raise exception 'Укажите аудиторию или точку выдачи'; end if;
  if exists (select 1 from food.cart_items c join food.products p on p.id = c.product_id
             where c.user_id = v_uid and not p.is_available) then
    raise exception 'В корзине есть недоступные позиции';
  end if;
  select coalesce(sum(p.price * c.quantity), 0) into v_sub
  from food.cart_items c join food.products p on p.id = c.product_id where c.user_id = v_uid;
  if v_sub = 0 then raise exception 'Корзина пуста'; end if;
  perform pg_advisory_xact_lock(hashtextextended('shab:' || v_uid::text, 0));
  if p_use_bonus then
    v_bonus := least(public.shab_balance(v_uid), floor(v_sub * public.shab_food_max_percent() / 100.0)::int);
  end if;
  insert into food.orders (user_id, building, room, delivery_time, subtotal, bonus_spent, total, payment_method)
  values (v_uid, trim(p_building), trim(p_room), trim(p_delivery_time), v_sub, v_bonus, v_sub - v_bonus, p_payment_method)
  returning id into v_id;
  insert into food.order_items (order_id, product_id, product_name, quantity, unit_price)
  select v_id, p.id, p.name, c.quantity, p.price
  from food.cart_items c join food.products p on p.id = c.product_id where c.user_id = v_uid;
  if v_bonus > 0 then
    perform public.shab_post(v_uid, -v_bonus, 'food', 'Кампус Фуд: заказ №' || v_id, 'order:' || v_id);
  end if;
  delete from food.cart_items where user_id = v_uid;
  return v_id;
end $$;
revoke all on function food.place_order(text,text,text,boolean,text) from public, anon;
grant execute on function food.place_order(text,text,text,boolean,text) to authenticated;

-- =====================================================================
-- 8. STUDENT_CARD · Электронный студенческий (профиль = public.profiles; Шабурята = public.shab_*)
--    QR: серверный одноразовый токен вместо HMAC-подписи с секретом в JS.
-- =====================================================================
create table if not exists student_card.qr_tokens (
  token      uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles(id) on delete cascade,
  issued_at  timestamptz not null default now(),
  expires_at timestamptz not null
);
create index if not exists qr_tokens_user_idx on student_card.qr_tokens (user_id);
alter table student_card.qr_tokens enable row level security;           -- политик нет: прямой доступ закрыт
revoke all on all tables in schema student_card from anon, authenticated;
grant all on all tables in schema student_card to service_role;

create or replace function student_card.issue_qr() returns table (token uuid, expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_tok uuid; v_exp timestamptz := now() + interval '60 seconds';
begin
  if v_uid is null or public.current_user_role() <> 'student' then
    raise exception 'Карточка доступна только студентам' using errcode = '42501';
  end if;
  delete from student_card.qr_tokens q where q.user_id = v_uid or q.expires_at < now() - interval '1 day';
  insert into student_card.qr_tokens (user_id, expires_at) values (v_uid, v_exp) returning student_card.qr_tokens.token into v_tok;
  return query select v_tok, v_exp;
end $$;
revoke all on function student_card.issue_qr() from public, anon;
grant execute on function student_card.issue_qr() to authenticated;

create or replace function student_card.verify_qr(p_token text)
returns table (valid boolean, reason text, display_name text, group_name text, enrollment_status text, seconds_left integer)
language plpgsql security definer set search_path = '' as $$
declare v_t student_card.qr_tokens; v_p public.profiles; v_id uuid;
begin
  if public.current_user_role() not in ('teacher','staff','admin') and not public.is_module_staff('student-card') then
    raise exception 'Проверка доступна преподавателям и сотрудникам' using errcode = '42501';
  end if;
  begin v_id := trim(p_token)::uuid; exception when others then v_id := null; end;
  select * into v_t from student_card.qr_tokens where token = v_id;
  if not found then return query select false, 'not_found', null::text, null::text, null::text, 0; return; end if;
  select * into v_p from public.profiles where id = v_t.user_id;
  if v_t.expires_at < now() then
    return query select false, 'expired', v_p.display_name, v_p.group_name, v_p.enrollment_status, 0; return;
  end if;
  if not v_p.is_active or v_p.enrollment_status <> 'active' then
    return query select false, 'inactive', v_p.display_name, v_p.group_name, v_p.enrollment_status,
                        greatest(0, extract(epoch from v_t.expires_at - now())::int); return;
  end if;
  return query select true, 'ok', v_p.display_name, v_p.group_name, v_p.enrollment_status,
                      greatest(0, extract(epoch from v_t.expires_at - now())::int);
end $$;
revoke all on function student_card.verify_qr(text) from public, anon;
grant execute on function student_card.verify_qr(text) to authenticated;

-- =====================================================================
-- 9. EVENTS · Хакатон Хаб (Команда 4: organizers, categories, events, registrations, notifications)
-- =====================================================================
create table if not exists events.organizers (
  id          integer generated by default as identity primary key,
  name        text not null unique check (char_length(trim(name)) between 1 and 120),
  contacts    text,
  description text
);
create table if not exists events.categories (
  id   integer generated by default as identity primary key,
  name text not null unique
);
create table if not exists events.events (
  id            integer generated by default as identity primary key,
  organizer_id  integer references events.organizers(id) on delete set null,
  category_id   integer not null references events.categories(id),
  tag_full      text,                                         -- «ЛЕКЦИЯ / ТЕХНОЛОГИИ»
  title         text not null check (char_length(trim(title)) between 1 and 200),
  short_desc    text not null default '',
  full_desc     text not null default '',
  starts_at     timestamptz not null,
  ends_at       timestamptz,
  location      text not null default '',                     -- коротко: «Корпус А, ауд. 301»
  location_full text,
  address       text,
  entry         text not null default 'Вход свободный',
  featured      boolean not null default false,
  is_published  boolean not null default true,
  created_by    uuid references auth.users(id) on delete set null default auth.uid(),
  created_at    timestamptz not null default now(),
  check (ends_at is null or ends_at >= starts_at)
);
create index if not exists events_starts_idx on events.events (starts_at);
create table if not exists events.registrations (
  id          bigint generated by default as identity primary key,
  user_id     uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  event_id    integer not null references events.events(id) on delete cascade,
  status      text not null default 'active' check (status in ('active','cancelled')),
  created_at  timestamptz not null default now(),
  attended_at timestamptz,
  unique (user_id, event_id)
);
create table if not exists events.notifications (
  id              bigint generated by default as identity primary key,
  registration_id bigint not null references events.registrations(id) on delete cascade,
  type            text not null check (type in ('day_before','hour_before')),
  send_at         timestamptz not null,
  sent            boolean not null default false,
  unique (registration_id, type)
);

-- справочник категорий (структурные данные)
insert into events.categories (name) values ('Лекция'), ('Митап'), ('Спорт'), ('Хакатон') on conflict (name) do nothing;

create or replace function events.registration_guard() returns trigger language plpgsql set search_path = '' as $$
declare v_end timestamptz;
begin
  if tg_op = 'UPDATE' then
    new.user_id := old.user_id; new.event_id := old.event_id;
  end if;
  if new.status = 'active' and (tg_op = 'INSERT' or old.status <> 'active') then
    select coalesce(ends_at, starts_at) into v_end from events.events where id = new.event_id;
    if v_end is null or v_end < now() then raise exception 'Мероприятие уже прошло: запись недоступна'; end if;
  end if;
  return new;
end $$;
drop trigger if exists events_reg_guard on events.registrations;
create trigger events_reg_guard before insert or update on events.registrations for each row execute function events.registration_guard();

create or replace function events.registration_notify() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_start timestamptz;
begin
  if new.status = 'cancelled' then
    delete from events.notifications where registration_id = new.id and not sent;
    return null;
  end if;
  select starts_at into v_start from events.events where id = new.event_id;
  insert into events.notifications (registration_id, type, send_at)
  select new.id, t.type, t.at from (values ('day_before', v_start - interval '24 hours'), ('hour_before', v_start - interval '1 hour')) as t(type, at)
  where t.at > now()
  on conflict (registration_id, type) do nothing;
  return null;
end $$;
revoke all on function events.registration_notify() from public, anon, authenticated;
drop trigger if exists events_reg_notify on events.registrations;
create trigger events_reg_notify after insert or update of status on events.registrations for each row execute function events.registration_notify();

-- афиша → общий календарь хаба (через доверенный триггер, а не напрямую из клиента)
create or replace function events.sync_calendar() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    delete from public.calendar_events where source = 'events' and source_ref = old.id::text;
    return old;
  end if;
  if new.is_published then
    insert into public.calendar_events (title, starts_at, ends_at, color, location, description, group_name, source, source_ref)
    values (new.title, new.starts_at, new.ends_at, '#6277F7', nullif(new.location, ''), nullif(new.short_desc, ''), null, 'events', new.id::text)
    on conflict (source, source_ref) where source_ref is not null do update
      set title = excluded.title, starts_at = excluded.starts_at, ends_at = excluded.ends_at,
          location = excluded.location, description = excluded.description;
  else
    delete from public.calendar_events where source = 'events' and source_ref = new.id::text;
  end if;
  return new;
end $$;
revoke all on function events.sync_calendar() from public, anon, authenticated;
drop trigger if exists events_sync_calendar on events.events;
create trigger events_sync_calendar after insert or update or delete on events.events for each row execute function events.sync_calendar();

-- подтверждение посещения → +10 Шабурят (лимиты 20/нед. сервис, 60/нед. всего)
create or replace function events.confirm_attendance(p_event_id integer) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_reg events.registrations; v_ev events.events; v_pts integer;
begin
  if v_uid is null or public.current_user_role() is null then raise exception 'Нет доступа' using errcode = '42501'; end if;
  select * into v_reg from events.registrations where user_id = v_uid and event_id = p_event_id and status = 'active' for update;
  if not found then raise exception 'Сначала запишитесь на мероприятие'; end if;
  if v_reg.attended_at is not null then raise exception 'Посещение этого события уже подтверждено'; end if;
  select * into v_ev from events.events where id = p_event_id;
  if v_ev.starts_at > now() then raise exception 'Подтвердить посещение можно после начала мероприятия'; end if;
  v_pts := public.shab_credit(v_uid, 'events', 'event:' || p_event_id, 'Хакатон Хаб: ' || left(v_ev.title, 120), true);
  update events.registrations set attended_at = now() where id = v_reg.id;
  return v_pts;
end $$;
revoke all on function events.confirm_attendance(integer) from public, anon;
grant execute on function events.confirm_attendance(integer) to authenticated;

alter table events.organizers     enable row level security;
alter table events.categories     enable row level security;
alter table events.events         enable row level security;
alter table events.registrations  enable row level security;
alter table events.notifications  enable row level security;
revoke all on all tables in schema events from anon, authenticated;
grant select on events.organizers, events.categories, events.events, events.notifications to authenticated;
grant insert, update, delete on events.organizers, events.categories, events.events to authenticated;   -- только staff/admin (политики)
grant select, insert on events.registrations to authenticated;
grant update (status) on events.registrations to authenticated;
grant all on all tables in schema events to service_role;

drop policy if exists ev_org_select on events.organizers;   drop policy if exists ev_org_staff on events.organizers;
drop policy if exists ev_cat_select on events.categories;   drop policy if exists ev_cat_staff on events.categories;
drop policy if exists ev_ev_select  on events.events;       drop policy if exists ev_ev_staff  on events.events;
drop policy if exists ev_reg_select on events.registrations; drop policy if exists ev_reg_insert on events.registrations;
drop policy if exists ev_reg_update on events.registrations; drop policy if exists ev_notif_select on events.notifications;
create policy ev_org_select on events.organizers for select to authenticated using (public.current_user_role() is not null);
create policy ev_org_staff  on events.organizers for all to authenticated using (public.is_module_staff('events')) with check (public.is_module_staff('events'));
create policy ev_cat_select on events.categories for select to authenticated using (public.current_user_role() is not null);
create policy ev_cat_staff  on events.categories for all to authenticated using (public.is_module_staff('events')) with check (public.is_module_staff('events'));
create policy ev_ev_select  on events.events for select to authenticated
  using (public.current_user_role() is not null and (is_published or public.is_module_staff('events')));
create policy ev_ev_staff   on events.events for all to authenticated using (public.is_module_staff('events')) with check (public.is_module_staff('events'));
create policy ev_reg_select on events.registrations for select to authenticated
  using ((user_id = auth.uid() and public.current_user_role() is not null) or public.is_module_staff('events'));
create policy ev_reg_insert on events.registrations for insert to authenticated
  with check (user_id = auth.uid() and public.current_user_role() is not null and status = 'active' and attended_at is null
              and exists (select 1 from events.events e where e.id = event_id and e.is_published));
create policy ev_reg_update on events.registrations for update to authenticated
  using (user_id = auth.uid() and attended_at is null and public.current_user_role() is not null)
  with check (user_id = auth.uid() and attended_at is null);
create policy ev_notif_select on events.notifications for select to authenticated
  using (exists (select 1 from events.registrations r where r.id = registration_id and r.user_id = auth.uid()));

-- =====================================================================
-- 10. MEDIA · Медиа центр (каталог, отзывы, заказы услуг, чат, викторина, значки)
--     Заменяет public.media_* из старых миграций и server-side services.json.
-- =====================================================================
create table if not exists media.items (
  id           uuid primary key default gen_random_uuid(),
  title        text not null check (char_length(trim(title)) between 3 and 140),
  author       text not null check (char_length(trim(author)) between 1 and 200),
  description  text not null check (char_length(trim(description)) between 1 and 5000),
  category     text not null check (category in ('Программирование','Дизайн','Базы данных','Сети')),
  keywords     text not null default '' check (char_length(keywords) <= 500),
  resource_url text not null check (resource_url ~ '^https://'),
  symbol       text check (symbol is null or char_length(symbol) <= 6),
  color        text check (color is null or color in ('yellow','blue','purple','green','orange','pink')),
  created_by   uuid references auth.users(id) on delete set null default auth.uid(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create unique index if not exists media_items_url_uidx on media.items (resource_url);

create table if not exists media.reviews (
  id                uuid primary key default gen_random_uuid(),
  media_item_id     uuid not null references media.items(id) on delete cascade,
  student_id        uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  rating            integer not null check (rating between 1 and 5),
  comment           text not null check (char_length(trim(comment)) between 1 and 2000),
  status            text not null default 'published' check (status in ('published','hidden')),
  moderation_reason text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (media_item_id, student_id),
  check (status <> 'hidden' or (moderation_reason is not null and char_length(trim(moderation_reason)) > 0))
);
create index if not exists media_reviews_item_idx on media.reviews (media_item_id);

create table if not exists media.service_orders (
  id         bigint generated by default as identity primary key,
  owner_id   uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  kind       text not null check (kind in ('booking','print','photo','copy')),
  status     smallint not null default 0 check (status between 0 and 2),   -- 0 В очереди · 1 В работе · 2 Готово
  summary    text not null check (char_length(summary) between 1 and 300),
  pc         text check (pc in ('1','2','3','4')),
  slot       timestamptz,
  pages      integer check (pages between 1 and 500),
  copies     integer check (copies between 1 and 100),
  format     text check (format in ('A4','A3','3×4','4×6')),
  color      text check (color in ('Ч/б','Цветная')),
  file_path  text,                                           -- путь в бакете media-orders: <user_id>/<имя>
  file_name  text check (file_name is null or char_length(file_name) <= 255),
  file_size  integer check (file_size is null or file_size between 1 and 10485760),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint service_orders_fields check (coalesce(
    (kind = 'booking' and pc is not null and slot is not null) or
    (kind = 'copy'    and pages is not null) or
    (kind = 'print'   and file_path is not null and file_name ~* '\.(pdf|docx)$' and format in ('A4','A3') and copies is not null and color is not null) or
    (kind = 'photo'   and file_path is not null and file_name ~* '\.(jpe?g|png|webp)$' and format in ('3×4','4×6')),
    false))
);
create unique index if not exists media_booking_slot_uidx on media.service_orders (pc, slot) where kind = 'booking';
create index if not exists media_orders_owner_idx on media.service_orders (owner_id, created_at desc);

create table if not exists media.center_status (
  id         smallint primary key check (id = 1),
  state      smallint not null default 0 check (state between 0 and 2),   -- 0 Свободно · 1 Есть очередь · 2 Закрыто на перерыв
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into media.center_status (id, state) values (1, 0) on conflict (id) do nothing;

create table if not exists media.messages (
  id         bigint generated by default as identity primary key,
  thread_id  uuid not null references public.profiles(id) on delete cascade,     -- студент — владелец диалога
  sender_id  uuid not null default auth.uid() references public.profiles(id),
  is_staff   boolean not null default false,
  body       text not null check (char_length(trim(body)) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index if not exists media_messages_thread_idx on media.messages (thread_id, created_at);

create table if not exists media.quiz_questions (
  id         text primary key,
  title      text not null,
  options    jsonb not null,
  sort_order integer not null default 0
);
create table if not exists media.quiz_keys (               -- правильные ответы: клиенту недоступны
  question_id   text primary key references media.quiz_questions(id) on delete cascade,
  correct_index integer not null,
  hint          text not null
);
create table if not exists media.quiz_answers (
  user_id     uuid not null references public.profiles(id) on delete cascade,
  question_id text not null references media.quiz_questions(id) on delete cascade,
  answered_at timestamptz not null default now(),
  primary key (user_id, question_id)
);
create table if not exists media.badges (
  id    text primary key,
  title text not null,
  mark  text not null,
  price integer not null check (price >= 0)
);
create table if not exists media.user_badges (
  user_id     uuid not null references public.profiles(id) on delete cascade,
  badge_id    text not null references media.badges(id) on delete cascade,
  is_active   boolean not null default false,
  acquired_at timestamptz not null default now(),
  primary key (user_id, badge_id)
);
create unique index if not exists media_one_active_badge_uidx on media.user_badges (user_id) where is_active;

-- триггеры
create or replace function media.touch() returns trigger language plpgsql set search_path = '' as
$$ begin new.updated_at := now(); return new; end $$;
drop trigger if exists media_items_touch on media.items;
create trigger media_items_touch before update on media.items for each row execute function media.touch();

create or replace function media.review_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.student_id <> old.student_id or new.media_item_id <> old.media_item_id then raise exception 'Immutable review identity'; end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists media_review_guard on media.reviews;
create trigger media_review_guard before update on media.reviews for each row execute function media.review_guard();

create or replace function media.review_award() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.shab_credit(new.student_id, 'media_review', 'item:' || new.media_item_id, 'Медиацентр: отзыв', false);
  return null;
end $$;
revoke all on function media.review_award() from public, anon, authenticated;
drop trigger if exists media_review_award on media.reviews;
create trigger media_review_award after insert on media.reviews for each row execute function media.review_award();

create or replace function media.order_guard() returns trigger language plpgsql set search_path = '' as $$
declare v_msk timestamp;
begin
  if new.kind = 'booking' then
    v_msk := new.slot at time zone 'Europe/Moscow';
    if new.slot <= now() or extract(minute from v_msk) <> 0 or extract(second from v_msk) <> 0
       or extract(hour from v_msk) not between 9 and 17 then
      raise exception 'Выберите будущий час с 09:00 до 18:00 по Москве';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists media_order_guard on media.service_orders;
create trigger media_order_guard before insert on media.service_orders for each row execute function media.order_guard();

-- RLS и права
alter table media.items          enable row level security;
alter table media.reviews        enable row level security;
alter table media.service_orders enable row level security;
alter table media.center_status  enable row level security;
alter table media.messages       enable row level security;
alter table media.quiz_questions enable row level security;
alter table media.quiz_keys      enable row level security;
alter table media.quiz_answers   enable row level security;
alter table media.badges         enable row level security;
alter table media.user_badges    enable row level security;
revoke all on all tables in schema media from anon, authenticated;
grant select, insert, update, delete on media.items to authenticated;                 -- запись ограничена политикой staff
grant select, insert, update, delete on media.reviews to authenticated;
grant select, insert on media.service_orders to authenticated;                         -- статус меняется только через advance_order()
grant select, update on media.center_status to authenticated;
grant select, insert on media.messages to authenticated;
grant select on media.quiz_questions, media.badges, media.quiz_answers, media.user_badges to authenticated;
grant all on all tables in schema media to service_role;

drop policy if exists media_items_read   on media.items;   drop policy if exists media_items_staff on media.items;
drop policy if exists media_rev_read     on media.reviews; drop policy if exists media_rev_insert on media.reviews;
drop policy if exists media_rev_update   on media.reviews; drop policy if exists media_rev_delete on media.reviews;
drop policy if exists media_ord_select   on media.service_orders; drop policy if exists media_ord_insert on media.service_orders;
drop policy if exists media_center_read  on media.center_status;  drop policy if exists media_center_staff on media.center_status;
drop policy if exists media_msg_select   on media.messages; drop policy if exists media_msg_student on media.messages; drop policy if exists media_msg_staff on media.messages;
drop policy if exists media_quiz_read    on media.quiz_questions; drop policy if exists media_ans_own on media.quiz_answers;
drop policy if exists media_badges_read  on media.badges;  drop policy if exists media_ub_own on media.user_badges;

create policy media_items_read  on media.items for select to authenticated using (public.current_user_role() is not null);
create policy media_items_staff on media.items for all to authenticated using (public.is_module_staff('media')) with check (public.is_module_staff('media'));

create policy media_rev_read on media.reviews for select to authenticated
  using (public.current_user_role() is not null and (status = 'published' or student_id = auth.uid() or public.is_module_staff('media')));
create policy media_rev_insert on media.reviews for insert to authenticated
  with check (student_id = auth.uid() and public.current_user_role() = 'student' and status = 'published' and moderation_reason is null);
create policy media_rev_update on media.reviews for update to authenticated
  using (student_id = auth.uid() and status = 'published')
  with check (student_id = auth.uid() and status = 'published' and moderation_reason is null);
create policy media_rev_delete on media.reviews for delete to authenticated using (student_id = auth.uid());

create policy media_ord_select on media.service_orders for select to authenticated
  using ((owner_id = auth.uid() and public.current_user_role() is not null) or public.is_module_staff('media'));
create policy media_ord_insert on media.service_orders for insert to authenticated
  with check (owner_id = auth.uid() and public.current_user_role() = 'student' and status = 0
              and (file_path is null or split_part(file_path, '/', 1) = auth.uid()::text));

create policy media_center_read  on media.center_status for select to authenticated using (public.current_user_role() is not null);
create policy media_center_staff on media.center_status for update to authenticated using (public.is_module_staff('media')) with check (public.is_module_staff('media'));

create policy media_msg_select on media.messages for select to authenticated
  using ((thread_id = auth.uid() and public.current_user_role() is not null) or public.is_module_staff('media'));
create policy media_msg_student on media.messages for insert to authenticated
  with check (thread_id = auth.uid() and sender_id = auth.uid() and not is_staff and public.current_user_role() = 'student');
create policy media_msg_staff on media.messages for insert to authenticated
  with check (public.is_module_staff('media') and is_staff and sender_id = auth.uid()
              and exists (select 1 from media.messages m where m.thread_id = messages.thread_id and not m.is_staff));

create policy media_quiz_read   on media.quiz_questions for select to authenticated using (public.current_user_role() is not null);
create policy media_ans_own     on media.quiz_answers   for select to authenticated using (user_id = auth.uid());
create policy media_badges_read on media.badges         for select to authenticated using (public.current_user_role() is not null);
create policy media_ub_own      on media.user_badges    for select to authenticated using (user_id = auth.uid());

-- RPC медиацентра
create or replace function media.hide_review(review_id uuid, reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_module_staff('media') then raise exception 'Forbidden' using errcode = '42501'; end if;
  if reason is null or char_length(trim(reason)) = 0 then raise exception 'Reason required'; end if;
  update media.reviews set status = 'hidden', moderation_reason = trim(reason) where id = review_id;
end $$;

create or replace function media.advance_order(p_id bigint, p_status smallint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_module_staff('media') then raise exception 'Доступ только для сотрудников' using errcode = '42501'; end if;
  update media.service_orders set status = status + 1, updated_at = now() where id = p_id and status = p_status and status < 2;
  if not found then raise exception 'Заказ уже обновлён'; end if;
end $$;

create or replace function media.threads() returns table (thread_id uuid, display_name text, last_message_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select m.thread_id, p.display_name, max(m.created_at)
  from media.messages m join public.profiles p on p.id = m.thread_id
  where public.is_module_staff('media')
  group by m.thread_id, p.display_name order by max(m.created_at) desc
$$;

create or replace function media.answer_quiz(p_question text, p_option integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_key media.quiz_keys; v_n integer; v_pts integer;
begin
  if v_uid is null or public.current_user_role() <> 'student' then raise exception 'Бонусы доступны студентам' using errcode = '42501'; end if;
  select * into v_key from media.quiz_keys where question_id = p_question;
  if not found then raise exception 'Вопрос не найден'; end if;
  select jsonb_array_length(options) into v_n from media.quiz_questions where id = p_question;
  if p_option is null or p_option < 0 or p_option >= v_n then raise exception 'Выберите вариант ответа'; end if;
  if exists (select 1 from media.quiz_answers where user_id = v_uid and question_id = p_question) then
    raise exception 'За этот вопрос бонусы уже начислены';
  end if;
  if p_option <> v_key.correct_index then return jsonb_build_object('correct', false, 'hint', v_key.hint); end if;
  v_pts := public.shab_credit(v_uid, 'media_quiz', 'quiz:' || p_question, 'Викторина: правильный ответ', true);
  insert into media.quiz_answers (user_id, question_id) values (v_uid, p_question);
  return jsonb_build_object('correct', true, 'reward', v_pts);
end $$;

create or replace function media.buy_badge(p_badge text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_b media.badges;
begin
  if v_uid is null or public.current_user_role() <> 'student' then raise exception 'Бонусы доступны студентам' using errcode = '42501'; end if;
  select * into v_b from media.badges where id = p_badge;
  if not found then raise exception 'Значок не найден'; end if;
  if exists (select 1 from media.user_badges where user_id = v_uid and badge_id = p_badge) then raise exception 'Этот значок уже открыт'; end if;
  perform public.shab_post(v_uid, -v_b.price, 'media_badge', 'Значок «' || v_b.title || '»', 'badge:' || p_badge);
  update media.user_badges set is_active = false where user_id = v_uid and is_active;
  insert into media.user_badges (user_id, badge_id, is_active) values (v_uid, p_badge, true);
end $$;

create or replace function media.equip_badge(p_badge text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid();
begin
  if not exists (select 1 from media.user_badges where user_id = v_uid and badge_id = p_badge) then raise exception 'Сначала откройте этот значок'; end if;
  update media.user_badges set is_active = false where user_id = v_uid and is_active;
  update media.user_badges set is_active = true  where user_id = v_uid and badge_id = p_badge;
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'media.hide_review(uuid,text)', 'media.advance_order(bigint,smallint)', 'media.threads()',
    'media.answer_quiz(text,integer)', 'media.buy_badge(text)', 'media.equip_badge(text)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- рейтинг материала (только опубликованные отзывы)
create or replace view media.ratings with (security_invoker = true) as
  select media_item_id, avg(rating)::numeric(3,2) as average_rating, count(*) as review_count
  from media.reviews where status = 'published' group by media_item_id;
revoke all on media.ratings from anon, authenticated;
grant select on media.ratings to authenticated;
grant select on media.ratings to service_role;

-- вложения заказов: приватный бакет, файлы лежат в папке <user_id>/
do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('media-orders', 'media-orders', false, 10485760,
            array['application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document','image/jpeg','image/png','image/webp'])
    on conflict (id) do nothing;
    drop policy if exists media_orders_insert on storage.objects;
    drop policy if exists media_orders_select on storage.objects;
    drop policy if exists media_orders_delete on storage.objects;
    create policy media_orders_insert on storage.objects for insert to authenticated
      with check (bucket_id = 'media-orders' and (storage.foldername(name))[1] = auth.uid()::text and public.current_user_role() = 'student');
    create policy media_orders_select on storage.objects for select to authenticated
      using (bucket_id = 'media-orders' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_module_staff('media')));
    create policy media_orders_delete on storage.objects for delete to authenticated
      using (bucket_id = 'media-orders' and (storage.foldername(name))[1] = auth.uid()::text);
  end if;
exception when others then
  raise notice 'Бакет media-orders не создан автоматически (%). Создайте вручную: Storage → New bucket «media-orders» (private, 10 MB).', sqlerrm;
end $$;

-- =====================================================================
-- 11. СПРАВОЧНЫЕ ДАННЫЕ (структурные; события и организаторы НЕ заполняются — их утверждает колледж)
-- =====================================================================
-- меню Кампус Фуд (то, что было зашито в CampusFood/app.js)
insert into food.products (id, name, category, description, price, emoji, sort_order) overriding system value values
  (1, 'Сосиска в тесте',     'Выпечка', 'Слоёное тесто · 120 г',            65,  '🌭', 1),
  (2, 'Пирожок с картошкой', 'Выпечка', 'Домашняя выпечка · 100 г',         45,  '🥟', 2),
  (3, 'Пюре с котлетой',     'Горячее', 'Картофельное пюре · 250 г',        140, '🍛', 3),
  (4, 'Куриная котлета',     'Горячее', 'С гарниром · 220 г',               155, '🍗', 4),
  (5, 'Чай листовой',        'Напитки', 'Чёрный или зелёный · 250 мл',      30,  '🍵', 5),
  (6, 'Сок яблочный',        'Напитки', 'Освежающий напиток · 200 мл',      55,  '🧃', 6)
on conflict (id) do nothing;
select setval(pg_get_serial_sequence('food.products', 'id'), greatest((select max(id) from food.products), 1));

-- начальный каталог медиацентра (из src/data.js)
insert into media.items (title, author, description, category, keywords, resource_url, symbol, color) values
 ('JavaScript: первые шаги', 'MDN Web Docs', 'Переменные, условия, функции и первые интерактивные страницы. Руководство для знакомства с веб-разработкой.', 'Программирование', 'js javascript веб frontend основы', 'https://developer.mozilla.org/ru/docs/Web/JavaScript/Guide', 'JS', 'yellow'),
 ('Знакомство с PostgreSQL', 'PostgreSQL Global Development Group', 'Реляционная модель, создание таблиц и SQL-запросы. Официальное руководство для первых практических работ.', 'Базы данных', 'sql postgres таблицы запросы', 'https://www.postgresql.org/docs/current/tutorial.html', 'SQL', 'blue'),
 ('Дизайн доступных интерфейсов', 'W3C WAI', 'Контраст, навигация с клавиатуры, подписи полей и понятная структура страницы. Основы доступного дизайна.', 'Дизайн', 'ux ui доступность интерфейс', 'https://www.w3.org/WAI/fundamentals/accessibility-intro/', 'Aa', 'purple'),
 ('Как устроен интернет', 'MDN Web Docs', 'От запроса в браузере до ответа сервера: как компьютеры обмениваются данными.', 'Сети', 'интернет http протокол сервер', 'https://developer.mozilla.org/en-US/docs/Learn_web_development/Howto/Web_mechanics/How_does_the_Internet_work', 'www', 'green'),
 ('HTML: структура веб-страницы', 'MDN Web Docs', 'Разметка текста, ссылки, изображения и семантическая структура первой страницы.', 'Программирование', 'html верстка семантика', 'https://developer.mozilla.org/ru/docs/Web/HTML', '</>', 'orange'),
 ('CSS: оформление и компоновка', 'MDN Web Docs', 'Цвета, типографика, блочная модель и адаптивная компоновка интерфейса.', 'Дизайн', 'css стили flex grid', 'https://developer.mozilla.org/ru/docs/Web/CSS', '{ }', 'pink')
on conflict (resource_url) do nothing;

-- викторина и значки (из scripts/bonuses.mjs)
insert into media.quiz_questions (id, title, options, sort_order) values
 ('print-file',      'Какой файл подойдёт для печати?',                    '["PDF","MP3","ZIP"]', 1),
 ('booking-slot',    'На сколько времени оформляется одна бронь ПК?',     '["15 минут","Один час","Весь день"]', 2),
 ('documents-photo', 'Какой формат есть в услуге «Фото на документы»?',   '["2×2 см","10×15 см","3×4 см"]', 3),
 ('ready-order',     'Где посмотреть, готов ли заказ?',                    '["В разделе «Заказы»","В настройках браузера","В форме регистрации"]', 4)
on conflict (id) do nothing;
insert into media.quiz_keys (question_id, correct_index, hint) values
 ('print-file',      0, 'Подсказка: нужен документ, который можно открыть и распечатать.'),
 ('booking-slot',    1, 'Подсказка: в форме брони выбирают начало часового слота.'),
 ('documents-photo', 2, 'Подсказка: это меньший из двух форматов в форме заказа.'),
 ('ready-order',     0, 'Подсказка: статус указан рядом с номером заказа.')
on conflict (question_id) do nothing;
insert into media.badges (id, title, mark, price) values
 ('explorer',  'Исследователь',  '✦', 10),
 ('navigator', 'Медианавигатор', '✷', 15),
 ('expert',    'Знаток центра',  '★', 15)
on conflict (id) do nothing;

-- =====================================================================
-- 12. Старые «чужие» таблицы public.media_* (из прежних миграций проекта) удаляются, ТОЛЬКО если они пусты
-- =====================================================================
do $$
declare t text; n bigint;
begin
  foreach t in array array['media_reviews','media_items','media_staff','media_service_requests','media_posts'] loop
    if to_regclass('public.' || t) is not null then
      execute format('select count(*) from public.%I', t) into n;
      if n = 0 then
        execute format('drop table public.%I cascade', t);
      else
        raise notice 'public.% содержит % строк — не удалена, перенесите данные вручную', t, n;
      end if;
    end if;
  end loop;
end $$;

-- =====================================================================
-- 13. Открыть схемы модулей в REST API (Exposed schemas). Если не сработает — см. инструкцию
-- =====================================================================
do $$
declare v_cur text; v_list text[]; s text;
begin
  select substring(c from 'pgrst\.db_schemas=(.*)$') into v_cur
  from pg_db_role_setting d join pg_roles r on r.oid = d.setrole, unnest(d.setconfig) c
  where r.rolname = 'authenticator' and c like 'pgrst.db_schemas=%' limit 1;
  v_list := coalesce(string_to_array(replace(v_cur, ' ', ''), ','), array['public','graphql_public']);
  foreach s in array array['tasks','food','student_card','events','media'] loop
    if not (s = any(v_list)) then v_list := v_list || s; end if;
  end loop;
  execute format('alter role authenticator set pgrst.db_schemas = %L', array_to_string(v_list, ', '));
  perform pg_notify('pgrst', 'reload config');
  perform pg_notify('pgrst', 'reload schema');
exception when others then
  raise notice 'Exposed schemas не выставлены автоматически (%). Добавьте tasks, food, student_card, events, media вручную: Project Settings → API → Exposed schemas.', sqlerrm;
end $$;
notify pgrst, 'reload schema';
