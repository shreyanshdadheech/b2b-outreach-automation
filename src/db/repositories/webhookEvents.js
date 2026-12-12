const { getDB } = require('../sqlite');

/**
 * Webhook Events Repository
 * Stores events from Instantly.ai webhooks
 */
class WebhookEventsRepository {
  constructor() {
    this.db = getDB();
  }

  /**
   * Create a new webhook event
   */
  async create(eventData) {
    const sql = `
      INSERT INTO webhook_events (
        event_type, event_id, campaign_id, step_id, lead_id, payload
      ) VALUES (?, ?, ?, ?, ?, ?)
    `;

    return this.db.run(sql, [
      eventData.event_type,
      eventData.event_id || null,
      eventData.campaign_id || null,
      eventData.step_id || null,
      eventData.lead_id || null,
      eventData.payload || null
    ]);
  }

  /**
   * Get unprocessed events
   */
  getUnprocessed() {
    return this.db.all(
      `SELECT * FROM webhook_events WHERE processed = 0 ORDER BY received_at ASC`
    );
  }

  /**
   * Get event by ID
   */
  getById(id) {
    return this.db.get('SELECT * FROM webhook_events WHERE id = ?', [id]);
  }

  /**
   * Get event by event_id (external ID)
   */
  getByEventId(eventId) {
    return this.db.get('SELECT * FROM webhook_events WHERE event_id = ?', [eventId]);
  }

  /**
   * Get events by type
   */
  getByType(type, limit = null) {
    const limitSql = limit ? ' LIMIT ?' : '';
    return this.db.all(
      `SELECT * FROM webhook_events WHERE event_type = ? ORDER BY received_at DESC${limitSql}`,
      limit ? [type, limit] : [type]
    );
  }

  /**
   * Get events by campaign
   */
  getByCampaign(campaignId) {
    return this.db.all(
      `SELECT * FROM webhook_events WHERE campaign_id = ? ORDER BY received_at DESC`,
      [campaignId]
    );
  }

  /**
   * Mark event as processed
   */
  markProcessed(id) {
    return this.db.run(
      `UPDATE webhook_events SET processed = 1, processed_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [id]
    );
  }

  /**
   * Mark event as processed by event_id
   */
  markProcessedByEventId(eventId) {
    return this.db.run(
      `UPDATE webhook_events SET processed = 1, processed_at = CURRENT_TIMESTAMP WHERE event_id = ?`,
      [eventId]
    );
  }

  /**
   * Get reply events (for stopping sequences)
   */
  getReplyEvents() {
    return this.db.all(`
      SELECT * FROM webhook_events
      WHERE event_type = 'email_replied' AND processed = 0
      ORDER BY received_at ASC
    `);
  }

  /**
   * Get bounce events
   */
  getBounceEvents() {
    return this.db.all(`
      SELECT * FROM webhook_events
      WHERE event_type = 'email_bounced' AND processed = 0
      ORDER BY received_at ASC
    `);
  }

  /**
   * Get statistics
   */
  getStats() {
    const stats = this.db.raw.prepare(`
      SELECT
        COUNT(*) as total,
        SUM(CASE WHEN processed = 0 THEN 1 ELSE 0 END) as unprocessed,
        SUM(CASE WHEN processed = 1 THEN 1 ELSE 0 END) as processed,
        SUM(CASE WHEN event_type = 'email_sent' THEN 1 ELSE 0 END) as sent,
        SUM(CASE WHEN event_type = 'email_opened' THEN 1 ELSE 0 END) as opened,
        SUM(CASE WHEN event_type = 'email_clicked' THEN 1 ELSE 0 END) as clicked,
        SUM(CASE WHEN event_type = 'email_replied' THEN 1 ELSE 0 END) as replied,
        SUM(CASE WHEN event_type = 'email_bounced' THEN 1 ELSE 0 END) as bounced
      FROM webhook_events
    `).get();

    return stats;
  }

  /**
   * Get recent events
   */
  getRecent(limit = 100) {
    return this.db.all(
      `SELECT * FROM webhook_events ORDER BY received_at DESC LIMIT ?`,
      [limit]
    );
  }

  /**
   * Delete old processed events
   */
  deleteOldProcessed(days = 30) {
    return this.db.run(
      `DELETE FROM webhook_events WHERE processed = 1 AND processed_at < datetime('now', '-' || ? || ' days')`,
      [days]
    );
  }

  /**
   * Count unprocessed events
   */
  countUnprocessed() {
    const result = this.db.get("SELECT COUNT(*) as count FROM webhook_events WHERE processed = 0");
    return result ? result.count : 0;
  }

  /**
   * Count total events
   */
  count() {
    const result = this.db.get('SELECT COUNT(*) as count FROM webhook_events');
    return result ? result.count : 0;
  }
}

module.exports = new WebhookEventsRepository();
