#!/bin/sh

set -eu

ROOT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
cd "$ROOT_DIR"

REPEATS="${REPEATS:-5}"
PROFILE_FILTER="${PROFILE_FILTER:-all}"
MAX_RUN_SECONDS="${MAX_RUN_SECONDS:-240}"

echo "[capture] root=$ROOT_DIR"
echo "[capture] repeats=$REPEATS"
echo "[capture] profile_filter=$PROFILE_FILTER"
echo "[capture] max_run_seconds=$MAX_RUN_SECONDS"

mkdir -p artifacts/capture/raw/ws artifacts/capture/raw/grpc artifacts/capture/aggregates

echo "[capture] building images"
podman compose build nodejs-ws rust-grpc benchmark-ws benchmark-grpc

echo "[capture] starting target services"
podman compose up -d nodejs-ws rust-grpc

ws_container=""
grpc_container=""

echo "[capture] waiting for service containers"
wait_tries=0
while :; do
  ws_container=$(podman ps --format '{{.Names}}' | grep 'nodejs-ws' | head -n 1 || true)
  grpc_container=$(podman ps --format '{{.Names}}' | grep 'rust-grpc' | head -n 1 || true)

  if [ -n "$ws_container" ] && [ -n "$grpc_container" ]; then
    break
  fi

  wait_tries=$((wait_tries + 1))
  if [ "$wait_tries" -ge 30 ]; then
    echo "[capture] containers did not become ready in time" >&2
    podman compose ps >&2 || true
    exit 1
  fi
  sleep 1
done

echo "[capture] warmup sleep for DNS and startup"
sleep 3

echo "[capture] discovered ws_container=$ws_container grpc_container=$grpc_container"

for profile in c1-m200 c10-m2000 c50-m10000; do
  if [ "$PROFILE_FILTER" != "all" ] && [ "$PROFILE_FILTER" != "$profile" ]; then
    continue
  fi

  case "$profile" in
    c1-m200)
      conc=1
      msgs=200
      ;;
    c10-m2000)
      conc=10
      msgs=2000
      ;;
    c50-m10000)
      conc=50
      msgs=10000
      ;;
    *)
      echo "[capture] unknown profile: $profile" >&2
      exit 1
      ;;
  esac

  echo "[capture] profile=$profile concurrency=$conc messages=$msgs"
  mkdir -p "artifacts/capture/raw/ws/$profile" "artifacts/capture/raw/grpc/$profile"

  run=1
  while [ "$run" -le "$REPEATS" ]; do
    pass="steady"
    if [ "$run" -eq 1 ]; then
      pass="cold"
    fi

    run_id=$(printf "%02d" "$run")

    ws_dir="artifacts/capture/raw/ws/$profile"
    grpc_dir="artifacts/capture/raw/grpc/$profile"

    ws_json="/artifacts/capture/raw/ws/$profile/run-$run_id-$pass.json"
    grpc_json="/artifacts/capture/raw/grpc/$profile/run-$run_id-$pass.json"

    echo "[capture] ws run=$run_id pass=$pass"
    podman stats --no-stream --format "{{.Name}} {{.CPUPerc}} {{.MemUsage}}" \
      > "$ws_dir/run-$run_id-$pass.stats.log"

    ws_ok=1
    podman compose run --rm \
      -e BENCH_MODE=ws \
      -e TARGET_HOST="$ws_container" \
      -e TARGET_PORT=8080 \
      -e CONCURRENCY="$conc" \
      -e MESSAGE_COUNT="$msgs" \
      -e MAX_RUN_SECONDS="$MAX_RUN_SECONDS" \
      -e OUTPUT_PATH="$ws_json" \
      benchmark-ws \
      > "$ws_dir/run-$run_id-$pass.runner.log" 2>&1 || ws_ok=0

    if [ "$ws_ok" -ne 1 ] && [ ! -f "$ws_dir/run-$run_id-$pass.json" ]; then
      echo "[capture] ws run failed (missing json), aborting" >&2
      exit 1
    fi

    podman logs --tail=200 "$ws_container" \
      > "$ws_dir/run-$run_id-$pass.server.log"

    echo "[capture] grpc run=$run_id pass=$pass"
    podman stats --no-stream --format "{{.Name}} {{.CPUPerc}} {{.MemUsage}}" \
      > "$grpc_dir/run-$run_id-$pass.stats.log"

    grpc_ok=1
    podman compose run --rm \
      -e BENCH_MODE=grpc \
      -e TARGET_HOST="$grpc_container" \
      -e TARGET_PORT=50051 \
      -e CONCURRENCY="$conc" \
      -e MESSAGE_COUNT="$msgs" \
      -e MAX_RUN_SECONDS="$MAX_RUN_SECONDS" \
      -e OUTPUT_PATH="$grpc_json" \
      benchmark-grpc \
      > "$grpc_dir/run-$run_id-$pass.runner.log" 2>&1 || grpc_ok=0

    if [ "$grpc_ok" -ne 1 ] && [ ! -f "$grpc_dir/run-$run_id-$pass.json" ]; then
      echo "[capture] grpc run failed (missing json), retrying once after short wait"
      sleep 2
      grpc_retry_ok=1
      podman compose run --rm \
        -e BENCH_MODE=grpc \
        -e TARGET_HOST="$grpc_container" \
        -e TARGET_PORT=50051 \
        -e CONCURRENCY="$conc" \
        -e MESSAGE_COUNT="$msgs" \
        -e MAX_RUN_SECONDS="$MAX_RUN_SECONDS" \
        -e OUTPUT_PATH="$grpc_json" \
        benchmark-grpc \
        >> "$grpc_dir/run-$run_id-$pass.runner.log" 2>&1 || grpc_retry_ok=0

      if [ "$grpc_retry_ok" -ne 1 ] && [ ! -f "$grpc_dir/run-$run_id-$pass.json" ]; then
        echo "[capture] grpc run failed after retry (missing json), aborting" >&2
        exit 1
      fi
    fi

    podman logs --tail=200 "$grpc_container" \
      > "$grpc_dir/run-$run_id-$pass.server.log"

    run=$((run + 1))
  done
done

echo "[capture] shutting down services"
podman compose down

echo "[capture] done"
