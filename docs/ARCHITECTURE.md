# Архитектура

| Уровень | Реализация |
|---|---|
| Android-оболочка | `android/` — Kotlin, один WebView, `UrlPolicy` (allowlist), `MainActivity` (назад, ошибки, разрешения, скачивание) |
| Портал | `web/` — статика, hash-маршруты `#/home #/calendar #/services #/profile`; Supabase через REST (GoTrue + PostgREST) без внешних библиотек |
| Реестр модулей | таблица `public.modules` → каталог без выпуска нового APK |
| Auth/DB | Supabase Auth, PostgreSQL, RLS |

## Единый origin и сессия
Портал и модули — один HTTPS-домен, сессия в `localStorage` (`cp.session`) общая. Модули на других доменах требуют отдельной SSO-схемы (вне MVP); токены в URL запрещены.

## Доверенные домены и маршруты (утверждаются ответственным за платформу)
Список хостов — `android/gradle.properties` (`trustedHosts`) и `UrlPolicy`. Разрешённые пути на хосте: `/`, `/index.html`, `/css/`, `/js/`, `/fonts/`, `/icon.svg`, `/config.js`, `/modules/`.

| Маршрут | Сервис |
|---|---|
| `https://platform.example/` | портал |
| `/modules/tasks/` | Задачник |
| `/modules/booking/` | Бронь Кабинки |
| `/modules/food/` | Кампус Фуд |
| `/modules/events/` | Хакатон Хаб |
| `/modules/student-card/` | Электронный студенческий |
| `/modules/chat/` | Студ Чат |
| `/modules/sport/` | ИТ.Спорт |
| `/modules/media/` | Медиа центр (название уточняется: «Библиотека 24»?) |
| `/modules/practice/` | Практика Контроль |

## Версия хаба
APK добавляет в User-Agent `CollegePlatform/<versionName>`; портал сравнивает с `modules.min_hub_version`.

## Состояния модуля (ТЗ 5.3)
Активен → открывается; `maintenance_message` → карточка видна, запуск заблокирован с сообщением; `is_enabled=false` → скрыта (`disabledMode: "hide"`) или неактивна (`"show"`); версия хаба ниже минимальной → предупреждение; нет сети → баннер + кнопка «Повторить», каталог из кэша (`cp.modules`).

## Back-навигация
Системная «Назад» → история WebView (внутри модуля, затем возврат в хаб); в корне — двойное нажатие для выхода. Поверх модулей — круглая кнопка «На главную».
