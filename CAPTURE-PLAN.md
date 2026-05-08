# grpc-chat-rs-performance capture plan

This runbook captures enough evidence for a detailed, credible video walkthrough.

## 1) Capture goals

- Compare `nodejs-ws` and `rust-grpc` across multiple load profiles, not one run.
- Preserve raw evidence: benchmark outputs, server logs, runner logs, and container resource stats.
- Capture both `cold start` and `steady state` behavior.
- Produce artifacts that can be animated directly in terminal, chart, and sequence scenes.

## 2) Target matrix

- Profiles:
  - `c1-m200`  (`CONCURRENCY=1`, `MESSAGE_COUNT=200`)
  - `c10-m2000` (`CONCURRENCY=10`, `MESSAGE_COUNT=2000`)
  - `c50-m10000` (`CONCURRENCY=50`, `MESSAGE_COUNT=10000`)
- Repeats per profile per target: `5`
- Pass types:
  - `cold`: first run after stack startup
  - `steady`: remaining runs without restart

Total benchmark runs: `2 targets * 3 profiles * 5 repeats = 30`.

## 3) Artifact layout

Write into `projects/grpc-chat-rs-performance/artifacts/capture/`:

- `run-manifest.md` (human summary)
- `raw/`
  - `ws/` and `grpc/`
    - `c1-m200/`, `c10-m2000/`, `c50-m10000/`
      - `run-01-cold.json`, `run-02-steady.json`, ...
      - `run-01-cold.runner.log`, `run-01-cold.server.log`, `run-01-cold.stats.log`
- `aggregates/`
  - `ws-summary.json`, `grpc-summary.json`, `comparison-summary.json`

## 4) Preflight checklist

From `projects/grpc-chat-rs-performance`:

1. Confirm compose file paths are valid on this machine:
   - `rust-grpc` dockerfile path in `podman-compose.yml`
   - gRPC proto mount path for `benchmark-grpc`
2. Ensure ports are free:
   - `8080` for ws
   - `50051` for grpc
3. Reset prior transient capture output (optional):
   - remove only `artifacts/capture/*` (leave historical artifacts untouched)

## 5) One-time setup commands

```bash
mkdir -p artifacts/capture/raw/ws artifacts/capture/raw/grpc artifacts/capture/aggregates
podman compose build nodejs-ws rust-grpc benchmark-ws benchmark-grpc
podman compose up -d nodejs-ws rust-grpc
```

## 6) Capture commands (copy/paste)

Run from `projects/grpc-chat-rs-performance`.

```bash
PROFILE_KEYS=("c1-m200" "c10-m2000" "c50-m10000")
PROFILE_CONC=(1 10 50)
PROFILE_MSGS=(200 2000 10000)

for i in "${!PROFILE_KEYS[@]}"; do
  key="${PROFILE_KEYS[$i]}"
  conc="${PROFILE_CONC[$i]}"
  msgs="${PROFILE_MSGS[$i]}"

  mkdir -p "artifacts/capture/raw/ws/$key" "artifacts/capture/raw/grpc/$key"

  for run in 1 2 3 4 5; do
    pass="steady"
    if [ "$run" -eq 1 ]; then pass="cold"; fi

    ws_json="/artifacts/capture/raw/ws/$key/run-0${run}-${pass}.json"
    grpc_json="/artifacts/capture/raw/grpc/$key/run-0${run}-${pass}.json"

    # Node.js WebSocket benchmark + logs
    podman stats --no-stream --format "{{.Name}} {{.CPUPerc}} {{.MemUsage}}" \
      > "artifacts/capture/raw/ws/$key/run-0${run}-${pass}.stats.log"

    podman compose run --rm \
      -e BENCH_MODE=ws \
      -e TARGET_HOST=nodejs-ws \
      -e TARGET_PORT=8080 \
      -e CONCURRENCY="$conc" \
      -e MESSAGE_COUNT="$msgs" \
      -e OUTPUT_PATH="$ws_json" \
      benchmark-ws \
      > "artifacts/capture/raw/ws/$key/run-0${run}-${pass}.runner.log" 2>&1

    podman compose logs --no-color --tail=200 nodejs-ws \
      > "artifacts/capture/raw/ws/$key/run-0${run}-${pass}.server.log"

    # Rust gRPC benchmark + logs
    podman stats --no-stream --format "{{.Name}} {{.CPUPerc}} {{.MemUsage}}" \
      > "artifacts/capture/raw/grpc/$key/run-0${run}-${pass}.stats.log"

    podman compose run --rm \
      -e BENCH_MODE=grpc \
      -e TARGET_HOST=rust-grpc \
      -e TARGET_PORT=50051 \
      -e CONCURRENCY="$conc" \
      -e MESSAGE_COUNT="$msgs" \
      -e OUTPUT_PATH="$grpc_json" \
      benchmark-grpc \
      > "artifacts/capture/raw/grpc/$key/run-0${run}-${pass}.runner.log" 2>&1

    podman compose logs --no-color --tail=200 rust-grpc \
      > "artifacts/capture/raw/grpc/$key/run-0${run}-${pass}.server.log"
  done
done
```

## 7) Aggregate step (manual method)

For each target/profile, compute and store:

- throughput: mean, p50, p95, min, max
- latency p50/p95/p99: mean, min, max
- variance notes (run-to-run spread)
- cold vs steady delta

Write final summary into:

- `artifacts/capture/aggregates/ws-summary.json`
- `artifacts/capture/aggregates/grpc-summary.json`
- `artifacts/capture/aggregates/comparison-summary.json`

## 8) Video-ready picks

Pick these for scenes:

- Best explanatory ws run: one where send/ack progress is clean and complete.
- Best explanatory grpc run: one that clearly shows auth + recv progress + final summary.
- One cold run and one steady run per target to show warmup effect.
- One profile per load tier (`c1`, `c10`, `c50`) for chart progression.

## 9) Post-capture sanity checks

- Every profile has 5 runs for both targets.
- No missing `*.json` output files.
- Logs include startup, progress, and completion lines.
- Resource snapshots exist for every run.
- Aggregate summaries match raw data counts.
