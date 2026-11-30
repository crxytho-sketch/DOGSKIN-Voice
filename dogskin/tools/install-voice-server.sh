#!/usr/bin/env bash
# DOGSKIN Voice - one-line installer for the voice server (Ubuntu / Debian VPS)
#
#   curl -fsSL https://raw.githubusercontent.com/crxytho-sketch/DOGSKIN-Voice/master/dogskin/tools/install-voice-server.sh | sudo bash
#
# Run it again any time to update to the newest release (your secret key is kept).
# Options (environment variables): DOGSKIN_REPO=owner/repo  DOGSKIN_PORT=9050
set -euo pipefail

REPO="${DOGSKIN_REPO:-crxytho-sketch/DOGSKIN-Voice}"
PORT="${DOGSKIN_PORT:-9050}"
BASE=/opt/dogskin
APP="$BASE/app"
KEYFILE="$BASE/server-key.txt"
SERVICE=dogskin-voice

say() { printf '\n\033[1;33m==> %s\033[0m\n' "$*"; }

if [ "$(id -u)" -ne 0 ]; then
  echo "กรุณารันด้วย sudo  (Please run with sudo)"; exit 1
fi

case "$(uname -m)" in
  x86_64|amd64) ARCH=x64 ;;
  aarch64|arm64) ARCH=arm64 ;;
  *) echo "เครื่องนี้ไม่รองรับ: $(uname -m)"; exit 1 ;;
esac

say "ติดตั้งโปรแกรมที่จำเป็น"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq curl unzip ca-certificates >/dev/null
apt-get install -y -qq libicu-dev >/dev/null 2>&1 || true

say "ดาวน์โหลด DOGSKIN Server ($ARCH) จาก github.com/$REPO"
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
curl -fsSL -o "$TMP/server.zip" "https://github.com/$REPO/releases/latest/download/DOGSKIN-Server-Linux-$ARCH.zip"
unzip -q "$TMP/server.zip" -d "$TMP/x"

id dogskin >/dev/null 2>&1 || useradd --system --home "$BASE" --shell /usr/sbin/nologin dogskin
mkdir -p "$APP"
systemctl stop "$SERVICE" >/dev/null 2>&1 || true
cp -a "$TMP/x/DOGSKIN-Server-Linux-$ARCH/." "$APP/"
chmod +x "$APP/dogskin-server"

if [ ! -s "$KEYFILE" ]; then
  od -An -N12 -tx1 /dev/urandom | tr -d ' \n' > "$KEYFILE"
fi
chmod 600 "$KEYFILE"
KEY=$(cat "$KEYFILE")
chown -R dogskin:dogskin "$BASE"

say "ตั้งค่าให้เซิร์ฟเวอร์เสียงเปิดเองตลอด (systemd)"
cat > "/etc/systemd/system/$SERVICE.service" <<EOF
[Unit]
Description=DOGSKIN Voice server
After=network-online.target
Wants=network-online.target

[Service]
User=dogskin
WorkingDirectory=$APP
ExecStart=$APP/dogskin-server --server-key $KEY --transport-host 0.0.0.0 --transport-port $PORT --voice-port $PORT --language th-TH --disable-commands --disable-ansi --disable-color
Restart=always
RestartSec=5
Environment=COLUMNS=120

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable --now "$SERVICE" >/dev/null

say "เปิดพอร์ต $PORT"
if command -v ufw >/dev/null 2>&1 && ufw status | grep -q "Status: active"; then
  ufw allow "$PORT/udp" >/dev/null
  ufw allow "$PORT/tcp" >/dev/null
  echo "เปิด $PORT/udp และ $PORT/tcp ใน ufw แล้ว"
fi
if command -v iptables >/dev/null 2>&1 && iptables -S INPUT 2>/dev/null | grep -q -- "-j REJECT"; then
  iptables -I INPUT -p udp --dport "$PORT" -j ACCEPT || true
  iptables -I INPUT -p tcp --dport "$PORT" -j ACCEPT || true
  command -v netfilter-persistent >/dev/null 2>&1 && netfilter-persistent save >/dev/null 2>&1 || true
  echo "เปิด $PORT ใน iptables แล้ว"
fi

sleep 4
IP=$(curl -fsS -4 --max-time 5 https://api.ipify.org 2>/dev/null || hostname -I | awk '{print $1}')
OWNER=${REPO%%/*}; NAME=${REPO#*/}

if systemctl is-active --quiet "$SERVICE"; then STATUS="✅ กำลังทำงาน"; else STATUS="❌ ไม่ทำงาน (ดู: journalctl -u $SERVICE -n 50)"; fi

cat <<EOF

=====================================================================
  DOGSKIN Voice server  $STATUS
=====================================================================
  IP ของเครื่องนี้ : $IP
  พอร์ต          : $PORT  (UDP = เสียงผู้เล่น, TCP = แอดออนเชื่อมต่อ)
  รหัสลับ         : $KEY

  1) ถ้าผู้ให้บริการ VPS มี Firewall บนเว็บ ให้เปิด  UDP $PORT  และ  TCP $PORT

  2) เข้าเกมด้วยบัญชี OP แล้วพิมพ์ครั้งเดียว:
       /dogskin:setup $IP $KEY $PORT

  3) ลิงก์เข้าห้องเสียงสำหรับแจกผู้เล่น:
       https://$OWNER.github.io/$NAME/join.html#$IP:$PORT/DOGSKIN

  ดูสถานะ   : systemctl status $SERVICE
  ดู log     : journalctl -u $SERVICE -f
  อัปเดต    : รันคำสั่งติดตั้งเดิมซ้ำ (รหัสลับยังเหมือนเดิม)
=====================================================================
EOF
