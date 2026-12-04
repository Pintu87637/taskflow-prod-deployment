import path from 'node:path';

/**
 * Loads and validates runtime configuration from environment variables.
 * Fails fast in production if required security settings are invalid.
 */
export function loadConfig(env = process.env) {
  const appEnv = env.APP_ENV || env.NODE_ENV || 'development';
  const port = Number(env.PORT || (appEnv === 'staging' ? 4001 : 4000));
  const host = env.HOST || (appEnv === 'development' ? '127.0.0.1' : '0.0.0.0');
  const baseDir = env.BASE_DIR || process.cwd();

  const dbPath = path.resolve(baseDir, env.DB_PATH || `data/${appEnv}.db`);
  const logFile = path.resolve(baseDir, env.LOG_FILE || `logs/${appEnv}.log`);
  const backupDir = path.resolve(baseDir, env.BACKUP_DIR || `backups/${appEnv}`);
  const allowedOrigin = env.CORS_ORIGIN || `http://${host}:${port}`;
  const rateLimitMax = Number(env.RATE_LIMIT_MAX || 120);
  const rateLimitWindowMs = Number(env.RATE_LIMIT_WINDOW_MS || 60_000);
  const appVersion = env.APP_VERSION || '1.0.0';
  const simulateCrash = env.SIMULATE_CRASH === 'true';

  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`Invalid PORT value: ${env.PORT}`);
  }
  if (appEnv === 'production' && allowedOrigin === '*') {
    throw new Error('Wildcard CORS_ORIGIN (*) is forbidden in production.');
  }

  return Object.freeze({
    appEnv,
    nodeEnv: env.NODE_ENV || (appEnv === 'development' ? 'development' : 'production'),
    port,
    host,
    baseDir,
    dbPath,
    logFile,
    backupDir,
    allowedOrigin,
    rateLimitMax,
    rateLimitWindowMs,
    appVersion,
    simulateCrash,
  });
}
