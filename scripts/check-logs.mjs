import fs from 'node:fs';
import path from 'node:path';

/**
 * Parses structured JSON logs for an environment and summarizes traffic, errors, and slow requests.
 */
export function analyzeLogs(targetEnv = 'production', slowThresholdMs = 50) {
  const logPath = path.resolve(process.cwd(), 'deployments', targetEnv, 'logs', `${targetEnv}.log`);
  if (!fs.existsSync(logPath)) {
    throw new Error(`Log file not found: ${logPath}`);
  }

  const lines = fs
    .readFileSync(logPath, 'utf8')
    .trim()
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line));

  let totalRequests = 0;
  let errors5xx = 0;
  let client4xx = 0;
  const slowRequests = [];
  const errorEvents = [];

  for (const entry of lines) {
    if (entry.level === 'error') {
      errorEvents.push(entry);
    }
    if (entry.message === 'http_request') {
      totalRequests += 1;
      if (entry.statusCode >= 500) {
        errors5xx += 1;
        errorEvents.push(entry);
      } else if (entry.statusCode >= 400) {
        client4xx += 1;
      }
      if (entry.durationMs > slowThresholdMs) {
        slowRequests.push({
          route: entry.route,
          durationMs: entry.durationMs,
          requestId: entry.requestId,
        });
      }
    }
  }

  return {
    env: targetEnv,
    logPath,
    totalLogEntries: lines.length,
    totalRequests,
    client4xx,
    errors5xx,
    slowRequestCount: slowRequests.length,
    slowRequests: slowRequests.slice(-5),
    recentErrors: errorEvents.slice(-5),
  };
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}`) {
  const envIdx = process.argv.indexOf('--env');
  const targetEnv = envIdx !== -1 ? process.argv[envIdx + 1] : 'production';
  console.log(JSON.stringify(analyzeLogs(targetEnv), null, 2));
}
