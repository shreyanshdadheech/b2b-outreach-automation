#!/usr/bin/env node

/**
 * Database Bootstrap Script
 * Initializes SQLite database with migrations
 *
 * Usage:
 *   node src/bootstrap/database.js           # Run migrations
 *   node src/bootstrap/database.js --status  # Check migration status
 *   node src/bootstrap/database.js --reset   # Reset database (WARNING: deletes data)
 */

const fs = require('fs');
const path = require('path');

// Ensure data directory exists
const dataDir = path.join(__dirname, '../../data');
if (!fs.existsSync(dataDir)) {
  console.log('📁 Creating data directory:', dataDir);
  fs.mkdirSync(dataDir, { recursive: true });
}

// Ensure subdirectories exist
['backups', 'exports'].forEach(subdir => {
  const subPath = path.join(dataDir, subdir);
  if (!fs.existsSync(subPath)) {
    console.log('📁 Creating subdirectory:', subPath);
    fs.mkdirSync(subPath, { recursive: true });
  }
});

// Load database and migrations
const { getDB } = require('../db/sqlite');
const { runMigrations, getMigrationStatus } = require('../db/migrations');

/**
 * Print database stats
 */
function printStats() {
  const db = getDB();

  const dbSize = db.getSize();
  console.log('\n📊 Database Statistics:');
  console.log('   Path:', dbSize.path);
  console.log('   Size:', `${dbSize.mb} MB`);

  // Table counts
  const tables = [
    'email_leads',
    'whatsapp_leads',
    'email_campaigns',
    'email_sequence_steps',
    'mailboxes',
    'processed_scraper_urls',
    'scraper_checkpoints',
    'send_logs',
    'discard_log',
    'webhook_events'
  ];

  console.log('\n📋 Table Counts:');
  for (const table of tables) {
    try {
      const count = db.count(table);
      console.log(`   ${table.padEnd(25)}: ${count}`);
    } catch (e) {
      console.log(`   ${table.padEnd(25)}: (not created)`);
    }
  }
}

/**
 * Main execution
 */
async function main() {
  const args = process.argv.slice(2);
  const checkStatus = args.includes('--status');
  const reset = args.includes('--reset');

  console.log('🗄️  SQLite Database Bootstrap\n');

  if (reset) {
    console.log('⚠️  WARNING: This will delete all data!');
    console.log('   Press Ctrl+C to cancel, or wait 5 seconds to continue...\n');

    await new Promise(resolve => setTimeout(resolve, 5000));

    const dbPath = path.join(dataDir, 'leads.db');
    if (fs.existsSync(dbPath)) {
      fs.unlinkSync(dbPath);
      console.log('✅ Database deleted.\n');
    }
  }

  if (checkStatus) {
    console.log('📋 Migration Status:\n');
    const status = getMigrationStatus();

    console.log(`   Total migrations: ${status.total}`);
    console.log(`   Executed: ${status.executed}`);
    console.log(`   Pending: ${status.pending}\n`);

    if (status.executedMigrations.length > 0) {
      console.log('   ✅ Executed migrations:');
      status.executedMigrations.forEach(m => console.log(`      - ${m}`));
    }

    if (status.pendingMigrations.length > 0) {
      console.log('   ⏳ Pending migrations:');
      status.pendingMigrations.forEach(m => console.log(`      - ${m}`));
    }

    console.log('');
    printStats();
    return;
  }

  // Run migrations
  console.log('🔄 Running migrations...\n');
  const result = await runMigrations();

  console.log('\n' + '='.repeat(50));
  if (result.success) {
    console.log('✅ Bootstrap completed successfully!');
    console.log(`   Executed: ${result.executed} migration(s)`);
  } else {
    console.log('❌ Bootstrap failed!');
    if (result.errors.length > 0) {
      console.log('\nErrors:');
      result.errors.forEach(err => {
        console.log(`   - ${err.migration}: ${err.error}`);
      });
    }
    process.exit(1);
  }

  printStats();
  console.log('\n' + '='.repeat(50));
  console.log('\n💡 Next steps:');
  console.log('   1. Configure your .env file');
  console.log('   2. Add mailboxes: npm run add-mailbox');
  console.log('   3. Run scrapers: npm run scrape');
  console.log('   4. Send emails: npm run send\n');
}

// Run
main().catch(error => {
  console.error('❌ Fatal error:', error);
  process.exit(1);
});
