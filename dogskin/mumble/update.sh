#!/usr/bin/env bash
# DOGSKIN Voice - updates the bridge of every voice server on this VPS. Keys and settings stay as they are.
#   curl -fsSL https://raw.githubusercontent.com/crxytho-sketch/DOGSKIN-Voice/master/dogskin/mumble/update.sh | sudo bash
# Back to the one before:   ... | sudo BACK=1 bash
set -euo pipefail
URL="${URL:-https://raw.githubusercontent.com/crxytho-sketch/DOGSKIN-Voice/master/dogskin/mumble/dogskin_bridge.py}"
F="${F:-/opt/dogskin/bridge/dogskin_bridge.py}"
OLD="${F%.py}.before-update.py"
ver() { sed -n 's/^VERSION = "\(.*\)"/\1/p' "$1" | head -n1; }
restart() {
  local s
  for s in $(systemctl list-unit-files --no-legend 'dogskin-bridge*.service' | awk '{print $1}'); do
    systemctl is-enabled --quiet "$s" || continue
    systemctl restart "$s"; sleep 2
    if systemctl is-active --quiet "$s"; then echo "✅ $s ทำงาน"; else echo "❌ $s ไม่ทำงาน (ดู: journalctl -u $s -n 30)"; BAD=1; fi
  done
}
BAD=0
[ "$(id -u)" = 0 ] || { echo "ต้องรันด้วย sudo"; exit 1; }
[ -f "$F" ] || { echo "❌ ไม่เจอตัวเชื่อมเสียงใน VPS นี้ ($F)"; exit 1; }
if [ "${BACK:-0}" = 1 ]; then
  [ -f "$OLD" ] || { echo "❌ ไม่มีตัวเก่าให้กลับไป"; exit 1; }
  install -m 644 "$OLD" "$F"; restart; echo "กลับไปใช้ตัวเก่าแล้ว ($(ver "$F"))"; exit "$BAD"
fi
TMP=$(mktemp); trap 'rm -f "$TMP"' EXIT
curl -fsSL -o "$TMP" "$URL"
python3 - "$TMP" <<'PY'
import sys
compile(open(sys.argv[1], encoding="utf-8").read(), "bridge", "exec")
PY
HAVE=$(ver "$F"); NEW=$(ver "$TMP")
if cmp -s "$TMP" "$F"; then echo "✅ เป็นตัวล่าสุดอยู่แล้ว ($HAVE)"; exit 0; fi
# a bridge that already knows calls but is not from this file has things we do not have here: do not throw it away
if grep -q '"sp"' "$F" && [ "$(printf '%s\n' "$HAVE" 2.24.0 | sort -V | head -n1)" != 2.24.0 ] && [ "${FORCE:-0}" != 1 ]; then
  echo "⚠️ VPS นี้มีตัวเชื่อมเสียงรุ่น $HAVE ที่รองรับผลึกอยู่แล้ว ไม่ได้เปลี่ยนอะไร ส่งข้อความนี้ให้ Claude ดู"; exit 0
fi
cp -p "$F" "$OLD"
install -m 644 "$TMP" "$F"
echo "อัปเดต $HAVE → $NEW"
restart
if [ "$BAD" = 1 ]; then
  echo "มีตัวที่ไม่ทำงาน กำลังกลับไปใช้ตัวเก่าให้"; install -m 644 "$OLD" "$F"; BAD=0; restart; exit 1
fi
echo "เสร็จแล้ว ผลึกสื่อสารใช้เสียงได้"
