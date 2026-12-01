import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ValidationError } from './db.js';
import { createSecurityGuard } from './security.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_INDEX_PATH = path.resolve(__dirname, '../public/index.html');

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

async function readJsonBody(req, maxBytes = 16_384) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) {
      throw new ValidationError('Request payload too large.');
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw new ValidationError('Invalid JSON payload.');
  }
}

/**
 * Creates the TaskFlow HTTP server with health checks, metrics, security, and task CRUD.
 */
export function createApp({ config, db, logger, metrics }) {
  const security = createSecurityGuard(config);
  const indexHtml = fs.readFileSync(PUBLIC_INDEX_PATH, 'utf8');

  const server = http.createServer(async (req, res) => {
    const startNs = process.hrtime.bigint();
    const requestId = crypto.randomUUID();
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const route = url.pathname;

    res.setHeader('X-Request-Id', requestId);
    security.applyHeaders(req, res);

    res.on('finish', () => {
      const durationMs = Number(process.hrtime.bigint() - startNs) / 1e6;
      metrics.record(route, res.statusCode, durationMs);
      logger.info('http_request', {
        requestId,
        method: req.method,
        route,
        statusCode: res.statusCode,
        durationMs: Number(durationMs.toFixed(2)),
      });
    });

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const rate = security.checkRateLimit(req);
    res.setHeader('X-RateLimit-Remaining', String(rate.remaining));
    if (!rate.allowed) {
      sendJson(res, 429, { error: 'Rate limit exceeded. Try again shortly.', requestId });
      return;
    }

    try {
      // Used to test automated smoke-check failure & rollback during deployment exercises.
      if (config.simulateCrash && route === '/health') {
        sendJson(res, 503, { status: 'unhealthy', reason: 'simulated_release_regression' });
        return;
      }

      if (req.method === 'GET' && route === '/') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(indexHtml);
        return;
      }

      if (req.method === 'GET' && (route === '/health' || route === '/readyz')) {
        const dbHealthy = db.healthCheck();
        const status = dbHealthy ? 200 : 503;
        sendJson(res, status, {
          status: dbHealthy ? 'ok' : 'degraded',
          env: config.appEnv,
          version: config.appVersion,
          database: dbHealthy ? 'connected' : 'unavailable',
          timestamp: new Date().toISOString(),
        });
        return;
      }

      if (req.method === 'GET' && route === '/metrics') {
        sendJson(res, 200, metrics.snapshot());
        return;
      }

      if (req.method === 'GET' && route === '/api/tasks') {
        sendJson(res, 200, { tasks: db.listTasks() });
        return;
      }

      if (req.method === 'POST' && route === '/api/tasks') {
        const body = await readJsonBody(req);
        const task = db.createTask(body);
        sendJson(res, 201, { task });
        return;
      }

      const taskMatch = route.match(/^\/api\/tasks\/(\d+)$/);
      if (taskMatch && req.method === 'PATCH') {
        const body = await readJsonBody(req);
        const updated = db.updateTaskStatus(Number(taskMatch[1]), body.status);
        if (!updated) {
          sendJson(res, 404, { error: 'Task not found.' });
          return;
        }
        sendJson(res, 200, { task: updated });
        return;
      }

      if (taskMatch && req.method === 'DELETE') {
        const deleted = db.deleteTask(Number(taskMatch[1]));
        if (!deleted) {
          sendJson(res, 404, { error: 'Task not found.' });
          return;
        }
        sendJson(res, 200, { deleted: true });
        return;
      }

      sendJson(res, 404, { error: 'Route not found.' });
    } catch (err) {
      if (err instanceof ValidationError) {
        sendJson(res, 400, { error: err.message, requestId });
        return;
      }
      logger.error('unhandled_request_error', {
        requestId,
        route,
        error: err.message,
      });
      sendJson(res, 500, { error: 'Internal server error.', requestId });
    }
  });

  return server;
}
