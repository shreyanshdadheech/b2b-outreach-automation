const fs = require('fs');
const path = require('path');
const { getDB } = require('./sqlite');

/**
 * Migration Runner for SQLite
 */
class MigrationRunner {
  constructor(db) {
    this.db = db;
    this.migrationsDir = path.join(__dirname, 'migrations');
    this.migrationsTable = '_migrations';
  }

  /**
   * Initialize migrations table
   */
  initMigrationsTable() {
    this.db.run(`
      CREATE TABLE IF NOT EXISTS ${this.migrationsTable} (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE,
        executed_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);
  }

  /**
   * Get all migration files
   */
  getMigrationFiles() {
    const files = fs.readdirSync(this.migrationsDir)
      .filter(f => f.endsWith('.sql'))
      .sort(); // Sort alphabetically = chronological order

    return files;
  }

  /**
   * Get executed migrations
   */
  getExecutedMigrations() {
    const rows = this.db.all(`SELECT name FROM ${this.migrationsTable} ORDER BY executed_at`);
    return rows.map(row => row.name);
  }

  /**
   * Read migration SQL from file
   */
  readMigrationFile(filename) {
    const filePath = path.join(this.migrationsDir, filename);
    return fs.readFileSync(filePath, 'utf8');
  }

  /**
   * Execute a migration
   */
  async executeMigration(filename) {
    const sql = this.readMigrationFile(filename);

    console.log(`\n📜 Executing migration: ${filename}`);

    try {
      // Execute the migration SQL directly using exec
      // better-sqlite3's exec() runs in auto-commit mode (implicit transaction)
      this.db.raw.exec(sql);

      // Record the migration
      this.db.run(
        `INSERT INTO ${this.migrationsTable} (name) VALUES (?)`,
        [filename]
      );

      console.log(`✅ Migration completed: ${filename}`);
      return true;
    } catch (error) {
      console.error(`❌ Migration failed: ${filename}`);
      console.error(`   Error: ${error.message}`);
      throw error;
    }
  }

  /**
   * Run pending migrations
   */
  async run() {
    console.log('🔄 Checking for pending migrations...\n');

    this.initMigrationsTable();

    const migrationFiles = this.getMigrationFiles();
    const executedMigrations = this.getExecutedMigrations();

    const pendingMigrations = migrationFiles.filter(f => !executedMigrations.includes(f));

    if (pendingMigrations.length === 0) {
      console.log('✅ No pending migrations. Database is up to date.\n');
      return {
        success: true,
        executed: 0,
        message: 'No pending migrations'
      };
    }

    console.log(`📋 Found ${pendingMigrations.length} pending migration(s):`);
    pendingMigrations.forEach(m => console.log(`   - ${m}`));
    console.log('');

    const results = {
      success: true,
      executed: 0,
      migrations: [],
      errors: []
    };

    for (const migration of pendingMigrations) {
      try {
        await this.executeMigration(migration);
        results.executed++;
        results.migrations.push(migration);
      } catch (error) {
        results.success = false;
        results.errors.push({
          migration,
          error: error.message
        });
        break; // Stop on first error
      }
    }

    return results;
  }

  /**
   * Get migration status
   */
  status() {
    this.initMigrationsTable();

    const migrationFiles = this.getMigrationFiles();
    const executedMigrations = this.getExecutedMigrations();

    return {
      total: migrationFiles.length,
      executed: executedMigrations.length,
      pending: migrationFiles.length - executedMigrations.length,
      executedMigrations,
      pendingMigrations: migrationFiles.filter(f => !executedMigrations.includes(f))
    };
  }

  /**
   * Rollback last migration (not implemented - SQLite doesn't support DROP well)
   */
  rollback() {
    console.log('⚠️  Rollback not supported for SQLite.');
    console.log('   Use database backup/restore instead.');
  }
}

/**
 * Run migrations
 */
async function runMigrations() {
  const db = getDB();
  const runner = new MigrationRunner(db);
  return await runner.run();
}

/**
 * Get migration status
 */
function getMigrationStatus() {
  const db = getDB();
  const runner = new MigrationRunner(db);
  return runner.status();
}

module.exports = {
  MigrationRunner,
  runMigrations,
  getMigrationStatus
};
