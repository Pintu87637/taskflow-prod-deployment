import assert from 'node:assert/strict';

const baseUrl = process.env.SMOKE_URL || 'http://127.0.0.1:4001';
const expectedEnv = process.env.EXPECTED_ENV;
const expectedVersion = process.env.EXPECTED_VERSION;

/**
 * Post-deploy smoke test verifying health, UI, security headers, CRUD, and metrics.
 */
async function runSmokeTests() {
  const healthRes = await fetch(`${baseUrl}/health`);
  assert.equal(healthRes.status, 200, `Expected /health 200, got ${healthRes.status}`);
  const health = await healthRes.json();
  assert.equal(health.status, 'ok');
  assert.equal(health.database, 'connected');
  if (expectedEnv) assert.equal(health.env, expectedEnv);
  if (expectedVersion) assert.equal(health.version, expectedVersion);

  assert.equal(healthRes.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(healthRes.headers.get('x-frame-options'), 'DENY');

  const uiRes = await fetch(`${baseUrl}/`);
  assert.equal(uiRes.status, 200);
  const html = await uiRes.text();
  assert.ok(html.includes('TaskFlow Service'), 'Landing page missing title');

  const createRes = await fetch(`${baseUrl}/api/tasks`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: `Smoke check (${health.env} v${health.version})`, priority: 'high' }),
  });
  assert.equal(createRes.status, 201);
  const { task } = await createRes.json();

  const patchRes = await fetch(`${baseUrl}/api/tasks/${task.id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'done' }),
  });
  assert.equal(patchRes.status, 200);

  const delRes = await fetch(`${baseUrl}/api/tasks/${task.id}`, { method: 'DELETE' });
  assert.equal(delRes.status, 200);

  const metricsRes = await fetch(`${baseUrl}/metrics`);
  assert.equal(metricsRes.status, 200);
  const metrics = await metricsRes.json();
  assert.equal(metrics.statusCodes['5xx'], 0, 'Unexpected 5xx errors during smoke test');

  console.log(
    JSON.stringify({
      smokeTest: 'passed',
      url: baseUrl,
      env: health.env,
      version: health.version,
      p95LatencyMs: metrics.latencyMs.p95,
    })
  );
}

runSmokeTests().catch((err) => {
  console.error('Smoke test failed:', err.message);
  process.exit(1);
});
