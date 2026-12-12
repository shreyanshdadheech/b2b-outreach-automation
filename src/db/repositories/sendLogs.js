const { getDB } = require('../sqlite');

/**
 * Send Logs Repository
 */
class SendLogsRepository {
  constructor() {
    this.db = getDB();
  }

  /**
   * Create a new send log
   */
  async create(logData) {
    const sql = `
      INSERT INTO send_logs (
        lead_id, campaign_id, step_id, mailbox_id, email_to, subject,
        status, error_message, instantly_response
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `;

    return this.db.run(sql, [
      logData.lead_id || null,
      logData.campaign_id || null,
      logData.step_id || null,
      logData.mailbox_id || null,
      logData.email_to,
      logData.subject || null,
      logData.status || 'queued',
      logData.error_message || null,
      logData.instantly_response || null
    ]);
  }

  /**
   * Get logs by lead
   */
  getByLead(leadId, limit = 50) {
    return this.db.all(
      `SELECT * FROM send_logs WHERE lead_id = ? ORDER BY sent_at DESC LIMIT ?`,
      [leadId, limit]
    );
  }

  /**
   * Get logs by campaign
   */
  getByCampaign(campaignId) {
    return this.db.all(
      `SELECT * FROM send_logs WHERE campaign_id = ? ORDER BY sent_at ASC`,
      [campaignId]
    );
  }

  /**
   * Get logs by status
   */
  getByStatus(status, limit = null) {
    const limitSql = limit ? ' LIMIT ?' : '';
    return this.db.all(
      `SELECT * FROM send_logs WHERE status = ? ORDER BY sent_at DESC${limitSql}`,
      limit ? [status, limit] : [status]
    );
  }

  /**
   * Get logs by date range
   */
  getByDateRange(startDate, endDate) {
    return this.db.all(
      `SELECT * FROM send_logs WHERE sent_at >= ? AND sent_at <= ? ORDER BY sent_at DESC`,
      [startDate, endDate]
    );
  }

  /**
   * Get today's logs
   */
  getToday() {
    return this.db.all(
      `SELECT * FROM send_logs WHERE DATE(sent_at) = DATE(CURRENT_TIMESTAMP) ORDER BY sent_at DESC`
    );
  }

  /**
   * Get statistics
   */
  getStats() {
    const stats = this.db.raw.prepare(`
      SELECT
        COUNT(*) as total,
        SUM(CASE WHEN status = 'sent' THEN 1 ELSE 0 END) as sent,
        SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) as failed,
        SUM(CASE WHEN status = 'bounced' THEN 1 ELSE 0 END) as bounced,
        SUM(CASE WHEN status = 'opened' THEN 1 ELSE 0 END) as opened,
        SUM(CASE WHEN status = 'clicked' THEN 1 ELSE 0 END) as clicked,
        SUM(CASE WHEN status = 'replied' THEN 1 ELSE 0 END) as replied,
        SUM(CASE WHEN DATE(sent_at) = DATE('now') THEN 1 ELSE 0 END) as today
      FROM send_logs
    `).get();

    return stats;
  }

  /**
   * Get stats by mailbox
   */
  getStatsByMailbox(mailboxId) {
    const stats = this.db.raw.prepare(`
      SELECT
        COUNT(*) as total,
        SUM(CASE WHEN status = 'sent' THEN 1 ELSE 0 END) as sent,
        SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) as failed,
        SUM(CASE WHEN status = 'bounced' THEN 1 ELSE 0 END) as bounced
      FROM send_logs
      WHERE mailbox_id = ?
    `).get([mailboxId]);

    return stats;
  }

  /**
   * Get recent logs
   */
  getRecent(limit = 100) {
    return this.db.all(
      `SELECT * FROM send_logs ORDER BY sent_at DESC LIMIT ?`,
      [limit]
    );
  }

  /**
   * Delete old logs
   */
  deleteOlderThan(days) {
    return this.db.run(
      `DELETE FROM send_logs WHERE sent_at < datetime('now', '-' || ? || ' days')`,
      [days]
    );
  }

  /**
   * Count total logs
   */
  count() {
    const result = this.db.get('SELECT COUNT(*) as count FROM send_logs');
    return result ? result.count : 0;
  }
}

module.exports = new SendLogsRepository();
