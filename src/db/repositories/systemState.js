const { getDB } = require('../sqlite');

/**
 * System State Repository
 * Stores checkpoints, config, and runtime state
 */
class SystemStateRepository {
  constructor() {
    this.db = getDB();
  }

  /**
   * Get state value by key
   */
  get(key) {
    const row = this.db.get('SELECT value FROM system_state WHERE key = ?', [key]);
    if (!row || !row.value) return null;

    try {
      return JSON.parse(row.value);
    } catch {
      return row.value;
    }
  }

  /**
   * Set state value
   */
  set(key, value, description = null) {
    const jsonValue = typeof value === 'string' ? value : JSON.stringify(value);

    return this.db.run(
      `INSERT OR REPLACE INTO system_state (key, value, description) VALUES (?, ?, ?)`,
      [key, jsonValue, description]
    );
  }

  /**
   * Get multiple state values
   */
  getMultiple(keys) {
    const rows = this.db.all(
      `SELECT key, value FROM system_state WHERE key IN (${keys.map(() => '?').join(', ')})`,
      keys
    );

    const result = {};
    for (const row of rows) {
      try {
        result[row.key] = JSON.parse(row.value);
      } catch {
        result[row.key] = row.value;
      }
    }
    return result;
  }

  /**
   * Set multiple state values
   */
  setMultiple(states) {
    const stmt = this.db.raw.prepare(`
      INSERT INTO system_state (key, value, description) VALUES (?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, description = excluded.description, updated_at = CURRENT_TIMESTAMP
    `);

    const transaction = this.db.raw.transaction((states) => {
      for (const [key, value] of Object.entries(states)) {
        const jsonValue = typeof value === 'string' ? value : JSON.stringify(value);
        stmt.run(key, jsonValue, null);
      }
    });

    return transaction(states);
  }

  /**
   * Delete state key
   */
  delete(key) {
    return this.db.run('DELETE FROM system_state WHERE key = ?', [key]);
  }

  /**
   * Get all state
   */
  getAll() {
    const rows = this.db.all('SELECT key, value, description FROM system_state ORDER BY key');
    const result = {};
    for (const row of rows) {
      try {
        result[row.key] = {
          value: JSON.parse(row.value),
          description: row.description
        };
      } catch {
        result[row.key] = {
          value: row.value,
          description: row.description
        };
      }
    }
    return result;
  }

  /**
   * Daily Targets
   */
  getDailyTargets() {
    return this.get('daily_targets') || { email: 100, whatsapp: 200 };
  }

  setDailyTargets(email, whatsapp) {
    return this.set('daily_targets', { email, whatsapp }, 'Daily extraction targets');
  }

  /**
   * Last Run Tracking
   */
  getLastScrapeRun() {
    return this.get('last_scrape_run') || { date: null, status: 'never' };
  }

  setLastScrapeRun(date, status, info = {}) {
    return this.set('last_scrape_run', { date, status, ...info }, 'Last scrape run info');
  }

  getLastSendRun() {
    return this.get('last_send_run') || { date: null, sent_count: 0 };
  }

  setLastSendRun(date, sentCount, info = {}) {
    return this.set('last_send_run', { date, sent_count: sentCount, ...info }, 'Last email send run info');
  }

  /**
   * Heartbeat (keep-alive)
   */
  updateHeartbeat() {
    return this.set('last_heartbeat', { timestamp: new Date().toISOString() }, 'Last heartbeat timestamp');
  }

  getHeartbeat() {
    return this.get('last_heartbeat');
  }

  /**
   * Increment counter
   */
  incrementCounter(key, amount = 1) {
    const current = this.get(key) || 0;
    return this.set(key, current + amount);
  }

  /**
   * Get counter
   */
  getCounter(key) {
    return this.get(key) || 0;
  }

  /**
   * Reset counter
   */
  resetCounter(key) {
    return this.set(key, 0);
  }
}

module.exports = new SystemStateRepository();
