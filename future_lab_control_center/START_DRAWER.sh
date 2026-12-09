#!/bin/bash
# ============================================================
# START_DRAWER.sh — Sobe o lab e abre o painel do Drawer Picking
#
# Faz exatamente a mesma inicialização do START_LAB.sh (Docker,
# agente do host, backend :8000, frontend :3000), mas no final
# abre http://localhost:3000/drawer em vez do painel geral.
#
# Uso:  ./START_DRAWER.sh            (start)
#       ./START_DRAWER.sh --reset    (derruba e sobe tudo)
#       ./START_DRAWER.sh --check    (somente diagnóstico)
# ============================================================
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
export LAB_URL="http://localhost:3000/drawer"
exec bash "$DIR/START_LAB.sh" "$@"
