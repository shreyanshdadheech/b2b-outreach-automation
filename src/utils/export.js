/**
 * Export Utility
 * Exports data in various formats (CSV, JSON)
 */

const fs = require('fs');
const path = require('path');
const { getDB } = require('../db/sqlite');
const { today, toDateString } = require('./dateUtils');

// Export directory
const EXPORT_DIR = path.join(process.cwd(), 'data', 'exports');

// Ensure export directory exists
if (!fs.existsSync(EXPORT_DIR)) {
  fs.mkdirSync(EXPORT_DIR, { recursive: true });
}

/**
 * Convert array of objects to CSV
 */
function toCSV(data, headers = null) {
  if (!data || data.length === 0) return '';

  const keys = headers || Object.keys(data[0]);
  const headerRow = keys.join(',');

  const rows = data.map(row => {
    return keys.map(key => {
      const value = row[key];
      // Handle values that contain commas or quotes
      if (value === null || value === undefined) return '""';
      const stringValue = String(value);
      if (stringValue.includes(',') || stringValue.includes('"') || stringValue.includes('\n')) {
        return `"${stringValue.replace(/"/g, '""')}"`;
      }
      return stringValue;
    }).join(',');
  });

  return [headerRow, ...rows].join('\n');
}

/**
 * Save data to CSV file
 */
function saveCSV(data, filename) {
  const csv = toCSV(data);
  const filePath = path.join(EXPORT_DIR, filename);

  fs.writeFileSync(filePath, csv);

  return filePath;
}

/**
 * Save data to JSON file
 */
function saveJSON(data, filename) {
  const json = JSON.stringify(data, null, 2);
  const filePath = path.join(EXPORT_DIR, filename);

  fs.writeFileSync(filePath, json);

  return filePath;
}

/**
 * Export email leads to CSV
 */
function exportEmailLeads(options = {}) {
  const {
    status = null,
    limit = null,
    includeCampaigns = true,
    includeSequences = false
  } = options;

  const db = getDB();

  let query = `
    SELECT
      el.id,
      el.email,
      el.company_name,
      el.category,
      el.website,
      el.status,
      el.validated,
      el.source,
      el.scraped_at
    FROM email_leads el
    WHERE 1=1
  `;

  const params = [];

  if (status) {
    query += ' AND el.status = ?';
    params.push(status);
  }

  query += ' ORDER BY el.scraped_at DESC';

  if (limit) {
    query += ' LIMIT ?';
    params.push(limit);
  }

  const leads = db.raw.prepare(query).all(...params);

  // Add campaign info if requested
  if (includeCampaigns) {
    for (const lead of leads) {
      const campaign = db.raw.prepare(`
        SELECT status, current_step, total_steps, started_at, last_email_sent_at
        FROM email_campaigns WHERE lead_id = ?
      `).get(lead.id);

      lead.campaign_status = campaign ? campaign.status : 'none';
      lead.current_step = campaign ? campaign.current_step : 0;
      lead.total_steps = campaign ? campaign.total_steps : 0;
    }
  }

  const filename = `email_leads_${toDateString(new Date())}.csv`;
  const filePath = saveCSV(leads, filename);

  return {
    success: true,
    count: leads.length,
    path: filePath,
    filename
  };
}

/**
 * Export WhatsApp leads to CSV
 */
function exportWhatsAppLeads(options = {}) {
  const {
    status = null,
    limit = null
  } = options;

  const db = getDB();

  let query = `
    SELECT
      wl.id,
      wl.company_name,
      wl.phone_number,
      wl.category,
      wl.website,
      wl.status,
      wl.source,
      wl.scraped_at
    FROM whatsapp_leads wl
    WHERE 1=1
  `;

  const params = [];

  if (status) {
    query += ' AND wl.status = ?';
    params.push(status);
  }

  query += ' ORDER BY wl.scraped_at DESC';

  if (limit) {
    query += ' LIMIT ?';
    params.push(limit);
  }

  const leads = db.raw.prepare(query).all(...params);

  const filename = `whatsapp_leads_${toDateString(new Date())}.csv`;
  const filePath = saveCSV(leads, filename);

  return {
    success: true,
    count: leads.length,
    path: filePath,
    filename
  };
}

/**
 * Export campaigns with stats
 */
function exportCampaigns(options = {}) {
  const {
    status = null,
    includeLeads = true
  } = options;

  const db = getDB();

  let query = `
    SELECT
      c.id,
      c.lead_id,
      c.status,
      c.current_step,
      c.total_steps,
      c.total_emails_sent,
      c.started_at,
      c.last_email_sent_at,
      c.completed_at,
      c.replied_at
    FROM email_campaigns c
    WHERE 1=1
  `;

  const params = [];

  if (status) {
    query += ' AND c.status = ?';
    params.push(status);
  }

  query += ' ORDER BY c.started_at DESC';

  const campaigns = db.raw.prepare(query).all(...params);

  // Add lead info if requested
  if (includeLeads) {
    for (const campaign of campaigns) {
      const lead = db.raw.prepare(`
        SELECT email, company_name, category FROM email_leads WHERE id = ?
      `).get(campaign.lead_id);

      campaign.email = lead ? lead.email : '';
      campaign.company_name = lead ? lead.company_name : '';
      campaign.category = lead ? lead.category : '';
    }
  }

  const filename = `campaigns_${toDateString(new Date())}.csv`;
  const filePath = saveCSV(campaigns, filename);

  return {
    success: true,
    count: campaigns.length,
    path: filePath,
    filename
  };
}

/**
 * Export sequence steps with send status
 */
function exportSequenceSteps(options = {}) {
  const {
    status = null,
    limit = null
  } = options;

  const db = getDB();

  let query = `
    SELECT
      ess.id,
      ess.campaign_id,
      ess.step_number,
      ess.subject,
      ess.scheduled_date,
      ess.sent_at,
      ess.status,
      ess.mailbox_id,
      ess.error_message,
      ess.retry_count
    FROM email_sequence_steps ess
    WHERE 1=1
  `;

  const params = [];

  if (status) {
    query += ' AND ess.status = ?';
    params.push(status);
  }

  query += ' ORDER BY ess.scheduled_date ASC';

  if (limit) {
    query += ' LIMIT ?';
    params.push(limit);
  }

  const steps = db.raw.prepare(query).all(...params);

  // Add lead info
  for (const step of steps) {
    const result = db.raw.prepare(`
      SELECT l.email, l.company_name
      FROM email_leads l
      JOIN email_campaigns c ON c.lead_id = l.id
      WHERE c.id = ?
    `).get(step.campaign_id);

    step.email = result ? result.email : '';
    step.company_name = result ? result.company_name : '';
  }

  const filename = `sequence_steps_${toDateString(new Date())}.csv`;
  const filePath = saveCSV(steps, filename);

  return {
    success: true,
    count: steps.length,
    path: filePath,
    filename
  };
}

/**
 * Export send logs
 */
function exportSendLogs(options = {}) {
  const {
    startDate = null,
    endDate = null,
    status = null,
    limit = 500
  } = options;

  const db = getDB();

  let query = `
    SELECT
      sl.id,
      sl.lead_id,
      sl.campaign_id,
      sl.step_id,
      sl.mailbox_id,
      sl.status,
      sl.error_message,
      sl.sent_at,
      sl.created_at
    FROM send_logs sl
    WHERE 1=1
  `;

  const params = [];

  if (startDate) {
    query += ' AND DATE(sl.created_at) >= ?';
    params.push(startDate);
  }

  if (endDate) {
    query += ' AND DATE(sl.created_at) <= ?';
    params.push(endDate);
  }

  if (status) {
    query += ' AND sl.status = ?';
    params.push(status);
  }

  query += ' ORDER BY sl.created_at DESC';

  if (limit) {
    query += ' LIMIT ?';
    params.push(limit);
  }

  const logs = db.raw.prepare(query).all(...params);

  // Add email and company info
  for (const log of logs) {
    const result = db.raw.prepare(`
      SELECT l.email, l.company_name
      FROM email_leads l
      WHERE l.id = ?
    `).get(log.lead_id);

    log.email = result ? result.email : '';
    log.company_name = result ? result.company_name : '';
  }

  const filename = `send_logs_${toDateString(new Date())}.csv`;
  const filePath = saveCSV(logs, filename);

  return {
    success: true,
    count: logs.length,
    path: filePath,
    filename
  };
}

/**
 * Export dashboard stats as JSON
 */
function exportDashboardStats() {
  const db = getDB();

  const stats = {
    generated_at: new Date().toISOString(),
    email_leads: {
      total: db.raw.prepare('SELECT COUNT(*) as count FROM email_leads').get().count,
      today: db.raw.prepare("SELECT COUNT(*) as count FROM email_leads WHERE DATE(scraped_at) = DATE('now')").get().count,
      by_status: db.raw.prepare('SELECT status, COUNT(*) as count FROM email_leads GROUP BY status').all()
    },
    whatsapp_leads: {
      total: db.raw.prepare('SELECT COUNT(*) as count FROM whatsapp_leads').get().count,
      today: db.raw.prepare("SELECT COUNT(*) as count FROM whatsapp_leads WHERE DATE(scraped_at) = DATE('now')").get().count,
      by_status: db.raw.prepare('SELECT status, COUNT(*) as count FROM whatsapp_leads GROUP BY status').all()
    },
    campaigns: {
      total: db.raw.prepare('SELECT COUNT(*) as count FROM email_campaigns').get().count,
      active: db.raw.prepare("SELECT COUNT(*) as count FROM email_campaigns WHERE status = 'active'").get().count,
      replied: db.raw.prepare("SELECT COUNT(*) as count FROM email_campaigns WHERE status = 'replied'").get().count,
      completed: db.raw.prepare("SELECT COUNT(*) as count FROM email_campaigns WHERE status = 'completed'").get().count
    },
    sequences: {
      pending: db.raw.prepare("SELECT COUNT(*) as count FROM email_sequence_steps WHERE status = 'pending'").get().count,
      sent: db.raw.prepare("SELECT COUNT(*) as count FROM email_sequence_steps WHERE status = 'sent'").get().count,
      failed: db.raw.prepare("SELECT COUNT(*) as count FROM email_sequence_steps WHERE status = 'failed'").get().count,
      scheduled_today: db.raw.prepare("SELECT COUNT(*) as count FROM email_sequence_steps WHERE DATE(scheduled_date) = DATE('now') AND status = 'pending'").get().count
    },
    mailboxes: {
      total: db.raw.prepare('SELECT COUNT(*) as count FROM mailboxes WHERE is_active = 1').get().count,
      total_capacity: db.raw.prepare('SELECT SUM(daily_limit) as total FROM mailboxes WHERE is_active = 1').get().total || 0,
      sent_today: db.raw.prepare('SELECT SUM(today_sent_count) as total FROM mailboxes WHERE is_active = 1').get().total || 0
    }
  };

  const filename = `dashboard_stats_${toDateString(new Date())}.json`;
  const filePath = saveJSON(stats, filename);

  return {
    success: true,
    path: filePath,
    filename,
    stats
  };
}

/**
 * Get all export functions
 */
function getAllExports() {
  return {
    emailLeads: exportEmailLeads,
    whatsappLeads: exportWhatsAppLeads,
    campaigns: exportCampaigns,
    sequenceSteps: exportSequenceSteps,
    sendLogs: exportSendLogs,
    dashboardStats: exportDashboardStats
  };
}

module.exports = {
  toCSV,
  saveCSV,
  saveJSON,
  exportEmailLeads,
  exportWhatsAppLeads,
  exportCampaigns,
  exportSequenceSteps,
  exportSendLogs,
  exportDashboardStats,
  getAllExports,
  EXPORT_DIR
};
