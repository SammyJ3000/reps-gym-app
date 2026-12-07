#!/bin/sh
# Checks ipod/gym.lua against Rockbox Lua limits before it goes on the iPod.
#   sh scripts/check_gym_lua.sh
# 1. syntax  2. no decimal literals (Rockbox Lua is whole numbers only)  3. no function over 30 upvalues
set -e
F="$(dirname "$0")/../ipod/gym.lua"
luac -p "$F"
FLOATS=$(luac -l -l -p "$F" | awk '$2=="F"' | wc -l | tr -d ' ')
[ "$FLOATS" -eq 0 ] || { echo "FAIL: $FLOATS decimal constants (Rockbox Lua has no floats)"; luac -l -l -p "$F" | awk '$2=="F"'; exit 1; }
MAX=$(luac -l -l -p "$F" | awk '/^upvalues \(/{n=$2; gsub(/[()]/,"",n); if (n+0>m) m=n+0} END{print m+0}')
[ "$MAX" -le 30 ] || { echo "FAIL: a function has $MAX upvalues (Rockbox limit 30)"; exit 1; }
echo "gym.lua OK (max upvalues $MAX)"
