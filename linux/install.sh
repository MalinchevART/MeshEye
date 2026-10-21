#!/usr/bin/env bash
# ==========================================================================
#  MeshEye („Окото на Меша“) — инсталатор за Linux / Raspberry Pi
#  Продукт на N&M Control · Автор Malinchev ART · съвместно с екипа на MeshControl
# --------------------------------------------------------------------------
#  С една команда (сваля всичко от GitHub):
#    curl -fsSL https://raw.githubusercontent.com/nmalinchev-nlm/MeshEye/main/linux/install.sh | sudo bash
#  С избор:
#    ... | sudo bash -s -- --native            без Docker: Node.js 22 + systemd (препоръчително за Raspberry Pi)
#    ... | sudo bash -s -- --docker            Docker (инсталира Docker, ако го няма)
#    ... | sudo bash -s -- --port 8090         друг порт (по подразбиране 8080)
#    ... | sudo bash -s -- --no-bluetooth      без Bluetooth
#    ... | sudo bash -s -- --ref v3.9.5        точна версия (таг) или клон; по подразбиране — последната версия
#  От изтеглена папка:  sudo bash linux/install.sh [същите опции]
#  След инсталация — командата  mesheye :  status · logs · restart · update · pair · remove
#
#  Всичко тръгва само при включване на машината (systemd / Docker restart).
#  Данните остават при обновяване и при премахване (--purge ги трие).
#  Частно repo: GITHUB_TOKEN=... (токен с достъп до repo-то)  sudo -E bash install.sh
# ==========================================================================
set -euo pipefail

REPO="${MESHEYE_REPO:-nmalinchev-nlm/MeshEye}"
REF="${MESHEYE_REF:-}"
BASE=/opt/mesheye
SRC_DIR=$BASE/src                 # копие на repo-то (server/, linux/, docker-compose*.yml)
APP_DIR=$BASE/app                 # нативна инсталация: работещият сървър
DATA_DIR=/var/lib/mesheye         # нативна инсталация: база, настройки
NODE_DIR=$BASE/node22
CONF=/etc/mesheye/install.conf
SVC=mesheye
NODE_DIST="${NODE_DIST:-https://nodejs.org/dist/latest-v22.x}"
BLE_PKGS="@stoprocent/noble@2.8.0 dbus-next@0.10.2"

MODE="" ; PORT="" ; BT="auto" ; ACTION=install ; YES=0 ; PURGE=0
# --update / mesheye update: earlier choices come from the saved config
[ -f "$CONF" ] && . "$CONF" 2>/dev/null || true
MODE="${MESHEYE_MODE:-${MODE:-}}"; PORT="${PORT:-8080}"

while [ $# -gt 0 ]; do
  case "$1" in
    --native) MODE=native ;;
    --docker) MODE=docker ;;
    --port) PORT="$2"; shift ;;
    --port=*) PORT="${1#*=}" ;;
    --no-bluetooth) BT=no ;;
    --bluetooth) BT=yes ;;
    --ref) REF="$2"; shift ;;
    --ref=*) REF="${1#*=}" ;;
    --repo) REPO="$2"; shift ;;
    --update) ACTION=update ;;
    --remove|--uninstall) ACTION=remove ;;
    --purge) ACTION=remove; PURGE=1 ;;
    -y|--yes) YES=1 ;;
    -h|--help) sed -n '2,22p' "$0" 2>/dev/null || echo "виж началото на install.sh"; exit 0 ;;
    *) echo "Непозната опция: $1 (виж --help)"; exit 1 ;;
  esac
  shift
done

# ---------- [UI] ----------
C0=$'\e[0m'; CB=$'\e[1;36m'; CG=$'\e[1;32m'; CY=$'\e[1;33m'; CR=$'\e[1;31m'
[ -t 1 ] || { C0=; CB=; CG=; CY=; CR=; }
step() { echo; echo "${CB}==> $*${C0}"; }
ok()   { echo "    ${CG}✓${C0} $*"; }
warn() { echo "    ${CY}!${C0} $*"; }
die()  { echo "${CR}!!! $*${C0}" >&2; exit 1; }
# questions go to the terminal even when the script itself comes through a pipe (curl | bash)
ask() { local q="$1" def="$2" a=""; if [ $YES = 1 ] || ! { exec 3</dev/tty; } 2>/dev/null; then echo "$def"; return; fi
        printf '%s' "$q" >/dev/tty; read -r a <&3 || true; exec 3<&-; echo "${a:-$def}"; }

[ "$(id -u)" -eq 0 ] || die "Пусни със sudo:  curl -fsSL …/install.sh | sudo bash   или   sudo bash install.sh"
HAS_SYSTEMD=0; [ -d /run/systemd/system ] && HAS_SYSTEMD=1

# ---------- [PKG] the distro's package manager ----------
PM=""
for p in apt-get dnf yum pacman zypper apk; do command -v $p >/dev/null 2>&1 && { PM=$p; break; }; done
pkg() {
  case "$PM" in
    apt-get) DEBIAN_FRONTEND=noninteractive apt-get install -y -q "$@" >/dev/null 2>&1 || { apt-get update -q >/dev/null 2>&1; DEBIAN_FRONTEND=noninteractive apt-get install -y -q "$@" >/dev/null 2>&1; } ;;
    dnf|yum) $PM install -y -q "$@" >/dev/null 2>&1 ;;
    pacman)  pacman -Sy --noconfirm --needed "$@" >/dev/null 2>&1 ;;
    zypper)  zypper -q install -y "$@" >/dev/null 2>&1 ;;
    apk)     apk add -q "$@" >/dev/null 2>&1 ;;
    *) return 1 ;;
  esac
}
need() { local miss=(); for c in "$@"; do command -v "$c" >/dev/null 2>&1 || miss+=("$c"); done
         [ ${#miss[@]} = 0 ] && return 0; pkg "${miss[@]}" || die "Липсват: ${miss[*]} — инсталирай ги и пусни пак."; }

banner() {
  echo "${CB}"
  echo "  ╔══════════════════════════════════════════════════════════╗"
  echo "  ║   MeshEye · Окото на Меша — Linux / Raspberry Pi         ║"
  echo "  ║   Продукт на N&M Control · Автор Malinchev ART           ║"
  echo "  ╚══════════════════════════════════════════════════════════╝${C0}"
}

# ---------- [REMOVE] ----------
if [ "$ACTION" = remove ]; then
  banner
  step "Премахване"
  if [ "${MODE:-}" = docker ] && command -v docker >/dev/null 2>&1 && [ -d "$SRC_DIR" ]; then
    (cd "$SRC_DIR" && docker compose -p mesheye ${COMPOSE_FILES:-} down $( [ $PURGE = 1 ] && echo -v ) 2>/dev/null) || true
    ok "контейнерът е спрян и махнат"
  fi
  if [ $HAS_SYSTEMD = 1 ]; then systemctl disable --now $SVC 2>/dev/null || true; rm -f /etc/systemd/system/$SVC.service; systemctl daemon-reload; fi
  pkill -u $SVC 2>/dev/null || true          # started without systemd (cron / nohup)
  rm -f /etc/cron.d/mesheye /usr/local/bin/mesheye /etc/dbus-1/system.d/mesheye.conf
  rm -rf "$BASE"
  if [ $PURGE = 1 ]; then rm -rf "$DATA_DIR" /etc/mesheye; ok "данните са изтрити"; else rm -f "$CONF"; warn "данните остават в $DATA_DIR (Docker: том mesheye_okoto_data) — --purge ги трие"; fi
  ok "MeshEye е премахнат"
  exit 0
fi

banner

# ---------- [1] basic tools ----------
step "1/6 Основни инструменти"
need curl tar
command -v xz >/dev/null 2>&1 || pkg xz-utils 2>/dev/null || pkg xz 2>/dev/null || true
ok "curl, tar"

# ---------- [2] source: this checkout, or the repo from GitHub ----------
step "2/6 Изходен код"
HERE=/nonexistent   # piped (curl | bash) → no folder of our own
[ -f "${BASH_SOURCE[0]:-}" ] && HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
if [ -n "${MESHEYE_SRC:-}" ]; then                       # local folder or .tar.gz (offline / tests)
  mkdir -p "$TMP/repo"
  if [ -d "$MESHEYE_SRC" ]; then (cd "$MESHEYE_SRC" && tar --exclude=./server/node_modules --exclude=./server/data --exclude=./.git -cf - .) | tar -C "$TMP/repo" -xf -
  else tar -xzf "$MESHEYE_SRC" -C "$TMP/repo" --strip-components=1; fi
  ok "от $MESHEYE_SRC"
elif [ "$ACTION" = install ] && [ -f "$HERE/../server/server.js" ] && [ "$HERE" != "$SRC_DIR/linux" ]; then
  mkdir -p "$TMP/repo"; (cd "$HERE/.." && tar --exclude=./server/node_modules --exclude=./server/data --exclude=./dist --exclude=./_backup --exclude=./_to_delete --exclude=./.git -cf - .) | tar -C "$TMP/repo" -xf -
  ok "от тази папка ($(cd "$HERE/.." && pwd))"
else
  AUTH=(); [ -n "${GITHUB_TOKEN:-}" ] && AUTH=(-H "Authorization: Bearer $GITHUB_TOKEN")
  if [ -z "$REF" ]; then
    REF=$(curl -fsSL ${AUTH[@]+"${AUTH[@]}"} "https://api.github.com/repos/$REPO/releases/latest" 2>/dev/null | sed -n 's/.*"tag_name": *"\([^"]*\)".*/\1/p' | head -1 || true)
    [ -n "$REF" ] || REF=main
  fi
  echo "    свалям $REPO @ $REF ..."
  mkdir -p "$TMP/repo"
  curl -fsSL ${AUTH[@]+"${AUTH[@]}"} "https://api.github.com/repos/$REPO/tarball/$REF" -o "$TMP/src.tgz" \
    || curl -fsSL "https://github.com/$REPO/archive/$REF.tar.gz" -o "$TMP/src.tgz" \
    || die "Не мога да сваля $REPO @ $REF. Публично ли е repo-то? (частно: GITHUB_TOKEN=… sudo -E bash)"
  tar -xzf "$TMP/src.tgz" -C "$TMP/repo" --strip-components=1
  ok "свалено"
fi
[ -f "$TMP/repo/server/server.js" ] || die "В изходния код няма server/server.js"
VER=$(sed -n "s/^const VERSION = '\([^']*\)'.*/\1/p" "$TMP/repo/server/server.js" | head -1)
mkdir -p "$BASE"
# legacy layout (install-linux-native.sh ≤ 3.9.4 put the server straight into /opt/mesheye)
if [ -f "$BASE/server.js" ]; then find "$BASE" -mindepth 1 -maxdepth 1 ! -name src ! -name app ! -name node22 -exec rm -rf {} +; warn "старата нативна подредба в $BASE е разчистена (данните в $DATA_DIR остават)"; fi
rm -rf "$SRC_DIR.new"; mv "$TMP/repo" "$SRC_DIR.new"; rm -rf "$SRC_DIR"; mv "$SRC_DIR.new" "$SRC_DIR"
ok "MeshEye $VER → $SRC_DIR"

# ---------- [3] how to run it ----------
step "3/6 Начин на работа"
if [ -z "$MODE" ]; then
  echo "    [1] Нативно — Node.js 22 + systemd услуга (леко, препоръчително за Raspberry Pi)"
  echo "    [2] Docker"
  a=$(ask "    Избор [1]: " 1); [ "$a" = 2 ] && MODE=docker || MODE=native
fi
ok "$MODE · порт $PORT"

# ---------- [4] Bluetooth ----------
step "4/6 Bluetooth"
HAS_BT=0; ls /sys/class/bluetooth 2>/dev/null | grep -q '^hci' && HAS_BT=1
if [ "$BT" = auto ]; then [ $HAS_BT = 1 ] && BT=yes || BT=no; fi
if [ "$BT" = yes ]; then
  command -v bluetoothctl >/dev/null 2>&1 || { case "$PM" in pacman) pkg bluez bluez-utils ;; *) pkg bluez ;; esac || warn "не успях да инсталирам bluez"; }
  if [ $HAS_SYSTEMD = 1 ]; then systemctl enable --now bluetooth >/dev/null 2>&1 || warn "услугата bluetooth не тръгна (systemctl status bluetooth)"; fi
  command -v rfkill >/dev/null 2>&1 && rfkill unblock bluetooth 2>/dev/null || true
  command -v bluetoothctl >/dev/null 2>&1 && { timeout 5 bluetoothctl power on >/dev/null 2>&1; } 2>/dev/null || true
  [ $HAS_BT = 1 ] && ok "адаптер: $(ls /sys/class/bluetooth | grep '^hci' | head -1) · BlueZ $(bluetoothctl --version 2>/dev/null | awk '{print $2}')" || warn "BlueZ е готов, но не виждам Bluetooth адаптер"
  ok "сдвояване на радио:  sudo mesheye pair"
else
  ok "без Bluetooth$( [ $HAS_BT = 0 ] && echo ' (няма адаптер)')"
fi

# ---------- [5] install ----------
node_ok() { "$1" -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=5)?0:1)' 2>/dev/null; }
get_node() {
  NODE=""
  for c in "$NODE_DIR/bin/node" "$(command -v node 2>/dev/null || true)"; do [ -n "$c" ] && [ -x "$c" ] && node_ok "$c" && { NODE="$c"; break; }; done
  if [ -z "$NODE" ]; then
    case "$(uname -m)" in x86_64) A=x64 ;; aarch64|arm64) A=arm64 ;; armv7l) A=armv7l ;; *) die "Неподдържана архитектура $(uname -m) за Node.js 22 — ползвай --docker" ;; esac
    curl -fsSL "$NODE_DIST/SHASUMS256.txt" -o "$TMP/SHASUMS256.txt"
    F=$(grep -o "node-v22[0-9.]*-linux-$A\.tar\.xz" "$TMP/SHASUMS256.txt" | head -1); [ -n "$F" ] || die "Няма Node 22 за $A"
    echo "    свалям $F ..."
    curl -fsSL "$NODE_DIST/$F" -o "$TMP/$F"
    (cd "$TMP" && grep " $F\$" SHASUMS256.txt | sha256sum -c - >/dev/null) || die "SHA256 на Node.js не съвпада — спирам."
    rm -rf "$NODE_DIR"; mkdir -p "$NODE_DIR"; tar -xJf "$TMP/$F" -C "$NODE_DIR" --strip-components=1
    NODE="$NODE_DIR/bin/node"
  fi
  NPM="$(dirname "$NODE")/npm"; [ -x "$NPM" ] || NPM="$(command -v npm)"
}

if [ "$MODE" = native ]; then
  step "5/6 Нативна инсталация"
  get_node; ok "Node.js $("$NODE" -v) → $NODE"
  id $SVC >/dev/null 2>&1 || useradd --system --home "$DATA_DIR" --shell /usr/sbin/nologin $SVC
  for g in dialout tty uucp bluetooth lp; do getent group $g >/dev/null && usermod -aG $g $SVC 2>/dev/null || true; done
  mkdir -p "$DATA_DIR"; chown -R $SVC: "$DATA_DIR"
  ok "потребител $SVC (USB: dialout · Bluetooth: bluetooth)"
  rm -rf "$APP_DIR.new"; mkdir -p "$APP_DIR.new"
  tar -C "$SRC_DIR/server" --exclude=./node_modules --exclude=./data -cf - . | tar -C "$APP_DIR.new" -xf -
  # dependencies: no compiler needed — optional native parts of the Bluetooth library are skipped
  ( cd "$APP_DIR.new" && export PATH="$(dirname "$NODE"):$PATH"
    "$NODE" -e "const f='package.json',p=require('./'+f);delete p.optionalDependencies;require('fs').writeFileSync(f,JSON.stringify(p,null,2))"
    "$NPM" install --omit=dev --ignore-scripts --no-audit --no-fund >/dev/null 2>&1
    [ "$BT" = yes ] && "$NPM" install --no-save --omit=optional --ignore-scripts --no-audit --no-fund $BLE_PKGS >/dev/null 2>&1 || true ) \
    || die "npm install не мина"
  [ -d "$APP_DIR.new/node_modules/protobufjs" ] || die "npm install не мина (няма интернет до registry.npmjs.org?)"
  rm -rf "$APP_DIR.old"; [ -d "$APP_DIR" ] && mv "$APP_DIR" "$APP_DIR.old"; mv "$APP_DIR.new" "$APP_DIR"; rm -rf "$APP_DIR.old"
  chown -R root: "$APP_DIR"
  ok "сървърът → $APP_DIR"
  if [ "$BT" = yes ]; then
    # BlueZ talks only to allowed users over D-Bus — let the service user use it (pairing stays with root / bluetoothctl)
    mkdir -p /etc/dbus-1/system.d
    cat > /etc/dbus-1/system.d/mesheye.conf <<'XML'
<!DOCTYPE busconfig PUBLIC "-//freedesktop//DTD D-BUS Bus Configuration 1.0//EN" "http://www.freedesktop.org/standards/dbus/1.0/busconfig.dtd">
<!-- MeshEye: the "mesheye" service user may talk to BlueZ (Bluetooth radios paired by the admin) -->
<busconfig>
  <policy user="mesheye">
    <allow send_destination="org.bluez"/>
    <allow send_interface="org.freedesktop.DBus.ObjectManager"/>
    <allow send_interface="org.freedesktop.DBus.Properties"/>
  </policy>
</busconfig>
XML
    (systemctl reload dbus 2>/dev/null || systemctl reload dbus-broker 2>/dev/null || pkill -HUP dbus-daemon 2>/dev/null) || true
    ok "достъп до BlueZ за $SVC"
  fi
  if [ $HAS_SYSTEMD = 1 ]; then
    cat > /etc/systemd/system/$SVC.service <<UNIT
[Unit]
Description=MeshEye (Окото на Меша) — Meshtastic / MeshCore monitor
After=network-online.target bluetooth.service
Wants=network-online.target

[Service]
User=$SVC
Environment=PORT=$PORT
Environment=HOST=0.0.0.0
Environment=DATA_DIR=$DATA_DIR
Environment=NODE_ENV=production
Environment=NOBLE_BINDINGS=dbus
WorkingDirectory=$APP_DIR
ExecStart=$NODE $APP_DIR/server.js
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
UNIT
    systemctl daemon-reload; systemctl enable $SVC >/dev/null 2>&1; systemctl restart $SVC
    ok "услуга $SVC — тръгва сама при включване"
  else
    # no systemd (some containers / minimal images): start at boot through cron, and right now
    command -v crontab >/dev/null 2>&1 || pkg cron 2>/dev/null || pkg cronie 2>/dev/null || true
    LAUNCH="cd $APP_DIR && PORT=$PORT HOST=0.0.0.0 DATA_DIR=$DATA_DIR NODE_ENV=production NOBLE_BINDINGS=dbus $NODE server.js >> $DATA_DIR/mesheye.log 2>&1"
    [ -d /etc/cron.d ] && echo "@reboot $SVC $LAUNCH" > /etc/cron.d/mesheye
    pkill -u $SVC 2>/dev/null || true; sleep 1
    su -s /bin/sh $SVC -c "nohup sh -c '$LAUNCH' >/dev/null 2>&1 &" || true
    warn "няма systemd — пуснат сега, при включване тръгва през cron (/etc/cron.d/mesheye)"
  fi
  COMPOSE_FILES=""
else
  step "5/6 Docker"
  if ! command -v docker >/dev/null 2>&1; then
    echo "    инсталирам Docker (официалния скрипт get.docker.com) ..."
    curl -fsSL https://get.docker.com -o "$TMP/get-docker.sh" && sh "$TMP/get-docker.sh" >/dev/null 2>&1 || die "Docker не се инсталира"
  fi
  [ $HAS_SYSTEMD = 1 ] && systemctl enable --now docker >/dev/null 2>&1 || service docker start >/dev/null 2>&1 || true
  docker compose version >/dev/null 2>&1 || pkg docker-compose-plugin 2>/dev/null || pkg docker-compose 2>/dev/null || die "Липсва „docker compose“"
  for i in $(seq 1 20); do docker info >/dev/null 2>&1 && break; sleep 2; done
  docker info >/dev/null 2>&1 || die "Docker не работи (systemctl status docker)"
  ok "Docker $(docker version --format '{{.Server.Version}}' 2>/dev/null) — тръгва сам при включване"
  COMPOSE_FILES="-f docker-compose.yml -f docker-compose.usb.yml"
  [ "$BT" = yes ] && [ -S /run/dbus/system_bus_socket ] && COMPOSE_FILES="$COMPOSE_FILES -f docker-compose.bluetooth.yml"
  [ "$BT" = yes ] && [ ! -S /run/dbus/system_bus_socket ] && warn "няма /run/dbus/system_bus_socket — Bluetooth в контейнера няма да работи"
  printf 'OKOTO_PORT=%s\n' "$PORT" > "$SRC_DIR/.env"
  echo "    строя образа и пускам (първия път 1–5 мин) ..."
  (cd "$SRC_DIR" && docker compose -p mesheye $COMPOSE_FILES up -d --build --remove-orphans) || die "docker compose up не мина"
  ok "контейнер okoto-na-mesha (USB$( echo "$COMPOSE_FILES" | grep -q bluetooth && echo ' + Bluetooth')) · restart: unless-stopped"
fi

# the „mesheye“ command and the saved choices (used by „mesheye update“)
mkdir -p /etc/mesheye
cat > "$CONF" <<EOF
# MeshEye — избор при инсталацията (ползва се от: mesheye update)
MODE=$MODE
PORT=$PORT
BT=$BT
REPO=$REPO
COMPOSE_FILES="$COMPOSE_FILES"
EOF
install -m 0755 "$SRC_DIR/linux/mesheye" /usr/local/bin/mesheye
ok "команда: mesheye  (status · logs · restart · update · pair · remove)"

# ---------- [6] check ----------
step "6/6 Проверка"
HOK=0
for i in $(seq 1 30); do curl -fsS "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1 && { HOK=1; break; }; sleep 2; done
IP=$(hostname -I 2>/dev/null | awk '{print $1}')
echo
echo "  ${CG}══════════════════════════════════════════════════════════${C0}"
if [ $HOK = 1 ]; then echo "   ${CG}ГОТОВО — MeshEye $VER работи.${C0}"; else echo "   ${CY}Инсталирано, но още не отговаря.${C0} Виж:  mesheye logs"; fi
echo "   Адрес:      http://${IP:-localhost}:$PORT"
echo "   Команди:    mesheye status | logs | restart | update | pair | remove"
echo "   USB радио:  „Свържи“ → USB / COM порт / Bluetooth → /dev/ttyUSB0 или /dev/ttyACM0"
[ "$BT" = yes ] && echo "   Bluetooth:  sudo mesheye pair  (веднъж) → после радиото излиза в „Свържи“ като „Bluetooth — име“"
echo "  ${CG}══════════════════════════════════════════════════════════${C0}"
