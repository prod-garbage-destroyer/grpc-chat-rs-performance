# Fairness Policy

- Same functionality: both services accept a message, broadcast it, and ACK the sender.
- Same payload shape: identical fields and sizes for each message.
- Same workload: 10 concurrent clients, identical request mix, identical warmup and measurement runs.
- Same hardware: executed on the same host using Podman with identical container limits.
- Same warmup rules: 1 warmup run before measurement.
- Same retry policy: one retry per failed benchmark run, recorded in logs.
- Optimization policy: idiomatic defaults only (no custom tuning beyond standard configs).

If any target fails functional checks, benchmarking stops for that target and is recorded in artifacts.
