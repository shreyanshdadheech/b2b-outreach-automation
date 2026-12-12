/**
 * Daily Send Executor
 * Orchestrates sending campaigns via Instantly.ai API v2
 *
 * IMPORTANT: v2 API structure is different:
 * - Campaigns are created with full sequences upfront
 * - Instantly manages the sending schedule internally
 * - We use SQLite to track what campaigns exist
 */

require('dotenv').config();
const { sequences, campaigns, mailboxes, emailLeads, sendLogs } = require('../db/repositories');
const { getInstantlyService } = require('../services/instantlyService');
const { getReplyChecker } = require('../services/replyChecker');
const { getStateManager } = require('./stateManager');
const { getConfigLoader } = require('../bootstrap/config');

/**
 * Daily Send Executor Class
 */
class SendExecutor {
  constructor() {
    this.instantlyService = getInstantlyService();
    this.replyChecker = getReplyChecker();
    this.stateManager = getStateManager();
    this.configLoader = getConfigLoader();
    this.sendResults = {
      sent: [],
      failed: [],
      skipped: []
    };
  }

  /**
   * Check and process replies before sending
   */
  async checkReplies() {
    console.log('\n📬 Checking for replies...');
    const result = await this.replyChecker.checkForReplies();

    if (result.success && result.replies.length > 0) {
      console.log(`✅ Processed ${result.replies.length} replies`);
    }

    return result;
  }

  /**
   * Initialize mailboxes in database from config
   */
  initializeMailboxes() {
    const mailboxesConfig = this.configLoader.getMailboxes();
    let initialized = 0;

    for (const mailbox of mailboxesConfig) {
      mailboxes.upsert({
        id: mailbox.id,
        email_address: mailbox.email_address,
        instantly_api_key: mailbox.instantly_api_key,
        daily_limit: mailbox.daily_limit,
        is_active: mailbox.is_active !== undefined ? mailbox.is_active : 1
      });
      initialized++;
    }

    console.log(`✅ Initialized ${initialized} mailbox(es)`);
    return initialized;
  }

  /**
   * Get available mailboxes with capacity
   */
  getAvailableMailboxes() {
    return mailboxes.getAvailable();
  }

  /**
   * Get best available mailbox
   */
  getBestMailbox() {
    return mailboxes.getBestAvailable();
  }

  /**
   * Get API key (uses first active mailbox)
   */
  getApiKey() {
    const mailbox = this.getBestMailbox();
    return mailbox ? mailbox.instantly_api_key : null;
  }

  /**
   * Get leads that need campaigns created
   */
  getLeadsNeedingCampaigns(limit = null) {
    const sql = limit
      ? `SELECT el.*,
              (SELECT COUNT(*) FROM email_campaigns ec WHERE ec.lead_id = el.id) as has_campaign
         FROM email_leads el
         WHERE el.status = 'new'
           AND el.rejected = 0
           AND el.email IS NOT NULL
           AND el.validation_status IN ('valid', 'unknown')
         ORDER BY el.created_at DESC
         LIMIT ?`
      : `SELECT el.*,
              (SELECT COUNT(*) FROM email_campaigns ec WHERE ec.lead_id = el.id) as has_campaign
         FROM email_leads el
         WHERE el.status = 'new'
           AND el.rejected = 0
           AND el.email IS NOT NULL
           AND el.validation_status IN ('valid', 'unknown')
         ORDER BY el.created_at DESC`;

    return require('../db/sqlite').getDB().all(sql, limit ? [limit] : []);
  }

  /**
   * Create and launch campaigns for new leads
   * This is the v2 approach: create campaigns with full sequences
   */
  async launchCampaignsForLeads(leads, apiKey) {
    console.log(`\n🚀 Launching campaigns for ${leads.length} leads...`);

    const { getSequenceService } = require('../services/sequenceService');
    const sequenceService = getSequenceService();
    const config = this.configLoader.getSequences();

    if (!config) {
      throw new Error('No sequence configuration found');
    }

    // Build sequence steps from config
    const sequenceSteps = config.steps || [];

    const results = [];
    const delay = 300; // Delay between campaigns for rate limiting

    for (let i = 0; i < leads.length; i++) {
      const lead = leads[i];

      console.log(`  [${i + 1}/${leads.length}] Creating campaign for ${lead.email}...`);

      try {
        // Generate personalized sequence using AI or template
        let steps = sequenceSteps;

        // Try to generate with AI if Ollama is available
        try {
          const { getOllamaService } = require('../services/ollamaService');
          const ollama = getOllamaService();
          const healthCheck = await ollama.healthCheck();

          if (healthCheck.healthy) {
            const generated = await ollama.generateSequence(lead, config);
            if (generated && generated.length > 0) {
              steps = generated;
            }
          }
        } catch (aiError) {
          console.log(`    AI generation failed, using template`);
        }

        // Create campaign in Instantly
        const campaign = await this.instantlyService.createCampaignForLead(
          {
            email: lead.email,
            company_name: lead.company_name,
            first_name: lead.first_name || '',
            last_name: lead.last_name || ''
          },
          steps.map(s => ({
            subject: s.subject,
            text_body: s.body || s.text_body,
            html_body: null,
            wait_days: s.wait_days || 0
          })),
          apiKey
        );

        if (campaign?.id) {
          // Create local campaign record
          const campaignId = campaigns.create(lead.id, steps.length);

          // Mark sequence steps as managed by Instantly
          for (let j = 0; j < steps.length; j++) {
            sequences.create({
              campaign_id: campaignId.lastInsertRowid,
              step_number: j + 1,
              subject: steps[j].subject,
              body: steps[j].body || steps[j].text_body,
              scheduled_date: new Date(Date.now() + (steps[j].wait_days || 0) * 86400000).toISOString().split('T')[0],
              mailbox_id: null,
              status: 'managed' // Managed by Instantly
            });
          }

          // Update lead status
          emailLeads.updateStatus(lead.id, 'active');

          // Store Instantly campaign ID
          campaigns.updateInstantlyId(campaignId.lastInsertRowid, campaign.id);

          results.push({
            success: true,
            email: lead.email,
            instantlyCampaignId: campaign.id,
            localCampaignId: campaignId.lastInsertRowid
          });

          console.log(`    ✅ Campaign created: ${campaign.id}`);

        } else {
          throw new Error('No campaign ID returned');
        }

      } catch (error) {
        results.push({
          success: false,
          email: lead.email,
          error: error.message
        });
        console.error(`    ❌ Failed: ${error.message}`);
      }

      // Rate limiting delay
      if (i < leads.length - 1) {
        await this.sleep(delay);
      }
    }

    return results;
  }

  /**
   * Sync status from Instantly campaigns
   * Updates local SQLite with what's been sent
   */
  async syncCampaignStatus(apiKey) {
    console.log('\n🔄 Syncing campaign status from Instantly...');

    try {
      const result = await this.instantlyService.listCampaigns(apiKey, { limit: 100 });
      const instantlyCampaigns = result?.items || [];

      console.log(`  Found ${instantlyCampaigns.length} campaigns in Instantly`);

      let updated = 0;

      for (const instantlyCampaign of instantlyCampaigns) {
        // Find local campaign by instantly_campaign_id
        const localCampaigns = require('../db/sqlite').getDB().all(
          'SELECT * FROM email_campaigns WHERE instantly_campaign_id = ?',
          [instantlyCampaign.id]
        );

        for (const localCampaign of localCampaigns) {
          // Update based on Instantly status
          if (instantlyCampaign.status === 3) { // Completed
            campaigns.updateStatus(localCampaign.id, 'completed');
          } else if (instantlyCampaign.status === 2) { // Paused
            campaigns.updateStatus(localCampaign.id, 'paused');
          } else if (instantlyCampaign.status === 1) { // Active
            if (localCampaign.status !== 'active' && localCampaign.status !== 'replied') {
              campaigns.updateStatus(localCampaign.id, 'active');
            }
          }

          updated++;
        }
      }

      console.log(`  ✅ Updated ${updated} local campaigns`);

    } catch (error) {
      console.error(`  ❌ Sync failed: ${error.message}`);
    }
  }

  /**
   * Execute daily send workflow (v2 style)
   * Instead of sending individual emails, we create campaigns
   */
  async executeDailySend(options = {}) {
    const {
      checkReplies = true,
      initMailboxes = true,
      maxCampaigns = 10,
      syncStatus = true
    } = options;

    console.log('\n' + '='.repeat(60));
    console.log('🚀 DAILY CAMPAIGN LAUNCHER (v2)');
    console.log('='.repeat(60));

    const startTime = Date.now();

    try {
      // Step 1: Check for replies
      if (checkReplies) {
        await this.checkReplies();
      }

      // Step 2: Initialize mailboxes
      if (initMailboxes) {
        this.initializeMailboxes();
      }

      // Step 3: Get API key
      const apiKey = this.getApiKey();
      if (!apiKey) {
        throw new Error('No API key configured. Check mailboxes.json');
      }

      // Step 4: Sync status from Instantly
      if (syncStatus) {
        await this.syncCampaignStatus(apiKey);
      }

      // Step 5: Get leads needing campaigns
      const leads = this.getLeadsNeedingCampaigns(maxCampaigns);

      if (leads.length === 0) {
        console.log('\n✅ No new leads to campaign');
        return {
          success: true,
          launched: 0,
          message: 'No new leads'
        };
      }

      console.log(`\n📋 Found ${leads.length} leads needing campaigns`);

      // Step 6: Launch campaigns
      const results = await this.launchCampaignsForLeads(leads, apiKey);

      // Step 7: Update state
      const launched = results.filter(r => r.success).length;
      const failed = results.filter(r => !r.success).length;

      await this.stateManager.setLastSendRun(
        new Date().toISOString().split('T')[0],
        launched
      );

      // Step 8: Summary
      const duration = Math.round((Date.now() - startTime) / 1000);

      console.log('\n' + '='.repeat(60));
      console.log('📊 SUMMARY');
      console.log('='.repeat(60));
      console.log(`✅ Campaigns launched: ${launched}`);
      console.log(`❌ Failed: ${failed}`);
      console.log(`⏱️  Duration: ${duration}s`);
      console.log('='.repeat(60) + '\n');

      return {
        success: true,
        launched,
        failed,
        results
      };

    } catch (error) {
      console.error('\n❌ Error:', error.message);
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * Get queue status
   */
  getQueueStatus() {
    const stats = sequences.getStats();
    const capacity = mailboxes.getTotalCapacity();
    const leadsNeeding = this.getLeadsNeedingCampaigns(100); // Get count

    return {
      pending: stats.pending,
      scheduled_today: stats.scheduled_today,
      failed: stats.failed,
      leads_needing_campaigns: leadsNeeding.length,
      mailbox_capacity: capacity.total_remaining,
      mailboxes: {
        active: capacity.mailbox_count,
        total_sent: capacity.total_sent,
        total_limit: capacity.total_daily_limit
      }
    };
  }

  /**
   * Sleep utility
   */
  sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

// Singleton instance
let sendExecutorInstance = null;

/**
 * Get send executor instance
 */
function getSendExecutor() {
  if (!sendExecutorInstance) {
    sendExecutorInstance = new SendExecutor();
  }
  return sendExecutorInstance;
}

module.exports = {
  SendExecutor,
  getSendExecutor
};
