# Этап 4: проверка Android-оболочки и клиентского кода

## Секреты
Скан всего `web/` (service_role, sb_secret, JWT `eyJ…`): совпадений нет. В клиенте только `sb_publishable_…` в `config.js`
(строка «service_role — НИКОГДА» — комментарий). Storage вызывается тем же publishable-ключом + JWT пользователя.

## Совместимость с оболочкой (MainActivity.kt, UrlPolicy.kt, network_security_config.xml)
Совместимо, без правок кода оболочки:
- Все ресурсы модулей лежат в `/modules/`, `/config.js`, `/fonts/` — это allowlist `UrlPolicy`; ссылка в хаб — `/` и `/#/services`.
- fetch/XHR к Supabase (REST/Storage) не проверяются `UrlPolicy` (проверяется только навигация) — работает.
- Release: cleartext запрещён (`network_security_config.xml`), debug-исключения (127.0.0.1, 10.0.2.2) лежат только в `src/debug`.
  `mixedContent=NEVER`, ошибка SSL → `cancel()`, `allowFileAccess=false`, один origin.
- Вложения заказов (media): подписанная ссылка Storage (300 с) открывается во внешнем браузере. В WebView
  (UA содержит `CollegePlatform/`) используется `location.assign` → `shouldOverrideUrlLoading` → `openExternally`.
  JS-клик по `target=_blank` без жеста в WebView блокируется, поэтому он только для обычных браузеров.
- `alert/confirm/prompt` в клиенте не используются (WebChromeClient их не обрабатывает): в media — встроенный диалог.
- Выбор файла: `onShowFileChooser` работает; лимит оболочки 20 МБ, лимит сервера и клиента 10 МБ.

## Рекомендации (не менялись, решение за командой)
1. `gradle.properties`: `portalUrl`/`trustedHosts` = `platform.example` — заменить на боевой домен; убрать `10.0.2.2` из release-`trustedHosts`.
2. `capture="user"` (фото на документы) оболочка не учитывает: откроется обычный выбор файла. Для прямого запуска камеры
   нужен `ACTION_IMAGE_CAPTURE` + FileProvider в `onShowFileChooser` при `params.isCaptureEnabled`.
3. Хаб `index.html` подключает Montserrat с fonts.googleapis.com — без сети/блокировке работает запасной шрифт; положить `fonts/Montserrat-Variable.ttf`.
4. `works_in_android8_webview` во всех `module.json` оставлен `false`: ставить `true` только после прогона на устройстве/эмуляторе Android 8.
5. PWA (`manifest.json`, `sw.js`) события не перенесены: пути вне allowlist, в WebView не нужны.

## Исправлено попутно
- `web/css/app.css`: `.week .d b` без `min()`/`aspect-ratio` (фиксированные 40/30/26 px).
- `web/modules/student-card/styles.css`: `gap` во flex заменён отступами (история операций).
