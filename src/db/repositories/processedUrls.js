const { getDB } = require('../sqlite');

/**
 * Processed Scraper URLs Repository
 */
class ProcessedUrlsRepository {
  constructor() {
    this.db = getDB();
  }

  /**
   * Mark URL as processed
   */
  async markProcessed(urlData) {
    const sql = `
      INSERT OR REPLACE INTO processed_scraper_urls (
        scraper_url, source, status, emails_found, generic_emails,
        scraped_info, reason, processed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
    `;

    return this.db.run(sql, [
      urlData.scraper_url,
      urlData.source,
      urlData.status || 'success',
      urlData.emails_found || 0,
      urlData.generic_emails || 0,
      urlData.scraped_info || null,
      urlData.reason || null
    ]);
  }

  /**
   * Mark URL as processed through write queue
   */
  async markProcessedQueued(urlData) {
    return this.db.write([{
      type: 'run',
      sql: `
        INSERT OR REPLACE INTO processed_scraper_urls (
          scraper_url, source, status, emails_found, generic_emails,
          scraped_info, reason, processed_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
      `,
      params: [
        urlData.scraper_url,
        urlData.source,
        urlData.status || 'success',
        urlData.emails_found || 0,
        urlData.generic_emails || 0,
        urlData.scraped_info || null,
        urlData.reason || null
      ]
    }]);
  }

  /**
   * Check if URL was processed
   */
  isProcessed(url) {
    const result = this.db.get(
      'SELECT 1 FROM processed_scraper_urls WHERE scraper_url = ? LIMIT 1',
      [url]
    );
    return !!result;
  }

  /**
   * Get URL record
   */
  getUrl(url) {
    return this.db.get(
      'SELECT * FROM processed_scraper_urls WHERE scraper_url = ?',
      [url]
    );
  }

  /**
   * Get processed URLs by source
   */
  getBySource(source, limit = null) {
    const limitSql = limit ? ' LIMIT ?' : '';
    return this.db.all(
      `SELECT * FROM processed_scraper_urls WHERE source = ? ORDER BY processed_at DESC${limitSql}`,
      limit ? [source, limit] : [source]
    );
  }

  /**
   * Get processed URLs by status
   */
  getByStatus(status, limit = null) {
    const limitSql = limit ? ' LIMIT ?' : '';
    return this.db.all(
      `SELECT * FROM processed_scraper_urls WHERE status = ? ORDER BY processed_at DESC${limitSql}`,
      limit ? [status, limit] : [status]
    );
  }

  /**
   * Get statistics by source
   */
  getStatsBySource(source) {
    const stats = this.db.raw.prepare(`
      SELECT
        COUNT(*) as total_processed,
        SUM(emails_found) as total_emails,
        SUM(generic_emails) as total_generic,
        SUM(CASE WHEN status = 'success' THEN 1 ELSE 0 END) as successful,
        SUM(CASE WHEN status = 'no_email' THEN 1 ELSE 0 END) as no_email,
        SUM(CASE WHEN status = 'disqualified' THEN 1 ELSE 0 END) as disqualified,
        SUM(CASE WHEN status = 'skipped' THEN 1 ELSE 0 END) as skipped
      FROM processed_scraper_urls
      WHERE source = ?
    `).get([source]);

    return stats;
  }

  /**
   * Update URL status
   */
  updateStatus(url, status, reason = null) {
    return this.db.run(
      `UPDATE processed_scraper_urls SET status = ?, reason = ?, processed_at = CURRENT_TIMESTAMP WHERE scraper_url = ?`,
      [status, reason, url]
    );
  }

  /**
   * Delete old records
   */
  deleteOlderThan(days) {
    return this.db.run(
      `DELETE FROM processed_scraper_urls WHERE processed_at < datetime('now', '-' || ? || ' days')`,
      [days]
    );
  }

  /**
   * Get count by source
   */
  countBySource(source) {
    const result = this.db.get(
      'SELECT COUNT(*) as count FROM processed_scraper_urls WHERE source = ?',
      [source]
    );
    return result ? result.count : 0;
  }

  /**
   * Get all processed URLs (with pagination)
   */
  getAll(page = 1, pageSize = 100) {
    const offset = (page - 1) * pageSize;
    return this.db.all(
      `SELECT * FROM processed_scraper_urls ORDER BY processed_at DESC LIMIT ? OFFSET ?`,
      [pageSize, offset]
    );
  }

  /**
   * Count total processed URLs
   */
  count() {
    const result = this.db.get('SELECT COUNT(*) as count FROM processed_scraper_urls');
    return result ? result.count : 0;
  }
}

module.exports = new ProcessedUrlsRepository();
