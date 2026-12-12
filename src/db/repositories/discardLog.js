const { getDB } = require('../sqlite');

/**
 * Discard Log Repository
 */
class DiscardLogRepository {
  constructor() {
    this.db = getDB();
  }

  /**
   * Log a discarded lead
   */
  async log(discardData) {
    const sql = `
      INSERT INTO discard_log (
        company_name, email, phone_number, website, reason,
        source, scraper_url, category
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `;

    return this.db.run(sql, [
      discardData.company_name || null,
      discardData.email || null,
      discardData.phone_number || null,
      discardData.website || null,
      discardData.reason,
      discardData.source || null,
      discardData.scraper_url || null,
      discardData.category || null
    ]);
  }

  /**
   * Log through write queue
   */
  async logQueued(discardData) {
    return this.db.write([{
      type: 'run',
      sql: `
        INSERT INTO discard_log (
          company_name, email, phone_number, website, reason,
          source, scraper_url, category
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `,
      params: [
        discardData.company_name || null,
        discardData.email || null,
        discardData.phone_number || null,
        discardData.website || null,
        discardData.reason,
        discardData.source || null,
        discardData.scraper_url || null,
        discardData.category || null
      ]
    }]);
  }

  /**
   * Get logs by reason
   */
  getByReason(reason, limit = null) {
    const limitSql = limit ? ' LIMIT ?' : '';
    return this.db.all(
      `SELECT * FROM discard_log WHERE reason = ? ORDER BY created_at DESC${limitSql}`,
      limit ? [reason, limit] : [reason]
    );
  }

  /**
   * Get logs by source
   */
  getBySource(source, limit = null) {
    const limitSql = limit ? ' LIMIT ?' : '';
    return this.db.all(
      `SELECT * FROM discard_log WHERE source = ? ORDER BY created_at DESC${limitSql}`,
      limit ? [source, limit] : [source]
    );
  }

  /**
   * Get logs by email
   */
  getByEmail(email) {
    return this.db.all(
      `SELECT * FROM discard_log WHERE email = ? ORDER BY created_at DESC`,
      [email]
    );
  }

  /**
   * Get statistics by reason
   */
  getStatsByReason() {
    return this.db.all(`
      SELECT
        reason,
        COUNT(*) as count,
        SUM(CASE WHEN email IS NOT NULL THEN 1 ELSE 0 END) as with_email,
        SUM(CASE WHEN phone_number IS NOT NULL THEN 1 ELSE 0 END) as with_phone
      FROM discard_log
      GROUP BY reason
      ORDER BY count DESC
    `);
  }

  /**
   * Get statistics by source
   */
  getStatsBySource() {
    return this.db.all(`
      SELECT
        source,
        COUNT(*) as count,
        SUM(CASE WHEN reason = 'duplicate' THEN 1 ELSE 0 END) as duplicates,
        SUM(CASE WHEN reason = 'invalid_email' THEN 1 ELSE 0 END) as invalid_emails,
        SUM(CASE WHEN reason = 'generic_email' THEN 1 ELSE 0 END) as generic_emails,
        SUM(CASE WHEN reason = 'no_email' THEN 1 ELSE 0 END) as no_emails
      FROM discard_log
      GROUP BY source
      ORDER BY count DESC
    `);
  }

  /**
   * Get recent logs
   */
  getRecent(limit = 100) {
    return this.db.all(
      `SELECT * FROM discard_log ORDER BY created_at DESC LIMIT ?`,
      [limit]
    );
  }

  /**
   * Get today's logs
   */
  getToday() {
    return this.db.all(
      `SELECT * FROM discard_log WHERE DATE(created_at) = DATE(CURRENT_TIMESTAMP) ORDER BY created_at DESC`
    );
  }

  /**
   * Get all logs (with pagination)
   */
  getAll(page = 1, pageSize = 100) {
    const offset = (page - 1) * pageSize;
    return this.db.all(
      `SELECT * FROM discard_log ORDER BY created_at DESC LIMIT ? OFFSET ?`,
      [pageSize, offset]
    );
  }

  /**
   * Count total logs
   */
  count() {
    const result = this.db.get('SELECT COUNT(*) as count FROM discard_log');
    return result ? result.count : 0;
  }

  /**
   * Count by reason
   */
  countByReason(reason) {
    const result = this.db.get(
      'SELECT COUNT(*) as count FROM discard_log WHERE reason = ?',
      [reason]
    );
    return result ? result.count : 0;
  }

  /**
   * Delete old logs
   */
  deleteOlderThan(days) {
    return this.db.run(
      `DELETE FROM discard_log WHERE created_at < datetime('now', '-' || ? || ' days')`,
      [days]
    );
  }

  /**
   * Clear all logs
   */
  clear() {
    return this.db.run('DELETE FROM discard_log');
  }
}

module.exports = new DiscardLogRepository();
