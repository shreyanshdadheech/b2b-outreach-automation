require('dotenv').config();

/**
 * Instantly.ai Service - Full Automation v2
 *
 * This service handles:
 * - Campaign creation with schedules and sequences
 * - Lead management via workspace
 * - Campaign activation/pausing
 * - Status synchronization
 * - Proper rate limiting
 */

const { getConfigLoader } = require('../bootstrap/config');

// Rate limiting per v2 docs
const RATE_LIMITS = {
  maxPer10s: 100,
  maxPerMinute: 600,
  batchDelay: 200, // ms between requests
  batchSize: 100   // leads per batch
};

/**
 * Rate limiter for API requests
 */
class RateLimiter {
  constructor() {
    this.requests = [];
    this.windowMs = 10000; // 10 second window
  }

  async waitIfNeeded() {
    const now = Date.now();
    // Remove requests outside the 10-second window
    this.requests = this.requests.filter(t => now - t < this.windowMs);

    if (this.requests.length >= RATE_LIMITS.maxPer10s) {
      const waitTime = this.windowMs - (now - this.requests[0]) + 100;
      console.log(`⏳ Rate limit approaching, waiting ${waitTime}ms...`);
      await new Promise(r => setTimeout(r, waitTime));
      // Clear old requests after wait
      this.requests = [];
    }
  }

  record() {
    this.requests.push(Date.now());
  }
}

/**
 * Instantly.ai v2 Service - Full Automation
 */
class InstantlyService {
  constructor() {
    this.baseUrl = 'https://api.instantly.ai/api/v2';
    this.configLoader = getConfigLoader();
    this.rateLimiter = new RateLimiter();
  }

  /**
   * Get API key (from first active mailbox)
   */
  getApiKey() {
    const mailboxes = this.configLoader.getMailboxes();
    const active = mailboxes.find(m => m.is_active);
    return active ? active.instantly_api_key : null;
  }

  /**
   * Get all email addresses for sending
   */
  getEmailAccounts() {
    const mailboxes = this.configLoader.getMailboxes();
    return mailboxes
      .filter(m => m.is_active)
      .map(m => m.email_address)
      .filter(e => e);
  }

  /**
   * Make API request with rate limiting and retries
   */
  async apiRequest(endpoint, method = 'GET', body = null, retries = 2) {
    const apiKey = this.getApiKey();
    if (!apiKey) {
      throw new Error('No API key configured');
    }

    await this.rateLimiter.waitIfNeeded();

    const url = `${this.baseUrl}${endpoint}`;
    const headers = {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': 'application/json'
    };

    const options = { method, headers };
    if (body) options.body = JSON.stringify(body);

    for (let i = 0; i <= retries; i++) {
      try {
        this.rateLimiter.record();
        const response = await fetch(url, options);

        if (response.status === 429) {
          const waitTime = Math.pow(2, i) * 1000 + 500;
          console.warn(`⚠️  Rate limited, waiting ${waitTime}ms...`);
          await new Promise(r => setTimeout(r, waitTime));
          continue;
        }

        if (!response.ok) {
          const text = await response.text();
          throw new Error(`API ${response.status}: ${text.slice(0, 200)}`);
        }

        return await response.json();

      } catch (error) {
        if (i === retries) throw error;
        console.error(`Request failed, retrying (${i + 1}/${retries})...`);
        await new Promise(r => setTimeout(r, 1000));
      }
    }
  }

  /**
   * Create a campaign with full automation setup
   * This is the main entry point for full automation
   *
   * Settings based on new rules:
   * - First email: text_only (no HTML)
   * - Second+ emails: open_tracking enabled
   * - Uses template variables for personalization
   */
  async createCampaign(params) {
    const {
      name,
      leads = [], // Array of { email, first_name, last_name, company_name }
      sequenceSteps, // Array of { subject, body, wait_days }
      options = {}
    } = params;

    const {
      dailyLimit = 500,
      stopOnReply = true,
      startDate = null,
      timezone = 'Asia/Kolkata',
      sendingHours = { from: '09:00', to: '17:00' },
      sendDays = { 0: false, 1: true, 2: true, 3: true, 4: true, 5: true, 6: false }
    } = options;

    console.log(`📧 Creating campaign: ${name}`);

    // Get email accounts
    const emailAccounts = this.getEmailAccounts();
    if (emailAccounts.length === 0) {
      throw new Error('No active email accounts found in mailboxes.json');
    }

    // Build campaign schedule
    const campaign_schedule = {
      schedules: [
        {
          name: 'Schedule',
          timing: sendingHours,
          days: sendDays,
          timezone: timezone
        }
      ],
      start_date: startDate || new Date().toISOString().split('T')[0]
    };

    // Build sequences with steps
    // First email: plain text only, no open tracking
    // Second+ emails: open tracking enabled
    const sequences = [
      {
        name: name,
        steps: sequenceSteps.map((step, index) => {
          const isFirstEmail = index === 0;
          return {
            subject: step.subject,
            text_body: step.body,
            html_body: isFirstEmail ? null : step.html_body || null,
            wait_days: step.wait_days || 0
          };
        })
      }
    ];

    // Create campaign payload
    const payload = {
      name,
      campaign_schedule,
      sequences,
      email_list: emailAccounts,
      daily_limit: dailyLimit,
      stop_on_reply: stopOnReply,
      open_tracking: true, // Enabled for emails 2+, first email respects first_email_text_only
      link_tracking: false,
      stop_on_auto_reply: true,
      first_email_text_only: true, // First email has no HTML
      text_only: false // Subsequent emails can have HTML (but we use plain text)
    };

    const result = await this.apiRequest('/campaigns', 'POST', payload);

    if (!result?.id) {
      throw new Error('Failed to create campaign: no ID returned');
    }

    console.log(`✅ Campaign created: ${result.id}`);

    return result;
  }

  /**
   * Activate a campaign
   */
  async activateCampaign(campaignId) {
    console.log(`▶️  Activating campaign: ${campaignId}`);
    return await this.apiRequest(`/campaigns/${campaignId}/activate`, 'POST');
  }

  /**
   * Pause a campaign
   */
  async pauseCampaign(campaignId) {
    console.log(`⏸️  Pausing campaign: ${campaignId}`);
    return await this.apiRequest(`/campaigns/${campaignId}/pause`, 'POST');
  }

  /**
   * Get campaign details
   */
  async getCampaign(campaignId) {
    return await this.apiRequest(`/campaigns/${campaignId}`, 'GET');
  }

  /**
   * List all campaigns
   */
  async listCampaigns(options = {}) {
    const { limit = 50, status = null, search = null } = options;

    const params = new URLSearchParams({ limit: limit.toString() });
    if (status !== null) params.append('status', status.toString());
    if (search) params.append('search', search);

    return await this.apiRequest(`/campaigns?${params.toString()}`, 'GET');
  }

  /**
   * Update campaign
   */
  async updateCampaign(campaignId, updates) {
    return await this.apiRequest(`/campaigns/${campaignId}`, 'PATCH', updates);
  }

  /**
   * Create lead list for importing leads
   * v2 API uses lead lists to manage leads
   */
  async createLeadList(name) {
    console.log(`📋 Creating lead list: ${name}`);

    try {
      // Try creating a lead list (if v2 supports this endpoint)
      const result = await this.apiRequest('/lead-lists', 'POST', {
        name,
        description: `Auto-generated for ${name}`
      });
      return result;
    } catch (error) {
      // If lead list endpoint doesn't exist, we'll handle leads differently
      console.warn('Lead list creation not available in v2');
      return null;
    }
  }

  /**
   * Add leads to a campaign via text import (if supported)
   * This method tries various v2 endpoints to add leads to a campaign
   */
  async addLeadsToCampaign(campaignId, leads) {
    console.log(`📥 Adding ${leads.length} leads to campaign ${campaignId}...`);

    // Try different methods based on v2 API capabilities
    try {
      // Method 1: Try text import endpoint (common in v2)
      const textContent = leads.map(l => {
        const parts = [l.email];
        if (l.first_name) parts.push(l.first_name);
        if (l.last_name) parts.push(l.last_name);
        if (l.company_name) parts.push(l.company_name);
        return parts.join(',');
      }).join('\n');

      const result = await this.apiRequest(`/campaigns/${campaignId}/text-import`, 'POST', {
        text: textContent,
        has_header: false
      });

      console.log(`✅ Leads import initiated via text-import`);
      return result;
    } catch (error) {
      console.warn(`Text import not available: ${error.message}`);
    }

    try {
      // Method 2: Try leads array endpoint
      const result = await this.apiRequest(`/campaigns/${campaignId}/leads`, 'POST', {
        leads: leads.map(l => ({
          email: l.email,
          first_name: l.first_name || '',
          last_name: l.last_name || '',
          company_name: l.company_name || ''
        }))
      });

      console.log(`✅ Leads added via leads endpoint`);
      return result;
    } catch (error) {
      console.warn(`Leads endpoint not available: ${error.message}`);
    }

    // If no method worked, return null - leads will need manual import
    console.warn(`⚠️  Could not auto-add leads. Campaign created but leads need manual import.`);
    return null;
  }

  /**
   * Create campaign and add leads in one go (full automation)
   * This creates a campaign, adds all leads, and activates it
   */
  async launchCampaign(params) {
    const {
      name,
      leads = [],
      sequenceSteps,
      options = {}
    } = params;

    // Create the campaign
    const campaign = await this.createCampaign({
      name,
      sequenceSteps,
      options
    });

    if (!campaign?.id) {
      throw new Error('Campaign creation failed');
    }

    // Add leads to the campaign
    let leadsImported = false;
    if (leads.length > 0) {
      const importResult = await this.addLeadsToCampaign(campaign.id, leads);
      leadsImported = importResult !== null;
    }

    // Activate the campaign
    await this.activateCampaign(campaign.id);

    return {
      campaignId: campaign.id,
      status: campaign.status,
      leadsCount: leads.length,
      leadsImported
    };
  }

  /**
   * Import leads to workspace (if v2 supports this)
   * Otherwise, campaigns manage their own leads
   */
  async importLeads(leads) {
    console.log(`📥 Importing ${leads.length} leads to workspace...`);

    // Check if there's an import endpoint
    // For v2, leads may need to be added via campaign creation or workspace management
    try {
      const result = await this.apiRequest('/workspace/leads-import', 'POST', {
        leads: leads.map(l => ({
          email: l.email,
          first_name: l.first_name || '',
          last_name: l.last_name || '',
          company_name: l.company_name || '',
          lead_source: 'outreach_automation'
        }))
      });
      return result;
    } catch (error) {
      // If import endpoint doesn't exist, we'll handle leads per-campaign
      console.warn('Workspace import not available, leads will be managed per-campaign');
      return null;
    }
  }

  /**
   * Get campaign analytics
   */
  async getCampaignAnalytics(campaignId) {
    return await this.apiRequest(`/campaigns/${campaignId}/analytics/overview`, 'GET');
  }

  /**
   * Get all campaigns with their stats
   */
  async getAllCampaignsStats() {
    const campaigns = await this.listCampaigns({ limit: 100 });

    const withStats = await Promise.all(
      campaigns.items?.map(async (c) => {
        try {
          const analytics = await this.getCampaignAnalytics(c.id);
          return {
            ...c,
            analytics
          };
        } catch (e) {
          return c;
        }
      }) || []
    );

    return withStats;
  }

  /**
   * Sync campaign status from Instantly to local DB
   * Returns campaigns that should be updated locally
   */
  async syncCampaignStatus() {
    const campaigns = await this.listCampaigns({ limit: 100 });
    const items = campaigns?.items || [];

    const syncData = {
      total: items.length,
      active: items.filter(c => c.status === 1).length,
      paused: items.filter(c => c.status === 2).length,
      completed: items.filter(c => c.status === 3).length,
      campaigns: items.map(c => ({
        instantly_id: c.id,
        name: c.name,
        status: this.mapStatus(c.status),
        created_at: c.timestamp_created,
        daily_limit: c.daily_limit,
        stop_on_reply: c.stop_on_reply
      }))
    };

    return syncData;
  }

  /**
   * Map Instantly status to local status
   */
  mapStatus(instantlyStatus) {
    const statusMap = {
      0: 'draft',
      1: 'active',
      2: 'paused',
      3: 'completed',
      4: 'running_subsequences',
      '-99': 'suspended',
      '-1': 'unhealthy',
      '-2': 'bounce_protect'
    };
    return statusMap[instantlyStatus] || 'unknown';
  }

  /**
   * Test connection
   */
  async testConnection() {
    try {
      await this.listCampaigns({ limit: 1 });
      return { success: true };
    } catch (error) {
      return { success: false, error: error.message };
    }
  }
}

// Singleton
let instance = null;

function getInstantlyService() {
  if (!instance) {
    instance = new InstantlyService();
  }
  return instance;
}

module.exports = {
  InstantlyService,
  getInstantlyService
};
