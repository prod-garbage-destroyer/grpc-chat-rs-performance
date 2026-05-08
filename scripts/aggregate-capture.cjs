#!/usr/bin/env node

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const RAW_DIR = path.join(ROOT, 'artifacts', 'capture', 'raw');
const OUT_DIR = path.join(ROOT, 'artifacts', 'capture', 'aggregates');

const PROFILES = ['c1-m200', 'c10-m2000', 'c50-m10000'];

const ensureDir = (dir) => fs.mkdirSync(dir, { recursive: true });
const readJson = (filePath) => JSON.parse(fs.readFileSync(filePath, 'utf8'));

const mean = (vals) => (vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null);
const min = (vals) => (vals.length ? Math.min(...vals) : null);
const max = (vals) => (vals.length ? Math.max(...vals) : null);

const percentile = (vals, p) => {
  if (!vals.length) return null;
  const sorted = [...vals].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.floor(sorted.length * p));
  return sorted[idx];
};

const summarizeRuns = (runs) => {
  const throughput = runs.map((r) => r.throughput);
  const p50 = runs.map((r) => r.latencies?.p50).filter((v) => typeof v === 'number');
  const p95 = runs.map((r) => r.latencies?.p95).filter((v) => typeof v === 'number');
  const p99 = runs.map((r) => r.latencies?.p99).filter((v) => typeof v === 'number');

  return {
    runCount: runs.length,
    throughput: {
      mean: mean(throughput),
      min: min(throughput),
      max: max(throughput),
      p50: percentile(throughput, 0.5),
      p95: percentile(throughput, 0.95),
    },
    latencyMs: {
      p50: { mean: mean(p50), min: min(p50), max: max(p50) },
      p95: { mean: mean(p95), min: min(p95), max: max(p95) },
      p99: { mean: mean(p99), min: min(p99), max: max(p99) },
    },
  };
};

const loadTargetProfileRuns = (target, profile) => {
  const dir = path.join(RAW_DIR, target, profile);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => ({ file: f, ...readJson(path.join(dir, f)) }));
};

const buildTargetSummary = (target) => {
  const profiles = {};
  for (const profile of PROFILES) {
    const runs = loadTargetProfileRuns(target, profile);
    const cold = runs.filter((r) => r.file.includes('-cold.'));
    const steady = runs.filter((r) => r.file.includes('-steady.'));

    profiles[profile] = {
      runs,
      summaries: {
        all: summarizeRuns(runs),
        cold: summarizeRuns(cold),
        steady: summarizeRuns(steady),
      },
    };
  }

  return {
    target,
    generatedAt: new Date().toISOString(),
    profiles,
  };
};

const safeNum = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

const buildComparison = (wsSummary, grpcSummary) => {
  const profiles = {};

  for (const profile of PROFILES) {
    const wsAll = wsSummary.profiles[profile]?.summaries?.all;
    const grpcAll = grpcSummary.profiles[profile]?.summaries?.all;

    const wsTp = safeNum(wsAll?.throughput?.mean);
    const grpcTp = safeNum(grpcAll?.throughput?.mean);
    const wsP95 = safeNum(wsAll?.latencyMs?.p95?.mean);
    const grpcP95 = safeNum(grpcAll?.latencyMs?.p95?.mean);

    profiles[profile] = {
      wsRunCount: wsAll?.runCount ?? 0,
      grpcRunCount: grpcAll?.runCount ?? 0,
      throughputMean: {
        ws: wsTp,
        grpc: grpcTp,
        wsOverGrpc: wsTp && grpcTp ? wsTp / grpcTp : null,
      },
      latencyP95MeanMs: {
        ws: wsP95,
        grpc: grpcP95,
        grpcOverWs: wsP95 && grpcP95 ? grpcP95 / wsP95 : null,
      },
      dataCompleteness: {
        wsComplete: wsAll?.runCount === 5,
        grpcComplete: grpcAll?.runCount === 5,
      },
    };
  }

  return {
    generatedAt: new Date().toISOString(),
    profiles,
  };
};

ensureDir(OUT_DIR);

const wsSummary = buildTargetSummary('ws');
const grpcSummary = buildTargetSummary('grpc');
const comparison = buildComparison(wsSummary, grpcSummary);

fs.writeFileSync(path.join(OUT_DIR, 'ws-summary.json'), JSON.stringify(wsSummary, null, 2));
fs.writeFileSync(path.join(OUT_DIR, 'grpc-summary.json'), JSON.stringify(grpcSummary, null, 2));
fs.writeFileSync(
  path.join(OUT_DIR, 'comparison-summary.json'),
  JSON.stringify(comparison, null, 2),
);

console.log('Wrote aggregates:');
console.log('- artifacts/capture/aggregates/ws-summary.json');
console.log('- artifacts/capture/aggregates/grpc-summary.json');
console.log('- artifacts/capture/aggregates/comparison-summary.json');
