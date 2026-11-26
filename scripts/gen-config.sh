#!/usr/bin/env bash
# Генерирует web/config.js из переменных окружения / .env
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f .env ] && set -a && . ./.env && set +a
: "${SUPABASE_URL:?SUPABASE_URL не задан}" "${SUPABASE_ANON_KEY:?SUPABASE_ANON_KEY не задан}"
case "$SUPABASE_ANON_KEY" in *service_role*|sb_secret_*) echo "Это секретный ключ — использовать нельзя" >&2; exit 1;; esac
cat > web/config.js <<JS
window.CP_CONFIG = {
  supabaseUrl: "${SUPABASE_URL}",
  supabaseAnonKey: "${SUPABASE_ANON_KEY}",
  disabledMode: "${DISABLED_MODE:-hide}"
};
JS
echo "web/config.js создан"
