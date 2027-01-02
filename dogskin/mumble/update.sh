#!/usr/bin/env bash
# DOGSKIN Voice - updates the bridge and the DOGSKIN Mumble server on this VPS. Keys and settings stay as they are.
#   curl -fsSL https://raw.githubusercontent.com/crxytho-sketch/DOGSKIN-Voice/master/dogskin/mumble/update.sh | sudo bash
# Back to the one before:   ... | sudo BACK=1 bash
set -euo pipefail
URL="${URL:-https://raw.githubusercontent.com/crxytho-sketch/DOGSKIN-Voice/master/dogskin/mumble/dogskin_bridge.py}"
F="${F:-/opt/dogskin/bridge/dogskin_bridge.py}"
OLD="${F%.py}.before-update.py"
SRV_URL="${SRV_URL:-https://github.com/crxytho-sketch/DOGSKIN-Voice/releases/latest/download/DOGSKIN-Mumble-Server-linux-x64.tar.gz}"
M="${M:-/opt/dogskin/mumble-server/mumble-server}"
MOLD="$M.before-update"
ver() { sed -n 's/^VERSION = "\(.*\)"/\1/p' "$1" | head -n1; }
# restart <unit name pattern>...: every enabled one; BAD=1 when one does not come up
restart() {
  local s
  for s in $(systemctl list-unit-files --no-legend "$@" | awk '{print $1}'); do
    systemctl is-enabled --quiet "$s" || continue
    systemctl restart "$s"; sleep 2
    if systemctl is-active --quiet "$s"; then echo "✅ $s ทำงาน"; else echo "❌ $s ไม่ทำงาน (ดู: journalctl -u $s -n 30)"; BAD=1; fi
  done
}
# the program is running: put the new file beside it and swap the name
put() { install -m 755 "$1" "$M.new"; mv -f "$M.new" "$M"; }
BAD=0
[ "$(id -u)" = 0 ] || { echo "ต้องรันด้วย sudo"; exit 1; }
[ -f "$F" ] || { echo "❌ ไม่เจอตัวเชื่อมเสียงใน VPS นี้ ($F)"; exit 1; }
if [ "${BACK:-0}" = 1 ]; then
  [ -f "$OLD" ] || { echo "❌ ไม่มีตัวเก่าให้กลับไป"; exit 1; }
  install -m 644 "$OLD" "$F"; restart 'dogskin-bridge*.service'
  if [ -f "$MOLD" ]; then put "$MOLD"; restart mumble-server.service 'dogskin-mumble*.service'; fi
  echo "กลับไปใช้ตัวเก่าแล้ว ($(ver "$F"))"; exit "$BAD"
fi
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT

# ------------------------------------------------------------------ bridge
curl -fsSL -o "$TMP/bridge.py" "$URL"
python3 - "$TMP/bridge.py" <<'PY'
import sys
compile(open(sys.argv[1], encoding="utf-8").read(), "bridge", "exec")
PY
HAVE=$(ver "$F"); NEW=$(ver "$TMP/bridge.py")
if cmp -s "$TMP/bridge.py" "$F"; then
  echo "✅ ตัวเชื่อมเสียงเป็นตัวล่าสุดอยู่แล้ว ($HAVE)"
# a bridge that already knows calls but is not from this file has things we do not have here: do not throw it away
elif grep -q '"sp"' "$F" && [ "$(printf '%s\n' "$HAVE" 2.24.0 | sort -V | head -n1)" != 2.24.0 ] && [ "${FORCE:-0}" != 1 ]; then
  echo "⚠️ VPS นี้มีตัวเชื่อมเสียงรุ่น $HAVE ที่รองรับผลึกอยู่แล้ว ไม่ได้เปลี่ยนอะไร ส่งข้อความนี้ให้ Claude ดู"; exit 0
else
  cp -p "$F" "$OLD"
  install -m 644 "$TMP/bridge.py" "$F"
  echo "ตัวเชื่อมเสียง: อัปเดต $HAVE → $NEW"
  restart 'dogskin-bridge*.service'
  if [ "$BAD" = 1 ]; then
    echo "มีตัวที่ไม่ทำงาน กำลังกลับไปใช้ตัวเก่าให้"; install -m 644 "$OLD" "$F"; restart 'dogskin-bridge*.service'; exit 1
  fi
fi

# ------------------------------------------------------------------ Mumble server (DOGSKIN build only; a plain one is left alone)
if [ ! -f "$M" ]; then
  echo "ℹ️ VPS นี้ใช้ Mumble server ปกติ ไม่ได้เปลี่ยน"
elif ! curl -fsSL -o "$TMP/s.tgz" "$SRV_URL" || ! tar xzf "$TMP/s.tgz" -C "$TMP"; then
  echo "⚠️ โหลดเซิร์ฟเสียงตัวใหม่จาก GitHub ไม่ได้ ยังใช้ตัวเดิม ลองรันคำสั่งนี้อีกครั้งทีหลัง"; exit 1
else
  N="$TMP/dogskin-mumble-server/mumble-server"
  if cmp -s "$N" "$M"; then
    echo "✅ เซิร์ฟเสียงเป็นตัวล่าสุดอยู่แล้ว"
  elif [ ! -x "$N" ] || ldd "$N" | grep -q "not found"; then
    echo "⚠️ เซิร์ฟเสียงตัวใหม่ใช้กับ VPS นี้ไม่ได้ ยังใช้ตัวเดิม"; exit 1
  else
    echo "เซิร์ฟเสียง: กำลังเปลี่ยนเป็นตัวใหม่ (เสียงหลุดไม่กี่วินาที แล้วแอปต่อเอง)"
    cp -p "$M" "$MOLD"; put "$N"
    restart mumble-server.service 'dogskin-mumble*.service'
    if [ "$BAD" = 1 ]; then
      echo "มีตัวที่ไม่ทำงาน กำลังกลับไปใช้ตัวเก่าให้"; put "$MOLD"; restart mumble-server.service 'dogskin-mumble*.service'; exit 1
    fi
  fi
  if ! grep -q 'dogskin\.key' "$M"; then
    echo "⚠️ เซิร์ฟเสียงใน GitHub ยังเป็นรุ่นก่อน 2.27 (ยังไม่ได้ออกรุ่นจริง) ตัวกันสวมชื่อยังไม่ทำงาน ออกรุ่นแล้วรันคำสั่งนี้อีกครั้ง"; exit 0
  fi
fi
echo "เสร็จแล้ว"
