# TaskFlow Production Operations & Rollback Runbook

## 1. Environments
| Environment | Port | Database | Logs | Backups |
|---|---|---|---|---|
| **Staging** | `4001` | `deployments/staging/data/staging.db` | `deployments/staging/logs/staging.log` | `deployments/staging/backups/` |
| **Production** | `4000` | `deployments/production/data/production.db` | `deployments/production/logs/production.log` | `deployments/production/backups/` |

## 2. Standard Release Commands
1. Run tests: `npm test`
2. Build artifact: `node scripts/build.mjs --version 1.0.0`
3. Deploy to staging: `node scripts/deploy.mjs --env staging --version 1.0.0`
4. Promote to production: `node scripts/deploy.mjs --env production --version 1.0.0`
5. Full automated pipeline (including incident/rollback drill): `node scripts/pipeline.mjs --simulate-incident`

## 3. Monitoring, Metrics & Log Inspection
- **Health check:** `GET /health` or `GET /readyz` (must return HTTP `200` and `database: "connected"`).
- **Golden Signals:** `GET /metrics` returns request counts, `2xx`/`4xx`/`5xx` counts, `errorRatePercent`, `latencyMs` (`avg`, `p50`, `p95`), and memory RSS/heap saturation.
- **Analyze logs:** `node scripts/check-logs.mjs --env production` summarizes total requests, HTTP `4xx`/`5xx` errors, and slow requests (>50 ms).

## 4. Backups & Disaster Recovery
- Every deployment automatically creates a pre-deploy and post-deploy SQLite snapshot via `node:sqlite` `backup()` and verifies `PRAGMA integrity_check`.
- Manual backup: `APP_ENV=production DB_PATH=deployments/production/data/production.db BACKUP_DIR=deployments/production/backups node scripts/backup-db.mjs`
- Restore latest backup: `APP_ENV=production DB_PATH=deployments/production/data/production.db BACKUP_DIR=deployments/production/backups node scripts/restore-db.mjs`

## 5. Incident Handling & Rollback
1. If `/health` fails or `5xx` errors spike after a release, **roll back immediately** before debugging:
   ```bash
   node scripts/rollback.mjs --env production
   ```
2. Check `deployments/production/release-state.json` to confirm `current` reverted to the previous healthy version.
3. Inspect recent error entries using `node scripts/check-logs.mjs --env production`.
4. Fix the defect locally, verify with `npm test`, deploy to `staging` first, and then promote the hotfix to `production`.
