import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { loadConfig } from '../src/config.js';

/**
 * Verifies a backup snapshot and restores it over the target environment database.
 */
export function restoreDatabase(backupPathArg, env = process.env) {
  const config = loadConfig(env);
  const backupPath = backupPathArg ? path.resolve(backupPathArg) : findLatestBackup(config.backupDir);
  if (!backupPath || !fs.existsSync(backupPath)) {
    throw new Error(`Backup file not found: ${backupPath || config.backupDir}`);
  }

  const checkDb = new DatabaseSync(backupPath);
  try {
    const integrity = checkDb.prepare('PRAGMA integrity_check;').get();
    if (integrity?.integrity_check !== 'ok') {
      throw new Error(`Cannot restore corrupt backup: ${JSON.stringify(integrity)}`);
    }
  } finally {
    checkDb.close();
  }

  fs.mkdirSync(path.dirname(config.dbPath), { recursive: true });
  fs.copyFileSync(backupPath, config.dbPath);

  return {
    env: config.appEnv,
    restoredFrom: backupPath,
    targetDb: config.dbPath,
  };
}

function findLatestBackup(backupDir) {
  if (!fs.existsSync(backupDir)) return null;
  const files = fs
    .readdirSync(backupDir)
    .filter((f) => f.endsWith('.db'))
    .sort()
    .reverse();
  return files[0] ? path.join(backupDir, files[0]) : null;
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}`) {
  try {
    const result = restoreDatabase(process.argv[2]);
    console.log(JSON.stringify(result));
  } catch (err) {
    console.error('Restore failed:', err.message);
    process.exit(1);
  }
}
