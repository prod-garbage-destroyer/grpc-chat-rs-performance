# Rust gRPC Benchmark Server

## Run (Podman)

Build:
```
podman build -t rust-grpc-benchmark -f Dockerfile .
```

Run:
```
podman run --rm -p 50051:50051 rust-grpc-benchmark
```

## Notes

- Exposes gRPC `Auth` and `Chat` services from `proto/chat.proto`.
- Server address is controlled by `SERVER_ADDR` (default `0.0.0.0:50051`).
