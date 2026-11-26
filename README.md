# College Platform

Центральное Android-приложение-хаб (ТЗ v2.0 от 17.11.2026): нативная оболочка на Kotlin + веб-портал в WebView + Supabase.
Тёмная дизайн-система по референсам IT.Team (без копирования логотипов/контента), девять подключаемых веб-модулей.

```
android/    Kotlin-проект (minSdk 26, WebView, allowlist, файлы/камера/GPS, офлайн-экран)
web/        Веб-портал (статика, без сборки): главная, календарь, каталог, профиль, вход
web/modules/<id>/   модули + module.json (tasks, food, events, student-card, media — рабочие; booking, chat, sport, practice — заглушки)
supabase/   Миграции (1: платформа; 2: единая БД модулей + кошелёк Шабурят + Storage), seed, тесты RLS
docs/       Архитектура, домены/маршруты, RLS, контракт модуля, протокол тестов, открытые вопросы
scripts/    gen-config.sh, serve-local.sh
```

## Быстрый старт (демо, без сервера)
```bash
./scripts/serve-local.sh          # http://localhost:8765/
```
Пустой `web/config.js` = демо-режим с тестовыми данными (баннер на главной). Входы: `student@demo.college / student123`, `teacher@demo.college / teacher123`.
Демо-новости помечены «демо»; в рабочем режиме выдуманных данных нет — пустые секции скрываются/показывают пустое состояние.


## Запуск на реальном телефоне через Android Studio (TECNO и другие устройства)

Кнопка **Run** собирает и устанавливает APK, но сама по себе не запускает веб-сервер из папки `web/`. Для локального демо выполните следующие шаги на компьютере Windows:

1. Откройте папку проекта и дважды нажмите `scripts/serve-local-windows.bat`. Окно сервера оставьте открытым. Если Windows не знает команду `py`, установите Python или запустите из терминала в папке `web`: `python -m http.server 8765 --bind 127.0.0.1`.
2. Подключите телефон по USB, включите «Отладку по USB» и подтвердите запрос на телефоне.
3. В Android Studio откройте Terminal и выполните `adb reverse tcp:8765 tcp:8765`. Если команда `adb` не найдена, выполните её по полному пути из Android SDK, например: `& "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe" reverse tcp:8765 tcp:8765`.
4. Нажмите **Run**. В debug-сборке портал открывается по `http://127.0.0.1:8765/`; Для эмулятора используется адрес `10.0.2.2` (это специальный адрес компьютера-хоста). Для физического телефона используйте `127.0.0.1` вместе с `adb reverse tcp:8765 tcp:8765`.
5. Должен появиться экран входа College Platform. Для демо-режима тестовые учётные записи: `student@demo.college` / `student123` или `teacher@demo.college` / `teacher123`.

Эта настройка предназначена только для отладки. В `src/main` и release-сборке HTTP по-прежнему запрещён; для рабочего релиза нужно опубликовать `web/` на HTTPS-домене и передать домен через `portalUrl` и `trustedHosts`.

## Запуск в Android Emulator (без телефона)

1. В Android Studio откройте **Tools → Device Manager → Create Device**. Выберите телефон Pixel, затем скачайте системный образ (например, API 35) и завершите создание AVD.
2. Запустите эмулятор из Device Manager.
3. Запустите `scripts/serve-local-windows.bat` и оставьте окно сервера открытым. На компьютере проверьте `http://127.0.0.1:8765/`.
4. В `android/gradle.properties` для эмулятора должен быть `debugPortalUrl=http://10.0.2.2:8765/`. В этой сборке значение уже настроено.
5. Откройте в Android Studio папку `college-platform/android`, выберите эмулятор и нажмите **Run**. `adb reverse` для эмулятора не нужен.
6. Для демо-входа используйте `student@demo.college` / `student123` либо `teacher@demo.college` / `teacher123`.

Важно: интегрированы пять приложений (tasks, food, events, student-card, media); остальные четыре карточки пока заглушки. Список изменений — `docs/CHANGELOG.md`.

## Рабочий режим (Supabase)
1. Создайте проект Supabase. В SQL Editor выполните по порядку: `supabase/migrations/20261117000001_platform.sql`, `supabase/seed.sql`, `supabase/migrations/20261121000002_unify_modules.sql`. Затем Settings → API → Exposed schemas: добавьте `tasks, food, student_card, events, media` (если SQL не смог сделать это сам) и создайте приватный бакет Storage `media-orders` (10 МБ), если он не создался.
2. Authentication → отключите открытую регистрацию (Sign ups). Создайте тестовых пользователей и выполните `supabase/test_accounts.sql`.
3. `cp .env.example .env`, впишите `SUPABASE_URL` и **publishable/anon** ключ, затем `./scripts/gen-config.sh`.
4. Опубликуйте содержимое `web/` на одном HTTPS-домене (портал — `/`, модули — `/modules/<id>/`).
5. Проверьте RLS по `supabase/tests/rls_check.sql` (T-11).

## Сборка APK
Нужны Android Studio / SDK 34 и JDK 17.
```bash
cd android
cp local.properties.example local.properties        # sdk.dir=...
# домен и доверенные хосты — в gradle.properties или флагами:
./gradlew assembleDebug                                                   # эмулятор: http://10.0.2.2:8765/ (только debug)
./gradlew assembleRelease -PportalUrl=https://college.example/ -PtrustedHosts=college.example
```
Подпись релиза: ключи `RELEASE_STORE_FILE/…` в `local.properties` (не коммитить). APK: `app/build/outputs/apk/`.
Отладка WebView: в debug включён `chrome://inspect`.

## Безопасность (кратко)
HTTPS-only (cleartext запрещён, в debug исключение только для 10.0.2.2), mixed content блокируется, ошибка SSL — загрузка отменяется,
allowlist схемы/домена/пути на каждую навигацию, внешние ссылки — только системный браузер по https, нет `addJavascriptInterface`,
камера/GPS/файлы — только доверенный origin + runtime-разрешение (GPS ещё и whitelist модулей + диалог подтверждения),
в APK/JS только anon-ключ, на всех таблицах RLS. Подробнее — `docs/`.

## Известные ограничения / что нужно сделать до сдачи
- **APK не собран в среде генерации** (нет Android SDK и сети) — проект проверен только в части веб-портала (Chromium) и синтаксиса JS; первую сборку выполните в Android Studio.
- Шрифт Montserrat нужно положить в `web/fonts/` (см. `web/fonts/README.md`); пока используется Google Fonts → системный sans-serif.
- Домен `platform.example` — заглушка; утверждается ответственным за платформу.
- Горизонтальная лента участников (ТЗ 3.4) не реализована: блок опциональный и требует утверждённого справочника.
- Индикаторы «новое/непрочитано» не выводятся: нет реального источника данных (ТЗ 3.5).
- Календарь читает платформенную таблицу `calendar_events`; интеграция с «Хакатон Хаб»/расписанием — только через согласованный API (ТЗ 4.3).
- Протокол проверки на реальных планшетах (T-01…T-14) — шаблон в `docs/TEST_PROTOCOL.md`, результатов нет.
- Совместимость с Android 8: JS ограничен ES2015 без async/await, CSS без flex-gap/`inset`/`aspect-ratio`; фактическую версию WebView нужно зафиксировать на каждом планшете.
