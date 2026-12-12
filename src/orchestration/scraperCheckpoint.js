/**
 * Scraper Checkpoint Manager
 * Manages scraper state for resume functionality
 * Handles saving and restoring scraper progress
 */

const { getStateManager } = require('./stateManager');
const { checkpoints } = require('../db/repositories');

/**
 * Scraper Checkpoint Manager Class
 */
class ScraperCheckpointManager {
  constructor() {
    this.stateManager = getStateManager();
  }

  /**
   * Initialize a scraper session
   * Returns the checkpoint if exists, or creates a new one
   */
  async initializeScraper(source, scraperKey) {
    const checkpoint = await this.stateManager.getCheckpoint(source, scraperKey);

    if (checkpoint) {
      console.log(`📍 Resuming ${source}:${scraperKey} from page ${checkpoint.last_page}`);
      return {
        isResuming: true,
        lastPage: checkpoint.last_page,
        lastUrl: checkpoint.last_url,
        lastCategory: checkpoint.last_category,
        companiesScraped: checkpoint.companies_scraped,
        emailsFound: checkpoint.emails_found,
        isCompleted: checkpoint.is_completed === 1
      };
    }

    console.log(`📍 Starting new ${source}:${scraperKey} session`);
    return {
      isResuming: false,
      lastPage: 1,
      lastUrl: null,
      lastCategory: null,
      companiesScraped: 0,
      emailsFound: 0,
      isCompleted: false
    };
  }

  /**
   * Save checkpoint progress
   */
  async saveProgress(source, scraperKey, progressData) {
    const {
      lastPage,
      lastUrl = null,
      lastCategory = null,
      companiesScraped = 0,
      emailsFound = 0
    } = progressData;

    return await this.stateManager.saveCheckpoint({
      source,
      scraper_key: scraperKey,
      last_page: lastPage,
      last_url: lastUrl,
      last_category: lastCategory,
      companies_scraped: companiesScraped,
      emails_found: emailsFound
    });
  }

  /**
   * Update current page
   */
  async updatePage(source, scraperKey, page) {
    return await this.stateManager.updateCheckpointPage(source, scraperKey, page);
  }

  /**
   * Update current URL
   */
  async updateUrl(source, scraperKey, url) {
    return await this.stateManager.updateCheckpointUrl(source, scraperKey, url);
  }

  /**
   * Increment counters (companies scraped, emails found)
   */
  async incrementCounters(source, scraperKey, companiesCount, emailsCount) {
    return await this.stateManager.incrementCheckpointCounters(source, scraperKey, companiesCount, emailsCount);
  }

  /**
   * Log error
   */
  async logError(source, scraperKey, error) {
    return await this.stateManager.logCheckpointError(source, scraperKey, error);
  }

  /**
   * Mark scraper as completed
   */
  async markCompleted(source, scraperKey) {
    console.log(`✅ Marking ${source}:${scraperKey} as completed`);
    return await this.stateManager.markCheckpointCompleted(source, scraperKey);
  }

  /**
   * Reset checkpoint (start fresh)
   */
  async reset(source, scraperKey) {
    console.log(`🔄 Resetting ${source}:${scraperKey}`);
    return await this.stateManager.resetCheckpoint(source, scraperKey);
  }

  /**
   * Check if scraper is completed
   */
  async isCompleted(source, scraperKey) {
    const checkpoint = await this.stateManager.getCheckpoint(source, scraperKey);
    return checkpoint && checkpoint.is_completed === 1;
  }

  /**
   * Get all incomplete scrapers
   */
  async getIncompleteScrapers() {
    const incomplete = await this.stateManager.getIncompleteCheckpoints();
    return incomplete.map(cp => ({
      source: cp.source,
      scraperKey: cp.scraper_key,
      lastPage: cp.last_page,
      companiesScraped: cp.companies_scraped,
      emailsFound: cp.emails_found,
      errorCount: cp.error_count
    }));
  }

  /**
   * Get all completed scrapers
   */
  async getCompletedScrapers() {
    const completed = await this.stateManager.getCompletedCheckpoints();
    return completed.map(cp => ({
      source: cp.source,
      scraperKey: cp.scraper_key,
      companiesScraped: cp.companies_scraped,
      emailsFound: cp.emails_found
    }));
  }

  /**
   * Get checkpoint statistics
   */
  async getStats() {
    const all = await checkpoints.getAll();
    const completed = all.filter(cp => cp.is_completed === 1);
    const incomplete = all.filter(cp => cp.is_completed === 0);

    return {
      total: all.length,
      completed: completed.length,
      incomplete: incomplete.length,
      totalCompanies: all.reduce((sum, cp) => sum + (cp.companies_scraped || 0), 0),
      totalEmails: all.reduce((sum, cp) => sum + (cp.emails_found || 0), 0),
      totalErrors: all.reduce((sum, cp) => sum + (cp.error_count || 0), 0)
    };
  }

  /**
   * Reset all checkpoints (careful!)
   */
  async resetAll() {
    const all = await checkpoints.getAll();
    for (const cp of all) {
      await this.reset(cp.source, cp.scraper_key);
    }
  }

  /**
   * Get scraper summary by source
   */
  async getBySource(source) {
    const checkpoints = await this.stateManager.getCheckpoints(source);
    return checkpoints.map(cp => ({
      scraperKey: cp.scraper_key,
      lastPage: cp.last_page,
      companiesScraped: cp.companies_scraped,
      emailsFound: cp.emails_found,
      isCompleted: cp.is_completed === 1,
      errorCount: cp.error_count,
      lastError: cp.last_error,
      updatedAt: cp.updated_at
    }));
  }
}

// Singleton instance
let checkpointManagerInstance = null;

/**
 * Get checkpoint manager instance
 */
function getCheckpointManager() {
  if (!checkpointManagerInstance) {
    checkpointManagerInstance = new ScraperCheckpointManager();
  }
  return checkpointManagerInstance;
}

module.exports = {
  ScraperCheckpointManager,
  getCheckpointManager
};
