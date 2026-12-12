/**
 * State Manager
 * Manages application state including checkpoints, daily targets, and runtime state
 */

const { systemState, checkpoints } = require('../db/repositories');
const { getConfigLoader } = require('../bootstrap/config');

/**
 * State Manager Class
 */
class StateManager {
  constructor() {
    this.configLoader = getConfigLoader();
    this.runtimeState = new Map();
  }

  /**
   * Get daily extraction targets
   */
  getDailyTargets() {
    // First check database for overrides
    const dbTargets = systemState.get('daily_targets');
    if (dbTargets) {
      return dbTargets;
    }

    // Fall back to config file
    const config = this.configLoader.getDailyTargets();
    return config || {
      email: { daily_extraction_target: 100, sources: ['europagesuk'] },
      whatsapp: { daily_extraction_target: 200, sources: [] }
    };
  }

  /**
   * Set daily extraction targets
   */
  setDailyTargets(emailTargets, whatsappTargets) {
    const targets = {
      email: {
        daily_extraction_target: emailTargets,
        sources: this.configLoader.getSources() ?
          Object.entries(this.configLoader.getSources())
            .filter(([_, s]) => s.enabled && s.type === 'email')
            .map(([key, _]) => key) : []
      },
      whatsapp: {
        daily_extraction_target: whatsappTargets,
        sources: this.configLoader.getSources() ?
          Object.entries(this.configLoader.getSources())
            .filter(([_, s]) => s.enabled && s.type === 'whatsapp')
            .map(([key, _]) => key) : []
      }
    };

    systemState.set('daily_targets', targets, 'Daily extraction targets');
    return targets;
  }

  /**
   * Get scraper checkpoint
   */
  getCheckpoint(source, scraperKey) {
    return checkpoints.get(source, scraperKey);
  }

  /**
   * Get all checkpoints for a source
   */
  getCheckpoints(source) {
    return checkpoints.getBySource(source);
  }

  /**
   * Save scraper checkpoint
   */
  saveCheckpoint(checkpointData) {
    const { source, scraper_key, last_page, last_url, last_category, companies_scraped, emails_found, is_completed } = checkpointData;

    return checkpoints.save({
      source,
      scraper_key: scraper_key,
      last_page: last_page || 1,
      last_url: last_url || null,
      last_category: last_category || null,
      companies_scraped: companies_scraped || 0,
      emails_found: emails_found || 0,
      is_completed: is_completed || 0
    });
  }

  /**
   * Update checkpoint page
   */
  updateCheckpointPage(source, scraperKey, page) {
    return checkpoints.updatePage(source, scraperKey, page);
  }

  /**
   * Update checkpoint URL
   */
  updateCheckpointUrl(source, scraperKey, url) {
    return checkpoints.updateUrl(source, scraperKey, url);
  }

  /**
   * Increment checkpoint counters
   */
  incrementCheckpointCounters(source, scraperKey, companiesCount, emailsCount) {
    return checkpoints.incrementCounters(source, scraperKey, companiesCount || 0, emailsCount || 0);
  }

  /**
   * Log checkpoint error
   */
  logCheckpointError(source, scraperKey, error) {
    return checkpoints.logError(source, scraperKey, error);
  }

  /**
   * Mark checkpoint as completed
   */
  markCheckpointCompleted(source, scraperKey) {
    return checkpoints.markCompleted(source, scraperKey);
  }

  /**
   * Reset checkpoint
   */
  resetCheckpoint(source, scraperKey) {
    return checkpoints.reset(source, scraperKey);
  }

  /**
   * Get incomplete checkpoints
   */
  getIncompleteCheckpoints() {
    return checkpoints.getIncomplete();
  }

  /**
   * Get completed checkpoints
   */
  getCompletedCheckpoints() {
    return checkpoints.getCompleted();
  }

  /**
   * Get last scrape run info
   */
  getLastScrapeRun() {
    return systemState.getLastScrapeRun();
  }

  /**
   * Set last scrape run info
   */
  setLastScrapeRun(date, status, info = {}) {
    return systemState.setLastScrapeRun(date, status, info);
  }

  /**
   * Get last send run info
   */
  getLastSendRun() {
    return systemState.getLastSendRun();
  }

  /**
   * Set last send run info
   */
  setLastSendRun(date, sentCount, info = {}) {
    return systemState.setLastSendRun(date, sentCount, info);
  }

  /**
   * Update heartbeat
   */
  updateHeartbeat() {
    return systemState.updateHeartbeat();
  }

  /**
   * Get heartbeat
   */
  getHeartbeat() {
    return systemState.getHeartbeat();
  }

  /**
   * Get today's progress
   */
  getTodayProgress() {
    const { emailLeads, whatsappLeads } = require('../db/repositories');

    const emailStats = emailLeads.getStats();
    const whatsappStats = whatsappLeads.getStats();
    const targets = this.getDailyTargets();

    return {
      date: new Date().toISOString().split('T')[0],
      email: {
        target: targets.email?.daily_extraction_target || 100,
        collected: emailStats?.today || 0,
        remaining: (targets.email?.daily_extraction_target || 100) - (emailStats?.today || 0)
      },
      whatsapp: {
        target: targets.whatsapp?.daily_extraction_target || 200,
        collected: whatsappStats?.today || 0,
        remaining: (targets.whatsapp?.daily_extraction_target || 200) - (whatsappStats?.today || 0)
      }
    };
  }

  /**
   * Check if daily targets are met
   */
  areDailyTargetsMet() {
    const progress = this.getTodayProgress();

    return {
      email: progress.email.collected >= progress.email.target,
      whatsapp: progress.whatsapp.collected >= progress.whatsapp.target,
      both: progress.email.collected >= progress.email.target &&
             progress.whatsapp.collected >= progress.whatsapp.target
    };
  }

  /**
   * Should we continue scraping?
   */
  shouldContinueScraping(type = 'both') {
    const progress = this.getTodayProgress();
    const targets = this.getDailyTargets();

    if (type === 'email' || type === 'both') {
      if (progress.email.collected < progress.email.target) {
        return true;
      }
    }

    if (type === 'whatsapp' || type === 'both') {
      if (progress.whatsapp.collected < progress.whatsapp.target) {
        return true;
      }
    }

    return false;
  }

  /**
   * Get runtime state value
   */
  getRuntimeState(key) {
    return this.runtimeState.get(key);
  }

  /**
   * Set runtime state value
   */
  setRuntimeState(key, value) {
    this.runtimeState.set(key, value);
  }

  /**
   * Clear runtime state
   */
  clearRuntimeState() {
    this.runtimeState.clear();
  }

  /**
   * Get application summary
   */
  getSummary() {
    const { emailLeads, whatsappLeads, campaigns, sequences, mailboxes, checkpoints: cp } = require('../db/repositories');

    const emailStats = emailLeads.getStats();
    const whatsappStats = whatsappLeads.getStats();
    const campaignStats = campaigns.getStats();
    const sequenceStats = sequences.getStats();
    const mailboxStats = mailboxes.getStats();
    const checkpointStats = cp.getStats();
    const progress = this.getTodayProgress();
    const lastScrape = this.getLastScrapeRun();
    const lastSend = this.getLastSendRun();

    return {
      today: {
        date: progress.date,
        email_progress: progress.email,
        whatsapp_progress: progress.whatsapp
      },
      leads: {
        email: emailStats,
        whatsapp: whatsappStats
      },
      campaigns: campaignStats,
      sequences: sequenceStats,
      mailboxes: mailboxStats,
      scrapers: checkpointStats,
      last_run: {
        scrape: lastScrape,
        send: lastSend
      }
    };
  }
}

// Singleton instance
let stateManagerInstance = null;

/**
 * Get state manager instance
 */
function getStateManager() {
  if (!stateManagerInstance) {
    stateManagerInstance = new StateManager();
  }
  return stateManagerInstance;
}

module.exports = {
  StateManager,
  getStateManager
};
