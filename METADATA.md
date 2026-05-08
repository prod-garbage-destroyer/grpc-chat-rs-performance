# Video Metadata & Script

## Info
- **Topic:** gRPC vs WebSockets: The Rust Chat Showdown
- **Slug:** `grpc-chat-rs-performance`
- **Platform:** shorts
- **Stance:** gRPC + Rust is the industrial-grade choice for zero-latency communication over WebSocket + Node.js.
- **Voice:** Cold Machine

## Script & Visual Plan

| Scene | Visual / HUD | Script (Narration) |
| :--- | :--- | :--- |
| 1. Hook | Side-by-side comparison: JSON payload (red) vs. Protobuf binary payload (green). | WebSockets are the default. gRPC is the industrial option. Today we build both and measure the truth. |
| 2. Repo Tour | macOS style project tree. Highlight `proto/`, `src/handlers`, and the absence of `node_modules`. | This Rust repo is lean. Proto definitions, handler code, and no massive dependency dump. |
| 3. Step 1: Proto | Zed-style editor showing `proto/chat.proto`, caret on `ChatStream`. | First we define the contract. A bidirectional stream in one line: `ChatStream` takes a stream and returns a stream. |
| 4. Step 2: Rust Handler | Zed-style editor showing `src/handlers/chat_handler.rs`, highlight `mpsc::channel(100)` and client map. | Then we wire it up. Tokio channels fan out messages and keep the stream hot. |
| 5. Step 3: WebSocket Server | Zed-style editor showing `implementations/nodejs-ws/server.js`. | Baseline server: parse JSON, broadcast, ACK back to the sender. |
| 6. Step 4: Benchmark Runner | Zed-style editor showing `implementations/benchmark-runner/benchmark.js`. | The runner connects clients, sends 200 messages, and records latency and throughput. |
| 7. Dataflow | Mermaid dataflow diagram showing client -> server -> broadcast. | This is the flow: one message in, fanout to everyone, ACK back for timing. |
| 8. Benchmark | KPI Panel for throughput + p95. | Result: WebSocket wins under minimal load. gRPC loses because auth + SQLite writes dominate. |
| 9. Verdict | Overkill Meter UI spiking to "YES" with caveat label. | gRPC is still the right long-term move when you remove DB writes from the hot path. But here, WebSocket wins. |
| 10. Commit Trail | Terminal showing `git log --oneline` entries. | We built it step by step. Check the GitHub link for the full commit history. |
