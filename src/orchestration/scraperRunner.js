/**
 * Scraper Runner
 * Manages parallel execution of multiple scrapers with state resume
 */

const { getConfigLoader } = require('../bootstrap/config');
const { getStateManager } = require('./stateManager');
const { getCheckpointManager } = require('./scraperCheckpoint');
const { getWriteQueue } = require('./writeQueue');
const { emailLeads, whatsappLeads } = require('../db/repositories');

/**
 * Scraper Runner Class
 */
class ScraperRunner {
  constructor() {
    this.configLoader = getConfigLoader();
    this.stateManager = getStateManager();
    this.checkpointManager = getCheckpointManager();
    this.writeQueue = getWriteQueue();
    this.running = new Map(); // Track running scrapers
  }

  /**
   * Get enabled email scrapers
   */
  getEnabledEmailScrapers() {
    const sources = this.configLoader.getSources();
    const emailScrapers = [];

    for (const [key, config] of Object.entries(sources)) {
      if (config.enabled && config.type === 'email') {
        emailScrapers.push({
          key,
          ...config
        });
      }
    }

    return emailScrapers;
  }

  /**
   * Get enabled WhatsApp scrapers
   */
  getEnabledWhatsAppScrapers() {
    const sources = this.configLoader.getSources();
    const whatsappScrapers = [];

    for (const [key, config] of Object.entries(sources)) {
      if (config.enabled && config.type === 'whatsapp') {
        whatsappScrapers.push({
          key,
          ...config
        });
      }
    }

    return whatsappScrapers;
  }

  /**
   * Run a single scraper
   */
  async runScraper(scraperConfig, options = {}) {
    const { key, name, type } = scraperConfig;
    const scraperKey = key;
    const { maxCompanies } = options; // Get maxCompanies from options

    console.log(`\n${'='.repeat(50)}`);
    console.log(`📍 Starting: ${name} (${type})`);
    if (maxCompanies) console.log(`   Limit: ${maxCompanies} companies`);
    console.log(`${'='.repeat(50)}\n`);

    // Initialize checkpoint
    const checkpoint = await this.checkpointManager.initializeScraper(type, scraperKey);

    // Check if scraper is already running
    if (this.running.has(scraperKey)) {
      console.log(`⚠️  ${name} is already running, skipping`);
      return {
        source: type,
        scraper: scraperKey,
        status: 'skipped',
        reason: 'already_running'
      };
    }

    // Check if scraper was completed
    if (checkpoint.isCompleted) {
      console.log(`✅ ${name} was already completed`);
      return {
        source: type,
        scraper: scraperKey,
        status: 'already_completed',
        companies_scraped: checkpoint.companiesScraped
      };
    }

    // Mark as running
    this.running.set(scraperKey, true);

    try {
      // Import the scraper module
      let ScraperClass;
      try {
        if (type === 'email') {
          // For email scrapers, use Europages UK for now
          const scraperModule = require(`../scrapers/email/${key}`);
          ScraperClass = scraperModule.default || scraperModule;
        } else {
          const scraperModule = require(`../scrapers/whatsapp/${key}`);
          ScraperClass = scraperModule.default || scraperModule;
        }
      } catch (error) {
        console.error(`❌ Failed to load scraper ${key}:`, error.message);
        this.running.delete(scraperKey);
        return {
          source: type,
          scraper: scraperKey,
          status: 'failed',
          error: 'scraper_not_found'
        };
      }

      // Run the scraper with checkpoint resume
      const startTime = Date.now();
      let stats;

      // Check if scraper accepts start_page parameter
      const scraperInstance = new ScraperClass({
        start_page: checkpoint.isResuming ? checkpoint.lastPage : 1,
        last_url: checkpoint.lastUrl,
        checkpoint_manager: this.checkpointManager,
        maxCompanies: maxCompanies || scraperConfig.maxCompanies // Pass maxCompanies
      });

      if (typeof scraperInstance.scrape === 'function') {
        stats = await scraperInstance.scrape();
      } else if (typeof scraperInstance.run === 'function') {
        stats = await scraperInstance.run();
      } else {
        throw new Error('Scraper must have scrape() or run() method');
      }

      const duration = Math.round((Date.now() - startTime) / 1000);

      // Mark scraper as completed if target reached
      if (stats.scraped >= scraperConfig.maxCompanies) {
        await this.checkpointManager.markCompleted(type, scraperKey);
      }

      this.running.delete(scraperKey);

      console.log(`\n✅ ${name} completed in ${duration}s`);
      console.log(`   Scraped: ${stats.scraped}`);
      console.log(`   Inserted: ${stats.inserted}`);
      console.log(`   Validated: ${stats.validated}`);

      return {
        source: type,
        scraper: scraperKey,
        status: 'completed',
        stats: { ...stats, duration }
      };

    } catch (error) {
      this.running.delete(scraperKey);

      // Log error to checkpoint
      await this.checkpointManager.logError(type, scraperKey, error.message);

      console.error(`\n❌ ${name} failed:`, error.message);

      return {
        source: type,
        scraper: scraperKey,
        status: 'failed',
        error: error.message
      };
    }
  }

  /**
   * Run scrapers in parallel with concurrency limit
   */
  async runParallel(scrapers, concurrency = 3, options = {}) {
    const results = [];
    const executing = [];

    console.log(`\n🚀 Running ${scrapers.length} scraper(s) with concurrency ${concurrency}\n`);

    for (const scraper of scrapers) {
      const promise = this.runScraper(scraper, options);
      results.push(promise);

      if (scraper.type === 'email') {
        const emailLeadsStats = await this.stateManager.getTodayProgress();
        if (emailLeadsStats.email.collected >= emailLeadsStats.email.target) {
          console.log(`\n✅ Email target reached, skipping remaining scrapers\n`);
          break;
        }
      }

      executing.push(promise);

      if (executing.length >= concurrency) {
        await Promise.race(executing);
        // Remove completed promises
        const settled = await Promise.allSettled(executing);
        executing.length = 0;
        executing.push(...settled.filter(s => s.status === 'pending').map(s => s.value));
      }
    }

    // Wait for all to complete
    await Promise.allSettled(executing);

    // Gather final results
    const finalResults = [];
    for (const result of results) {
      try {
        finalResults.push(await result);
      } catch (error) {
        finalResults.push({
          status: 'error',
          error: error.message
        });
      }
    }

    // Update last scrape run
    await this.stateManager.setLastScrapeRun(
      new Date().toISOString().split('T')[0],
      finalResults.filter(r => r.status === 'completed').length > 0 ? 'success' : 'partial',
      { scrapers_run: scrapers.length }
    );

    return finalResults;
  }

  /**
   * Run all enabled email scrapers
   */
  async runEmailScrapers(concurrency = 2, options = {}) {
    const scrapers = this.getEnabledEmailScrapers();

    if (scrapers.length === 0) {
      console.log('⚠️  No enabled email scrapers found');
      return [];
    }

    return await this.runParallel(scrapers, concurrency, options);
  }

  /**
   * Run all enabled WhatsApp scrapers
   */
  async runWhatsAppScrapers(concurrency = 3, options = {}) {
    const scrapers = this.getEnabledWhatsAppScrapers();

    if (scrapers.length === 0) {
      console.log('⚠️  No enabled WhatsApp scrapers found');
      return [];
    }

    return await this.runParallel(scrapers, concurrency, options);
  }

  /**
   * Run all enabled scrapers
   */
  async runAll(concurrency = 3) {
    const emailScrapers = this.getEnabledEmailScrapers();
    const whatsappScrapers = this.getEnabledWhatsAppScrapers();

    const allScrapers = [...emailScrapers, ...whatsappScrapers];

    if (allScrapers.length === 0) {
      console.log('⚠️  No enabled scrapers found');
      return [];
    }

    return await this.runParallel(allScrapers, concurrency);
  }

  /**
   * Stop all running scrapers
   */
  async stopAll() {
    console.log('\n🛑 Stopping all scrapers...');

    // In a real implementation, you'd signal scrapers to stop
    this.running.clear();

    console.log('✅ All scrapers stopped\n');
  }

  /**
   * Get status of all scrapers
   */
  getStatus() {
    const running = Array.from(this.running.keys());
    const checkpoints = this.checkpointManager.getStats();

    return {
      running,
      total_scrapers: checkpoints.total,
      completed: checkpoints.completed,
      in_progress: checkpoints.incomplete
    };
  }
}

// Singleton instance
let scraperRunnerInstance = null;

/**
 * Get scraper runner instance
 */
function getScraperRunner() {
  if (!scraperRunnerInstance) {
    scraperRunnerInstance = new ScraperRunner();
  }
  return scraperRunnerInstance;
}

module.exports = {
  ScraperRunner,
  getScraperRunner
};
