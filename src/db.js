import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const VALID_PRIORITIES = new Set(['low', 'medium', 'high']);
const VALID_STATUSES = new Set(['open', 'in_progress', 'done']);

/**
 * Opens the SQLite database, enables WAL mode, and applies idempotent migrations.
 */
export function openDatabase(dbPath) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      applied_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      priority TEXT NOT NULL DEFAULT 'medium',
      status TEXT NOT NULL DEFAULT 'open',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  const migrationExists = db
    .prepare('SELECT 1 FROM schema_migrations WHERE version = ?')
    .get(1);
  if (!migrationExists) {
    db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(
      1,
      new Date().toISOString()
    );
  }

  function healthCheck() {
    const row = db.prepare('SELECT 1 AS ok').get();
    return row?.ok === 1;
  }

  function listTasks() {
    return db
      .prepare('SELECT id, title, priority, status, created_at, updated_at FROM tasks ORDER BY id DESC')
      .all();
  }

  function createTask({ title, priority = 'medium' }) {
    const cleanTitle = typeof title === 'string' ? title.trim() : '';
    if (cleanTitle.length < 2 || cleanTitle.length > 120) {
      throw new ValidationError('Title must be between 2 and 120 characters.');
    }
    if (!VALID_PRIORITIES.has(priority)) {
      throw new ValidationError('Priority must be one of: low, medium, high.');
    }
    const now = new Date().toISOString();
    const result = db
      .prepare(
        'INSERT INTO tasks (title, priority, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
      )
      .run(cleanTitle, priority, 'open', now, now);

    return db.prepare('SELECT * FROM tasks WHERE id = ?').get(result.lastInsertRowid);
  }

  function updateTaskStatus(id, status) {
    if (!VALID_STATUSES.has(status)) {
      throw new ValidationError('Status must be one of: open, in_progress, done.');
    }
    const now = new Date().toISOString();
    const result = db
      .prepare('UPDATE tasks SET status = ?, updated_at = ? WHERE id = ?')
      .run(status, now, id);
    if (result.changes === 0) return null;
    return db.prepare('SELECT * FROM tasks WHERE id = ?').get(id);
  }

  function deleteTask(id) {
    const result = db.prepare('DELETE FROM tasks WHERE id = ?').run(id);
    return result.changes > 0;
  }

  function close() {
    db.close();
  }

  return {
    raw: db,
    healthCheck,
    listTasks,
    createTask,
    updateTaskStatus,
    deleteTask,
    close,
  };
}

export class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ValidationError';
  }
}
