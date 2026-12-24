#!/usr/bin/env bash
# =============================================================================
#  WeltBlick – Mock-PVE-Harness (testet install/weltblick.sh ohne Proxmox)
#  Aufruf:  bash harness/run.sh
#  Getestet: --help, --print-inner, Install (Thin-Fallback, Thin-Pool, Bytes-
#  Parsing, alles voll), One-Liner-Formen, Update, Status, Uninstall-Schutz,
#  unbekannte Option, VM-ID-Kollision, Idempotenz, ERR-Trap/Fehlerkette.
# =============================================================================
set -Eeuo pipefail

cd "$(dirname "$0")/.."
SCRIPT="install/weltblick.sh"
[[ -f "$SCRIPT" ]] || { echo "Installer nicht gefunden: $SCRIPT" >&2; exit 1; }
APP_SLUG="weltblick"

TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
BIN="$TMP/bin"; STATE="$TMP/state"; mkdir -p "$BIN" "$STATE"
export MOCK_STATE="$STATE"

# ── Mocks ───────────────────────────────────────────────────────────────────
cat > "$BIN/pct" <<'MOCK'
#!/usr/bin/env bash
STATE="${MOCK_STATE:?}"
cmd="${1:-}"; shift || true
case "$cmd" in
  list)
    echo "VMID       Status     Lock         Name"
    for f in "$STATE"/ct-*; do
      [[ -e "$f" ]] || continue
      id="${f##*/ct-}"
      echo "$id        running                 ${MOCK_CT_NAME:-weltblick}"
    done ;;
  status)
    id="${1:-}"
    [[ -f "$STATE/ct-$id" ]] && { echo "status: running"; exit 0; }
    echo "Configuration file does not exist" >&2; exit 1 ;;
  create)
    id="$1"; shift
    if [[ "${MOCK_FAIL_CREATE:-0}" == "1" ]]; then
      echo "mock: pct create fehlgeschlagen" >&2; exit 1
    fi
    printf '%s\n' "$*" > "$STATE/ct-$id-create.log"
    touch "$STATE/ct-$id"; exit 0 ;;
  set) echo "set $*" >> "$STATE/set.log"; exit 0 ;;
  start) echo "start $*" >> "$STATE/start.log"; exit 0 ;;
  stop) echo "stop $*" >> "$STATE/stop.log"; exit 0 ;;
  destroy) echo "destroy $*" >> "$STATE/destroy.log"; rm -f "$STATE/ct-${1:-}"; exit 0 ;;
  exec)
    id="${1:-}"; shift || true; [[ "${1:-}" == "--" ]] && shift
    args="$*"
    if [[ "$args" == *"ip -4 -o addr"* ]]; then
      echo "2: eth0    inet 10.120.1.99/24 scope global eth0"
    fi
    if [[ "$args" == *"hostname -I"* ]]; then echo "10.120.1.99"; fi
    if [[ "$args" == *"getent hosts"* ]]; then exit 0; fi
    if [[ "$args" == *"systemctl is-active"* ]]; then exit 0; fi
    if [[ ! -t 0 ]]; then cat >/dev/null 2>&1 || true; fi
    exit 0 ;;
  config)
    echo "hostname: ${MOCK_CT_NAME:-weltblick}"
    echo "onboot: 1"
    echo "unprivileged: 1"
    echo "rootfs: ${MOCK_ROOTFS_STORAGE:-local-lvm}:vm-125-disk-0,size=6G"
    exit 0 ;;
  *) exit 0 ;;
esac
MOCK

cat > "$BIN/pvesm" <<'MOCK'
#!/usr/bin/env bash
case "${MOCK_PVESM:-host}" in
  thin)
    echo "Name             Type     Status     Total (KiB)      Used (KiB) Available (KiB)        %"
    echo "local             dir     active        71126168        43867428        23599988   61.68%"
    echo "local-lvm     lvmthin     active       165195776        20000000       145195776   12.00%" ;;
  full)
    echo "Name             Type     Status     Total (KiB)      Used (KiB) Available (KiB)        %"
    echo "local             dir     active        71126168        70000000         1126168   98.42%"
    echo "local-lvm     lvmthin     active       165195776       164000000         1195776   99.28%" ;;
  bytes)
    # Ältere PVE-Versionen: Bytes ohne KiB-Header
    echo "Name             Type     Status           Total            Used       Available        %"
    echo "local             dir     active     72833196032     44920246272     24166387712   61.68%"
    echo "local-lvm     lvmthin     active    169160474624     20480000000    148680474624   12.00%" ;;
  host|*)
    echo "Name             Type     Status     Total (KiB)      Used (KiB) Available (KiB)        %"
    echo "local             dir     active        71126168        43867428        23599988   61.68%"
    echo "local-lvm     lvmthin     active       165195776       152508740        12687035   92.32%" ;;
esac
MOCK

cat > "$BIN/pveam" <<'MOCK'
#!/usr/bin/env bash
case "${1:-}" in
  available)
    printf 'system          debian-12-standard_12.12-1_amd64.tar.zst\n'
    printf 'system          debian-13-standard_13.6-1_amd64.tar.zst\n'
    printf 'system          debian-13-standard_13.6-1_arm64.tar.zst\n' ;;
  list)
    echo "NAME                                                         SIZE"
    echo 'local:vztmpl/debian-13-standard_13.6-1_amd64.tar.zst     118.00MB'
    echo 'local:vztmpl/debian-12-standard_12.12-1_amd64.tar.zst     118.00MB' ;;
  download) exit 0 ;;
  update) exit 0 ;;
  *) exit 0 ;;
esac
MOCK

cat > "$BIN/pvesh" <<'MOCK'
#!/usr/bin/env bash
if [[ "${1:-} ${2:-}" == "get /cluster/nextid" ]]; then echo "\"${MOCK_NEXTID:-125}\""; fi
exit 0
MOCK

cat > "$BIN/qm" <<'MOCK'
#!/usr/bin/env bash
if [[ "${1:-}" == "status" && -n "${MOCK_VM_ID:-}" && "${2:-}" == "${MOCK_VM_ID}" ]]; then
  echo "status: stopped"; exit 0
fi
exit 1
MOCK

cat > "$BIN/curl" <<'MOCK'
#!/usr/bin/env bash
args="$*"
if [[ "$args" == *"-w"* ]]; then
  printf '200'
  exit 0
fi
if [[ "$args" == *"/health"* ]]; then
  printf '{"status":"ok","app":"weltblick","version":"1.0.0"}'
  exit 0
fi
exit 0
MOCK

cat > "$BIN/dpkg" <<'MOCK'
#!/usr/bin/env bash
[[ "${1:-}" == "--print-architecture" ]] && echo amd64
exit 0
MOCK

chmod +x "$BIN"/*
export PATH="$BIN:$PATH"

# Root-Check im Test überspringen (Harness läuft evtl. nicht als root).
sed 's/^require_root() {$/require_root() { return 0  # MOCK/' "$SCRIPT" > "$TMP/install-under-test.sh"
UNDER_TEST="$TMP/install-under-test.sh"

FAILED=0
LAST_OUT=""
run_case() { # <name> <erwarteter_exit> <befehl...>
  local name="$1" expected="$2"; shift 2
  local out rc
  set +e
  out=$(timeout 120 "$@" 2>&1); rc=$?
  set -e
  if [[ "$rc" -ne "$expected" ]]; then
    echo "FAIL: $name (exit $rc, erwartet $expected)"
    printf '%s\n' "$out" | tail -n 30
    FAILED=1
  else
    echo "PASS: $name (exit $rc)"
  fi
  LAST_OUT="$out"
}

expect_contains() { # <name> <haystack> <needle>
  if [[ "$2" == *"$3"* ]]; then echo "PASS: $1"; else echo "FAIL: $1 – fehlt: $3"; FAILED=1; fi
}

reset_state() { rm -f "$STATE"/*; }

# 1) --help
run_case "help" 0 bash "$UNDER_TEST" --help
expect_contains "help zeigt Optionen" "$LAST_OUT" "--non-interactive"
expect_contains "help zeigt --update" "$LAST_OUT" "--update"
expect_contains "help zeigt Show-Hinweis" "$LAST_OUT" "Show (Vollbild)"

# 2) Inner-Script Syntax (--print-inner)
run_case "print-inner" 0 bash "$UNDER_TEST" --print-inner
inner_tmp="$TMP/inner.sh"
printf '%s\n' "$LAST_OUT" > "$inner_tmp"
if bash -n "$inner_tmp"; then echo "PASS: inner script bash -n"; else echo "FAIL: inner script Syntax"; FAILED=1; fi
expect_contains "inner script enthält env-Pfad" "$LAST_OUT" 'WELTBLICK_DB=${APP_DIR}/data/weltblick.db'
expect_contains "inner script enthält Port" "$LAST_OUT" 'WELTBLICK_PORT=${PORT}'
expect_contains "inner script klont Repo" "$LAST_OUT" "HatchetMan111/WeltBlick-Proxmox"
if grep -q '\${APP_NAME}' "$inner_tmp"; then
  echo "FAIL: inner script enthält ungebundene Host-Variable \${APP_NAME}"; FAILED=1
else
  echo "PASS: inner script nutzt keine ungebundene APP_NAME-Variable"
fi
# Inner-Script mit set -u und minimalem PATH auf Syntax prüfen (nur -n, kein Lauf)
if env -i PATH=/usr/bin:/bin bash -n "$inner_tmp" 2>/dev/null; then echo "PASS: inner script Syntax mit minimalem PATH"; else echo "FAIL: inner script minimaler PATH"; FAILED=1; fi

# 3) Install mit vollem Thin-Pool → Fallback auf dir-Storage (local)
reset_state
export MOCK_CT_NAME="$APP_SLUG" MOCK_PVESM=host MOCK_ROOTFS_STORAGE=local
run_case "install (host, thin fast voll)" 0 env CTID=125 CT_PASSWORD=testpass bash "$UNDER_TEST" --non-interactive
expect_contains "Storage-Fallback auf local" "$LAST_OUT" "local (22.5 GB frei)"
expect_contains "Summary-URL" "$LAST_OUT" "http://10.120.1.99:8797/"
expect_contains "Summary Show-URL" "$LAST_OUT" "http://10.120.1.99:8797/show/weltreise"
expect_contains "Summary Update-Kommando mit RAW_URL" "$LAST_OUT" "raw.githubusercontent.com/HatchetMan111/WeltBlick-Proxmox/main/install/weltblick.sh"
expect_contains "Summary nutzt CTID" "$LAST_OUT" "CTID=125"
create_args=$(cat "$STATE/ct-125-create.log" 2>/dev/null || true)
expect_contains "pct create unprivileged" "$create_args" "--unprivileged 1"
expect_contains "pct create hostname" "$create_args" "--hostname ${APP_SLUG}"
expect_contains "pct create rootfs auf local" "$create_args" "--rootfs local:6"
expect_contains "pct create nesting/keyctl" "$create_args" "--features nesting=1,keyctl=1"
expect_contains "pct create start" "$create_args" "--start 1"
expect_contains "onboot explizit gesetzt" "$(cat "$STATE/set.log" 2>/dev/null || true)" "--onboot 1"
expect_contains "Template 13 gewählt" "$LAST_OUT" "local:vztmpl/debian-13-standard_13.6-1_amd64.tar.zst"

# 4) Gesunder Thin-Pool → local-lvm
reset_state
run_case "install (thin frei)" 0 env CTID=125 CT_PASSWORD=testpass MOCK_PVESM=thin MOCK_ROOTFS_STORAGE=local-lvm bash "$UNDER_TEST" --non-interactive
expect_contains "Thin-Pool gewählt" "$LAST_OUT" "local-lvm (Thin-Pool"
expect_contains "rootfs auf local-lvm" "$(cat "$STATE/ct-125-create.log" 2>/dev/null || true)" "--rootfs local-lvm:6"

# 5) Bytes-Format (ältere PVE-Versionen)
reset_state
run_case "install (bytes-Format)" 0 env CTID=125 CT_PASSWORD=testpass MOCK_PVESM=bytes MOCK_ROOTFS_STORAGE=local-lvm bash "$UNDER_TEST" --non-interactive
expect_contains "Bytes-Parsing wählt Thin-Pool" "$LAST_OUT" "local-lvm (Thin-Pool"

# 6) Alles voll → Abbruch vor pct create
reset_state
run_case "install (alles voll)" 1 env CTID=125 CT_PASSWORD=testpass MOCK_PVESM=full bash "$UNDER_TEST" --non-interactive
expect_contains "Abbruchmeldung" "$LAST_OUT" "Kein Storage hat genug freien Platz"
[[ ! -f "$STATE/ct-125-create.log" ]] && echo "PASS: kein pct create bei vollem Storage" || { echo "FAIL: pct create trotz vollem Storage"; FAILED=1; }

# 7) One-Liner-Formen
code=$(cat "$UNDER_TEST")
reset_state
export MOCK_PVESM=host MOCK_ROOTFS_STORAGE=local MOCK_CT_NAME=weltblick
run_case "one-liner mit --" 0 env CTID=125 CT_PASSWORD=testpass bash -c "$code" -- --non-interactive
reset_state
run_case "one-liner ohne Trenner (\$0=--non-interactive)" 0 env CTID=125 CT_PASSWORD=testpass bash -c "$code" --non-interactive
reset_state
run_case "one-liner mit überzähligem Anführungszeichen" 0 env CTID=125 CT_PASSWORD=testpass bash -c "$code" -- --non-interactive '"'
expect_contains "one-liner mit Quote installiert" "$LAST_OUT" "erfolgreich installiert"

# 8) Update über One-Liner (bestehender CT)
run_case "update über one-liner" 0 env CTID=125 bash -c "$code" -- --update
expect_contains "Update ok" "$LAST_OUT" "Update abgeschlossen"
expect_contains "Update Summary" "$LAST_OUT" "http://10.120.1.99:8797/"

# 9) Idempotenz: Install auf bestehendem WeltBlick-CT bietet Update an
reset_state
touch "$STATE/ct-125"
run_case "idempotent: bestehender CT → Update" 0 env CTID=125 bash "$UNDER_TEST" --non-interactive
expect_contains "Idempotent Update" "$LAST_OUT" "Update abgeschlossen"
[[ ! -f "$STATE/ct-125-create.log" ]] && echo "PASS: kein doppeltes pct create" || { echo "FAIL: doppeltes pct create"; FAILED=1; }

# 10) --force setzt eigenen Container neu auf
reset_state
touch "$STATE/ct-125"
run_case "force: Neuaufsetzen" 0 env CTID=125 CT_PASSWORD=testpass bash "$UNDER_TEST" --non-interactive --force
expect_contains "force destroy" "$(cat "$STATE/destroy.log" 2>/dev/null || true)" "destroy 125 --purge"
expect_contains "force create" "$LAST_OUT" "erfolgreich installiert"

# 11) Status / Uninstall
run_case "status" 0 env CTID=125 bash "$UNDER_TEST" --status
expect_contains "Status zeigt Service" "$LAST_OUT" "Service"
expect_contains "Status zeigt HTTP 200" "$LAST_OUT" "200 -> http://10.120.1.99:8797/health"
run_case "status per Hostname-Suche" 0 env CTID= MOCK_CT_NAME=weltblick bash "$UNDER_TEST" --status
expect_contains "Status findet Container" "$LAST_OUT" "Container : 125"
run_case "uninstall non-interactive ohne --yes" 1 env CTID=125 bash "$UNDER_TEST" --uninstall --non-interactive
run_case "uninstall mit --yes" 0 env CTID=125 bash "$UNDER_TEST" --uninstall --yes
expect_contains "destroy aufgerufen" "$(cat "$STATE/destroy.log" 2>/dev/null || true)" "destroy 125 --purge"

# 12) Falsche Option
run_case "unbekannte Option" 1 bash "$UNDER_TEST" --gibtwirklichnicht
expect_contains "Fehlermeldung" "$LAST_OUT" "Unbekannte Option"

# 13) ID-Kollision mit VM: nextid liefert 125, VM belegt 125 → 126
reset_state
run_case "VM-ID-Kollision → nächste freie ID" 0 env CT_PASSWORD=testpass MOCK_VM_ID=125 MOCK_NEXTID=125 bash "$UNDER_TEST" --non-interactive
expect_contains "weicht auf 126 aus" "$LAST_OUT" "CTID      : 126"
[[ -f "$STATE/ct-126-create.log" ]] && echo "PASS: CT 126 erstellt" || { echo "FAIL: CT 126 fehlt"; FAILED=1; }
unset MOCK_VM_ID MOCK_NEXTID

# 14) Fehlerkette/ERR-Trap bei pct-create-Fehler
reset_state
run_case "pct create Fehler → ERR-Trap" 1 env CTID=125 CT_PASSWORD=testpass MOCK_FAIL_CREATE=1 bash "$UNDER_TEST" --non-interactive
expect_contains "Fehlerkette Exit-Code" "$LAST_OUT" "Exit-Code : 1"
expect_contains "Fehlerkette Phase" "$LAST_OUT" "Phase     : Container-Erstellung"
expect_contains "Fehlerkette CTID" "$LAST_OUT" "CTID      : 125"
unset MOCK_FAIL_CREATE

# 15) Bestehende fremde ID → Abbruch
reset_state
touch "$STATE/ct-125"
run_case "belegte ID mit fremdem CT → Abbruch" 1 env CTID=125 MOCK_CT_NAME=fremd bash "$UNDER_TEST" --non-interactive
expect_contains "Kollisionsmeldung" "$LAST_OUT" "bereits belegt"

if ((FAILED)); then
  echo "ERGEBNIS: FEHLGESCHLAGEN"
  exit 1
fi
echo "ERGEBNIS: ALLE CASES GRÜN"
