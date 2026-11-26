#!/usr/bin/env bash
# Локальный запуск портала (демо-режим без Supabase): http://localhost:8765/
cd "$(dirname "$0")/../web" && python3 -m http.server 8765
