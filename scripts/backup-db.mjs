import fs from 'node:fs';
import path from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import { loadConfig } from '../src/config.js';

/**
 * Performs a hot SQLite backup, verifies integrity, and trims old snapshots.
 */
export async function backupDatabase(env = process.env, keepCount = 5) {
  const config = loadConfig(env);
  if (!fs.existsSync(config.dbPath)) {
    throw new Error(`Database file does not exist: ${config.dbPath}`);
  }

  fs.mkdirSync(config.backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = path.join(config.backupDir, `${config.appEnv}-${stamp}.db`);

  const source = new DatabaseSync(config.dbPath);
  try {
    await backup(source, backupPath);
  } finally {
    source.close();
  }

  const checkDb = new DatabaseSync(backupPath);
  try {
    const integrity = checkDb.prepare('PRAGMA integrity_check;').get();
    if (integrity?.integrity_check !== 'ok') {
      throw new Error(`Backup integrity check failed: ${JSON.stringify(integrity)}`);
    }
  } finally {
    checkDb.close();
  }

  // Retain only the newest N backups to bound disk usage.
  const backups = fs
    .readdirSync(config.backupDir)
    .filter((f) => f.endsWith('.db'))
    .sort()
    .reverse();

  for (const oldFile of backups.slice(keepCount)) {
    fs.unlinkSync(path.join(config.backupDir, oldFile));
  }

  return {
    env: config.appEnv,
    source: config.dbPath,
    backupPath,
    bytes: fs.statSync(backupPath).size,
    retainedBackups: Math.min(backups.length, keepCount),
  };
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}`) {
  backupDatabase()
    .then((result) => console.log(JSON.stringify(result)))
    .catch((err) => {
      console.error('Backup failed:', err.message);
      process.exit(1);
    });
}
