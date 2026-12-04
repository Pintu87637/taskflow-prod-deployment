# TaskFlow — Deployment and Production

Production-ready Node.js + SQLite (`node:sqlite`) service demonstrating the full **Deployment and Production** lifecycle: environment hardening, CI/CD pipeline, staging verification, production rollout, monitoring, backups, and automated rollback.

## Architecture & Production Features

- **Zero external npm runtime dependencies** — runs on Node.js 24 built-in `node:http`, `node:sqlite`, `node:crypto`, and `node:test`.
- **Security Hardening (`src/security.js`, `src/config.js`)**:
  - Strict CORS validation (rejects `*` in production)
  - Security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, `Content-Security-Policy`, `Strict-Transport-Security`)
  - Proxy-aware per-IP rate limiting (`X-RateLimit-Remaining`)
- **Health, Readiness & Observability (`src/app.js`, `src/logger.js`, `src/metrics.js`)**:
  - `GET /health` & `GET /readyz` — verifies SQLite database connectivity
  - `GET /metrics` — golden signals (`totalRequests`, `2xx`/`4xx`/`5xx`, `errorRatePercent`, `avg`/`p50`/`p95` latency, memory usage)
  - Structured JSON request/error logging with `X-Request-Id`
- **Container & Cloud Ready**:
  - Multi-stage non-root `Dockerfile` with `HEALTHCHECK`
  - `docker-compose.yml` for isolated `staging` (`:4001`) and `production` (`:4000`) profiles
  - `render.yaml` Blueprint for Render cloud deployment
  - `.github/workflows/ci-cd.yml` for automated CI -> Staging -> Production verification

## Local Verification & Staging/Production Pipeline

```bash
# 1. Run automated unit & integration tests
npm test

# 2. Run full local CI/CD pipeline (build -> staging -> smoke test -> production -> incident rollback drill)
node scripts/pipeline.mjs --simulate-incident

# 3. Inspect production logs & metrics
node scripts/check-logs.mjs --env production
```

See [docs/RUNBOOK.md](docs/RUNBOOK.md) for backup, restore, and emergency rollback commands.

## Cloud Deployment (Render)

1. Push this repository to GitHub (`main` branch).
2. On [Render](https://render.com), choose **New + -> Blueprint** (or **New + -> Web Service** with Docker runtime) and connect this repository.
3. Render reads `render.yaml`, builds the `Dockerfile`, checks `/health`, and exposes the live HTTPS URL.
