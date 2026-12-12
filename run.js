#!/usr/bin/env node

require('dotenv').config();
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

/**
 * Parse CLI flags
 */
function parseFlags() {
  const args = process.argv.slice(2);
  const flags = {
    region: null,
    source: null,
    category: null,
    limit: null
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
    }
  }

  return flags;
}

/**
 * Get enabled sources based on flags
 */
function getSourcesToRun(flags) {
  const sources = [];

  for (const [key, config] of Object.entries(sourcesConfig.sources)) {
    // Skip disabled sources
    if (!config.enabled) {
      continue;
    }

    // Filter by region flag
    if (flags.region && config.region !== flags.region) {
      continue;
    }

    // Filter by source flag
    if (flags.source && key !== flags.source && config.name !== flags.source) {
      continue;
    }

    sources.push({ key, config });
  }

  return sources;
}

/**
 * Main run function
 */
async function main() {
  console.log('🚀 Lead Scraping Automation V1\n');

  // Parse CLI flags
  const flags = parseFlags();

  // Show flags if provided
  if (Object.values(flags).some(v => v !== null)) {
    console.log('📋 Configuration:');
    if (flags.region) console.log(`  Region: ${flags.region}`);
    if (flags.source) console.log(`  Source: ${flags.source}`);
    if (flags.category) console.log(`  Categories: ${flags.category.join(', ')}`);
    if (flags.limit) console.log(`  Limit: ${flags.limit}`);
    console.log('');
  }

  // Get sources to run
  const sourcesToRun = getSourcesToRun(flags);

  if (sourcesToRun.length === 0) {
    console.log('⚠️  No enabled sources found for the given flags.');
    console.log('Available sources:');
    for (const [key, config] of Object.entries(sourcesConfig.sources)) {
      const status = config.enabled ? '✅' : '❌';
      console.log(`  ${status} ${config.name} (${config.region}) - ${key}`);
    }
    console.log('\nUsage: node run.ts [--region GCC|USA|Europe] [--source kuwaitlocal|yellowpageskuwait] [--category "Medical,Dentistry"] [--limit 10]');
    process.exit(1);
  }

  console.log(`📊 Running ${sourcesToRun.length} source(s):\n`);
  sourcesToRun.forEach(({ key, config }) => {
    console.log(`  - ${config.name} (${config.region})`);
  });
  console.log('');

  // Run scrapers
  const allStats = [];

  for (const { key, config } of sourcesToRun) {
    console.log(`\n${'='.repeat(60)}`);
    console.log(`📍 Running: ${config.name}`);
    console.log(`${'='.repeat(60)}\n`);

    let scraper;
    let stats;

    try {
      switch (key) {
        case 'kuwaitlocal':
          scraper = new KuwaitLocalScraper({
            maxCompanies: flags.limit,
            categories: flags.category
          });
          stats = await scraper.scrape();
          break;

        case 'yellowpageskuwait':
          scraper = new YellowPagesKuwaitScraper({
            maxCompanies: flags.limit,
            categories: flags.category
          });
          stats = await scraper.scrape();
          break;

        case 'yellouae':
          scraper = new YellowUAEScraper({
            maxCompanies: flags.limit,
            categories: flags.category
          });
          stats = await scraper.scrape();
          break;

        case 'yellowpagesuae':
          scraper = new YellowPagesUAEScraper({
            maxCompanies: flags.limit,
            categories: flags.category
          });
          stats = await scraper.scrape();
          break;

        case 'yellowpagesqatar':
          scraper = new YellowPagesQatarScraper({
            maxCompanies: flags.limit,
            categories: flags.category
          });
          stats = await scraper.scrape();
          break;

        case 'yellowpagesbahrain':
          scraper = new YellowPagesBahrainScraper({
            maxCompanies: flags.limit,
            categories: flags.category
          });
          stats = await scraper.scrape();
          break;

        case 'arablocalsaudi':
          scraper = new ArabLocalSaudiScraper({
            maxCompanies: flags.limit,
            categories: flags.category
          });
          stats = await scraper.scrape();
          break;

        case 'arablocaluae':
          scraper = new ArabLocalUAEScraper({
            maxCompanies: flags.limit,
            categories: flags.category
          });
          stats = await scraper.scrape();
          break;

        case 'qataryp':
          scraper = new QatarYPScraper({
            maxCompanies: flags.limit,
            categories: flags.category
          });
          stats = await scraper.scrape();
          break;

        case 'omanyp':
          scraper = new OmanYPScraper({
            maxCompanies: flags.limit,
            categories: flags.category
          });
          stats = await scraper.scrape();
          break;

        default:
          console.log(`⚠️  Unknown source: ${key}`);
          continue;
      }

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

// Run
main().catch(error => {
  console.error('❌ Fatal error:', error);
  process.exit(1);
});
