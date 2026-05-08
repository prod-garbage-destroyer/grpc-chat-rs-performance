# Summary

- Ran a minimal-load throughput/latency comparison (200 messages, concurrency 1).
- Node.js WebSocket measured ~19833.9 msg/sec with p95 4.71 ms.
- Rust gRPC measured ~294.5 msg/sec with p95 645.41 ms.
- gRPC path includes auth + SQLite persistence, which heavily impacts latency at this load.

Artifacts:
- benchmark-results.json
- charts-data.json
- verdict.json
- ws.json, grpc.json
