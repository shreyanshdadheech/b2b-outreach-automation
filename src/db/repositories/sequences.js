const { getDB } = require('../sqlite');

/**
 * Email Sequence Steps Repository
 */
class SequencesRepository {
  constructor() {
    this.db = getDB();
  }

  /**
   * Create a new sequence step
   */
  async create(stepData) {
    const sql = `
      INSERT INTO email_sequence_steps (
        campaign_id, step_number, subject, body, scheduled_date,
        mailbox_id, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
    `;

    const result = this.db.run(sql, [
      stepData.campaign_id,
      stepData.step_number,
      stepData.subject,
      stepData.body,
      stepData.scheduled_date,
      stepData.mailbox_id || null,
      stepData.status || 'pending'
    ]);

    return this.getById(result.lastInsertRowid);
  }

  /**
   * Create multiple steps for a campaign
   */
  async createBatch(campaignId, steps) {
    const insertSql = `
      INSERT INTO email_sequence_steps (
        campaign_id, step_number, subject, body, scheduled_date, status
      ) VALUES (?, ?, ?, ?, ?, ?)
    `;

    const stmt = this.db.raw.prepare(insertSql);
    const insertMany = this.db.raw.transaction((steps) => {
      for (const step of steps) {
        stmt.run(
          campaignId,
          step.step_number,
          step.subject,
          step.body,
          step.scheduled_date,
          'pending'
        );
      }
    });

    insertMany(steps);
    return this.getByCampaign(campaignId);
  }

  /**
   * Get step by ID
   */
  getById(id) {
    return this.db.get('SELECT * FROM email_sequence_steps WHERE id = ?', [id]);
  }

  /**
   * Get all steps for a campaign
   */
  getByCampaign(campaignId) {
    return this.db.all(
      'SELECT * FROM email_sequence_steps WHERE campaign_id = ? ORDER BY step_number ASC',
      [campaignId]
    );
  }

  /**
   * Get pending steps for a campaign
   */
  getPendingByCampaign(campaignId) {
    return this.db.all(
      `SELECT * FROM email_sequence_steps
       WHERE campaign_id = ? AND status = 'pending'
       ORDER BY step_number ASC`,
      [campaignId]
    );
  }

  /**
   * Get steps scheduled for today
   */
  getScheduledToday() {
    return this.db.all(`
      SELECT s.*, c.lead_id, l.email, l.company_name, l.category
      FROM email_sequence_steps s
      JOIN email_campaigns c ON s.campaign_id = c.id
      JOIN email_leads l ON c.lead_id = l.id
      WHERE s.scheduled_date = DATE(CURRENT_TIMESTAMP)
        AND s.status = 'pending'
        AND c.status = 'active'
      ORDER BY s.step_number ASC
    `);
  }

  /**
   * Get steps by status
   */
  getByStatus(status, limit = null) {
    const limitSql = limit ? ' LIMIT ?' : '';
    return this.db.all(`
      SELECT s.*, c.lead_id, l.email, l.company_name
      FROM email_sequence_steps s
      JOIN email_campaigns c ON s.campaign_id = c.id
      JOIN email_leads l ON c.lead_id = l.id
      WHERE s.status = ?
      ORDER BY s.scheduled_date ASC
      ${limitSql}
    `, limit ? [status, limit] : [status]);
  }

  /**
   * Get steps for a specific mailbox
   */
  getByMailbox(mailboxId, status = 'pending') {
    return this.db.all(`
      SELECT s.*, c.lead_id, l.email, l.company_name
      FROM email_sequence_steps s
      JOIN email_campaigns c ON s.campaign_id = c.id
      JOIN email_leads l ON c.lead_id = l.id
      WHERE s.mailbox_id = ? AND s.status = ?
      ORDER BY s.scheduled_date ASC
    `, [mailboxId, status]);
  }

  /**
   * Update step status
   */
  updateStatus(id, status, error = null) {
    const updates = ['status = ?', 'updated_at = CURRENT_TIMESTAMP'];
    const params = [status];

    if (status === 'sent') {
      updates.push('sent_at = CURRENT_TIMESTAMP');
    }

    if (error) {
      updates.push('error_message = ?');
      params.push(error);
      updates.push('retry_count = retry_count + 1');
    }

    params.push(id);

    return this.db.run(
      `UPDATE email_sequence_steps SET ${updates.join(', ')} WHERE id = ?`,
      params
    );
  }

  /**
   * Assign mailbox to step
   */
  assignMailbox(id, mailboxId) {
    return this.db.run(
      `UPDATE email_sequence_steps SET mailbox_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [mailboxId, id]
    );
  }

  /**
   * Update Instantly IDs
   */
  updateInstantlyInfo(id, campaignId, messageId) {
    return this.db.run(
      `UPDATE email_sequence_steps SET instantly_campaign_id = ?, instantly_message_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [campaignId, messageId, id]
    );
  }

  /**
   * Mark step as sent
   */
  markSent(id, mailboxId, instantlyCampaignId = null, instantlyMessageId = null) {
    return this.db.run(
      `UPDATE email_sequence_steps SET
        status = 'sent',
        mailbox_id = ?,
        instantly_campaign_id = ?,
        instantly_message_id = ?,
        sent_at = CURRENT_TIMESTAMP,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?`,
      [mailboxId, instantlyCampaignId, instantlyMessageId, id]
    );
  }

  /**
   * Mark step as failed
   */
  markFailed(id, errorMessage) {
    return this.db.run(
      `UPDATE email_sequence_steps SET
        status = 'failed',
        error_message = ?,
        retry_count = retry_count + 1,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?`,
      [errorMessage, id]
    );
  }

  /**
   * Get failed steps that can be retried
   */
  getFailedForRetry(maxRetries = 3) {
    return this.db.all(`
      SELECT s.*, c.lead_id, l.email, l.company_name
      FROM email_sequence_steps s
      JOIN email_campaigns c ON s.campaign_id = c.id
      JOIN email_leads l ON c.lead_id = l.id
      WHERE s.status = 'failed'
        AND s.retry_count < ?
        AND c.status = 'active'
      ORDER BY s.updated_at ASC
    `, [maxRetries]);
  }

  /**
   * Delete steps for a campaign
   */
  deleteByCampaign(campaignId) {
    return this.db.run('DELETE FROM email_sequence_steps WHERE campaign_id = ?', [campaignId]);
  }

  /**
   * Count pending steps
   */
  countPending() {
    const result = this.db.get("SELECT COUNT(*) as count FROM email_sequence_steps WHERE status = 'pending'");
    return result ? result.count : 0;
  }

  /**
   * Get statistics
   */
  getStats() {
    const stats = this.db.raw.prepare(`
      SELECT
        COUNT(*) as total,
        SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) as pending,
        SUM(CASE WHEN status = 'sent' THEN 1 ELSE 0 END) as sent,
        SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) as failed,
        SUM(CASE WHEN DATE(scheduled_date) = DATE('now') THEN 1 ELSE 0 END) as scheduled_today
      FROM email_sequence_steps
    `).get();

    return stats;
  }
}

module.exports = new SequencesRepository();
