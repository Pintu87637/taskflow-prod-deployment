import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { openDatabase } from './db.js';
import { createLogger } from './logger.js';
import { createMetrics } from './metrics.js';

const config = loadConfig();
const logger = createLogger(config);
const db = openDatabase(config.dbPath);
const metrics = createMetrics(config);
const server = createApp({ config, db, logger, metrics });

server.listen(config.port, config.host, () => {
  logger.info('server_started', {
    url: `http://${config.host}:${config.port}`,
    dbPath: config.dbPath,
  });
});

function shutdown(signal) {
  logger.info('server_shutting_down', { signal });
  server.close(() => {
    db.close();
    logger.info('server_stopped');
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
