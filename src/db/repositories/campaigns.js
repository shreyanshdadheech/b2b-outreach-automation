const { getDB } = require('../sqlite');

/**
 * Email Campaigns Repository
 */
class CampaignsRepository {
  constructor() {
    this.db = getDB();
  }

  /**
   * Create a new campaign
   */
  async create(leadId, totalSteps = 7) {
    const result = this.db.run(
      `INSERT INTO email_campaigns (lead_id, total_steps) VALUES (?, ?)`,
      [leadId, totalSteps]
    );
    return this.getById(result.lastInsertRowid);
  }

  /**
   * Get campaign by ID
   */
  getById(id) {
    return this.db.get('SELECT * FROM email_campaigns WHERE id = ?', [id]);
  }

  /**
   * Get campaign by lead ID
   */
  getByLeadId(leadId) {
    return this.db.get('SELECT * FROM email_campaigns WHERE lead_id = ?', [leadId]);
  }

  /**
   * Get campaign with lead details
   */
  getWithLead(id) {
    return this.db.get(`
      SELECT c.*, l.company_name, l.email, l.category, l.website
      FROM email_campaigns c
      JOIN email_leads l ON c.lead_id = l.id
      WHERE c.id = ?
    `, [id]);
  }

  /**
   * Update campaign status
   */
  updateStatus(id, status) {
    const updatedAt = status === 'completed' ? ', completed_at = CURRENT_TIMESTAMP' : '';
    const repliedAt = status === 'replied' ? ', replied_at = CURRENT_TIMESTAMP' : '';

    return this.db.run(
      `UPDATE email_campaigns SET status = ?, updated_at = CURRENT_TIMESTAMP${updatedAt}${repliedAt} WHERE id = ?`,
      [status, id]
    );
  }

  /**
   * Increment current step
   */
  incrementStep(id) {
    return this.db.run(
      `UPDATE email_campaigns SET current_step = current_step + 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [id]
    );
  }

  /**
   * Update total emails sent
   */
  updateSentCount(id) {
    return this.db.run(
      `UPDATE email_campaigns SET
        total_emails_sent = total_emails_sent + 1,
        last_email_sent_at = CURRENT_TIMESTAMP,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?`,
      [id]
    );
  }

  /**
   * Update Instantly campaign ID
   */
  updateInstantlyId(id, instantlyCampaignId) {
    return this.db.run(
      `UPDATE email_campaigns SET instantly_campaign_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [instantlyCampaignId, id]
    );
  }

  /**
   * Update status to active (start campaign)
   */
  activate(id) {
    return this.db.run(
      `UPDATE email_campaigns SET status = 'active', started_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [id]
    );
  }

  /**
   * Get active campaigns
   */
  getActive() {
    return this.db.all(`
      SELECT c.*, l.company_name, l.email
      FROM email_campaigns c
      JOIN email_leads l ON c.lead_id = l.id
      WHERE c.status = 'active'
      ORDER BY c.started_at DESC
    `);
  }

  /**
   * Get campaigns by status
   */
  getByStatus(status, limit = null) {
    const limitSql = limit ? ' LIMIT ?' : '';
    return this.db.all(`
      SELECT c.*, l.company_name, l.email
      FROM email_campaigns c
      JOIN email_leads l ON c.lead_id = l.id
      WHERE c.status = ?
      ORDER BY c.started_at DESC
      ${limitSql}
    `, limit ? [status, limit] : [status]);
  }

  /**
   * Get campaign statistics
   */
  getStats() {
    const stats = this.db.raw.prepare(`
      SELECT
        COUNT(*) as total,
        SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) as active,
        SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) as completed,
        SUM(CASE WHEN status = 'replied' THEN 1 ELSE 0 END) as replied,
        SUM(CASE WHEN status = 'paused' THEN 1 ELSE 0 END) as paused,
        SUM(CASE WHEN status = 'bounced' THEN 1 ELSE 0 END) as bounced,
        SUM(CASE WHEN DATE(created_at) = DATE('now') THEN 1 ELSE 0 END) as today
      FROM email_campaigns
    `).get();

    return stats;
  }

  /**
   * Get campaigns that need attention
   */
  getNeedsAttention() {
    return this.db.all(`
      SELECT c.*, l.company_name, l.email,
        COUNT(s.id) as pending_steps
      FROM email_campaigns c
      JOIN email_leads l ON c.lead_id = l.id
      LEFT JOIN email_sequence_steps s ON s.campaign_id = c.id AND s.status = 'pending'
      WHERE c.status IN ('active', 'paused')
      GROUP BY c.id
      HAVING pending_steps > 0
      ORDER BY c.started_at ASC
    `);
  }

  /**
   * Count total campaigns
   */
  count() {
    const result = this.db.get('SELECT COUNT(*) as count FROM email_campaigns');
    return result ? result.count : 0;
  }

  /**
   * Delete campaign by ID (cascades to sequence steps)
   */
  delete(id) {
    return this.db.run('DELETE FROM email_campaigns WHERE id = ?', [id]);
  }
}

module.exports = new CampaignsRepository();
