#!/usr/bin/env bash
# DOGSKIN Voice - add another voice server on the same VPS, for a second Minecraft server.
#
#   curl -fsSL https://raw.githubusercontent.com/crxytho-sketch/DOGSKIN-Voice/master/dogskin/mumble/add-voice-server.sh | sudo bash
#
# Run install-mumble.sh first (it installs Mumble, the DOGSKIN Mumble build and the bridge).
# This adds voice server number N (default 2) next to it. Nothing of server 1 is changed.
#   Mumble  : port 64738 + (N-1)   ->  N=2: 64739  (TCP+UDP)
#   Bridge  : port 9060  + (N-1)   ->  N=2: 9061   (TCP)   own key: /opt/dogskin/bridge-key-N.txt
# Players of one Minecraft server never hear the other one.
# Options (environment variables):  VOICE_NUMBER=2   REMOVE=1 (stop and delete server N; keeps its files)
# Run it again any time (after updating the bridge too): keys and passwords are kept.
set -euo pipefail

N="${VOICE_NUMBER:-2}"
case "$N" in ''|*[!0-9]*) echo "VOICE_NUMBER ต้องเป็นตัวเลข 2 ขึ้นไป"; exit 1 ;; esac
if [ "$N" -lt 2 ] || [ "$N" -gt 9 ]; then echo "VOICE_NUMBER ต้องอยู่ระหว่าง 2 ถึง 9 (ชุดที่ 1 คือ install-mumble.sh)"; exit 1; fi
MPORT=$((64738 + N - 1))
BPORT=$((9060 + N - 1))
BASE=/opt/dogskin
KEYFILE="$BASE/bridge-key-$N.txt"
ADMINFILE="$BASE/voice-admins-$N.txt"
SUPWFILE="$BASE/mumble-superuser-password-$N.txt"
BRIDGE_SERVICE="dogskin-bridge-$N"
MUMBLE_SERVICE="dogskin-mumble-$N"

say() { printf '\n\033[1;33m==> %s\033[0m\n' "$*"; }
if [ "$(id -u)" -ne 0 ]; then echo "กรุณารันด้วย sudo  (Please run with sudo)"; exit 1; fi

if [ "${REMOVE:-0}" = "1" ]; then
  say "ปิดเซิร์ฟเสียงชุดที่ $N"
  systemctl disable --now "$MUMBLE_SERVICE" "$BRIDGE_SERVICE" 2>/dev/null || true
  rm -f "/etc/systemd/system/$MUMBLE_SERVICE.service" "/etc/systemd/system/$BRIDGE_SERVICE.service"
  systemctl daemon-reload
  echo "ปิดแล้ว (ไฟล์คีย์และฐานข้อมูลยังเก็บไว้ ถ้าเปิดใหม่จะได้คีย์เดิม)"
  exit 0
fi

# ------------------------------------------------------------------ what server 1 installed
if [ ! -f "$BASE/bridge/dogskin_bridge.py" ]; then
  echo "ยังไม่ได้ติดตั้งชุดที่ 1 - รัน install-mumble.sh ก่อน"; exit 1
fi
INI1=""
for f in /etc/mumble/mumble-server.ini /etc/mumble-server.ini; do
  [ -f "$f" ] && { INI1="$f"; break; }
done
if [ -z "$INI1" ]; then echo "หาไฟล์ตั้งค่า mumble-server.ini ของชุดที่ 1 ไม่เจอ"; exit 1; fi
if [ -x "$BASE/mumble-server/mumble-server" ]; then
  MBIN="$BASE/mumble-server/mumble-server"; ROUTED=1     # DOGSKIN build: only players in range hear you
else
  MBIN=$(command -v mumble-server || command -v murmurd || true); ROUTED=0
fi
if [ -z "$MBIN" ]; then echo "หาโปรแกรม mumble-server ไม่เจอ - รัน install-mumble.sh ก่อน"; exit 1; fi
MUSER=mumble-server
id "$MUSER" >/dev/null 2>&1 || MUSER=root
DATADIR=/var/lib/mumble-server
LOGDIR=/var/log/mumble-server
mkdir -p "$DATADIR" "$LOGDIR"
chown "$MUSER" "$DATADIR" "$LOGDIR" 2>/dev/null || true

for p in "$MPORT" "$BPORT"; do
  if ss -ltn 2>/dev/null | awk '{print $4}' | grep -qE "[:.]$p\$" && ! systemctl is-active --quiet "$MUMBLE_SERVICE" && ! systemctl is-active --quiet "$BRIDGE_SERVICE"; then
    echo "พอร์ต $p มีโปรแกรมอื่นใช้อยู่ - ลองใช้ VOICE_NUMBER=$((N + 1))"; exit 1
  fi
done

IP=$(curl -fsS -4 --max-time 5 https://api.ipify.org 2>/dev/null || hostname -I | awk '{print $1}')
PUBLIC_HOST="${DOGSKIN_HOST:-$IP}"

# ------------------------------------------------------------------ Mumble config for server N (copy of server 1)
INI="$(dirname "$INI1")/mumble-server-$N.ini"
say "ตั้งค่าเซิร์ฟเสียงชุดที่ $N ($INI)"
cp "$INI1" "$INI"
setini() {
  local key="$1" value="$2" esc
  esc=$(printf '%s' "$value" | sed -e 's/[\/&|\\]/\\&/g')
  if grep -qE "^[#;]?[[:space:]]*$key=" "$INI"; then
    sed -i -E "0,/^[#;]?[[:space:]]*$key=.*/s||$key=$esc|" "$INI"
  else
    printf '%s=%s\n' "$key" "$value" >> "$INI"
  fi
}
setini port "$MPORT"
setini database "$DATADIR/mumble-server-$N.sqlite"
setini logfile "$LOGDIR/mumble-server-$N.log"
setini pidfile ""
setini ice '""'            # the remote-control port of server 1 must not be opened twice
setini registerName "DOGSKIN @ $PUBLIC_HOST:$BPORT"
# never list server N on the public Mumble list under server 1's name
sed -i -E 's/^(registerHostname|registerPassword|registerUrl)=/;\1=/' "$INI"
sed -i -E 's/^(dbus|dbusservice)=/;\1=/' "$INI"
sed -i -E 's/^uname=/;uname=/' "$INI"   # runs as the mumble user already
chown "root:$MUSER" "$INI" 2>/dev/null || true
chmod 640 "$INI"

# SuperUser password (log in as "SuperUser" with Mumble on PC to kick / ban / make channels)
if [ ! -s "$SUPWFILE" ]; then
  od -An -N9 -tx1 /dev/urandom | tr -d ' \n' > "$SUPWFILE"
  chmod 600 "$SUPWFILE"
  systemctl stop "$MUMBLE_SERVICE" 2>/dev/null || true
  sudo -u "$MUSER" "$MBIN" -ini "$INI" -supw "$(cat "$SUPWFILE")" >/dev/null 2>&1 \
    || "$MBIN" -ini "$INI" -supw "$(cat "$SUPWFILE")" >/dev/null 2>&1 || true
  chown "$MUSER" "$DATADIR/mumble-server-$N.sqlite" 2>/dev/null || true
fi

# ------------------------------------------------------------------ bridge N (same program, own port and key)
if [ ! -s "$KEYFILE" ]; then
  od -An -N12 -tx1 /dev/urandom | tr -d ' \n' > "$KEYFILE"
fi
if [ ! -f "$ADMINFILE" ]; then
  cat > "$ADMINFILE" <<'ADM'
# ชื่อ Xbox ของแอดมินที่ฟังเสียงทุกคนได้จากห้องเสียง โดยไม่ต้องเข้าเกม (บรรทัดละชื่อ) - เซิร์ฟเสียงชุดนี้เท่านั้น
# แก้ไฟล์นี้แล้วมีผลเองภายใน 1 วินาที ไม่ต้องรีสตาร์ท
ADM
fi
chown dogskin:dogskin "$KEYFILE" "$ADMINFILE" "$SUPWFILE" 2>/dev/null || true
chmod 600 "$KEYFILE" "$SUPWFILE"
KEY=$(cat "$KEYFILE")

cat > "/etc/systemd/system/$BRIDGE_SERVICE.service" <<EOF
[Unit]
Description=DOGSKIN Bridge $N (Minecraft positions for voice server $N)
After=network-online.target
Wants=network-online.target

[Service]
User=dogskin
Environment=DOGSKIN_BRIDGE_PORT=$BPORT
Environment=DOGSKIN_BRIDGE_KEYFILE=$KEYFILE
Environment=DOGSKIN_VOICE_ADMINS=$ADMINFILE
ExecStart=/usr/bin/python3 $BASE/bridge/dogskin_bridge.py
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF

cat > "/etc/systemd/system/$MUMBLE_SERVICE.service" <<EOF
[Unit]
Description=DOGSKIN Voice server $N (Mumble, port $MPORT)
After=network-online.target $BRIDGE_SERVICE.service
Wants=network-online.target

[Service]
Type=simple
User=$MUSER
Environment=DOGSKIN_BRIDGE=127.0.0.1:$BPORT
ExecStart=$MBIN -fg -ini $INI
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable "$BRIDGE_SERVICE" "$MUMBLE_SERVICE" >/dev/null
systemctl restart "$BRIDGE_SERVICE"
systemctl restart "$MUMBLE_SERVICE"

# ------------------------------------------------------------------ firewall
say "เปิดพอร์ต $MPORT (TCP+UDP) และ $BPORT (TCP)"
if command -v ufw >/dev/null 2>&1 && ufw status | grep -q "Status: active"; then
  ufw allow "$MPORT/tcp" >/dev/null; ufw allow "$MPORT/udp" >/dev/null; ufw allow "$BPORT/tcp" >/dev/null
  echo "เปิดใน ufw แล้ว"
fi
if command -v iptables >/dev/null 2>&1 && iptables -S INPUT 2>/dev/null | grep -q -- "-j REJECT"; then
  iptables -I INPUT -p tcp --dport "$MPORT" -j ACCEPT || true
  iptables -I INPUT -p udp --dport "$MPORT" -j ACCEPT || true
  iptables -I INPUT -p tcp --dport "$BPORT" -j ACCEPT || true
  command -v netfilter-persistent >/dev/null 2>&1 && netfilter-persistent save >/dev/null 2>&1 || true
  echo "เปิดใน iptables แล้ว"
fi

sleep 2
ok() { systemctl is-active --quiet "$1" && echo "✅ ทำงาน" || echo "❌ ไม่ทำงาน (journalctl -u $1 -n 50)"; }
cat <<EOF

=====================================================================
  DOGSKIN Voice - เซิร์ฟเสียงชุดที่ $N  (สำหรับมายคราฟเซิร์ฟที่ $N)
=====================================================================
  Mumble server $N : $(ok "$MUMBLE_SERVICE")   พอร์ต $MPORT (TCP+UDP)   $( [ "$ROUTED" = 1 ] && echo "แบบ DOGSKIN" || echo "แบบปกติ")
  DOGSKIN Bridge $N: $(ok "$BRIDGE_SERVICE")   พอร์ต $BPORT (TCP)
  ชุดที่ 1 เดิม      : $(ok mumble-server) / $(ok dogskin-bridge)   (ไม่ได้แตะ)

  1) ถ้าผู้ให้บริการ VPS มี Firewall บนเว็บ ให้เปิด TCP+UDP $MPORT และ TCP $BPORT

  2) เข้าเกม "มายคราฟเซิร์ฟที่ $N" ด้วยบัญชี OP แล้วพิมพ์ครั้งเดียว (มีรหัสลับ ห้ามแคปส่งใคร):
       /dogskin:setup $IP $KEY $BPORT

  3) ผู้เล่นเซิร์ฟที่ $N: ในแอป Mumla / Mumble PC ใส่เซิร์ฟเวอร์ $IP พอร์ต $MPORT
     (ในไฟล์ DOGSKIN-Admin.html เปลี่ยนพอร์ตเป็น $MPORT ก่อนสร้างลิงก์แจก)

  รหัส SuperUser ชุดนี้: cat $SUPWFILE
  แอดมินที่ฟังได้ทุกคน : nano $ADMINFILE
  ดูสถานะ  : systemctl status $MUMBLE_SERVICE $BRIDGE_SERVICE
  รีสตาร์ท : sudo systemctl restart $BRIDGE_SERVICE $MUMBLE_SERVICE
  ปิดชุดนี้ : curl -fsSL https://raw.githubusercontent.com/crxytho-sketch/DOGSKIN-Voice/master/dogskin/mumble/add-voice-server.sh | sudo REMOVE=1 bash
=====================================================================
EOF
