#!/usr/bin/env bash
# DOGSKIN Voice (Mumble) - one-line installer for an Ubuntu / Debian VPS
#
#   curl -fsSL https://raw.githubusercontent.com/crxytho-sketch/DOGSKIN-Voice/master/dogskin/mumble/install-mumble.sh | sudo bash
#
# Installs:
#   - Mumble server (mumble-server package)        port 64738 TCP+UDP  (voice)
#   - DOGSKIN Bridge (positions from the add-on)   port 9060  TCP      (add-on + voice apps)
# Run it again any time to update. Your keys and passwords are kept.
# Options (environment variables):
#   DOGSKIN_REPO=owner/repo  DOGSKIN_BRANCH=master  MUMBLE_PORT=64738  BRIDGE_PORT=9060
#   MUMBLE_PASSWORD=...   (optional: password players need to join the voice server)
#   DOGSKIN_HOST=voice.example.com (optional: domain instead of the IP, shown to the apps)
set -euo pipefail

REPO="${DOGSKIN_REPO:-crxytho-sketch/DOGSKIN-Voice}"
BRANCH="${DOGSKIN_BRANCH:-master}"
MPORT="${MUMBLE_PORT:-64738}"
BPORT="${BRIDGE_PORT:-9060}"
BASE=/opt/dogskin
BRIDGE_DIR="$BASE/bridge"
KEYFILE="$BASE/bridge-key.txt"
SUPWFILE="$BASE/mumble-superuser-password.txt"
BRIDGE_SERVICE=dogskin-bridge

say() { printf '\n\033[1;33m==> %s\033[0m\n' "$*"; }

if [ "$(id -u)" -ne 0 ]; then
  echo "กรุณารันด้วย sudo  (Please run with sudo)"; exit 1
fi

say "ติดตั้ง Mumble server + Python"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq curl ca-certificates python3 >/dev/null
apt-get install -y -qq mumble-server >/dev/null

# ------------------------------------------------------------------ Mumble server config
INI=""
for f in /etc/mumble/mumble-server.ini /etc/mumble-server.ini; do
  [ -f "$f" ] && { INI="$f"; break; }
done
if [ -z "$INI" ]; then echo "หาไฟล์ตั้งค่า mumble-server.ini ไม่เจอ"; exit 1; fi
cp -n "$INI" "$INI.dogskin-backup" 2>/dev/null || true

# setini key value  -> replaces "key=..." or "#key=..." or ";key=...", or appends it
setini() {
  local key="$1" value="$2" esc
  esc=$(printf '%s' "$value" | sed -e 's/[\/&|\\]/\\&/g')
  if grep -qE "^[#;]?[[:space:]]*$key=" "$INI"; then
    sed -i -E "0,/^[#;]?[[:space:]]*$key=.*/s||$key=$esc|" "$INI"
  else
    printf '%s=%s\n' "$key" "$value" >> "$INI"
  fi
}

IP=$(curl -fsS -4 --max-time 5 https://api.ipify.org 2>/dev/null || hostname -I | awk '{print $1}')
PUBLIC_HOST="${DOGSKIN_HOST:-$IP}"

say "ตั้งค่า Mumble server ($INI)"
setini port "$MPORT"
setini users 100
# The root channel name tells the DOGSKIN apps / plugin where the bridge is: "DOGSKIN @ host:port"
setini registerName "DOGSKIN @ $PUBLIC_HOST:$BPORT"
setini welcometext '"<b>DOGSKIN Voice</b><br/>ชื่อในนี้ต้องตรงกับชื่อ Xbox แล้วเข้าเกมได้เลย"'
setini opusthreshold 0
setini bandwidth 96000
setini allowping true
setini rememberchannel false
# Xbox gamertags can contain spaces
setini username '[-=\\w\\[\\]\\{\\}\\(\\)\\@\\|\\. ]+'
if [ -n "${MUMBLE_PASSWORD:-}" ]; then setini serverpassword "$MUMBLE_PASSWORD"; fi

MBIN=$(command -v mumble-server || command -v murmurd || true)
MUSER=$(stat -c %U "$(dirname "$INI")" 2>/dev/null || echo root)
id mumble-server >/dev/null 2>&1 && MUSER=mumble-server

systemctl enable mumble-server >/dev/null 2>&1 || true
systemctl restart mumble-server

# SuperUser password (log in as "SuperUser" with Mumble on PC to kick / ban / make channels)
if [ ! -s "$SUPWFILE" ]; then
  mkdir -p "$BASE"
  od -An -N9 -tx1 /dev/urandom | tr -d ' \n' > "$SUPWFILE"
  chmod 600 "$SUPWFILE"
  if [ -n "$MBIN" ]; then
    systemctl stop mumble-server
    sudo -u "$MUSER" "$MBIN" -ini "$INI" -supw "$(cat "$SUPWFILE")" >/dev/null 2>&1 \
      || "$MBIN" -ini "$INI" -supw "$(cat "$SUPWFILE")" >/dev/null 2>&1 || true
    systemctl start mumble-server
  fi
fi

# ------------------------------------------------------------------ DOGSKIN Bridge
say "ดาวน์โหลด DOGSKIN Bridge จาก github.com/$REPO"
id dogskin >/dev/null 2>&1 || useradd --system --home "$BASE" --shell /usr/sbin/nologin dogskin
mkdir -p "$BRIDGE_DIR"
TMP=$(mktemp)
trap 'rm -f "$TMP"' EXIT
curl -fsSL -o "$TMP" "https://raw.githubusercontent.com/$REPO/$BRANCH/dogskin/mumble/dogskin_bridge.py"
python3 -m py_compile "$TMP"
install -m 644 "$TMP" "$BRIDGE_DIR/dogskin_bridge.py"

if [ ! -s "$KEYFILE" ]; then
  od -An -N12 -tx1 /dev/urandom | tr -d ' \n' > "$KEYFILE"
fi
chown -R dogskin:dogskin "$BASE"
chmod 600 "$KEYFILE" "$SUPWFILE" 2>/dev/null || true
KEY=$(cat "$KEYFILE")

cat > "/etc/systemd/system/$BRIDGE_SERVICE.service" <<EOF
[Unit]
Description=DOGSKIN Bridge (Minecraft positions for Mumble)
After=network-online.target
Wants=network-online.target

[Service]
User=dogskin
Environment=DOGSKIN_BRIDGE_PORT=$BPORT
Environment=DOGSKIN_BRIDGE_KEYFILE=$KEYFILE
ExecStart=/usr/bin/python3 $BRIDGE_DIR/dogskin_bridge.py
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable "$BRIDGE_SERVICE" >/dev/null
systemctl restart "$BRIDGE_SERVICE"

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
OWNER=${REPO%%/*}; NAME=${REPO#*/}
ok() { systemctl is-active --quiet "$1" && echo "✅ ทำงาน" || echo "❌ ไม่ทำงาน (journalctl -u $1 -n 50)"; }

cat <<EOF

=====================================================================
  DOGSKIN Voice (Mumble)
=====================================================================
  Mumble server   : $(ok mumble-server)   พอร์ต $MPORT (TCP+UDP)
  DOGSKIN Bridge  : $(ok $BRIDGE_SERVICE)   พอร์ต $BPORT (TCP)
  IP เครื่องนี้     : $IP

  1) ถ้าผู้ให้บริการ VPS มี Firewall บนเว็บ ให้เปิด
       TCP+UDP $MPORT  และ  TCP $BPORT

  2) เข้าเกมด้วยบัญชี OP แล้วพิมพ์ครั้งเดียว (มีรหัสลับ ห้ามแคปส่งใคร):
       /dogskin:setup $IP $KEY $BPORT

  3) หน้าแอดมิน (ใส่ชื่อเซิร์ฟ/ที่อยู่เซิร์ฟเกม แล้วได้ลิงก์แจกผู้เล่น):
       https://$OWNER.github.io/$NAME/admin.html#voice=$IP:$MPORT

  รหัส SuperUser ของ Mumble (ไว้เตะ/แบนคน): cat $SUPWFILE
  ดูสถานะ  : systemctl status mumble-server $BRIDGE_SERVICE
  อัปเดต   : รันคำสั่งติดตั้งเดิมซ้ำ (รหัสเดิมยังอยู่)
  เปลี่ยนรหัสลับ: rm $KEYFILE แล้วรันติดตั้งซ้ำ + /dogskin:setup ใหม่
=====================================================================
EOF
