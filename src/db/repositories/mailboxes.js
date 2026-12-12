const { getDB } = require('../sqlite');

/**
 * Mailboxes Repository
 */
class MailboxesRepository {
  constructor() {
    this.db = getDB();
  }

  /**
   * Insert or update a mailbox
   */
  async upsert(mailboxData) {
    const existing = this.getById(mailboxData.id);

    if (existing) {
      return this.update(mailboxData.id, mailboxData);
    }

    const sql = `
      INSERT INTO mailboxes (
        id, email_address, instantly_api_key, daily_limit, is_active
      ) VALUES (?, ?, ?, ?, ?)
    `;

    return this.db.run(sql, [
      mailboxData.id,
      mailboxData.email_address,
      mailboxData.instantly_api_key,
      mailboxData.daily_limit || 70,
      mailboxData.is_active !== undefined ? mailboxData.is_active : 1
    ]);
  }

  /**
   * Get mailbox by ID
   */
  getById(id) {
    return this.db.get('SELECT * FROM mailboxes WHERE id = ?', [id]);
  }

  /**
   * Get mailbox by email
   */
  getByEmail(email) {
    return this.db.get('SELECT * FROM mailboxes WHERE email_address = ?', [email]);
  }

  /**
   * Get all mailboxes
   */
  getAll() {
    return this.db.all('SELECT * FROM mailboxes ORDER BY email_address');
  }

  /**
   * Get active mailboxes
   */
  getActive() {
    return this.db.all(`
      SELECT * FROM mailboxes
      WHERE is_active = 1
      ORDER BY today_sent_count ASC
    `);
  }

  /**
   * Get available mailboxes (have capacity)
   */
  getAvailable() {
    return this.db.all(`
      SELECT
        id,
        email_address,
        daily_limit,
        today_sent_count,
        last_reset_date,
        (daily_limit - today_sent_count) as remaining_capacity
      FROM mailboxes
      WHERE is_active = 1
        AND today_sent_count < daily_limit
      ORDER BY remaining_capacity DESC
    `);
  }

  /**
   * Get mailbox with most remaining capacity
   */
  getBestAvailable() {
    return this.db.get(`
      SELECT
        id,
        email_address,
        daily_limit,
        today_sent_count,
        last_reset_date,
        (daily_limit - today_sent_count) as remaining_capacity
      FROM mailboxes
      WHERE is_active = 1
        AND today_sent_count < daily_limit
      ORDER BY remaining_capacity DESC
      LIMIT 1
    `);
  }

  /**
   * Update mailbox
   */
  update(id, data) {
    const fields = [];
    const params = [];

    for (const [key, value] of Object.entries(data)) {
      fields.push(`${key} = ?`);
      params.push(value);
    }

    if (fields.length === 0) return;

    params.push(id);
    const sql = `UPDATE mailboxes SET ${fields.join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`;

    return this.db.run(sql, params);
  }

  /**
   * Increment sent count for today
   */
  incrementSentCount(id) {
    // First check if we need to reset
    const mailbox = this.getById(id);
    const today = new Date().toISOString().split('T')[0];

    if (mailbox.last_reset_date !== today) {
      // Reset counter
      this.db.run(
        `UPDATE mailboxes SET last_reset_date = ?, today_sent_count = 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [today, id]
      );
    } else {
      // Increment
      this.db.run(
        `UPDATE mailboxes SET today_sent_count = today_sent_count + 1, total_sent = total_sent + 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [id]
      );
    }
  }

  /**
   * Reset daily sent count for all mailboxes
   */
  resetDailyCounts() {
    const today = new Date().toISOString().split('T')[0];
    return this.db.run(
      `UPDATE mailboxes SET last_reset_date = ?, today_sent_count = 0, updated_at = CURRENT_TIMESTAMP`,
      [today]
    );
  }

  /**
   * Reset daily count for specific mailbox
   */
  resetDailyCount(id) {
    const today = new Date().toISOString().split('T')[0];
    return this.db.run(
      `UPDATE mailboxes SET last_reset_date = ?, today_sent_count = 0, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [today, id]
    );
  }

  /**
   * Set mailbox active status
   */
  setActive(id, isActive) {
    return this.db.run(
      `UPDATE mailboxes SET is_active = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [isActive ? 1 : 0, id]
    );
  }

  /**
   * Deactivate mailbox
   */
  deactivate(id) {
    return this.setActive(id, false);
  }

  /**
   * Activate mailbox
   */
  activate(id) {
    return this.setActive(id, true);
  }

  /**
   * Update statistics (bounce, reply counts)
   */
  updateStats(id, type) {
    const field = {
      'bounced': 'total_bounced',
      'replied': 'total_replied'
    }[type];

    if (!field) return;

    return this.db.run(
      `UPDATE mailboxes SET ${field} = ${field} + 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [id]
    );
  }

  /**
   * Get total capacity across all active mailboxes
   */
  getTotalCapacity() {
    const result = this.db.get(`
      SELECT
        COUNT(*) as mailbox_count,
        SUM(daily_limit) as total_daily_limit,
        SUM(today_sent_count) as total_sent,
        SUM(daily_limit - today_sent_count) as total_remaining
      FROM mailboxes
      WHERE is_active = 1
    `);

    return result;
  }

  /**
   * Delete mailbox
   */
  delete(id) {
    return this.db.run('DELETE FROM mailboxes WHERE id = ?', [id]);
  }

  /**
   * Get statistics
   */
  getStats() {
    const stats = this.db.raw.prepare(`
      SELECT
        COUNT(*) as total_mailboxes,
        SUM(CASE WHEN is_active = 1 THEN 1 ELSE 0 END) as active_mailboxes,
        SUM(daily_limit) as total_daily_capacity,
        SUM(today_sent_count) as total_sent_today,
        SUM(total_sent) as total_sent_all_time,
        SUM(total_bounced) as total_bounced,
        SUM(total_replied) as total_replied
      FROM mailboxes
    `).get();

    return stats;
  }
}

module.exports = new MailboxesRepository();
