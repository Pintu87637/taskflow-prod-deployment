import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { openDatabase } from '../src/db.js';
import { createLogger } from '../src/logger.js';
import { createMetrics } from '../src/metrics.js';

describe('TaskFlow Production Readiness Tests', () => {
  let tmpDir;
  let server;
  let db;
  let baseUrl;

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'taskflow-test-'));
    const config = loadConfig({
      APP_ENV: 'staging',
      NODE_ENV: 'production',
      PORT: '0',
      HOST: '127.0.0.1',
      BASE_DIR: tmpDir,
      RATE_LIMIT_MAX: '50',
      APP_VERSION: '1.0.0-test',
    });
    const logger = createLogger({ ...config, silentStdout: true });
    db = openDatabase(config.dbPath);
    const metrics = createMetrics(config);
    server = createApp({ config, db, logger, metrics });

    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('rejects wildcard CORS in production config', () => {
    assert.throws(
      () => loadConfig({ APP_ENV: 'production', CORS_ORIGIN: '*' }),
      /Wildcard CORS_ORIGIN/
    );
  });

  it('returns /health with database status and security headers', async () => {
    const res = await fetch(`${baseUrl}/health`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('x-frame-options'), 'DENY');
    assert.ok(res.headers.get('strict-transport-security'));
    const body = await res.json();
    assert.equal(body.status, 'ok');
    assert.equal(body.database, 'connected');
    assert.equal(body.version, '1.0.0-test');
  });

  it('validates input and completes full task CRUD lifecycle', async () => {
    const badRes = await fetch(`${baseUrl}/api/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'a' }),
    });
    assert.equal(badRes.status, 400);

    const createRes = await fetch(`${baseUrl}/api/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Verify staging smoke tests', priority: 'high' }),
    });
    assert.equal(createRes.status, 201);
    const { task } = await createRes.json();
    assert.equal(task.status, 'open');

    const patchRes = await fetch(`${baseUrl}/api/tasks/${task.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'done' }),
    });
    assert.equal(patchRes.status, 200);
    const patched = await patchRes.json();
    assert.equal(patched.task.status, 'done');

    const delRes = await fetch(`${baseUrl}/api/tasks/${task.id}`, { method: 'DELETE' });
    assert.equal(delRes.status, 200);
  });

  it('records metrics and writes structured JSON logs', async () => {
    const res = await fetch(`${baseUrl}/metrics`);
    assert.equal(res.status, 200);
    const metrics = await res.json();
    assert.ok(metrics.traffic.totalRequests >= 4);
    assert.equal(metrics.errorRatePercent, 0);

    const logContent = fs.readFileSync(path.join(tmpDir, 'logs', 'staging.log'), 'utf8');
    const lines = logContent.trim().split('\n').map((line) => JSON.parse(line));
    assert.ok(lines.some((entry) => entry.message === 'http_request' && entry.requestId));
  });
});
