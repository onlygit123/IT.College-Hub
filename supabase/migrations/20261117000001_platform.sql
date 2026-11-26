-- College Platform: платформенные таблицы, RLS и схемы модулей (ТЗ 8).
-- Принадлежит команде платформы. Бизнес-таблицы модулей живут в своих схемах.

-- ===== вспомогательные функции =====
create or replace function public.set_updated_at() returns trigger
language plpgsql as $$ begin new.updated_at = now(); return new; end $$;

-- ===== profiles =====
create table public.profiles (
  id              uuid primary key references auth.users(id) on delete cascade,
  display_name    text not null,
  group_name      text,
  role            text not null default 'student' check (role in ('student','teacher','staff','admin')),
  is_active       boolean not null default true,
  -- поля, нужные карточке профиля (ТЗ 3.3)
  status          text check (char_length(status) <= 80),
  course          smallint check (course between 1 and 6),
  department      text,
  specialty       text,
  can_edit_status boolean not null default false,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create trigger profiles_updated before update on public.profiles for each row execute function public.set_updated_at();

-- Роль/админство для политик. SECURITY DEFINER — чтобы политики не рекурсировали на profiles.
create or replace function public.current_user_role() returns text
language sql stable security definer set search_path = public as
$$ select role from public.profiles where id = auth.uid() and is_active $$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as
$$ select coalesce((select role = 'admin' from public.profiles where id = auth.uid() and is_active), false) $$;

create or replace function public.current_user_group() returns text
language sql stable security definer set search_path = public as
$$ select group_name from public.profiles where id = auth.uid() and is_active $$;

-- Профиль создаётся при появлении учётной записи. Роль НЕ берётся из user_metadata (его может задать сам пользователь).
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(nullif(new.raw_user_meta_data->>'display_name',''), split_part(new.email,'@',1)));
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- ===== modules (реестр) =====
create table public.modules (
  id                  text primary key check (id ~ '^[a-z0-9-]+$'),
  name                text not null,
  description         text not null default '',
  icon_path           text,
  route_path          text not null check (route_path ~ '^/modules/[a-z0-9-]+/' and route_path !~ '\.\.' and route_path !~ '//'),
  is_enabled          boolean not null default true,
  display_order       integer not null default 0,
  allowed_roles       jsonb not null default '["student","teacher"]'::jsonb,
  min_hub_version     text not null default '1.0.0',
  module_version      text not null default '1.0.0',
  maintenance_message text,
  updated_at          timestamptz not null default now()
);
create trigger modules_updated before update on public.modules for each row execute function public.set_updated_at();

-- ===== опциональные таблицы =====
create table public.platform_announcements (
  id           uuid primary key default gen_random_uuid(),
  title        text not null,
  body         text,
  url          text check (url is null or url ~ '^https://'),
  image_path   text check (image_path is null or image_path ~ '^https://'),
  is_published boolean not null default false,
  published_at timestamptz not null default now(),
  expires_at   timestamptz
);

create table public.platform_support (
  id            uuid primary key default gen_random_uuid(),
  title         text not null default 'Служба поддержки',
  body          text,
  contact_email text,
  contact_phone text,
  office_hours  text,
  support_url   text check (support_url is null or support_url ~ '^https://')
);

-- События календаря платформы. Данные других модулей сюда попадают ТОЛЬКО через согласованный API/Edge Function.
create table public.calendar_events (
  id          uuid primary key default gen_random_uuid(),
  title       text not null,
  starts_at   timestamptz not null,
  ends_at     timestamptz,
  color       text check (color is null or color ~ '^#[0-9A-Fa-f]{6}$'),
  location    text,
  description text,
  group_name  text,                 -- null = событие для всех
  source      text not null default 'platform',
  check (ends_at is null or ends_at >= starts_at)
);
create index calendar_events_starts_idx on public.calendar_events (starts_at);

-- ===== RLS =====
alter table public.profiles               enable row level security;
alter table public.modules                enable row level security;
alter table public.platform_announcements enable row level security;
alter table public.platform_support       enable row level security;
alter table public.calendar_events        enable row level security;

-- Права на уровне ролей: anon не видит ничего; authenticated — чтение, правка профиля только поле status.
revoke all on public.profiles, public.modules, public.platform_announcements, public.platform_support, public.calendar_events from anon, authenticated;
grant select on public.profiles, public.modules, public.platform_announcements, public.platform_support, public.calendar_events to authenticated;
grant update (status) on public.profiles to authenticated;
grant execute on function public.current_user_role(), public.is_admin(), public.current_user_group() to authenticated;

-- profiles: студент читает только собственный закрытый профиль
create policy profiles_select_own   on public.profiles for select to authenticated using (id = auth.uid());
create policy profiles_select_admin on public.profiles for select to authenticated using (public.is_admin());
create policy profiles_update_status on public.profiles for update to authenticated
  using (id = auth.uid() and can_edit_status and is_active) with check (id = auth.uid() and can_edit_status and is_active);
-- (колонки role/group_name/is_active/can_edit_status пользователю недоступны на запись — grant только на status)

-- modules: читают все авторизованные; изменять обычный пользователь не может (политик на запись нет)
create policy modules_select on public.modules for select to authenticated using (public.current_user_role() is not null);

-- объявления: только опубликованные и не истёкшие
create policy ann_select on public.platform_announcements for select to authenticated
  using (is_published and published_at <= now() and (expires_at is null or expires_at > now()) and public.current_user_role() is not null);
create policy support_select on public.platform_support for select to authenticated using (public.current_user_role() is not null);

-- календарь: общие события + события своей группы; преподаватели/сотрудники/админы видят все
create policy cal_select on public.calendar_events for select to authenticated using (
  public.current_user_role() is not null and (
    group_name is null or group_name = public.current_user_group() or public.current_user_role() in ('teacher','staff','admin'))
);

-- Администрирование контента (запись) — только роль admin, через клиентский API или Dashboard/service role
grant insert, update, delete on public.modules, public.platform_announcements, public.platform_support, public.calendar_events to authenticated;
create policy modules_admin on public.modules for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy ann_admin     on public.platform_announcements for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy support_admin on public.platform_support for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy cal_admin     on public.calendar_events for all to authenticated using (public.is_admin()) with check (public.is_admin());
-- admin видит также неопубликованные объявления
create policy ann_select_admin on public.platform_announcements for select to authenticated using (public.is_admin());

-- ===== схемы модулей (владелец — команда модуля; свои таблицы, миграции и RLS) =====
do $$
declare s text;
begin
  foreach s in array array['tasks','booking','food','events','student_card','chat','sport','media','practice'] loop
    execute format('create schema if not exists %I', s);
    execute format('revoke all on schema %I from public, anon, authenticated', s);
  end loop;
end $$;
comment on schema tasks        is 'Команда 1 — Задачник';
comment on schema booking      is 'Команда 2 — Бронь Кабинки';
comment on schema food         is 'Команда 3 — Кампус Фуд';
comment on schema events       is 'Команда 4 — Хакатон Хаб';
comment on schema student_card is 'Команда 5 — Электронный студенческий';
comment on schema chat         is 'Команда 6 — Студ Чат';
comment on schema sport        is 'Команда 7 — ИТ.Спорт';
comment on schema media        is 'Команда 8 — Медиа центр';
comment on schema practice     is 'Команда 9 — Практика Контроль';
-- Чтобы схема стала доступна через клиентский API, команда модуля сама: grant usage on schema X to authenticated;
-- и добавляет её в Settings → API → Exposed schemas. Все её таблицы обязаны иметь RLS.
