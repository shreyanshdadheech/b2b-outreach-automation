require('dotenv').config();
const sourcesConfig = require('../config/sources.config.json');

// Import WhatsApp scrapers
const KuwaitLocalScraper = require('../scrapers/whatsapp/kuwaitLocal.js');
const YellowPagesKuwaitScraper = require('../scrapers/whatsapp/yellowPagesKuwait.js');
const YellowUAEScraper = require('../scrapers/whatsapp/yellowUAE.js');
const YellowPagesUAEScraper = require('../scrapers/whatsapp/yellowPagesUAE.js');
const YellowPagesQatarScraper = require('../scrapers/whatsapp/yellowPagesQatar.js');
const YellowPagesBahrainScraper = require('../scrapers/whatsapp/yellowPagesBahrain.js');
const ArabLocalSaudiScraper = require('../scrapers/whatsapp/arabLocalSaudi.js');
const ArabLocalUAEScraper = require('../scrapers/whatsapp/arabLocalUAE.js');
const QatarYPScraper = require('../scrapers/whatsapp/qatarYP.js');
const OmanYPScraper = require('../scrapers/whatsapp/omanYP.js');

// Import Email scrapers
const EuropagesScraper = require('../scrapers/email/europagesUK.js');

/**
 * Scraper Runner Service
 * Instantiates and runs scrapers dynamically based on configuration
 */
class ScraperRunner {
  constructor(scheduler) {
    this.scheduler = scheduler;
    this.scraperClasses = {
      // WhatsApp scrapers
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
      // Email scrapers
      europagesuk: EuropagesScraper
    };
  }

  /**
   * Get scraper class for source key
   */
  getScraperClass(sourceKey) {
    return this.scraperClasses[sourceKey];
  }

  /**
   * Check if scraper exists for source
   */
  hasScraper(sourceKey) {
    return sourceKey in this.scraperClasses;
  }

  /**
   * Run a single source
   */
  async runSource(sourceKey, sourceConfig, options = {}) {
    const ScraperClass = this.getScraperClass(sourceKey);

    if (!ScraperClass) {
      this.scheduler.log(`No scraper implemented for: ${sourceKey}`, 'warn');
      return {
        success: false,
        source: sourceConfig.name,
        stats: { scraped: 0, inserted: 0, validated: 0, rejected: 0, skipped: 0 }
      };
    }

    this.scheduler.log(`Starting scraper: ${sourceConfig.name}`, 'info');

    try {
      const scraper = new ScraperClass({
        maxCompanies: options.maxCompanies || sourceConfig.maxCompanies,
        categories: options.categories || null,
        searchQueries: options.searchQueries || null
      });

      const stats = await scraper.scrape();

      this.scheduler.log(
        `Completed ${sourceConfig.name}: ${stats.inserted} inserted, ${stats.validated} validated`,
        'info'
      );

      return {
        success: true,
        source: sourceConfig.name,
        stats
      };
    } catch (error) {
      this.scheduler.log(`Error running ${sourceConfig.name}: ${error.message}`, 'error');
      return {
        success: false,
        source: sourceConfig.name,
        stats: { scraped: 0, inserted: 0, validated: 0, rejected: 0, skipped: 0 },
        error: error.message
      };
    }
  }

  /**
   * Run all sources for a specific mode
   */
  async runMode(mode, targetInsertions = null) {
    this.scheduler.log(`\n${'='.repeat(60)}`);
    this.scheduler.log(`📍 Running mode: ${mode.toUpperCase()}`);
    this.scheduler.log(`${'='.repeat(60)}\n`);

    const sources = this.scheduler.getSourcesForMode(mode, sourcesConfig);

    if (sources.length === 0) {
      this.scheduler.log(`No sources found for ${mode} mode`, 'warn');
      return { scraped: 0, inserted: 0, validated: 0, rejected: 0, skipped: 0 };
    }

    this.scheduler.log(`Sources to run (${sources.length}):`);
    sources.forEach(({ config }) => {
      this.scheduler.log(`  - ${config.name} (${config.region}) - ${config.type}`);
    });

    let totalStats = { scraped: 0, inserted: 0, validated: 0, rejected: 0, skipped: 0 };
    const target = targetInsertions || this.scheduler.getTargetForMode(mode);

    this.scheduler.log(`\nTarget insertions: ${target === 0 ? 'No limit' : target}\n`);

    for (const { key, config } of sources) {
      // Check if we've reached the target
      if (target > 0 && totalStats.inserted >= target) {
        this.scheduler.log(`\n✅ Target reached: ${totalStats.inserted} insertions`);
        break;
      }

      // Calculate remaining for this source
      const remaining = target > 0 ? target - totalStats.inserted : null;

      const result = await this.runSource(key, config, {
        maxCompanies: remaining || null
      });

      if (result.success) {
        totalStats.scraped += result.stats.scraped;
        totalStats.inserted += result.stats.inserted;
        totalStats.validated += result.stats.validated;
        totalStats.rejected += result.stats.rejected;
        totalStats.skipped += result.stats.skipped;

        this.scheduler.log(
          `Progress: ${totalStats.inserted}/${target === 0 ? '∞' : target} insertions`
        );
      }

      // Delay between sources
      if (this.scheduler.config.rateLimits.globalDelayBetweenRuns) {
        const delayMs = this.scheduler.config.rateLimits.globalDelayBetweenRuns * 1000;
        this.scheduler.log(`Waiting ${delayMs / 1000}s before next source...`);
        await this.sleep(delayMs);
      }
    }

    // Record the run
    this.scheduler.recordRun(mode, totalStats.inserted);

    this.scheduler.log(`\n📊 ${mode.toUpperCase()} run complete:`);
    this.scheduler.log(`  Processed: ${totalStats.scraped}`);
    this.scheduler.log(`  Inserted: ${totalStats.inserted}`);
    this.scheduler.log(`  Validated: ${totalStats.validated}`);
    this.scheduler.log(`  Rejected: ${totalStats.rejected}`);
    this.scheduler.log(`  Skipped: ${totalStats.skipped}`);

    return totalStats;
  }

  /**
   * Run multiple modes
   */
  async runModes(modes) {
    const results = {};

    for (const mode of modes) {
      results[mode] = await this.runMode(mode);
    }

    return results;
  }

  /**
   * Sleep helper
   */
  async sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

module.exports = ScraperRunner;
