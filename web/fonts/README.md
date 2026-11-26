# Шрифты

- `PFAdamantSansPro-XBold.ttf` — PF Adamant Sans Pro, начертание 700 (XBold). Используется для заголовков (`--font-head`).
  Покрытие: кириллица и латиница полностью; нет знаков ₽ и ✓ — они берутся из запасного шрифта автоматически.
- `Montserrat-Variable.ttf` — основной текст (`--font-body`), вариативный, 400–700. Положите файл с Google Fonts (OFL), иначе работает запасной вариант из `index.html` и системный sans-serif.

Для основного текста в PF Adamant нужны файлы Regular (400) и Medium/SemiBold (500–600). Если они будут, добавьте их в `@font-face` в `css/app.css` и поставьте `--font-body` на PF Adamant.
