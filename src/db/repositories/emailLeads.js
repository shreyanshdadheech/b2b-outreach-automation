const { getDB } = require('../sqlite');

/**
 * Email Leads Repository
 */
class EmailLeadsRepository {
  constructor() {
    this.db = getDB();
  }

  /**
   * Insert a new email lead
   */
  async insert(leadData) {
    const sql = `
      INSERT OR IGNORE INTO email_leads (
        company_name, email, category, website, phone_number, country, source, scraper_url,
        validation_status, neverbounce_status, neverbounce_result,
        company_industry, company_size, company_description, company_location, enrichment_data,
        campaign_id, status, validated, rejected, rejection_reason
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `;

    const params = [
      leadData.company_name || null,
      leadData.email || null,
      leadData.category || null,
      leadData.website || null,
      leadData.phone_number || null,
      leadData.country || null,
      leadData.source || null,
      leadData.scraper_url || null,
      leadData.validation_status || 'unknown',
      leadData.neverbounce_status || null,
      leadData.neverbounce_result || null,
      leadData.company_industry || null,
      leadData.company_size || null,
      leadData.company_description || null,
      leadData.company_location || null,
      leadData.enrichment_data || null,
      leadData.campaign_id || null,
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
        INSERT OR IGNORE INTO email_leads (
          company_name, email, category, website, phone_number, country, source, scraper_url,
          validation_status, neverbounce_status, neverbounce_result,
          company_industry, company_size, company_description, company_location, enrichment_data,
          campaign_id, status, validated, rejected, rejection_reason
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      params: [
        leadData.company_name || null,
        leadData.email || null,
        leadData.category || null,
        leadData.website || null,
        leadData.phone_number || null,
        leadData.country || null,
        leadData.source || null,
        leadData.scraper_url || null,
        leadData.validation_status || 'unknown',
        leadData.neverbounce_status || null,
        leadData.neverbounce_result || null,
        leadData.company_industry || null,
        leadData.company_size || null,
        leadData.company_description || null,
        leadData.company_location || null,
        leadData.enrichment_data || null,
        leadData.campaign_id || null,
        leadData.status || 'new',
        leadData.validated || 0,
        leadData.rejected || 0,
        leadData.rejection_reason || null
      ]
    }]);
  }

  /**
   * Check if email exists
   */
  exists(email) {
    return this.db.exists('email_leads', 'email', email);
  }

  /**
   * Get lead by email
   */
  getByEmail(email) {
    return this.db.get('SELECT * FROM email_leads WHERE email = ?', [email]);
  }

  /**
   * Get lead by ID
   */
  getById(id) {
    return this.db.get('SELECT * FROM email_leads WHERE id = ?', [id]);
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
    const sql = `UPDATE email_leads SET ${fields.join(', ')} WHERE id = ?`;

    return this.db.run(sql, params);
  }

  /**
   * Update NeverBounce validation result
   */
  updateNeverBounce(email, status, result = null) {
    return this.db.run(
      `UPDATE email_leads SET neverbounce_status = ?, neverbounce_result = ?, updated_at = CURRENT_TIMESTAMP WHERE email = ?`,
      [status, result, email]
    );
  }

  /**
   * Update validation result by ID
   */
  updateValidation(id, isValid, status = null) {
    return this.db.run(
      `UPDATE email_leads SET validated = ?, validation_status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [isValid ? 1 : 0, status || (isValid ? 'valid' : 'invalid'), id]
    );
  }

  /**
   * Update enrichment data
   */
  updateEnrichment(email, enrichmentData) {
    return this.db.run(
      `UPDATE email_leads SET
        company_industry = ?,
        company_size = ?,
        company_description = ?,
        company_location = ?,
        enrichment_data = ?,
        updated_at = CURRENT_TIMESTAMP
      WHERE email = ?`,
      [
        enrichmentData.industry || null,
        enrichmentData.size || null,
        enrichmentData.description || null,
        enrichmentData.location || null,
        JSON.stringify(enrichmentData.additional || {}),
        email
      ]
    );
  }

  /**
   * Update enrichment data by ID
   */
  updateEnrichmentById(id, enrichmentData) {
    return this.db.run(
      `UPDATE email_leads SET
        company_industry = ?,
        company_size = ?,
        company_description = ?,
        company_location = ?,
        enrichment_data = ?,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?`,
      [
        enrichmentData.industry || null,
        enrichmentData.size || null,
        enrichmentData.description || null,
        enrichmentData.location || null,
        enrichmentData.raw ? JSON.stringify(enrichmentData.raw) : null,
        id
      ]
    );
  }

  /**
   * Get unprocessed leads (no campaign yet)
   */
  getUnprocessed(limit = null) {
    const limitSql = limit ? ' LIMIT ?' : '';
    const sql = `
      SELECT el.*,
        (SELECT COUNT(*) FROM email_campaigns c WHERE c.lead_id = el.id) as has_campaign
      FROM email_leads el
      WHERE el.rejected = 0
        AND el.email IS NOT NULL
        AND el.validation_status IN ('valid', 'unknown')
      ORDER BY el.created_at DESC
      ${limitSql}
    `;
    return this.db.all(sql, limit ? [limit] : []);
  }

  /**
   * Update lead status
   */
  updateStatus(id, status) {
    return this.db.run(
      `UPDATE email_leads SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [status, id]
    );
  }

  /**
   * Assign campaign to lead
   */
  assignCampaign(email, campaignId) {
    return this.db.run(
      `UPDATE email_leads SET campaign_id = ?, updated_at = CURRENT_TIMESTAMP WHERE email = ?`,
      [campaignId, email]
    );
  }

  /**
   * Mark lead as rejected
   */
  markRejected(email, reason) {
    return this.db.run(
      `UPDATE email_leads SET rejected = 1, rejection_reason = ?, status = 'rejected', updated_at = CURRENT_TIMESTAMP WHERE email = ?`,
      [reason, email]
    );
  }

  /**
   * Get leads ready for sequence generation
   */
  getReadyForSequence(limit = 100) {
    return this.db.all(`
      SELECT * FROM email_leads
      WHERE status = 'new'
        AND rejected = 0
        AND campaign_id IS NULL
        AND email IS NOT NULL
        AND validation_status IN ('valid', 'unknown')
      LIMIT ?
    `, [limit]);
  }

  /**
   * Get leads by source
   */
  getBySource(source, limit = null) {
    const sql = limit
      ? `SELECT * FROM email_leads WHERE source = ? LIMIT ?`
      : `SELECT * FROM email_leads WHERE source = ?`;

    return this.db.all(sql, limit ? [source, limit] : [source]);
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
        SUM(CASE WHEN campaign_id IS NOT NULL THEN 1 ELSE 0 END) as with_campaign,
        SUM(CASE WHEN DATE(created_at) = DATE('now') THEN 1 ELSE 0 END) as today
      FROM email_leads
    `).get();

    return stats;
  }

  /**
   * Get leads by validation status
   */
  getByValidationStatus(status, limit = null) {
    const sql = limit
      ? `SELECT * FROM email_leads WHERE validation_status = ? LIMIT ?`
      : `SELECT * FROM email_leads WHERE validation_status = ?`;

    return this.db.all(sql, limit ? [status, limit] : [status]);
  }

  /**
   * Search leads
   */
  search(query, limit = 50) {
    return this.db.all(`
      SELECT * FROM email_leads
      WHERE company_name LIKE ? OR email LIKE ? OR category LIKE ?
      LIMIT ?
    `, [`%${query}%`, `%${query}%`, `%${query}%`, limit]);
  }

  /**
   * Get all leads (with pagination)
   */
  getAll(page = 1, pageSize = 100) {
    const offset = (page - 1) * pageSize;
    return this.db.all(
      `SELECT * FROM email_leads ORDER BY created_at DESC LIMIT ? OFFSET ?`,
      [pageSize, offset]
    );
  }

  /**
   * Count total leads
   */
  count() {
    const result = this.db.get('SELECT COUNT(*) as count FROM email_leads');
    return result ? result.count : 0;
  }

  /**
   * Delete lead by ID
   */
  delete(id) {
    return this.db.run('DELETE FROM email_leads WHERE id = ?', [id]);
  }

  /**
   * Save sequence for a lead (7 follow-ups with subject/body)
   */
  saveSequence(leadId, sequenceSteps, isAIGenerated = false, model = 'sales-expert') {
    const updates = {
      is_ai_generated: isAIGenerated ? 1 : 0,
      sequence_model: model,
      sequence_generated_at: new Date().toISOString()
    };

    // Map each step to its columns (4-day intervals: 0, 4, 8, 12, 16, 20, 24)
    const defaultWaitDays = [0, 4, 8, 12, 16, 20, 24];
    for (let i = 0; i < Math.min(sequenceSteps.length, 7); i++) {
      const step = sequenceSteps[i];
      const stepNum = i + 1;
      updates[`sequence_step${stepNum}_subject`] = step.subject || null;
      updates[`sequence_step${stepNum}_body`] = step.body || null;
      updates[`sequence_step${stepNum}_wait_days`] = step.wait_days || defaultWaitDays[i];
    }

    return this.update(leadId, updates);
  }

  /**
   * Get sequence for a lead
   */
  getSequence(leadId) {
    const lead = this.getById(leadId);
    if (!lead) return null;

    const sequence = [];
    for (let i = 1; i <= 7; i++) {
      const subject = lead[`sequence_step${i}_subject`];
      const body = lead[`sequence_step${i}_body`];
      const waitDays = lead[`sequence_step${i}_wait_days`];

      if (subject || body) {
        sequence.push({
          step: i,
          subject: subject || '',
          body: body || '',
          wait_days: waitDays || 0
        });
      }
    }

    return {
      sequence,
      is_ai_generated: lead.is_ai_generated === 1,
      sequence_model: lead.sequence_model,
      sequence_generated_at: lead.sequence_generated_at
    };
  }

  /**
   * Format sequence as Instantly steps
   */
  getSequenceForInstantly(leadId) {
    const data = this.getSequence(leadId);
    if (!data || data.sequence.length === 0) return null;

    return data.sequence.map(step => ({
      subject: step.subject,
      body: step.body,
      wait_days: step.wait_days
    }));
  }

  /**
   * Get leads needing sequence generation
   */
  getLeadsNeedingSequence(limit = 100) {
    return this.db.all(`
      SELECT * FROM email_leads
      WHERE status = 'new'
        AND rejected = 0
        AND sequence_step1_subject IS NULL
        AND email IS NOT NULL
        AND validation_status IN ('valid', 'unknown')
      ORDER BY created_at DESC
      LIMIT ?
    `, [limit]);
  }

  /**
   * Get leads with sequences for Google Sheets export
   */
  getLeadsWithSequences(limit = 500) {
    return this.db.all(`
      SELECT
        id,
        company_name,
        email,
        category,
        website,
        sequence_step1_subject, sequence_step1_body,
        sequence_step2_subject, sequence_step2_body,
        sequence_step3_subject, sequence_step3_body,
        sequence_step4_subject, sequence_step4_body,
        sequence_step5_subject, sequence_step5_body,
        sequence_step6_subject, sequence_step6_body,
        sequence_step7_subject, sequence_step7_body,
        is_ai_generated,
        sequence_model,
        sequence_generated_at
      FROM email_leads
      WHERE sequence_step1_subject IS NOT NULL
      ORDER BY sequence_generated_at DESC
      LIMIT ?
    `, [limit]);
  }
}

module.exports = new EmailLeadsRepository();
