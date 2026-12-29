#!/usr/bin/env bash
# Runs Maestro feature flows against the active Launch, keeping logs and screenshots under $EVIDENCE_DIR.
# Usage: run-flow.sh [--deep] <feature>...
# Features run in order on the same Launch, returning to Today before each. One failing feature does not stop the rest;
# the exit code is non-zero if any failed. --deep also runs each feature's flows/<feature>-deep.yaml after its base flow.
set -euo pipefail

. "$(dirname "$0")/lib.sh"
load_state || exit 1

DEEP=0
UNIT_MODE=0
UNITS=()
for arg in "$@"; do
  case "$arg" in
    --deep) DEEP=1 ;;
    --unit) UNIT_MODE=1 ;;
    -*) echo "Unknown option $arg" >&2; exit 2 ;;
    *) UNITS+=("$arg") ;;
  esac
done

if [ "${#UNITS[@]}" = 0 ]; then
  echo "Usage: run-flow.sh [--deep] <feature>..." >&2
  exit 2
fi

for unit in "${UNITS[@]}"; do
  if [ ! -f "$FLOWS_DIR/$unit.yaml" ]; then
    echo "No Maestro flow found at $FLOWS_DIR/$unit.yaml" >&2
    exit 2
  fi
done

require_maestro || exit 1

if [ "$UNIT_MODE" = 0 ]; then
  ORDER=()
  for unit in "${UNITS[@]}"; do
    ORDER+=("$unit")
    if [ "$DEEP" = 1 ] && [[ "$unit" != *-deep ]] && [ -f "$FLOWS_DIR/$unit-deep.yaml" ]; then
      ORDER+=("$unit-deep")
    fi
  done

  SUMMARY=()
  failed=0
  for unit in "${ORDER[@]}"; do
    run_maestro "$FLOWS_DIR/_to-today.yaml" "$RUN_DIR/maestro-to-today" "$RUN_DIR/to-today-maestro.log" >/dev/null || true
    started=$SECONDS
    if bash "$0" --unit "$unit"; then
      SUMMARY+=("PASS $unit $((SECONDS - started))s")
    else
      first_took=$((SECONDS - started))
      if [ "${RUN_FLOW_RETRY:-1}" = 0 ]; then
        failed=1
        SUMMARY+=("FAIL $unit ${first_took}s")
      else
        echo "Retrying $unit once (RUN_FLOW_RETRY=0 turns this off)." >&2
        run_maestro "$FLOWS_DIR/_to-today.yaml" "$RUN_DIR/maestro-to-today" "$RUN_DIR/to-today-maestro.log" >/dev/null || true
        started=$SECONDS
        if RUN_SUFFIX=-retry bash "$0" --unit "$unit"; then
          SUMMARY+=("FLAKY $unit ${first_took}s then $((SECONDS - started))s")
        else
          failed=1
          SUMMARY+=("FAIL $unit ${first_took}s then $((SECONDS - started))s")
        fi
      fi
    fi
  done

  echo "== Summary (evidence in $RUN_DIR) =="
  printf '%s\n' "${SUMMARY[@]}"
  exit "$failed"
fi

FEATURE="${UNITS[0]}"
FLOW="$FLOWS_DIR/$FEATURE.yaml"

SUFFIX="${RUN_SUFFIX:-}"
LOG="$RUN_DIR/$FEATURE$SUFFIX-maestro.log"
OUT_ROOT="$RUN_DIR/maestro-$FEATURE$SUFFIX"
mkdir -p "$OUT_ROOT"
: > "$LOG"

network_disabled=0
reverse_removed=0
orig_font_scale=""

restore_device() {
  if [ "$reverse_removed" = 1 ]; then
    "$ADB" -s "$SERIAL" reverse "tcp:$SERVER_PORT" "tcp:$SERVER_PORT" >/dev/null 2>&1 || true
    reverse_removed=0
  fi
  if [ "$network_disabled" = 1 ]; then
    "$ADB" -s "$SERIAL" shell "svc wifi enable; svc data enable" >/dev/null 2>&1 || true
    network_disabled=0
  fi
  if [ -n "$orig_font_scale" ]; then
    "$ADB" -s "$SERIAL" shell settings put system font_scale "$orig_font_scale" >/dev/null 2>&1 || true
    orig_font_scale=""
  fi
}
trap restore_device EXIT

disable_network() {
  local drop_api="${1:-0}"
  if [ "$drop_api" = 1 ]; then
    "$ADB" -s "$SERIAL" reverse --remove "tcp:$SERVER_PORT" >/dev/null 2>&1 || true
    reverse_removed=1
  fi
  "$ADB" -s "$SERIAL" shell "svc wifi disable; svc data disable" >/dev/null
  network_disabled=1
}

enable_network() {
  if [ "$reverse_removed" = 1 ]; then
    "$ADB" -s "$SERIAL" reverse "tcp:$SERVER_PORT" "tcp:$SERVER_PORT" >/dev/null
    reverse_removed=0
  fi
  if [ "$network_disabled" = 1 ]; then
    "$ADB" -s "$SERIAL" shell "svc wifi enable; svc data enable" >/dev/null
    network_disabled=0
  fi
}

set_large_font() {
  local current
  current="$("$ADB" -s "$SERIAL" shell settings get system font_scale 2>/dev/null | tr -d '\r' | tr -d ' ')"
  # Fresh Android emulators return "null" until font_scale has been written once.
  if [ -z "$current" ] || [ "$current" = "null" ]; then
    orig_font_scale="1.0"
  else
    orig_font_scale="$current"
  fi
  "$ADB" -s "$SERIAL" shell settings put system font_scale 2.0 >/dev/null
}

restore_font() {
  if [ -n "$orig_font_scale" ]; then
    "$ADB" -s "$SERIAL" shell settings put system font_scale "$orig_font_scale" >/dev/null
    orig_font_scale=""
  fi
}

# Match apps/mobile/src/today/greeting.ts dateLineFor() in the emulator's timezone.
emulator_today_date() {
  local tz
  tz="$("$ADB" -s "$SERIAL" shell getprop persist.sys.timezone 2>/dev/null | tr -d '\r')"
  node -e '
    const tz = process.argv[1] || undefined;
    const opts = { weekday: "long", day: "numeric", month: "long", ...(tz ? { timeZone: tz } : {}) };
    const parts = new Intl.DateTimeFormat("en-GB", opts).formatToParts(new Date());
    const get = (t) => parts.find((p) => p.type === t)?.value ?? "";
    process.stdout.write(`${get("weekday")}, ${get("day")} ${get("month")}`);
  ' "$tz"
}

# Prints earlier-day calendar label + formatted date (tab-separated) when today is past the 1st of the month; empty on the 1st.
emulator_earlier_day() {
  local tz
  tz="$("$ADB" -s "$SERIAL" shell getprop persist.sys.timezone 2>/dev/null | tr -d '\r')"
  node -e '
    const tz = process.argv[1] || undefined;
    const now = new Date();
    const parts = new Intl.DateTimeFormat("en-GB", { year: "numeric", month: "numeric", day: "numeric", ...(tz ? { timeZone: tz } : {}) }).formatToParts(now);
    const get = (t) => Number(parts.find((p) => p.type === t)?.value ?? 0);
    const day = get("day");
    if (day <= 1) process.exit(0);
    // Midday UTC on the 1st of this month stays on the 1st in every IANA timezone (-12 to +14).
    const first = new Date(Date.UTC(get("year"), get("month") - 1, 1, 12));
    const dm = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", ...(tz ? { timeZone: tz } : {}) }).format(first);
    const fullParts = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", ...(tz ? { timeZone: tz } : {}) }).formatToParts(first);
    const fullGet = (t) => fullParts.find((p) => p.type === t)?.value ?? "";
    const full = `${fullGet("weekday")}, ${fullGet("day")} ${fullGet("month")}`;
    process.stdout.write(`${dm}, no workout\t${full}`);
  ' "$tz"
}

server_psql() { # sql; as the owner, which (a superuser locally) sees every person's rows
  (cd "$REPO" && docker compose exec -T postgres psql -U compound -d "$DB_NAME" -tAc "$1")
}

copy_phone_db() { # folder name under $RUN_DIR/$FEATURE$SUFFIX-...
  local copy="$RUN_DIR/$FEATURE$SUFFIX-${1:-phone-db}" file
  rm -rf "$copy"
  mkdir -p "$copy"
  for file in compound.db compound.db-wal compound.db-shm; do
    "$ADB" -s "$SERIAL" exec-out run-as "$APP_ID" cat "files/SQLite/$file" > "$copy/$file" 2>/dev/null || true
    [ -s "$copy/$file" ] || rm -f "$copy/$file"
  done
  printf '%s' "$copy"
}

# The newest finished workout in the phone's own database, read from a copy taken with run-as.
phone_latest_workout() { # optional name for the copy's folder (default phone-db)
  local copy
  copy="$(copy_phone_db "${1:-phone-db}")"
  # An unreadable copy prints nothing here; wait_for_uploaded_workout then names the problem.
  node "$(dirname "$0")/phone-latest-workout.mjs" "$copy" 2>/dev/null | tr -d '\r' || true
}

wait_for_custom_exercises() {
  local deadline=$((SECONDS + ${SYNC_WAIT:-45})) got
  while :; do
    got="$(server_psql "select count(*) from custom_exercises c join users u on u.id = c.user_id where u.email = '$EMAIL'" | tr -d '\r ')"
    if [ "${got:-0}" -ge 2 ] 2>/dev/null; then
      local logged
      logged="$(server_psql "select count(*) from custom_exercises c join users u on u.id = c.user_id join workout_exercises e on e.user_id = c.user_id and e.exercise_id = c.id::text where u.email = '$EMAIL'" | tr -d '\r ')"
      if [ "${logged:-0}" -ge 1 ] 2>/dev/null; then
        server_psql "select c.name, c.primary_muscle, c.equipment, count(e.id) as logged from users u join custom_exercises c on c.user_id = u.id left join workout_exercises e on e.user_id = c.user_id and e.exercise_id = c.id::text where u.email = '$EMAIL' group by c.user_id, c.id order by c.name" > "$RUN_DIR/$FEATURE$SUFFIX-server.txt"
        echo "Server holds $got custom exercises and $logged logged workout link for $EMAIL; saved in $RUN_DIR/$FEATURE$SUFFIX-server.txt"
        return 0
      fi
    fi
    [ "$SECONDS" -ge "$deadline" ] && { echo "The server does not hold both custom exercises and the logged set for $EMAIL after ${SYNC_WAIT:-45}s" >&2; return 1; }
    sleep 1
  done
}

wait_for_deleted_workout() {
  local deadline=$((SECONDS + ${SYNC_WAIT:-45})) got
  while :; do
    got="$(server_psql "select count(*) from users u join sync_versions v on v.user_id = u.id and v.kind = 'workout' and v.deleted = true left join workouts w on w.user_id = v.user_id and w.id = v.item_id where u.email = '$EMAIL' and w.id is null" | tr -d '\r ')"
    if [ "${got:-0}" -ge 1 ] 2>/dev/null; then
      server_psql "select v.item_id, v.deleted, w.id as still_stored from users u join sync_versions v on v.user_id = u.id and v.kind = 'workout' left join workouts w on w.user_id = v.user_id and w.id = v.item_id where u.email = '$EMAIL'" > "$RUN_DIR/$FEATURE$SUFFIX-db.txt"
      local copy
      copy="$(copy_phone_db phone-db-deleted)"
      if node "$(dirname "$0")/phone-deleted-check.mjs" "$copy" >/dev/null 2>&1; then
        echo "Deleted workout synced to server and cleared from phone outbox; server rows in $RUN_DIR/$FEATURE$SUFFIX-db.txt"
        return 0
      fi
    fi
    [ "$SECONDS" -ge "$deadline" ] && { echo "Deleted workout did not finish syncing for $EMAIL after ${SYNC_WAIT:-45}s" >&2; return 1; }
    sleep 1
  done
}

wait_for_current_routine() {
  local deadline=$((SECONDS + ${SYNC_WAIT:-45})) routines_ok workouts_ok
  while :; do
    routines_ok="$(server_psql "select count(*) from users u join routines r on r.user_id = u.id where u.email = '$EMAIL' and ((r.name = 'Full body' and r.current_since is not null) or (r.name = 'Push pull' and r.current_since is null))" | tr -d '\r ')"
    workouts_ok="$(server_psql "select count(*) from users u join workouts w on w.user_id = u.id where u.email = '$EMAIL'" | tr -d '\r ')"
    if [ "${routines_ok:-0}" -ge 2 ] 2>/dev/null && [ "${workouts_ok:-0}" -ge 2 ] 2>/dev/null; then
      {
        echo "== routines =="
        server_psql "select r.name, r.current_since from users u join routines r on r.user_id = u.id where u.email = '$EMAIL' order by r.name"
        echo "== workouts =="
        server_psql "select coalesce(w.routine_name, '<null>'), coalesce(w.routine_day_name, '<null>'), w.finished_at from users u join workouts w on w.user_id = u.id where u.email = '$EMAIL' order by w.finished_at"
      } > "$RUN_DIR/$FEATURE$SUFFIX-server.txt"
      echo "Server holds routines and workouts for $EMAIL; saved in $RUN_DIR/$FEATURE$SUFFIX-server.txt"
      return 0
    fi
    [ "$SECONDS" -ge "$deadline" ] && { echo "Current routine and workouts did not sync for $EMAIL after ${SYNC_WAIT:-45}s" >&2; return 1; }
    sleep 1
  done
}

# The outbox uploads by itself once the network is back; this waits, with no app action, for the server to hold the
# workout the phone just finished, by its id, and keeps what the server stored (one line per set) as evidence.
wait_for_uploaded_workout() { # the phone's workout id
  local id="$1" deadline=$((SECONDS + ${SYNC_WAIT:-45})) got
  if ! [[ "$id" =~ ^[0-9a-f-]{36}$ ]]; then
    echo "Could not read the finished workout's id from the phone's database (got '$id')" >&2
    return 1
  fi
  local from="from workouts w join users u on u.id = w.user_id"
  local where="where u.email = '$EMAIL' and w.id = '$id'"
  while :; do
    got="$(server_psql "select count(*) $from $where" | tr -d '\r ')"
    if [ "${got:-0}" -ge 1 ] 2>/dev/null; then
      server_psql "select w.id, e.exercise_id, s.position + 1 as set_number, s.reps, coalesce(s.weight::text, 'bodyweight') as weight, s.unit $from join workout_exercises e on e.user_id = w.user_id and e.workout_id = w.id join workout_sets s on s.user_id = e.user_id and s.workout_exercise_id = e.id $where order by e.position, s.position" > "$RUN_DIR/$FEATURE$SUFFIX-server.txt"
      echo "Server holds workout $id from $FEATURE; sets in $RUN_DIR/$FEATURE$SUFFIX-server.txt"
      return 0
    fi
    [ "$SECONDS" -ge "$deadline" ] && { echo "The server does not hold workout $id for $EMAIL after ${SYNC_WAIT:-45}s: the outbox did not upload by itself" >&2; return 1; }
    sleep 1
  done
}

# What a reinstall leaves: no local database, but the session kept, so the app opens signed in and anything in its
# database afterwards came down from the server.
clear_phone_database() {
  "$ADB" -s "$SERIAL" shell am force-stop "$APP_ID" >/dev/null
  "$ADB" -s "$SERIAL" shell run-as "$APP_ID" rm -rf files/SQLite >/dev/null
}

# Waits, with no app action, for the emptied phone database to hold the workout again.
wait_for_downloaded_workout() { # the workout id
  local id="$1" deadline=$((SECONDS + ${SYNC_WAIT:-45}))
  while :; do
    if [ "$(phone_latest_workout phone-db-downloaded)" = "$id" ]; then
      echo "The phone downloaded workout $id from $FEATURE; its database copy is in $RUN_DIR/$FEATURE$SUFFIX-phone-db-downloaded"
      return 0
    fi
    [ "$SECONDS" -ge "$deadline" ] && { echo "Workout $id did not come back down to the emptied phone database after ${SYNC_WAIT:-45}s" >&2; return 1; }
    sleep 1
  done
}

run_phase() { # phase_name, extra -e flags...
  local phase="$1"; shift
  local phase_out="$OUT_ROOT/$phase"
  mkdir -p "$phase_out"
  run_maestro "$FLOW" "$phase_out" "$LOG" -e "EMAIL=$EMAIL" -e "PHASE=$phase" "$@"
  collect_screenshots "$phase_out" "$RUN_DIR" "$SUFFIX"
}

case "$FEATURE" in
  workouts)
    TODAY_DATE="$(emulator_today_date)"
    run_phase online
    disable_network 1
    run_phase offline -e "TODAY_DATE=$TODAY_DATE"
    # Leaves a workout in progress, so the newest finished workout is still the one the offline phase finished.
    run_phase last-time
    WORKOUT_ID="$(phone_latest_workout)"
    enable_network
    wait_for_uploaded_workout "$WORKOUT_ID"
    run_phase last-time-finish
    ;;
  workouts-fixtures)
    run_phase fixtures
    set_large_font
    run_phase fixtures-large-text
    restore_font
    ;;
  sign-in)
    run_phase request
    CODE="$(wait_for_code 15)"
    WRONG_CODE="000000"
    [ "$CODE" = "000000" ] && WRONG_CODE="111111"
    run_phase wrong-code -e "WRONG_CODE=$WRONG_CODE"
    CODE="$(wait_for_code 15 2)"
    run_phase verify -e "CODE=$CODE"
    ;;
  exercises)
    run_phase online
    disable_network 0
    run_phase offline
    enable_network
    run_phase fixtures
    set_large_font
    run_phase fixtures-large-text
    restore_font
    ;;
  workouts-deep)
    disable_network 1
    run_phase deep
    WORKOUT_ID="$(phone_latest_workout)"
    enable_network
    run_phase relaunch
    wait_for_uploaded_workout "$WORKOUT_ID"
    clear_phone_database
    run_phase reinstall
    wait_for_downloaded_workout "$WORKOUT_ID"
    ;;
  exercises-deep)
    run_phase prime
    run_phase clear-mem-cache
    disable_network 1
    run_phase disk-offline
    enable_network
    run_phase retry-online
    ;;
  routines)
    disable_network 1
    run_phase offline
    enable_network
    ;;
  routines-fixtures)
    run_phase fixtures
    set_large_font
    run_phase fixtures-large-text
    restore_font
    ;;
  custom-exercises)
    disable_network 1
    run_phase offline
    enable_network
    wait_for_custom_exercises
    run_phase fixtures
    set_large_font
    run_phase fixtures-large-text
    restore_font
    ;;
  past-workouts)
    TODAY_DATE="$(emulator_today_date)"
    EARLIER="$(emulator_earlier_day)"
    EARLIER_DAY_LABEL="${EARLIER%%$'\t'*}"
    EARLIER_DATE="${EARLIER#*$'\t'}"
    [ -z "$EARLIER" ] && EARLIER_DAY_LABEL="" && EARLIER_DATE=""
    disable_network 1
    run_phase offline -e "TODAY_DATE=$TODAY_DATE" -e "EARLIER_DAY_LABEL=$EARLIER_DAY_LABEL" -e "EARLIER_DATE=$EARLIER_DATE"
    enable_network
    wait_for_deleted_workout
    run_phase fixtures
    set_large_font
    run_phase fixtures-large-text
    restore_font
    ;;
  current-routine)
    disable_network 1
    run_phase offline
    enable_network
    wait_for_current_routine
    ;;
  device-checks)
    run_phase online
    disable_network 0
    run_phase offline
    enable_network
    ;;
  *)
    run_maestro "$FLOW" "$OUT_ROOT" "$LOG" -e "EMAIL=$EMAIL"
    collect_screenshots "$OUT_ROOT" "$RUN_DIR" "$SUFFIX"
    ;;
esac

echo "FLOW PASSED: $FEATURE (evidence in $RUN_DIR)"
