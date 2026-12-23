#!/usr/bin/env bash
# =============================================================================
#  WeltBlick – Proxmox VE One-Liner Installer (Community-Scripts-Stil)
#  Repo:   https://github.com/HatchetMan111/WeltBlick-Proxmox
#  Zweck:  Erstellt einen LXC-Container, installiert WeltBlick (FastAPI +
#          React/Vite + SQLite) als systemd-Service und verifiziert die Web-UI.
#          WeltBlick zeigt ausgewählte Orte der Welt als ruhige Satellitenflüge
#          (MapLibre + Esri-Satellit + 3D-Terrain) auf jedem Bildschirm.
#
#  Aufruf (auf dem Proxmox-Host, als root):
#      bash weltblick.sh [--update|--status|--uninstall] [--id 150] [--debug]
#                        [--non-interactive] [--yes] [--force]
#
#  Nicht-interaktiv (Automation):
#      CTID=150 CPU=2 RAM=2048 DISK=6 STATIC_IP=192.168.1.50/24 GATEWAY=192.168.1.1 \
#      bash weltblick.sh --non-interactive
# =============================================================================
set -Eeuo pipefail

# ── Konfiguration ────────────────────────────────────────────────────────────
APP_NAME="WeltBlick"
APP_SLUG="weltblick"
SERVICE_NAME="weltblick"
APP_PORT="${PORT:-8797}"
REPO_URL="${REPO_URL:-https://github.com/HatchetMan111/WeltBlick-Proxmox}"
REPO_BRANCH="${REPO_BRANCH:-main}"
RAW_URL="${RAW_URL:-https://raw.githubusercontent.com/HatchetMan111/WeltBlick-Proxmox/main/install/weltblick.sh}"
INSTALL_DIR="/opt/weltblick"
DATA_DIR="/opt/weltblick/data"
HEALTH_PATH="/health"
APP_VERSION="1.0.0"

DEFAULT_CPU=2
DEFAULT_RAM=2048
DEFAULT_DISK=6
DEFAULT_BRIDGE="vmbr0"
DEFAULT_OS="debian"
DEFAULT_OS_VERSION="13"

# ── Zustand ──────────────────────────────────────────────────────────────────
CTID="${CTID:-}"
CPU="${CPU:-$DEFAULT_CPU}"
RAM="${RAM:-$DEFAULT_RAM}"
DISK="${DISK:-$DEFAULT_DISK}"
UNPRIV="${UNPRIV:-1}"
BRIDGE="${BRIDGE:-$DEFAULT_BRIDGE}"
STATIC_IP="${STATIC_IP:-}"
GATEWAY="${GATEWAY:-}"
CT_PASSWORD="${CT_PASSWORD:-}"
STORAGE="${STORAGE:-}"
TEMPLATE_STORAGE="${TEMPLATE_STORAGE:-}"
TEMPLATE_VOLID=""
CT_IP=""
NON_INTERACTIVE=0
ASSUME_YES=0
FORCE=0
ACTION="install"
CURRENT_STAGE="Initialisierung"
PORT_EXPLICIT=0
[[ -n "${PORT:-}" ]] && PORT_EXPLICIT=1
LOG_FILE="/tmp/weltblick-install.log"
INNER_FILE=""

# ── Ausgabe ──────────────────────────────────────────────────────────────────
if [[ -t 1 ]]; then
  GN=$'\033[1;32m'; YW=$'\033[1;33m'; RD=$'\033[1;31m'
  BL=$'\033[1;34m'; CL=$'\033[0m'
else
  GN=""; YW=""; RD=""; BL=""; CL=""
fi
msg_info() { printf '%s[INFO]%s %s\n' "$BL" "$CL" "$*"; }
msg_ok()   { printf '%s[ OK ]%s %s\n' "$GN" "$CL" "$*"; }
msg_warn() { printf '%s[WARN]%s %s\n' "$YW" "$CL" "$*"; }
msg_err()  { printf '%s[FAIL]%s %s\n' "$RD" "$CL" "$*" >&2; }

cleanup() {
  [[ -n "$INNER_FILE" && -f "$INNER_FILE" ]] && rm -f "$INNER_FILE" || true
}

on_error() {
  local exit_code=$1 line=$2 cmd=$3
  {
    printf '\n==================== FEHLER ====================\n'
    printf 'Exit-Code : %s\n' "$exit_code"
    printf 'Zeile     : %s\n' "$line"
    printf 'Befehl    : %s\n' "$cmd"
    printf 'Phase     : %s\n' "$CURRENT_STAGE"
    printf 'CTID      : %s\n' "${CTID:-<noch nicht gesetzt>}"
    printf 'Log       : %s\n' "$LOG_FILE"
    printf '================================================\n'
  } >&2
  if [[ -f "$LOG_FILE" ]]; then
    printf 'Letzte Log-Zeilen:\n' >&2
    tail -n 25 "$LOG_FILE" >&2 || true
  fi
  if [[ -n "${CTID:-}" ]] && pct status "$CTID" &>/dev/null; then
    printf '\n---- Diagnose Container %s ----\n' "$CTID" >&2
    pct exec "$CTID" -- systemctl status "$SERVICE_NAME" --no-pager -l 2>&1 | tail -n 20 >&2 || true
    pct exec "$CTID" -- journalctl -u "$SERVICE_NAME" -n 60 --no-pager 2>&1 | tail -n 60 >&2 || true
  fi
}
trap 'on_error "$?" "$LINENO" "$BASH_COMMAND"' ERR
trap cleanup EXIT

usage() {
  cat <<EOF
${APP_NAME}-Installer für Proxmox VE

  bash weltblick.sh [Optionen]

Optionen:
  --id <CTID>        Container-ID (Default: nächste freie ID)
  --port <Port>      Web-Port im Container (Default: ${APP_PORT}, Env PORT)
  --update           Vorhandene Installation aktualisieren (Code + Build, Daten bleiben)
  --status           Zustand der bestehenden Installation anzeigen
  --uninstall        Vorhandene Installation entfernen (mit --yes ohne Rückfrage)
  --force            Vorhandenen WeltBlick-Container an derselben ID neu aufsetzen
  --yes, -y          Rückfragen automatisch mit ja beantworten
  --debug            Bash-Trace (set -x) für vollständige Fehlersuche
  --non-interactive  Keine Rückfragen, Defaults + Umgebungsvariablen verwenden
  -h, --help         Diese Hilfe

Umgebungsvariablen: CTID CPU RAM DISK UNPRIV BRIDGE STATIC_IP GATEWAY
                    STORAGE TEMPLATE_STORAGE CT_PASSWORD PORT

Ablauf: Template prüfen/laden → LXC (unprivileged, onboot=1) → Debian-Pakete,
Node-Build des Frontends, Python-venv → systemd-Service → Healthcheck →
Zusammenfassung mit URL für Verwaltung und Show.

Verwaltung danach:  http://<CT-IP>:${APP_PORT}/
Show (Vollbild):    http://<CT-IP>:${APP_PORT}/show/weltreise
EOF
}

# ── Argumente ────────────────────────────────────────────────────────────────
# `bash -c "$(wget …)" --id 150` setzt $0 auf "--id" (und $1 auf "150") –
# `bash -c "$(wget …)" -- --update` setzt $0 auf "--" und $1 auf "--update".
# Copy-Paste kann ein überzähliges Anführungszeichen hinterlassen.
need_val() { # <option> <wert-oder-leer>
  local opt=$1 val=${2:-}
  if [[ -z "$val" || "$val" == --* ]]; then
    msg_err "Option ${opt} benötigt einen Wert."
    exit 1
  fi
  printf '%s' "$val"
}

parse_args() {
  local -a args=("$@")
  if [[ "$0" == -* && "$0" != "--" ]]; then
    args=("$0" "${args[@]}")
  fi
  local i=0 arg val
  while ((i < ${#args[@]})); do
    arg=${args[$i]}
    case "$arg" in
      ""|"--"|"\""|"'") ;;
      --update)          ACTION="update" ;;
      --status)          ACTION="status" ;;
      --uninstall)       ACTION="uninstall" ;;
      --yes|-y)          ASSUME_YES=1 ;;
      --debug|-x)        set -x ;;
      --non-interactive) NON_INTERACTIVE=1 ;;
      --force)           FORCE=1 ;;
      --id)
        val=$(need_val "$arg" "${args[$((i + 1))]:-}"); i=$((i + 1)); CTID="$val" ;;
      --id=*)            CTID="${arg#*=}" ;;
      --port)
        val=$(need_val "$arg" "${args[$((i + 1))]:-}"); i=$((i + 1)); APP_PORT="$val"; PORT_EXPLICIT=1 ;;
      --port=*)          APP_PORT="${arg#*=}"; PORT_EXPLICIT=1 ;;
      --print-inner)     ACTION="print-inner" ;;
      -h|--help)         usage; exit 0 ;;
      *)
        if [[ "$arg" =~ ^[0-9]+$ && -z "$CTID" ]]; then
          CTID="$arg"
        else
          msg_err "Unbekannte Option: $arg"; usage; exit 1
        fi
        ;;
    esac
    i=$((i + 1))
  done
  if ! [[ "$APP_PORT" =~ ^[0-9]+$ ]] || ((APP_PORT < 1 || APP_PORT > 65535)); then
    msg_err "Ungültiger Port: ${APP_PORT}"
    exit 1
  fi
}
parse_args "$@"

setup_logging() {
  : > "$LOG_FILE" 2>/dev/null || true
  exec > >(tee -a "$LOG_FILE") 2>&1
}

require_root() {
  [[ ${EUID:-$(id -u)} -eq 0 ]] || {
    msg_err "Bitte als root ausführen (Proxmox-Shell oder sudo -i)."
    exit 1
  }
  command -v pct >/dev/null || {
    msg_err "pct nicht gefunden – läuft das auf einem Proxmox-VE-Host?"
    exit 1
  }
}

# ── Interaktion ──────────────────────────────────────────────────────────────
ask() { # <prompt> <default> <zielvariable>
  local prompt=$1 default=$2 __var=$3 answer=""
  if ((NON_INTERACTIVE)); then
    printf -v "$__var" '%s' "$default"
    return
  fi
  if [[ -n "$default" ]]; then
    read -erp "${prompt} [${default}]: " answer </dev/tty
  else
    read -erp "${prompt}: " answer </dev/tty
  fi
  printf -v "$__var" '%s' "${answer:-$default}"
}

ask_yes_no() { # <prompt> <default: y|n>
  local prompt=$1 default=${2:-n} answer=""
  if ((NON_INTERACTIVE)); then
    [[ "$default" == "y" ]]
    return
  fi
  read -r -p "${prompt} [j/N]: " answer </dev/tty
  answer=${answer:-$default}
  [[ "$answer" =~ ^[jJyY]$ ]]
}

# ── Container-Helfer ─────────────────────────────────────────────────────────
next_free_id() {
  local id
  id=$(pvesh get /cluster/nextid --output-format json 2>/dev/null | tr -d '"' || true)
  [[ "$id" =~ ^[0-9]+$ ]] || id=100
  while pct status "$id" &>/dev/null || qm status "$id" &>/dev/null; do
    id=$((id + 1))
  done
  printf '%s\n' "$id"
}

validate_ctid() {
  local id=$1
  [[ "$id" =~ ^[0-9]+$ ]] || { msg_err "CTID muss numerisch sein."; return 1; }
  ((id >= 100 && id <= 999999999)) || {
    msg_err "CTID muss zwischen 100 und 999999999 liegen."
    return 1
  }
  if pct status "$id" &>/dev/null || qm status "$id" &>/dev/null; then
    msg_err "ID $id ist bereits belegt (CT oder VM)."
    return 1
  fi
  return 0
}

# SIGPIPE-sicher (kein `pct status | grep -q` unter pipefail).
container_running() {
  local st
  st=$(pct status "$CTID" 2>/dev/null) || return 1
  [[ "$st" == *running* ]]
}

ct_hostname_of() {
  pct config "$1" 2>/dev/null | awk -F': ' '/^hostname:/ {print $2; exit}' || true
}

resolve_existing_ctid() {
  if [[ -n "$CTID" ]]; then
    pct status "$CTID" &>/dev/null || {
      msg_err "Container ${CTID} existiert nicht."
      exit 1
    }
    return 0
  fi
  local id=""
  id=$(pct list 2>/dev/null | awk -v n="$APP_SLUG" 'NR > 1 { for (i = 2; i <= NF; i++) if ($i == n) { print $1; exit } }') || true
  if [[ -z "$id" ]]; then
    # Fallback über pct config (Hostname kann in pct list abgeschnitten sein)
    local cid hn
    while read -r cid; do
      [[ "$cid" =~ ^[0-9]+$ ]] || continue
      hn=$(ct_hostname_of "$cid")
      if [[ "$hn" == "$APP_SLUG" ]]; then id="$cid"; break; fi
    done < <(pct list 2>/dev/null | awk 'NR > 1 {print $1}')
  fi
  if [[ -n "$id" ]]; then
    CTID="$id"
    msg_info "Container ${CTID} (${APP_SLUG}) automatisch gefunden"
    return 0
  fi
  if ((NON_INTERACTIVE)); then
    msg_err "Kein Container für '${APP_SLUG}' gefunden – CTID=<id> setzen."
    exit 1
  fi
  ask "Container-ID der bestehenden Installation" "" CTID
  [[ -n "$CTID" ]] || { msg_err "Keine Container-ID angegeben."; exit 1; }
  pct status "$CTID" &>/dev/null || { msg_err "Container ${CTID} existiert nicht."; exit 1; }
}

read_ct_port() {
  local p=""
  p=$(pct exec "$CTID" -- bash -c "grep -E '^WELTBLICK_PORT=' /opt/weltblick/.env 2>/dev/null | cut -d= -f2" 2>/dev/null | tr -d '[:space:]' || true)
  if [[ "$p" =~ ^[0-9]+$ ]]; then
    printf '%s' "$p"
  fi
}

# ── Storage: Thin-Pools zuerst, aber nur mit Reserve ────────────────────────
select_storage() {
  if [[ -n "$STORAGE" ]]; then
    pvesm status --content rootdir 2>/dev/null | awk 'NR>1 {print $1}' \
      | grep -qx "$STORAGE" || {
        msg_err "Storage '$STORAGE' existiert nicht oder unterstützt kein rootdir."
        exit 1
      }
    msg_warn "Storage '${STORAGE}' explizit vorgegeben – Platz/Reserve selbst geprüft?"
    return
  fi

  # pvesm status: Name Type Status Total Used Available %. PVE 9 druckt KiB
  # (Header enthält "KiB"), ältere Versionen Bytes – der Header verrät die Einheit.
  local -a rows=()
  mapfile -t rows < <(pvesm status --content rootdir 2>/dev/null | LC_ALL=C awk '
    NR==1 { kib = ($0 ~ /KiB/) ? 1 : 0; next }
    $3 != "active" { next }
    {
      total = $4 + 0
      avail = $(NF-1) + 0
      div = kib ? 1048576 : 1073741824
      printf "%s %s %.1f %.1f\n", $1, $2, total / div, avail / div
    }')

  local thin_pick="" thin_pick_avail="" other_pick="" other_pick_avail=""
  local row name type total_gb avail_gb reserve_gb fits
  for row in "${rows[@]}"; do
    read -r name type total_gb avail_gb <<< "$row"
    case "$type" in
      lvmthin|zfspool|btrfs)
        # Thin-Pool nur wählen, wenn nach der Disk mind. 25 % (min. 5 GB) frei bleiben.
        reserve_gb=$(LC_ALL=C awk -v t="$total_gb" 'BEGIN { r = t + 0; r = r * 0.25; if (r < 5) r = 5; printf "%.1f", r }')
        fits=$(LC_ALL=C awk -v a="$avail_gb" -v d="$DISK" -v r="$reserve_gb" \
          'BEGIN { a += 0; d += 0; r += 0; print (a - d >= r) ? "1" : "0" }')
        if ((fits)) && [[ -z "$thin_pick" ]]; then thin_pick="$name"; thin_pick_avail="$avail_gb"; fi
        ;;
      dir|lvm)
        # Andere Storages brauchen mindestens die Disk-Größe frei.
        fits=$(LC_ALL=C awk -v a="$avail_gb" -v d="$DISK" 'BEGIN { a += 0; d += 0; print (a >= d) ? "1" : "0" }')
        if ((fits)) && [[ -z "$other_pick" ]]; then other_pick="$name"; other_pick_avail="$avail_gb"; fi
        ;;
    esac
  done

  if [[ -n "$thin_pick" ]]; then
    STORAGE="$thin_pick"
    msg_info "Storage automatisch gewählt: ${STORAGE} (Thin-Pool, ${thin_pick_avail} GB frei)"
  elif [[ -n "$other_pick" ]]; then
    STORAGE="$other_pick"
    msg_info "Storage automatisch gewählt: ${STORAGE} (${other_pick_avail} GB frei)"
    msg_info "Hinweis: Thin-Pool hatte nicht genug Platz/Reserve – daher ${STORAGE}."
  else
    msg_err "Kein Storage hat genug freien Platz für ${DISK} GB (Thin-Pool zusätzlich mit 25 %/min. 5 GB Reserve)."
    msg_info "pvesm status prüfen, aufräumen, kleineres Disk wählen oder STORAGE explizit setzen."
    exit 1
  fi
}

# ── Template ─────────────────────────────────────────────────────────────────
choose_template_storage() {
  [[ -n "$TEMPLATE_STORAGE" ]] && return 0
  local candidates
  candidates=$(pvesm status --content vztmpl 2>/dev/null | awk 'NR>1 && $3=="active" {print $1}') || true
  if [[ " ${candidates} " == *" local "* ]]; then
    TEMPLATE_STORAGE="local"
  elif [[ -n "$candidates" ]]; then
    TEMPLATE_STORAGE=$(printf '%s\n' "$candidates" | head -n1)
  else
    TEMPLATE_STORAGE="local"
  fi
}

select_template() {
  CURRENT_STAGE="Template"
  choose_template_storage
  msg_info "Aktualisiere Template-Liste (pveam update)"
  pveam update >/dev/null 2>&1 || msg_warn "pveam update fehlgeschlagen – nutze vorhandene Liste"

  local arch tpl="" version
  arch=$(dpkg --print-architecture 2>/dev/null || echo amd64)
  for version in "$DEFAULT_OS_VERSION" 12; do
    tpl=$(pveam available --section system 2>/dev/null \
      | LC_ALL=C awk -v p="^${DEFAULT_OS}-${version}-standard_" -v a="_${arch}.tar" \
          '$2 ~ p && index($2, a) {print $2}' \
      | sort -V | tail -n1)
    [[ -n "$tpl" ]] && break
  done
  [[ -n "$tpl" ]] || {
    msg_err "Kein Template ${DEFAULT_OS}-standard (${arch}) verfügbar."
    exit 1
  }

  msg_info "Lade/Prüfe Template ${tpl} in ${TEMPLATE_STORAGE}"
  pveam download "$TEMPLATE_STORAGE" "$tpl" >/dev/null 2>&1 || true

  TEMPLATE_VOLID=$(pveam list "$TEMPLATE_STORAGE" 2>/dev/null | LC_ALL=C awk -v b="$tpl" '
    {
      line = $0
      sub(/^.*\//, "", line)
      sub(/[[:space:]].*$/, "", line)
      if (line == b) { print $1; exit }
    }') || true
  if [[ -z "$TEMPLATE_VOLID" ]]; then
    msg_warn "Template ${tpl} nicht in '${TEMPLATE_STORAGE}' gefunden – versuche erneuten Download"
    pveam download "$TEMPLATE_STORAGE" "$tpl" >/dev/null 2>&1 || true
    TEMPLATE_VOLID=$(pveam list "$TEMPLATE_STORAGE" 2>/dev/null | LC_ALL=C awk -v b="$tpl" '
      {
        line = $0
        sub(/^.*\//, "", line)
        sub(/[[:space:]].*$/, "", line)
        if (line == b) { print $1; exit }
      }') || true
  fi
  [[ -n "$TEMPLATE_VOLID" ]] || {
    msg_err "Template ${tpl} wurde nicht in '${TEMPLATE_STORAGE}' gefunden (pveam list ${TEMPLATE_STORAGE})."
    exit 1
  }
  msg_ok "Template: ${TEMPLATE_VOLID}"
}

# ── Container ────────────────────────────────────────────────────────────────
create_container() {
  CURRENT_STAGE="Container-Erstellung"
  local net="name=eth0,bridge=${BRIDGE}"
  if [[ -n "$STATIC_IP" ]]; then
    net+=",ip=${STATIC_IP}"
    [[ -n "$GATEWAY" ]] && net+=",gw=${GATEWAY}"
  else
    net+=",ip=dhcp"
  fi

  local -a args=(
    "$CTID" "$TEMPLATE_VOLID"
    --hostname "$APP_SLUG"
    --cores "$CPU"
    --memory "$RAM"
    --swap "$RAM"
    --rootfs "${STORAGE}:${DISK}"
    --net0 "$net"
    --unprivileged "$UNPRIV"
    --features "nesting=1,keyctl=1"
    --onboot 1
    --start 1
    --description "${APP_SLUG} - ${REPO_URL}"
  )
  [[ -n "$CT_PASSWORD" ]] && args+=(--password "$CT_PASSWORD")

  msg_info "Erstelle Container ${CTID}: ${CPU} vCPU, ${RAM} MB RAM, ${DISK} GB Disk, ${STORAGE}"
  pct create "${args[@]}"
  # PVE 9 setzt onboot nicht zuverlässig aus --onboot → explizit setzen und prüfen.
  pct set "$CTID" --onboot 1 >/dev/null
  local cfg
  cfg=$(pct config "$CTID" 2>/dev/null || true)
  [[ "$cfg" == *"onboot: 1"* ]] || msg_warn "onboot: 1 konnte nicht verifiziert werden."
  msg_ok "Container ${CTID} erstellt und gestartet"
}

wait_for_container() {
  CURRENT_STAGE="Container-Start"
  local i
  for ((i = 1; i <= 90; i++)); do
    container_running && break
    sleep 1
  done
  container_running || {
    msg_err "Container ${CTID} läuft nach 90 s nicht."
    exit 1
  }

  for ((i = 1; i <= 120; i++)); do
    CT_IP=$(pct exec "$CTID" -- ip -4 -o addr show dev eth0 2>/dev/null \
      | awk '{print $4}' | cut -d/ -f1 | head -n1 || true)
    [[ -n "$CT_IP" ]] && break
    sleep 1
  done
  [[ -n "$CT_IP" ]] || {
    msg_err "Container ${CTID} hat keine IPv4-Adresse erhalten."
    pct exec "$CTID" -- ip addr || true
    exit 1
  }
  msg_ok "Container-IP: ${CT_IP}"

  # DNS im Container abwarten (apt/pip/npm brauchen Namensauflösung)
  for ((i = 1; i <= 30; i++)); do
    if pct exec "$CTID" -- bash -c 'getent hosts deb.debian.org >/dev/null 2>&1' 2>/dev/null; then
      return 0
    fi
    sleep 2
  done
  msg_warn "DNS-Auflösung im Container noch nicht bestätigt – versuche Installation trotzdem."
}

# ── App-Installation im Container ────────────────────────────────────────────
render_inner_script() {
  sed \
    -e "s|@REPO_URL@|${REPO_URL}|g" \
    -e "s|@REPO_BRANCH@|${REPO_BRANCH}|g" \
    -e "s|@APP_PORT@|${APP_PORT}|g" \
    -e "s|@APP_DIR@|${INSTALL_DIR}|g" \
    -e "s|@APP_SLUG@|${APP_SLUG}|g" \
    -e "s|@SERVICE_NAME@|${SERVICE_NAME}|g" \
    -e "s|@APP_NAME@|${APP_NAME}|g" <<'INNER'
#!/usr/bin/env bash
# Wird im Container als root ausgeführt (von weltblick.sh erzeugt).
set -Eeuo pipefail
export DEBIAN_FRONTEND=noninteractive
export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
export LANG=C.UTF-8
export LC_ALL=C.UTF-8

APP_DIR="@APP_DIR@"
APP_SLUG="@APP_SLUG@"
SERVICE_NAME="@SERVICE_NAME@"
PORT="@APP_PORT@"
REPO_URL="@REPO_URL@"
REPO_BRANCH="@REPO_BRANCH@"

log() { echo "[setup] $*"; }
apt_get() {
  local attempt
  for attempt in 1 2 3 4 5; do
    # shellcheck disable=SC2086
    if apt-get -o Acquire::Retries=3 -o DPkg::Lock::Timeout=90 $*; then
      return 0
    fi
    echo "[setup] apt-Versuch ${attempt} fehlgeschlagen (evtl. Lock) – warte 10 s" >&2
    sleep 10
  done
  return 1
}

log "Pakete installieren (curl, git, python3-venv, nodejs/npm)"
apt_get update -qq
apt_get install -y -qq ca-certificates curl git python3 python3-venv python3-pip python3-dev build-essential nodejs npm
apt-get check >/dev/null

log "Zeitzone setzen"
timedatectl set-timezone Europe/Berlin 2>/dev/null || ln -sf /usr/share/zoneinfo/Europe/Berlin /etc/localtime || true

log "Dienstbenutzer ${APP_SLUG} sicherstellen"
if ! id -u "$APP_SLUG" >/dev/null 2>&1; then
  useradd --system --home-dir "$APP_DIR" --shell /usr/sbin/nologin "$APP_SLUG"
fi

log "Code holen/aktualisieren: ${REPO_URL} (${REPO_BRANCH})"
if [[ -d "$APP_DIR/.git" ]]; then
  git config --global --add safe.directory "$APP_DIR" >/dev/null 2>&1 || true
  git -C "$APP_DIR" remote set-url origin "$REPO_URL"
  git -C "$APP_DIR" fetch --depth 1 origin "$REPO_BRANCH"
  git -C "$APP_DIR" reset --hard "origin/${REPO_BRANCH}"
else
  git clone --depth 1 --branch "$REPO_BRANCH" "$REPO_URL" "$APP_DIR"
fi

log "Frontend bauen (Vite)"
cd "$APP_DIR/app/frontend"
if [[ -f package-lock.json ]]; then
  npm ci --no-audit --no-fund --loglevel=error
else
  npm install --no-audit --no-fund --loglevel=error
fi
npm run build --loglevel=error
[[ -f "$APP_DIR/app/frontend/dist/index.html" ]] || { echo "[setup] Frontend-Build fehlt (dist/index.html)" >&2; exit 1; }

log "Python-venv einrichten"
cd "$APP_DIR"
if [[ ! -x "$APP_DIR/.venv/bin/python" ]]; then
  python3 -m venv "$APP_DIR/.venv"
fi
"$APP_DIR/.venv/bin/pip" install --quiet --upgrade pip
"$APP_DIR/.venv/bin/pip" install --quiet -r "$APP_DIR/app/backend/requirements.txt"
"$APP_DIR/.venv/bin/python" -c "import fastapi, uvicorn, httpx" 2>/dev/null || {
  echo "[setup] Python-Abhängigkeiten fehlen nach pip install" >&2; exit 1;
}

log "Datenverzeichnis + Konfiguration"
mkdir -p "$APP_DIR/data"
if [[ ! -f "$APP_DIR/.env" ]]; then
  cat > "$APP_DIR/.env" <<EOF
# WeltBlick – Laufzeitkonfiguration (von weltblick.sh erzeugt)
WELTBLICK_DB=${APP_DIR}/data/weltblick.db
WELTBLICK_DIST=${APP_DIR}/app/frontend/dist
WELTBLICK_PORT=${PORT}
LANG=C.UTF-8
LC_ALL=C.UTF-8
PYTHONDONTWRITEBYTECODE=1
EOF
fi
# Port in bestehender Konfiguration nur bei explizit gesetztem PORT anpassen
if ! grep -q '^WELTBLICK_PORT=' "$APP_DIR/.env" 2>/dev/null; then
  printf 'WELTBLICK_PORT=%s\n' "$PORT" >> "$APP_DIR/.env"
fi
chown -R "${APP_SLUG}:${APP_SLUG}" "$APP_DIR"
chmod 600 "$APP_DIR/.env"
chmod 750 "$APP_DIR/data"

log "systemd-Unit installieren"
install -m 0644 "$APP_DIR/deploy/weltblick.service" "/etc/systemd/system/${SERVICE_NAME}.service"
systemctl daemon-reload
systemctl enable "$SERVICE_NAME" >/dev/null 2>&1 || systemctl enable "$SERVICE_NAME"
systemctl restart "$SERVICE_NAME"
log "Fertig – ${APP_NAME} läuft auf Port ${PORT}"
INNER
}

install_app() {
  CURRENT_STAGE="App-Installation"
  INNER_FILE=$(mktemp /tmp/weltblick-inner.XXXXXX.sh)
  render_inner_script > "$INNER_FILE"
  chmod 600 "$INNER_FILE"

  msg_info "Übertrage Installationsskript in den Container"
  pct exec "$CTID" -- tee /root/weltblick-setup.sh >/dev/null < "$INNER_FILE"
  pct exec "$CTID" -- chmod 700 /root/weltblick-setup.sh

  msg_info "Installiere WeltBlick im Container (Pakete, Build, venv, Service) – das dauert einige Minuten …"
  pct exec "$CTID" -- bash /root/weltblick-setup.sh
  msg_ok "App-Installation abgeschlossen"
}

# ── Verifikation ─────────────────────────────────────────────────────────────
verify() {
  CURRENT_STAGE="Verifikation"
  local ok=1 i active=0 http_ok=0 body code url
  url="http://${CT_IP}:${APP_PORT}${HEALTH_PATH}"

  for ((i = 1; i <= 45; i++)); do
    if pct exec "$CTID" -- systemctl is-active --quiet "$SERVICE_NAME" 2>/dev/null; then
      active=1
      break
    fi
    sleep 2
  done
  if ((active)); then
    msg_ok "Service ${SERVICE_NAME} ist aktiv"
  else
    msg_err "Service ${SERVICE_NAME} ist NICHT aktiv"
    ok=0
  fi

  for ((i = 1; i <= 60; i++)); do
    body=$(curl -fsSL --max-time 10 "$url" 2>/dev/null || true)
    if [[ -n "$body" ]]; then
      if [[ "$body" == *'"status":"ok"'* ]]; then http_ok=1; break; fi
    else
      code=$(curl -sSL -o /dev/null -w '%{http_code}' --max-time 10 "$url" 2>/dev/null || true)
      if [[ "$code" =~ ^(200|301|302|307)$ ]]; then http_ok=1; break; fi
    fi
    sleep 2
  done
  if ((http_ok)); then
    msg_ok "Web-UI antwortet unter http://${CT_IP}:${APP_PORT}${HEALTH_PATH}"
  else
    msg_err "Web-UI antwortet nach 120 s nicht auf Port ${APP_PORT}"
    ok=0
  fi

  if ((!ok)); then
    msg_info "---- Diagnose ----"
    pct exec "$CTID" -- systemctl status "$SERVICE_NAME" --no-pager -l 2>&1 | tail -n 30 || true
    pct exec "$CTID" -- journalctl -u "$SERVICE_NAME" -n 100 --no-pager 2>&1 | tail -n 100 || true
    pct exec "$CTID" -- ss -ltnp 2>/dev/null || true
    msg_err "Installation unvollständig – siehe Ausgabe oben."
    exit 1
  fi
}

summary() {
  printf '\n'
  msg_ok "${APP_NAME} wurde erfolgreich installiert."
  printf '  Verwaltung: %shttp://%s:%s/%s\n' "$GN" "$CT_IP" "$APP_PORT" "$CL"
  printf '  Show-URL  : %shttp://%s:%s/show/weltreise%s  (F = Vollbild)\n' "$GN" "$CT_IP" "$APP_PORT" "$CL"
  printf '  Hostname  : %s\n' "$APP_SLUG"
  printf '  Version   : %s\n' "$APP_VERSION"
  printf '  CTID      : %s\n' "$CTID"
  local rootfs storage_info disk_info
  rootfs=$(pct config "$CTID" 2>/dev/null | LC_ALL=C awk -F': ' '/^rootfs/ {print $2; exit}' || true)
  storage_info="${STORAGE:-}"
  [[ -z "$storage_info" && -n "$rootfs" ]] && storage_info="${rootfs%%:*}"
  disk_info=$(printf '%s\n' "$rootfs" | sed -n 's/.*size=\([^,]*\).*/\1/p')
  [[ -n "$disk_info" ]] || disk_info="${DISK}G"
  printf '  Ressourcen: %s vCPU, %s MB RAM, %s Disk' "$CPU" "$RAM" "$disk_info"
  [[ -n "$storage_info" ]] && printf ' (%s)' "$storage_info"
  printf '\n'
  if [[ -n "$CT_PASSWORD" ]]; then
    printf '  Root-PW   : %s (wird im Klartext angezeigt – danach ändern!)\n' "$CT_PASSWORD"
  fi
  printf '  Update    : CTID=%s bash -c "$(wget --no-cache -qLO - %s)" -- --update\n' "$CTID" "${RAW_URL}"
  printf '  Status    : CTID=%s bash -c "$(wget --no-cache -qLO - %s)" -- --status\n' "$CTID" "${RAW_URL}"
  printf '  Entfernen : CTID=%s bash -c "$(wget --no-cache -qLO - %s)" -- --uninstall --yes\n' "$CTID" "${RAW_URL}"
  printf '  Konsole   : pct enter %s\n' "$CTID"
}

# ── Update ───────────────────────────────────────────────────────────────────
update_script() {
  CURRENT_STAGE="Update"
  pct status "$CTID" &>/dev/null || {
    msg_err "Container ${CTID} existiert nicht."
    exit 1
  }
  container_running || pct start "$CTID"
  wait_for_container

  if [[ "$PORT_EXPLICIT" -eq 0 ]]; then
    local stored_port
    stored_port=$(read_ct_port || true)
    if [[ -n "$stored_port" ]]; then APP_PORT="$stored_port"; fi
  fi

  msg_info "Aktualisiere ${APP_NAME} aus ${REPO_URL} (${REPO_BRANCH}) – Daten und .env bleiben erhalten"
  install_app
  verify
  msg_ok "Update abgeschlossen (Konfiguration & Daten in ${DATA_DIR} erhalten)."
}

# ── Status / Uninstall ───────────────────────────────────────────────────────
status_script() {
  CURRENT_STAGE="Status"
  resolve_existing_ctid
  if [[ "$PORT_EXPLICIT" -eq 0 ]]; then
    local stored_port
    stored_port=$(read_ct_port || true)
    if [[ -n "$stored_port" ]]; then APP_PORT="$stored_port"; fi
  fi
  local state="stopped" ip="" svc="inactive" http_code="000"
  container_running && state="running"
  if [[ "$state" == "running" ]]; then
    if pct exec "$CTID" -- systemctl is-active --quiet "$SERVICE_NAME" 2>/dev/null; then svc="active"; fi
    ip=$(pct exec "$CTID" -- hostname -I 2>/dev/null | tr ' ' '\n' | sed -n '1p') || true
    if [[ -n "$ip" ]]; then
      http_code=$(curl -sSL -o /dev/null -w '%{http_code}' --max-time 10 \
        "http://${ip}:${APP_PORT}${HEALTH_PATH}" 2>/dev/null || true)
      [[ -n "$http_code" ]] || http_code="000"
    fi
  fi
  printf '  Container : %s (%s)\n' "$CTID" "$APP_SLUG"
  printf '  Zustand   : %s\n' "$state"
  printf '  Service   : %s (%s)\n' "$svc" "$SERVICE_NAME"
  printf '  IP        : %s\n' "${ip:-<keine>}"
  printf '  HTTP      : %s -> http://%s:%s%s\n' "$http_code" "${ip:-<ip>}" "$APP_PORT" "$HEALTH_PATH"
  [[ "$state" == "running" && "$svc" == "active" ]] || exit 1
}

uninstall_script() {
  CURRENT_STAGE="Uninstall"
  resolve_existing_ctid
  if ((!ASSUME_YES)); then
    if ((NON_INTERACTIVE)); then
      msg_err "Uninstall im non-interactive Modus benötigt --yes."
      exit 1
    fi
    if ! ask_yes_no "Container ${CTID} (${APP_NAME}) inkl. Daten wirklich löschen?" n; then
      msg_info "Abgebrochen."
      exit 0
    fi
  fi
  if container_running; then
    pct stop "$CTID" --timeout 60 || true
  fi
  pct destroy "$CTID" --purge
  msg_ok "Container ${CTID} (${APP_NAME}) entfernt."
}

# ── Hauptablauf ──────────────────────────────────────────────────────────────
main() {
  if [[ "$ACTION" == "print-inner" ]]; then
    render_inner_script
    exit 0
  fi

  setup_logging
  require_root

  case "$ACTION" in
    update)
      resolve_existing_ctid
      update_script
      summary
      exit 0
      ;;
    status)
      status_script
      exit 0
      ;;
    uninstall)
      uninstall_script
      exit 0
      ;;
  esac

  if [[ -z "$CTID" ]]; then
    CTID=$(next_free_id)
  fi

  # Idempotenz: existierender Container an dieser ID → Update anbieten bzw. neu aufsetzen.
  if pct status "$CTID" &>/dev/null || qm status "$CTID" &>/dev/null; then
    local existing_host=""
    existing_host=$(ct_hostname_of "$CTID" || true)
    if ((FORCE)) && [[ "$existing_host" == "$APP_SLUG" ]]; then
      msg_warn "--force: vorhandenen ${APP_NAME}-Container ${CTID} neu aufsetzen"
      if container_running; then pct stop "$CTID" --timeout 60 || true; fi
      pct destroy "$CTID" --purge
    elif pct status "$CTID" &>/dev/null && [[ "$existing_host" == "$APP_SLUG" || -z "$existing_host" ]]; then
      msg_warn "Container ${CTID} existiert bereits."
      if ask_yes_no "Update von ${APP_NAME} in ${CTID} durchführen?" y; then
        update_script
        summary
        exit 0
      fi
      msg_info "Kein Update gewünscht – beende."
      exit 0
    else
      msg_err "ID ${CTID} ist bereits belegt (${existing_host:-unbekannt}). Andere ID wählen."
      exit 1
    fi
  fi

  validate_ctid "$CTID" || exit 1

  # Interaktive Abfragen (Defaults in Klammern).
  if ((!NON_INTERACTIVE)); then
    local input
    ask "Container-ID" "$CTID" input
    while ! validate_ctid "$input"; do
      ask "Container-ID" "$CTID" input
    done
    CTID="$input"

    ask "CPU-Kerne" "$CPU" CPU
    ask "RAM in MB" "$RAM" RAM
    ask "Disk in GB" "$DISK" DISK

    if ask_yes_no "Unprivileged Container (empfohlen)?" y; then
      UNPRIV=1
    else
      UNPRIV=0
      msg_warn "Privileged Container: mehr Rechte im Host-Kernel. Nur wenn die App es zwingend braucht."
    fi

    ask "Statische IP (CIDR, leer = DHCP)" "$STATIC_IP" STATIC_IP
    if [[ -n "$STATIC_IP" ]]; then
      ask "Gateway" "$GATEWAY" GATEWAY
    fi
    ask "Root-Passwort für den Container (leer = generieren)" "$CT_PASSWORD" CT_PASSWORD
    [[ -n "$CT_PASSWORD" ]] || CT_PASSWORD=$(openssl rand -base64 12)
  fi

  select_storage
  select_template
  create_container
  wait_for_container
  install_app
  verify
  summary
}

main "$@"
