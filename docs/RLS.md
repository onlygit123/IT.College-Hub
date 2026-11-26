# Схема платформенных таблиц и RLS

Миграция: `supabase/migrations/20261117000001_platform.sql`.

| Таблица | Чтение | Запись |
|---|---|---|
| `profiles` | свой профиль; admin — все | пользователь — только колонка `status` и только при `can_edit_status` (column-level grant + политика); остальное — admin/service |
| `modules` | все активные авторизованные | только admin |
| `platform_announcements` | опубликованные, не истёкшие | admin |
| `platform_support` | авторизованные | admin |
| `calendar_events` | общие + своей группы; teacher/staff/admin — все | admin |

- `anon` не имеет прав ни на одну таблицу; вход идёт через Auth.
- Роль берётся только из `public.profiles`, не из `user_metadata`.
- Деактивированный пользователь (`is_active=false`) теряет доступ ко всем политикам.
- Схемы `tasks … practice` созданы пустыми, прав у `anon/authenticated` нет; команда модуля сама выдаёт `usage`, создаёт таблицы с RLS и добавляет схему в Exposed schemas.
- Service role key хранится только на сервере/в Edge Functions. В APK/JS — только publishable/anon.
- Проверка: `supabase/tests/rls_check.sql`.
