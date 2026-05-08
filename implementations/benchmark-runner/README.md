# Benchmark Runner

Runs a throughput + latency benchmark against either the WebSocket or gRPC target.

Environment:
- BENCH_MODE=ws|grpc
- TARGET_HOST
- TARGET_PORT
- CONCURRENCY
- MESSAGE_COUNT
- OUTPUT_PATH
- GRPC_PROTO
- GRPC_PACKAGE
- GRPC_SERVICE

Example:
```
podman run --rm \
  -e BENCH_MODE=ws \
  -e TARGET_HOST=nodejs-ws \
  -e TARGET_PORT=8080 \
  -e CONCURRENCY=10 \
  -e MESSAGE_COUNT=10000 \
  -e OUTPUT_PATH=/artifacts/ws.json \
  -v ./artifacts:/artifacts \
  benchmark-runner
```
