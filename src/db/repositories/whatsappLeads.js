const { getDB } = require('../sqlite');

/**
 * WhatsApp Leads Repository
 */
class WhatsAppLeadsRepository {
  constructor() {
    this.db = getDB();
  }

  /**
   * Insert a new WhatsApp lead
   */
  async insert(leadData) {
    const sql = `
      INSERT OR IGNORE INTO whatsapp_leads (
        company_name, phone_number, category, whatsapp_link,
        follow_up_1, follow_up_2, list_link,
        status, validated, rejected, rejection_reason
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `;

    const params = [
      leadData.company_name || null,
      leadData.phone_number || null,
      leadData.category || null,
      leadData.whatsapp_link || null,
      leadData.follow_up_1 || null,
      leadData.follow_up_2 || null,
      leadData.list_link || null,
      leadData.status || 'new',
      leadData.validated || 0,
      leadData.rejected || 0,
      leadData.rejection_reason || null
    ];

    return this.db.run(sql, params);
  }

  /**
   * Insert through write queue (for parallel scrapers)
   */
  async insertQueued(leadData) {
    return this.db.write([{
      type: 'run',
      sql: `
        INSERT OR IGNORE INTO whatsapp_leads (
          company_name, phone_number, category, whatsapp_link,
          follow_up_1, follow_up_2, list_link,
          status, validated, rejected, rejection_reason
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      params: [
        leadData.company_name || null,
        leadData.phone_number || null,
        leadData.category || null,
        leadData.whatsapp_link || null,
        leadData.follow_up_1 || null,
        leadData.follow_up_2 || null,
        leadData.list_link || null,
        leadData.status || 'new',
        leadData.validated || 0,
        leadData.rejected || 0,
        leadData.rejection_reason || null
      ]
    }]);
  }

  /**
   * Check if phone number exists
   */
  exists(phoneNumber) {
    return this.db.exists('whatsapp_leads', 'phone_number', phoneNumber);
  }

  /**
   * Get lead by phone number
   */
  getByPhone(phoneNumber) {
    return this.db.get('SELECT * FROM whatsapp_leads WHERE phone_number = ?', [phoneNumber]);
  }

  /**
   * Get lead by ID
   */
  getById(id) {
    return this.db.get('SELECT * FROM whatsapp_leads WHERE id = ?', [id]);
  }

  /**
   * Update lead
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
    const sql = `UPDATE whatsapp_leads SET ${fields.join(', ')} WHERE id = ?`;

    return this.db.run(sql, params);
  }

  /**
   * Mark lead as rejected
   */
  markRejected(phoneNumber, reason) {
    return this.db.run(
      `UPDATE whatsapp_leads SET rejected = 1, rejection_reason = ?, status = 'rejected', updated_at = CURRENT_TIMESTAMP WHERE phone_number = ?`,
      [reason, phoneNumber]
    );
  }

  /**
   * Get leads by status
   */
  getByStatus(status, limit = null) {
    const sql = limit
      ? `SELECT * FROM whatsapp_leads WHERE status = ? LIMIT ?`
      : `SELECT * FROM whatsapp_leads WHERE status = ?`;

    return this.db.all(sql, limit ? [status, limit] : [status]);
  }

  /**
   * Get leads by category
   */
  getByCategory(category, limit = null) {
    const sql = limit
      ? `SELECT * FROM whatsapp_leads WHERE category = ? LIMIT ?`
      : `SELECT * FROM whatsapp_leads WHERE category = ?`;

    return this.db.all(sql, limit ? [category, limit] : [category]);
  }

  /**
   * Get statistics
   */
  getStats() {
    const stats = this.db.raw.prepare(`
      SELECT
        COUNT(*) as total,
        SUM(CASE WHEN status = 'new' THEN 1 ELSE 0 END) as new,
        SUM(CASE WHEN status = 'contacted' THEN 1 ELSE 0 END) as contacted,
        SUM(CASE WHEN status = 'replied' THEN 1 ELSE 0 END) as replied,
        SUM(CASE WHEN rejected = 1 THEN 1 ELSE 0 END) as rejected,
        SUM(CASE WHEN validated = 1 THEN 1 ELSE 0 END) as validated,
        SUM(CASE WHEN DATE(created_at) = DATE('now') THEN 1 ELSE 0 END) as today
      FROM whatsapp_leads
    `).get();

    return stats;
  }

  /**
   * Get all leads (with pagination)
   */
  getAll(page = 1, pageSize = 100) {
    const offset = (page - 1) * pageSize;
    return this.db.all(
      `SELECT * FROM whatsapp_leads ORDER BY created_at DESC LIMIT ? OFFSET ?`,
      [pageSize, offset]
    );
  }

  /**
   * Count total leads
   */
  count() {
    const result = this.db.get('SELECT COUNT(*) as count FROM whatsapp_leads');
    return result ? result.count : 0;
  }

  /**
   * Delete lead by ID
   */
  delete(id) {
    return this.db.run('DELETE FROM whatsapp_leads WHERE id = ?', [id]);
  }
}

module.exports = new WhatsAppLeadsRepository();
