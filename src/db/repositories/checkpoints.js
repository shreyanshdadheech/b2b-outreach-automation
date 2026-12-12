const { getDB } = require('../sqlite');

/**
 * Scraper Checkpoints Repository
 * Tracks scraper state for resume functionality
 */
class CheckpointsRepository {
  constructor() {
    this.db = getDB();
  }

  /**
   * Get checkpoint for a scraper
   */
  get(source, scraperKey) {
    return this.db.get(
      'SELECT * FROM scraper_checkpoints WHERE source = ? AND scraper_key = ?',
      [source, scraperKey]
    );
  }

  /**
   * Get all checkpoints for a source
   */
  getBySource(source) {
    return this.db.all(
      'SELECT * FROM scraper_checkpoints WHERE source = ? ORDER BY scraper_key',
      [source]
    );
  }

  /**
   * Get all checkpoints
   */
  getAll() {
    return this.db.all('SELECT * FROM scraper_checkpoints ORDER BY source, scraper_key');
  }

  /**
   * Save or update checkpoint
   */
  save(checkpointData) {
    const existing = this.get(checkpointData.source, checkpointData.scraper_key);

    if (existing) {
      // Update existing
      const updates = ['updated_at = CURRENT_TIMESTAMP'];
      const params = [];

      if (checkpointData.last_page !== undefined) {
        updates.push('last_page = ?');
        params.push(checkpointData.last_page);
      }
      if (checkpointData.last_url !== undefined) {
        updates.push('last_url = ?');
        params.push(checkpointData.last_url);
      }
      if (checkpointData.last_category !== undefined) {
        updates.push('last_category = ?');
        params.push(checkpointData.last_category);
      }
      if (checkpointData.companies_scraped !== undefined) {
        updates.push('companies_scraped = ?');
        params.push(checkpointData.companies_scraped);
      }
      if (checkpointData.emails_found !== undefined) {
        updates.push('emails_found = ?');
        params.push(checkpointData.emails_found);
      }
      if (checkpointData.is_completed !== undefined) {
        updates.push('is_completed = ?');
        params.push(checkpointData.is_completed);
      }
      if (checkpointData.error_count !== undefined) {
        updates.push('error_count = ?');
        params.push(checkpointData.error_count);
      }
      if (checkpointData.last_error !== undefined) {
        updates.push('last_error = ?');
        params.push(checkpointData.last_error);
      }

      params.push(checkpointData.source, checkpointData.scraper_key);

      return this.db.run(
        `UPDATE scraper_checkpoints SET ${updates.join(', ')} WHERE source = ? AND scraper_key = ?`,
        params
      );
    }

    // Insert new
    return this.db.run(`
      INSERT INTO scraper_checkpoints (
        source, scraper_key, last_page, last_url, last_category,
        companies_scraped, emails_found, is_completed, error_count, last_error
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      checkpointData.source,
      checkpointData.scraper_key,
      checkpointData.last_page || 1,
      checkpointData.last_url || null,
      checkpointData.last_category || null,
      checkpointData.companies_scraped || 0,
      checkpointData.emails_found || 0,
      checkpointData.is_completed || 0,
      checkpointData.error_count || 0,
      checkpointData.last_error || null
    ]);
  }

  /**
   * Update page number
   */
  updatePage(source, scraperKey, page) {
    return this.db.run(
      `UPDATE scraper_checkpoints SET last_page = ?, updated_at = CURRENT_TIMESTAMP WHERE source = ? AND scraper_key = ?`,
      [page, source, scraperKey]
    );
  }

  /**
   * Update URL
   */
  updateUrl(source, scraperKey, url) {
    return this.db.run(
      `UPDATE scraper_checkpoints SET last_url = ?, updated_at = CURRENT_TIMESTAMP WHERE source = ? AND scraper_key = ?`,
      [url, source, scraperKey]
    );
  }

  /**
   * Increment counters
   */
  incrementCounters(source, scraperKey, companiesCount = 0, emailsCount = 0) {
    return this.db.run(
      `UPDATE scraper_checkpoints SET
        companies_scraped = companies_scraped + ?,
        emails_found = emails_found + ?,
        updated_at = CURRENT_TIMESTAMP
      WHERE source = ? AND scraper_key = ?`,
      [companiesCount, emailsCount, source, scraperKey]
    );
  }

  /**
   * Log error
   */
  logError(source, scraperKey, error) {
    return this.db.run(
      `UPDATE scraper_checkpoints SET
        error_count = error_count + 1,
        last_error = ?,
        updated_at = CURRENT_TIMESTAMP
      WHERE source = ? AND scraper_key = ?`,
      [error, source, scraperKey]
    );
  }

  /**
   * Mark as completed
   */
  markCompleted(source, scraperKey) {
    return this.db.run(
      `UPDATE scraper_checkpoints SET is_completed = 1, updated_at = CURRENT_TIMESTAMP WHERE source = ? AND scraper_key = ?`,
      [source, scraperKey]
    );
  }

  /**
   * Reset checkpoint
   */
  reset(source, scraperKey) {
    return this.db.run(
      `UPDATE scraper_checkpoints SET
        last_page = 1,
        last_url = NULL,
        last_category = NULL,
        companies_scraped = 0,
        emails_found = 0,
        is_completed = 0,
        error_count = 0,
        last_error = NULL,
        updated_at = CURRENT_TIMESTAMP
      WHERE source = ? AND scraper_key = ?`,
      [source, scraperKey]
    );
  }

  /**
   * Delete checkpoint
   */
  delete(source, scraperKey) {
    return this.db.run(
      'DELETE FROM scraper_checkpoints WHERE source = ? AND scraper_key = ?',
      [source, scraperKey]
    );
  }

  /**
   * Get incomplete checkpoints
   */
  getIncomplete() {
    return this.db.all(
      'SELECT * FROM scraper_checkpoints WHERE is_completed = 0 ORDER BY updated_at DESC'
    );
  }

  /**
   * Get completed checkpoints
   */
  getCompleted() {
    return this.db.all(
      'SELECT * FROM scraper_checkpoints WHERE is_completed = 1 ORDER BY updated_at DESC'
    );
  }

  /**
   * Get statistics
   */
  getStats() {
    const stats = this.db.raw.prepare(`
      SELECT
        COUNT(*) as total_scrapers,
        SUM(CASE WHEN is_completed = 0 THEN 1 ELSE 0 END) as in_progress,
        SUM(CASE WHEN is_completed = 1 THEN 1 ELSE 0 END) as completed,
        SUM(companies_scraped) as total_companies,
        SUM(emails_found) as total_emails,
        SUM(error_count) as total_errors
      FROM scraper_checkpoints
    `).get();

    return stats;
  }

  /**
   * Get stats by source
   */
  getStatsBySource(source) {
    const stats = this.db.raw.prepare(`
      SELECT
        COUNT(*) as total_scrapers,
        SUM(CASE WHEN is_completed = 0 THEN 1 ELSE 0 END) as in_progress,
        SUM(CASE WHEN is_completed = 1 THEN 1 ELSE 0 END) as completed,
        SUM(companies_scraped) as total_companies,
        SUM(emails_found) as total_emails,
        SUM(error_count) as total_errors
      FROM scraper_checkpoints
      WHERE source = ?
    `).get([source]);

    return stats;
  }
}

module.exports = new CheckpointsRepository();
