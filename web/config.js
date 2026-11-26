/* Конфигурация портала. Пустые supabaseUrl/supabaseAnonKey = ДЕМО-режим (тестовые данные, без сервера).
   Для рабочего режима заполните значения (или сгенерируйте файл: scripts/gen-config.sh).
   ВАЖНО: сюда допускается только publishable/anon ключ. service_role/secret — НИКОГДА. */
window.CP_CONFIG = {
  supabaseUrl: "https://ftflxmngdhozcejbwdzi.supabase.co",
  supabaseAnonKey: "sb_publishable_BIxGFe9iz6aOqnx4vv-qmA_o-AEBHq5",
  disabledMode: "hide"   // "hide" — скрывать отключённые модули, "show" — показывать неактивными
};
