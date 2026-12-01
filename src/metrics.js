/**
 * Collects runtime observability metrics (traffic, errors, latency percentiles, memory).
 */
export function createMetrics({ appEnv, appVersion }) {
  const startedAt = Date.now();
  const latenciesMs = [];
  const statusBuckets = { '2xx': 0, '4xx': 0, '5xx': 0 };
  const routeCounts = new Map();
  let totalRequests = 0;

  function record(route, statusCode, durationMs) {
    totalRequests += 1;
    routeCounts.set(route, (routeCounts.get(route) || 0) + 1);

    if (statusCode >= 500) statusBuckets['5xx'] += 1;
    else if (statusCode >= 400) statusBuckets['4xx'] += 1;
    else if (statusCode >= 200 && statusCode < 300) statusBuckets['2xx'] += 1;

    latenciesMs.push(durationMs);
    // Bound in-memory window to avoid unbounded growth in long-running processes.
    if (latenciesMs.length > 500) {
      latenciesMs.shift();
    }
  }

  function percentile(sorted, p) {
    if (sorted.length === 0) return 0;
    const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
    return Number(sorted[index].toFixed(2));
  }

  function snapshot() {
    const sorted = [...latenciesMs].sort((a, b) => a - b);
    const avg = sorted.length
      ? Number((sorted.reduce((acc, v) => acc + v, 0) / sorted.length).toFixed(2))
      : 0;
    const mem = process.memoryUsage();
    const errorRate = totalRequests
      ? Number(((statusBuckets['5xx'] / totalRequests) * 100).toFixed(2))
      : 0;

    return {
      env: appEnv,
      version: appVersion,
      uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
      traffic: {
        totalRequests,
        routes: Object.fromEntries(routeCounts),
      },
      statusCodes: { ...statusBuckets },
      errorRatePercent: errorRate,
      latencyMs: {
        avg,
        p50: percentile(sorted, 50),
        p95: percentile(sorted, 95),
      },
      saturation: {
        rssMb: Number((mem.rss / 1024 / 1024).toFixed(2)),
        heapUsedMb: Number((mem.heapUsed / 1024 / 1024).toFixed(2)),
      },
    };
  }

  return { record, snapshot };
}
