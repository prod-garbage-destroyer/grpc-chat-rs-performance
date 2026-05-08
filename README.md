# grpc-chat-rs-performance

Benchmark and walkthrough project comparing a Node.js WebSocket chat path against a Rust gRPC chat path.

## What is in this repo

- `proto/chat.proto`: shared message and RPC contract.
- `implementations/nodejs-ws`: WebSocket baseline server.
- `implementations/rust-grpc`: Rust benchmark server.
- `implementations/benchmark-runner`: load generator for both targets.
- `podman-compose.yml`: local orchestration for targets and runner.
- `artifacts/`: benchmark outputs and summary artifacts.
- `CAPTURE-PLAN.md`: repeatable multi-run capture runbook.

## Quick start

From this directory:

```bash
podman compose build nodejs-ws rust-grpc benchmark-ws benchmark-grpc
podman compose up -d nodejs-ws rust-grpc
```

Run WS benchmark:

```bash
podman compose run --rm benchmark-ws
```

Run gRPC benchmark:

```bash
podman compose run --rm benchmark-grpc
```

Outputs are written to `artifacts/ws.json` and `artifacts/grpc.json` by default.

## Reproducible capture workflow

Use `CAPTURE-PLAN.md` for full-profile runs (cold + steady, multiple repeats, logs, stats, and aggregate files).

Quick execution script:

```bash
./scripts/run-capture.sh
```

Optional repeat override:

```bash
REPEATS=3 ./scripts/run-capture.sh
```

Run a single profile only:

```bash
PROFILE_FILTER=c50-m10000 ./scripts/run-capture.sh
```

Increase benchmark timeout for heavy profiles:

```bash
MAX_RUN_SECONDS=360 PROFILE_FILTER=c50-m10000 ./scripts/run-capture.sh
```

Aggregate captured JSON outputs:

```bash
./scripts/aggregate-capture.cjs
```
