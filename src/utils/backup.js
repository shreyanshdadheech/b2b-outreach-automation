/**
 * Backup Utility
 * Creates and restores database backups
 */

const fs = require('fs');
const path = require('path');
const { getDB } = require('../db/sqlite');
const { today, toDateString, formatReadable } = require('./dateUtils');

// Backup directory
const BACKUP_DIR = path.join(process.cwd(), 'data', 'backups');

// Ensure backup directory exists
if (!fs.existsSync(BACKUP_DIR)) {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
}

/**
 * Get backup file path for a date
 */
function getBackupPath(date = null) {
  const dateStr = date || toDateString(new Date());
  return path.join(BACKUP_DIR, `backup_${dateStr}.db`);
}

/**
 * Get list of available backups
 */
function listBackups() {
  const files = fs.readdirSync(BACKUP_DIR)
    .filter(f => f.startsWith('backup_') && f.endsWith('.db'))
    .sort()
    .reverse();

  return files.map(f => {
    const filePath = path.join(BACKUP_DIR, f);
    const stats = fs.statSync(filePath);
    const dateStr = f.replace('backup_', '').replace('.db', '');

    return {
      filename: f,
      path: filePath,
      date: dateStr,
      size: stats.size,
      sizeMB: (stats.size / (1024 * 1024)).toFixed(2),
      created: stats.mtime
    };
  });
}

/**
 * Create a backup of the database
 */
function createBackup() {
  const dbPath = process.env.DB_PATH || './data/leads.db';
  const backupPath = getBackupPath();

  // Check if source database exists
  if (!fs.existsSync(dbPath)) {
    throw new Error(`Database not found: ${dbPath}`);
  }

  // Copy database file
  fs.copyFileSync(dbPath, backupPath);

  const stats = fs.statSync(backupPath);

  return {
    success: true,
    path: backupPath,
    size: stats.size,
    sizeMB: (stats.size / (1024 * 1024)).toFixed(2)
  };
}

/**
 * Restore a backup
 */
function restoreBackup(backupPath) {
  const dbPath = process.env.DB_PATH || './data/leads.db';

  // Check if backup exists
  if (!fs.existsSync(backupPath)) {
    throw new Error(`Backup not found: ${backupPath}`);
  }

  // Create a backup of current database before restoring
  const currentBackupPath = getBackupPath(toDateString(new Date()) + '_before_restore');
  if (fs.existsSync(dbPath)) {
    fs.copyFileSync(dbPath, currentBackupPath);
  }

  // Close existing connections
  const db = getDB();
  db.close();

  // Copy backup to database location
  fs.copyFileSync(backupPath, dbPath);

  // Get stats
  const stats = fs.statSync(backupPath);

  return {
    success: true,
    path: dbPath,
    size: stats.size,
    sizeMB: (stats.size / (1024 * 1024)).toFixed(2),
    previousBackup: currentBackupPath
  };
}

/**
 * Delete old backups (keep last N)
 */
function cleanupBackups(keep = 10) {
  const backups = listBackups();

  if (backups.length <= keep) {
    return { deleted: 0, kept: backups.length };
  }

  const toDelete = backups.slice(keep);
  let deleted = 0;

  for (const backup of toDelete) {
    try {
      fs.unlinkSync(backup.path);
      deleted++;
    } catch (error) {
      console.error(`Failed to delete backup ${backup.filename}:`, error.message);
    }
  }

  return { deleted, kept: keep };
}

/**
 * Get backup summary
 */
function getBackupSummary() {
  const backups = listBackups();
  const totalSize = backups.reduce((sum, b) => sum + b.size, 0);

  return {
    count: backups.length,
    totalSize,
    totalSizeMB: (totalSize / (1024 * 1024)).toFixed(2),
    latest: backups[0] || null,
    oldest: backups[backups.length - 1] || null
  };
}

/**
 * Export database to JSON
 */
function exportToJSON(outputPath = null) {
  const db = getDB();
  const tables = db.raw.prepare(`
    SELECT name FROM sqlite_master
    WHERE type='table' AND name NOT LIKE 'sqlite_%'
  `).all();

  const data = {
    exported_at: new Date().toISOString(),
    tables: {}
  };

  for (const table of tables) {
    const rows = db.raw.prepare(`SELECT * FROM ${table.name}`).all();
    data.tables[table.name] = rows;
  }

  if (outputPath) {
    fs.writeFileSync(outputPath, JSON.stringify(data, null, 2));
  }

  return data;
}

/**
 * Import JSON data to database (for development/testing)
 */
function importFromJSON(jsonPath) {
  if (!fs.existsSync(jsonPath)) {
    throw new Error(`JSON file not found: ${jsonPath}`);
  }

  const data = JSON.parse(fs.readFileSync(jsonPath, 'utf-8'));
  const db = getDB();

  for (const [tableName, rows] of Object.entries(data.tables)) {
    if (!Array.isArray(rows) || rows.length === 0) continue;

    // Get column names from first row
    const columns = Object.keys(rows[0]);
    const placeholders = columns.map(() => '?').join(',');
    const columnNames = columns.join(',');

    // Clear existing data
    db.raw.prepare(`DELETE FROM ${tableName}`).run();

    // Insert rows
    const insert = db.raw.prepare(
      `INSERT INTO ${tableName} (${columnNames}) VALUES (${placeholders})`
    );

    const insertMany = db.raw.transaction((rows) => {
      for (const row of rows) {
        const values = columns.map(col => row[col]);
        insert.run(...values);
      }
    });

    insertMany(rows);
  }

  return {
    success: true,
    tablesImported: Object.keys(data.tables).length
  };
}

/**
 * Create a backup with metadata
 */
function createBackupWithMetadata() {
  const db = getDB();

  // Get stats before backup
  const stats = {
    email_leads: db.raw.prepare('SELECT COUNT(*) as count FROM email_leads').get(),
    whatsapp_leads: db.raw.prepare('SELECT COUNT(*) as count FROM whatsapp_leads').get(),
    campaigns: db.raw.prepare('SELECT COUNT(*) as count FROM email_campaigns').get(),
    sequences: db.raw.prepare('SELECT COUNT(*) as count FROM email_sequence_steps').get()
  };

  const backupResult = createBackup();

  // Save metadata
  const metadataPath = backupResult.path.replace('.db', '.json');
  fs.writeFileSync(metadataPath, JSON.stringify({
    created_at: new Date().toISOString(),
    stats
  }, null, 2));

  return {
    ...backupResult,
    stats
  };
}

module.exports = {
  createBackup,
  restoreBackup,
  listBackups,
  cleanupBackups,
  getBackupSummary,
  exportToJSON,
  importFromJSON,
  createBackupWithMetadata,
  BACKUP_DIR
};
