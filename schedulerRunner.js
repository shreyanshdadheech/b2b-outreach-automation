#!/usr/bin/env node

require('dotenv').config();
const fs = require('fs');
const path = require('path');

// Import services
const SchedulerService = require('./src/services/scheduler.js');
const ScraperRunner = require('./src/services/scraperRunner.js');

// Import legacy (for CLI flags support)
const sourcesConfig = require('./src/config/sources.config.json');

// Import scrapers
const KuwaitLocalScraper = require('./src/scrapers/whatsapp/kuwaitLocal.js');
const YellowPagesKuwaitScraper = require('./src/scrapers/whatsapp/yellowPagesKuwait.js');
const YellowUAEScraper = require('./src/scrapers/whatsapp/yellowUAE.js');
const YellowPagesUAEScraper = require('./src/scrapers/whatsapp/yellowPagesUAE.js');
const YellowPagesQatarScraper = require('./src/scrapers/whatsapp/yellowPagesQatar.js');
const YellowPagesBahrainScraper = require('./src/scrapers/whatsapp/yellowPagesBahrain.js');
const ArabLocalSaudiScraper = require('./src/scrapers/whatsapp/arabLocalSaudi.js');
const ArabLocalUAEScraper = require('./src/scrapers/whatsapp/arabLocalUAE.js');
const QatarYPScraper = require('./src/scrapers/whatsapp/qatarYP.js');
const OmanYPScraper = require('./src/scrapers/whatsapp/omanYP.js');
// Import email scrapers
const EuropagesScraper = require('./src/scrapers/email/europagesUK.js');

/**
 * Parse CLI flags
 */
function parseFlags() {
  const args = process.argv.slice(2);
  const flags = {
    region: null,
    source: null,
    category: null,
    limit: null,
    mode: null,
    continuous: false,
    once: false,
    test: false
  };

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    const nextArg = args[i + 1];

    if (arg === '--region' && nextArg) {
      flags.region = nextArg;
      i++;
    } else if (arg === '--source' && nextArg) {
      flags.source = nextArg;
      i++;
    } else if (arg === '--category' && nextArg) {
      flags.category = nextArg.split(',').map(c => c.trim());
      i++;
    } else if (arg === '--limit' && nextArg) {
      flags.limit = parseInt(nextArg, 10);
      i++;
    } else if (arg === '--mode' && nextArg) {
      flags.mode = nextArg;
      i++;
    } else if (arg === '--continuous' || arg === '-c') {
      flags.continuous = true;
    } else if (arg === '--once' || arg === '-o') {
      flags.once = true;
    } else if (arg === '--test' || arg === '-t') {
      flags.test = true;
      flags.once = true; // Test mode implies single run
    }
  }

  return flags;
}

/**
 * Legacy run function for backward compatibility with CLI flags
 */
async function legacyRun(flags) {
  console.log('🚀 Lead Scraping Automation V1 (Legacy Mode)\n');

  // Show flags if provided
  if (Object.values(flags).some(v => v !== null && v !== false)) {
    console.log('📋 Configuration:');
    if (flags.region) console.log(`  Region: ${flags.region}`);
    if (flags.source) console.log(`  Source: ${flags.source}`);
    if (flags.category) console.log(`  Categories: ${flags.category.join(', ')}`);
    if (flags.limit) console.log(`  Limit: ${flags.limit}`);
    if (flags.mode) console.log(`  Mode: ${flags.mode}`);
    console.log('');
  }

  // Get sources to run
  const sourcesToRun = [];

  for (const [key, config] of Object.entries(sourcesConfig.sources)) {
    if (!config.enabled) continue;
    if (flags.region && config.region !== flags.region) continue;
    if (flags.source && key !== flags.source && config.name !== flags.source) continue;
    if (flags.mode && config.type !== flags.mode) continue;

    sourcesToRun.push({ key, config });
  }

  if (sourcesToRun.length === 0) {
    console.log('⚠️  No enabled sources found for the given flags.');
    console.log('Available sources:');
    for (const [key, config] of Object.entries(sourcesConfig.sources)) {
      const status = config.enabled ? '✅' : '❌';
      console.log(`  ${status} ${config.name} (${config.region}) - ${key} (${config.type})`);
    }
    console.log('\nUsage:');
    console.log('  node schedulerRunner.js [--region GCC|USA|Europe] [--source kuwaitlocal] [--category "Medical"] [--limit 10] [--mode whatsapp|email] [--once]');
    console.log('  node schedulerRunner.js --test --source europagesuk --limit 5');
    console.log('  node schedulerRunner.js --continuous');
    console.log('\nOptions:');
    console.log('  --test, -t        Test mode: run once without scheduling');
    console.log('  --once, -o        Run once and exit');
    console.log('  --continuous, -c Run continuously with scheduler');
    process.exit(1);
  }

  console.log(`📊 Running ${sourcesToRun.length} source(s):\n`);
  sourcesToRun.forEach(({ key, config }) => {
    console.log(`  - ${config.name} (${config.region}) - ${config.type}`);
  });
  console.log('');

  // Map source keys to scraper classes
  const scraperMap = {
    kuwaitlocal: KuwaitLocalScraper,
    yellowpageskuwait: YellowPagesKuwaitScraper,
    yellouae: YellowUAEScraper,
    yellowpagesuae: YellowPagesUAEScraper,
    yellowpagesqatar: YellowPagesQatarScraper,
    yellowpagesbahrain: YellowPagesBahrainScraper,
    arablocalsaudi: ArabLocalSaudiScraper,
    arablocaluae: ArabLocalUAEScraper,
    qataryp: QatarYPScraper,
    omanyp: OmanYPScraper,
    europagesuk: EuropagesScraper
  };

  const allStats = [];

  for (const { key, config } of sourcesToRun) {
    console.log(`\n${'='.repeat(60)}`);
    console.log(`📍 Running: ${config.name}`);
    console.log(`${'='.repeat(60)}\n`);

    const ScraperClass = scraperMap[key];

    if (!ScraperClass) {
      console.log(`⚠️  No scraper implemented for: ${key}`);
      continue;
    }

    try {
      const scraper = new ScraperClass({
        maxCompanies: flags.limit,
        categories: flags.category
      });

      const stats = await scraper.scrape();

      allStats.push({
        source: config.name,
        stats
      });
    } catch (error) {
      console.error(`❌ Error running ${config.name}:`, error.message);
    }
  }

  // Final summary
  console.log(`\n${'='.repeat(60)}`);
  console.log('📊 FINAL SUMMARY');
  console.log(`${'='.repeat(60)}\n`);

  let totalScraped = 0;
  let totalInserted = 0;
  let totalValidated = 0;
  let totalRejected = 0;
  let totalSkipped = 0;

  allStats.forEach(({ source, stats }) => {
    console.log(`${source}:`);
    console.log(`  Processed: ${stats.scraped}`);
    console.log(`  Inserted: ${stats.inserted}`);
    console.log(`  Validated: ${stats.validated}`);
    console.log(`  Rejected: ${stats.rejected}`);
    console.log(`  Skipped: ${stats.skipped}`);
    console.log('');

    totalScraped += stats.scraped;
    totalInserted += stats.inserted;
    totalValidated += stats.validated;
    totalRejected += stats.rejected;
    totalSkipped += stats.skipped;
  });

  console.log(`TOTAL:`);
  console.log(`  Processed: ${totalScraped}`);
  console.log(`  Inserted: ${totalInserted}`);
  console.log(`  Ready for outreach: ${totalValidated}`);
  console.log(`  Rejected: ${totalRejected}`);
  console.log(`  Skipped (duplicates): ${totalSkipped}`);
  console.log('');
}

/**
 * Continuous mode - runs based on scheduler configuration
 */
async function continuousMode() {
  const scheduler = new SchedulerService();
  const runner = new ScraperRunner(scheduler);

  console.log('🚀 Lead Scraping Automation V2 - Continuous Mode');
  console.log(`📍 Timezone: ${scheduler.config.general.timezone}`);
  console.log(`🔄 Loop Interval: ${scheduler.config.general.loopIntervalSeconds}s\n`);

  // Create logs directory if it doesn't exist
  if (scheduler.config.logging.logToFile) {
    const logDir = path.dirname(scheduler.config.logging.logFilePath);
    if (!fs.existsSync(logDir)) {
      fs.mkdirSync(logDir, { recursive: true });
    }
  }

  // Main loop
  while (true) {
    try {
      // Check and reset daily stats if needed
      await scheduler.checkAndResetDailyStats();

      // Get status summary
      const status = await scheduler.getStatusSummary();

      console.log(`\n${'='.repeat(60)}`);
      console.log(`⏰ Current Time: ${status.currentTime}`);
      console.log(`${'='.repeat(60)}\n`);

      // Show daily progress
      console.log('📊 Daily Progress:');
      console.log(`  WhatsApp: ${status.dailyStats.whatsapp}/${status.targets.whatsapp || '∞'}`);
      console.log(`  Email: ${status.dailyStats.email}/${status.targets.email || '∞'}`);
      console.log('');

      // Get active modes
      const activeModes = scheduler.getActiveModes();

      if (activeModes.length === 0) {
        console.log('💤 No active modes at this time. Waiting for next scheduled window...\n');

        // Show next run times
        for (const mode of ['whatsapp', 'email', 'normal']) {
          const nextRun = status.modes[mode].nextRun;
          if (nextRun && !nextRun.now) {
            console.log(`  ${mode}: Next run in ${nextRun.in} (${nextRun.window.start} - ${nextRun.window.end})`);
          }
        }

        console.log('');
        await scheduler.waitForNextRun();
        continue;
      }

      console.log(`🚀 Active modes: ${activeModes.join(', ')}\n`);

      // Run active modes
      const results = await runner.runModes(activeModes);

      // Save stats if configured
      if (scheduler.config.logging.logToFile && scheduler.config.logging.statsFilePath) {
        const statsDir = path.dirname(scheduler.config.logging.statsFilePath);
        if (!fs.existsSync(statsDir)) {
          fs.mkdirSync(statsDir, { recursive: true });
        }

        const statsData = {
          timestamp: new Date().toISOString(),
          results,
          dailyStats: scheduler.dailyStats,
          runHistory: scheduler.runHistory
        };

        fs.writeFileSync(
          scheduler.config.logging.statsFilePath,
          JSON.stringify(statsData, null, 2)
        );
      }

      // Wait before next iteration
      console.log(`\n⏳ Waiting ${scheduler.config.general.loopIntervalSeconds}s before next check...`);
      await scheduler.waitForNextRun();

    } catch (error) {
      scheduler.log(`Error in main loop: ${error.message}`, 'error');

      if (scheduler.config.rateLimits.pauseOnError) {
        scheduler.log(`Pausing for ${scheduler.config.rateLimits.pauseDurationSeconds}s due to error...`);
        await scheduler.sleep(scheduler.config.rateLimits.pauseDurationSeconds * 1000);
      }
    }
  }
}

/**
 * Status command - show current scheduler status
 */
async function showStatus() {
  const scheduler = new SchedulerService();
  const status = await scheduler.getStatusSummary();

  console.log('\n📊 Scheduler Status\n');
  console.log(`${'='.repeat(60)}`);
  console.log(`Current Time: ${status.currentTime}`);
  console.log(`Timezone: ${status.timezone}\n`);

  console.log('Daily Progress:');
  console.log(`  WhatsApp: ${status.dailyStats.whatsapp}/${status.targets.whatsapp || '∞'}`);
  console.log(`  Email: ${status.dailyStats.email}/${status.targets.email || '∞'}`);

  if (status.databaseStats) {
    console.log('\nDatabase Stats:');
    console.log(`  WhatsApp Total: ${status.databaseStats.whatsapp?.total || 0}`);
    console.log(`  Email Total: ${status.databaseStats.email?.total || 0}`);
  }

  console.log('\nMode Status:');
  for (const [mode, info] of Object.entries(status.modes)) {
    const icon = info.enabled ? '✅' : '❌';
    const status = info.canRun ? '🟢 Ready' : '🔴 Waiting';
    console.log(`  ${icon} ${mode.toUpperCase()}: ${status}`);
    if (info.nextRun && !info.nextRun.now) {
      console.log(`      Next: ${info.nextRun.in} (${info.nextRun.window.start} - ${info.nextRun.window.end})`);
    }
    console.log(`      Runs today: ${info.runsToday}/${info.maxRunsPerDay}`);
    console.log(`      Insertions today: ${info.insertionsToday}`);
  }

  console.log(`\n${'='.repeat(60)}\n`);
}

/**
 * Main entry point
 */
async function main() {
  const flags = parseFlags();

  // Status command
  if (process.argv.includes('--status') || process.argv.includes('-s')) {
    await showStatus();
    return;
  }

  // Test mode - direct testing without scheduling
  if (flags.test) {
    console.log('🧪 TEST MODE - Running scrapers directly without scheduling\n');
    await legacyRun(flags);
    return;
  }

  // Continuous mode (default or with --continuous flag)
  if (flags.continuous || (!flags.once && Object.values(flags).every(v => v === null || v === false))) {
    await continuousMode();
    return;
  }

  // Legacy single run mode
  await legacyRun(flags);
}

// Run
main().catch(error => {
  console.error('❌ Fatal error:', error);
  process.exit(1);
});

module.exports = { main, continuousMode, showStatus };
