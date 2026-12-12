require('dotenv').config();
const path = require('path');
const Database = require('better-sqlite3');

// Database path configuration
const DB_DIR = path.join(__dirname, '../../data');
const DB_PATH = path.join(DB_DIR, 'leads.db');

/**
 * SQLite Database with Write Queue
 * Handles concurrent writes from parallel scrapers safely
 */
class SQLiteDB {
  constructor(dbPath = DB_PATH) {
    this.dbPath = dbPath;
    this.db = null;
    this.writeQueue = [];
    this.isWriting = false;
    this.init();
  }

  /**
   * Initialize database connection with optimal settings
   */
  init() {
    try {
      this.db = new Database(this.dbPath);
      this.db.pragma('journal_mode = WAL'); // Write-Ahead Logging for better concurrency
      this.db.pragma('synchronous = NORMAL'); // Faster writes, still safe
      this.db.pragma('cache_size = -64000'); // 64MB cache
      this.db.pragma('temp_store = MEMORY'); // Use memory for temp tables
      this.db.pragma('mmap_size = 30000000000'); // Memory-map up to 30GB
      this.db.pragma('page_size = 4096'); // Default page size

      // Enable foreign keys
      this.db.pragma('foreign_keys = ON');

      // Set busy timeout for concurrent access (30 seconds)
      this.db.pragma('busy_timeout = 30000');

      console.log(`✅ SQLite connected: ${this.dbPath}`);
    } catch (error) {
      console.error('❌ Failed to initialize SQLite:', error.message);
      throw error;
    }
  }

  /**
   * Queue a write operation
   * All writes go through queue to prevent concurrent write conflicts
   */
  async queueWrite(operation) {
    return new Promise((resolve, reject) => {
      this.writeQueue.push({ operation, resolve, reject });
      this.processQueue();
    });
  }

  /**
   * Process write queue sequentially
   */
  async processQueue() {
    if (this.isWriting || this.writeQueue.length === 0) {
      return;
    }

    this.isWriting = true;
    const item = this.writeQueue.shift();

    try {
      const result = item.operation();
      item.resolve(result);
    } catch (error) {
      item.reject(error);
    } finally {
      this.isWriting = false;

      // Process next item immediately
      if (this.writeQueue.length > 0) {
        setImmediate(() => this.processQueue());
      }
    }
  }

  /**
   * Execute a write operation through queue
   */
  async write(queries) {
    return this.queueWrite(() => {
      const transaction = this.db.transaction((statements) => {
        const results = [];
        for (const stmt of statements) {
          try {
            if (stmt.type === 'run') {
              const info = this.db.prepare(stmt.sql).run(...stmt.params);
              results.push(info);
            } else if (stmt.type === 'get') {
              const row = this.db.prepare(stmt.sql).get(...stmt.params);
              results.push(row);
            } else if (stmt.type === 'all') {
              const rows = this.db.prepare(stmt.sql).all(...stmt.params);
              results.push(rows);
            }
          } catch (error) {
            console.error(`Query error: ${error.message}`);
            results.push({ error: error.message });
          }
        }
        return results;
      });

      return transaction(queries);
    });
  }

  /**
   * Execute a single read query (immediate, not queued)
   */
  get(sql, params = []) {
    try {
      return this.db.prepare(sql).get(...params);
    } catch (error) {
      console.error(`Read query error: ${error.message}`);
      return null;
    }
  }

  /**
   * Execute a read query returning all rows
   */
  all(sql, params = []) {
    try {
      return this.db.prepare(sql).all(...params);
    } catch (error) {
      console.error(`Read all query error: ${error.message}`);
      return [];
    }
  }

  /**
   * Execute a write operation immediately (for non-queued writes)
   */
  run(sql, params = []) {
    try {
      return this.db.prepare(sql).run(...params);
    } catch (error) {
      console.error(`Write query error: ${error.message}`);
      return null;
    }
  }

  /**
   * Execute multiple statements in a transaction
   */
  transaction(fn) {
    return this.db.transaction(fn)();
  }

  /**
   * Check if a record exists
   */
  exists(table, column, value) {
    const sql = `SELECT 1 FROM ${table} WHERE ${column} = ? LIMIT 1`;
    const result = this.get(sql, [value]);
    return !!result;
  }

  /**
   * Get table row count
   */
  count(table, where = '1=1', params = []) {
    const sql = `SELECT COUNT(*) as count FROM ${table} WHERE ${where}`;
    const result = this.get(sql, params);
    return result ? result.count : 0;
  }

  /**
   * Vacuum database to reclaim space
   */
  vacuum() {
    console.log('🧹 Vacuuming database...');
    this.db.pragma('optimize');
    console.log('✅ Database optimized');
  }

  /**
   * Get database size info
   */
  getSize() {
    const fs = require('fs');
    const stats = fs.statSync(this.dbPath);
    return {
      bytes: stats.size,
      mb: (stats.size / (1024 * 1024)).toFixed(2),
      path: this.dbPath
    };
  }

  /**
   * Close database connection
   */
  close() {
    if (this.db) {
      this.db.close();
      console.log('✅ SQLite connection closed');
    }
  }

  /**
   * Export database to SQL file
   */
  export(filePath) {
    const sql = this.db.export();
    const fs = require('fs');
    fs.writeFileSync(filePath, sql);
    console.log(`✅ Database exported to: ${filePath}`);
  }

  /**
   * Get raw database instance (use with caution)
   */
  get raw() {
    return this.db;
  }
}

// Singleton instance
let dbInstance = null;

/**
 * Get database singleton instance
 */
function getDB() {
  if (!dbInstance) {
    dbInstance = new SQLiteDB();
  }
  return dbInstance;
}

/**
 * Close database connection
 */
function closeDB() {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}

// Export instance and class
module.exports = {
  SQLiteDB,
  db: getDB(),
  getDB,
  closeDB
};
