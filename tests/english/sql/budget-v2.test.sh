#!/usr/bin/env bash
# Test de la migration english-coach-budget-v2.sql sur un PostgreSQL local jetable (aucun accès à Supabase).
# Usage : PGBIN=/usr/lib/postgresql/16/bin bash tests/english/sql/budget-v2.test.sh
set -euo pipefail
PGBIN=${PGBIN:-/usr/lib/postgresql/16/bin}; D=$(mktemp -d); chown postgres "$D"; PORT=5599
ROOT=$(cd "$(dirname "$0")/../../.." && pwd)
su postgres -c "$PGBIN/initdb -D $D/data -A trust >/dev/null && $PGBIN/pg_ctl -D $D/data -o '-p $PORT -k $D' -l $D/log start -w >/dev/null"
trap 'su postgres -c "$PGBIN/pg_ctl -D $D/data stop -m immediate >/dev/null"; rm -rf "$D"' EXIT
Q="psql -h $D -p $PORT -U postgres -q -At -v ON_ERROR_STOP=1"
$Q -c "create database t"; Q="$Q -d t"
$Q -f "$ROOT/tests/english/sql/stub.sql"; $Q -f "$ROOT/migrations/english-coach-budget-v2.sql" 2>/dev/null; $Q -f "$ROOT/migrations/english-coach-budget-v2.sql" 2>/dev/null
B=00000000-0000-0000-0000-00000000000b
check() { [ "$2" = "$3" ] && echo "OK   $1" || { echo "FAIL $1 (attendu $3, obtenu $2)"; exit 1; }; }
run_bench() { cat > "$D/s.sql"; "$PGBIN/pgbench" -h "$D" -p $PORT -U postgres -d t -n -c 16 -j 4 -t "$1" -f "$D/s.sql" >/dev/null 2>&1; }

echo "select english_reserve_budget('$B','u-'||:client_id||'-'||random()::text,'conversation','mini',0.3,0);" | run_bench 1
check "16 réservations simultanées (budget 1 \$, 0,3 \$ chacune) -> 3 acceptées" "$($Q -c "select count(*) from english_budget_reservations where user_id='$B'")" 3
$Q -c "delete from english_budget_reservations where user_id='$B'"
echo "select english_reserve_budget('$B','same','conversation','mini',0.3,0.03);" | run_bench 5
check "80 appels simultanés, même clé -> 1 réservation + 1 enveloppe, 0,33 \$" "$($Q -c "select count(*)||'|'||sum(amount_usd) from english_budget_reservations where user_id='$B'")" "2|0.330000"
echo "select english_settle_budget('$B','same',0.05,'measured','mini','conversation');" | run_bench 5
check "80 règlements simultanés -> 1 seule ligne de consommation" "$($Q -c "select count(*)||'|'||sum(cost_estimate) from ai_usage_logs where user_id='$B'")" "1|0.050000"
check "l'enveloppe de clôture n'est comptée qu'une fois" "$($Q -c "select english_budget_state('$B')->>'reserved_active'")" "0.030000"
$Q -c "select english_reserve_budget('$B','r','conversation','mini',0.1,0)" >/dev/null
$Q -c "select english_mark_started('$B','r')" >/dev/null
check "pas de libération d'une réservation démarrée" "$($Q -c "select english_release_reservation('$B','r')->>'reason'")" connection_possibly_active
$Q -c "update english_budget_reservations set expires_at=now()-interval '1 min' where operation_key='r'; select english_sweep_reservations('$B')" >/dev/null
check "réservation démarrée échue -> comptée (estimée), jamais libérée" "$($Q -c "select status from english_budget_reservations where operation_key='r'")" booked_unverified
check "règlement tardif -> seule la différence est ajoutée" "$($Q -c "select english_settle_budget('$B','r',0.04,'measured')->>'delta_usd'")" -0.060000
check "'billed' refusé dans la consommation" "$($Q -c "select english_settle_budget('$B','r',0.01,'billed')->>'reason'")" invalid_input
echo "Tous les tests budget v2 sont passés."
