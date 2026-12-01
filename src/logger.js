import fs from 'node:fs';
import path from 'node:path';

/**
 * Structured JSON logger that writes to both stdout and an environment log file.
 */
export function createLogger({ appEnv, appVersion, logFile, silentStdout = false }) {
  fs.mkdirSync(path.dirname(logFile), { recursive: true });

  function write(level, message, meta = {}) {
    const entry = {
      timestamp: new Date().toISOString(),
      level,
      env: appEnv,
      version: appVersion,
      message,
      ...meta,
    };
    const line = JSON.stringify(entry);
    fs.appendFileSync(logFile, `${line}\n`, 'utf8');
    if (!silentStdout) {
      const stream = level === 'error' ? process.stderr : process.stdout;
      stream.write(`${line}\n`);
    }
    return entry;
  }

  return {
    info: (message, meta) => write('info', message, meta),
    warn: (message, meta) => write('warn', message, meta),
    error: (message, meta) => write('error', message, meta),
  };
}
