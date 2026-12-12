/**
 * Full Automation Campaign Launcher
 *
 * Creates campaigns in Instantly.ai via API v2
 * Manages campaign lifecycle: create → activate → sync → pause on reply
 *
 * Architecture:
 * - System creates campaigns via API
 * - Instantly executes delivery + tracking
 * - Webhooks handle replies
 * - SQLite tracks state
 */

const { campaigns, sequences, mailboxes, emailLeads } = require('../db/repositories');
const { getInstantlyService } = require('../services/instantlyService');
const { getReplyChecker } = require('../services/replyChecker');
const { getOllamaService } = require('../services/ollamaService');
const { getConfigLoader } = require('../bootstrap/config');
const { getStateManager } = require('./stateManager');

/**
 * Campaign Launcher - Full Automation
 */
class CampaignLauncher {
  constructor() {
    this.instantlyService = getInstantlyService();
    this.replyChecker = getReplyChecker();
    this.ollamaService = getOllamaService();
    this.configLoader = getConfigLoader();
    this.stateManager = getStateManager();
  }

  /**
   * Get default sequence steps from config
   */
  getDefaultSequence() {
    const config = this.configLoader.getSequences();
    return config?.steps || this.getFallbackSequence();
  }

  /**
   * Fallback sequence if config not found
   * 7-step sequence with 4-day intervals (days: 0, 4, 8, 12, 16, 20, 24)
   */
  getFallbackSequence() {
    return [
      {
        subject: 'Quick question about {{company_name}}',
        body: 'Hi {{first_name}},\n\nI noticed your work at {{company_name}} and wanted to reach out.\n\nWe help companies automate their processes and build scalable software solutions.\n\nWould you be open to a brief chat this week?\n\nBest',
        wait_days: 0
      },
      {
        subject: 'Re: Quick question',
        body: 'Hi {{first_name}},\n\nJust following up on my previous note.\n\nI\'ve helped similar companies achieve significant efficiency gains through automation.\n\nIs this still relevant for you?\n\nBest',
        wait_days: 4
      },
      {
        subject: 'Thoughts on this?',
        body: 'Hi {{first_name}},\n\nI wanted to share an insight that\'s been helping companies:\n\nAutomation isn\'t just about cost savings—it\'s about freeing your team to focus on what matters.\n\nWhat are your thoughts on this?\n\nBest',
        wait_days: 8
      },
      {
        subject: 'Still interested?',
        body: 'Hi {{first_name}},\n\nI know you\'re busy, so I\'ll be brief.\n\nWe\'re still helping companies like {{company_name}} streamline their operations.\n\nIs this of interest, or should I close your file?\n\nBest',
        wait_days: 12
      },
      {
        subject: 'Quick success story',
        body: 'Hi {{first_name}},\n\nWe recently helped a similar company reduce their manual work by 60%.\n\nThe results were pretty dramatic—productivity up, costs down.\n\nOpen to hearing how we did it?\n\nBest',
        wait_days: 16
      },
      {
        subject: 'One question',
        body: 'Hi {{first_name}},\n\nDifferent angle: what\'s the one process at {{company_name}} that you wish was more automated?\n\nCurious to hear your thoughts.\n\nBest',
        wait_days: 20
      },
      {
        subject: 'Closing the loop',
        body: 'Hi {{first_name}},\n\nI haven\'t heard back, so I\'ll assume this isn\'t a priority right now.\n\nThat\'s completely fine. If things change, feel free to reach out.\n\nWishing you all the best with {{company_name}}.\n\nBest',
        wait_days: 24
      }
    ];
  }

  /**
   * Generate personalized sequence for a lead using AI
   */
  async generateSequenceForLead(lead) {
    const defaultSequence = this.getDefaultSequence();

    try {
      const healthCheck = await this.ollamaService.healthCheck();

      if (healthCheck.healthy) {
        console.log(`  🤖 Generating AI sequence for ${lead.email}...`);
        const generated = await this.ollamaService.generateSequence(lead, {
          steps: defaultSequence
        });

        if (generated && generated.length > 0) {
          return generated;
        }
      }
    } catch (error) {
      console.log(`  ⚠️  AI generation failed: ${error.message}`);
    }

    return defaultSequence;
  }

  /**
   * Group leads by category for targeted campaigns
   */
  groupLeadsByCategory(leads) {
    const groups = {};

    for (const lead of leads) {
      const category = lead.category || 'other';
      if (!groups[category]) {
        groups[category] = [];
      }
      groups[category].push(lead);
    }

    return groups;
  }

  /**
   * Launch a campaign for a group of leads
   * Full automation: creates campaign, adds leads, activates
   */
  async launchCampaignForGroup(groupName, leads, sequenceSteps) {
    const campaignName = `${groupName.toUpperCase()} - ${leads.length} leads - ${new Date().toISOString().split('T')[0]}`;

    console.log(`\n🚀 Launching campaign: ${campaignName}`);
    console.log(`   Leads: ${leads.length}`);

    // Build leads array for Instantly
    const instantlyLeads = leads.map(l => ({
      email: l.email,
      first_name: l.first_name || '',
      last_name: l.last_name || '',
      company_name: l.company_name || ''
    }));

    try {
      // Create and launch campaign
      const result = await this.instantlyService.launchCampaign({
        name: campaignName,
        leads: instantlyLeads,
        sequenceSteps: sequenceSteps,
        options: {
          dailyLimit: 500,
          stopOnReply: true,
          sendDays: { 0: false, 1: true, 2: true, 3: true, 4: true, 5: true, 6: false }
        }
      });

      if (!result.campaignId) {
        throw new Error('No campaign ID returned');
      }

      // Create local campaign records for each lead
      const createdCampaigns = [];
      for (const lead of leads) {
        const localCampaign = campaigns.create(lead.id, sequenceSteps.length);

        // Mark as active and link to Instantly
        campaigns.updateInstantlyId(localCampaign.lastInsertRowid, result.campaignId);
        campaigns.activate(localCampaign.lastInsertRowid);

        // Create sequence steps (managed by Instantly)
        for (let i = 0; i < sequenceSteps.length; i++) {
          sequences.create({
            campaign_id: localCampaign.lastInsertRowid,
            step_number: i + 1,
            subject: sequenceSteps[i].subject,
            body: sequenceSteps[i].body,
            scheduled_date: new Date(Date.now() + (sequenceSteps[i].wait_days || 0) * 86400000).toISOString().split('T')[0],
            status: 'managed', // Managed by Instantly
            instantly_campaign_id: result.campaignId
          });
        }

        // Update lead status
        emailLeads.updateStatus(lead.id, 'active');

        createdCampaigns.push({
          localCampaignId: localCampaign.lastInsertRowid,
          instantlyCampaignId: result.campaignId,
          leadId: lead.id
        });
      }

      console.log(`   ✅ Campaign launched: ${result.campaignId}`);
      console.log(`   📊 Local records: ${createdCampaigns.length}`);

      return {
        success: true,
        instantlyCampaignId: result.campaignId,
        localCampaigns: createdCampaigns,
        leadsCount: leads.length
      };

    } catch (error) {
      console.error(`   ❌ Failed to launch campaign: ${error.message}`);
      return {
        success: false,
        error: error.message,
        leadsCount: leads.length
      };
    }
  }

  /**
   * Launch campaigns for all new leads
   * Groups by category and creates campaigns
   */
  async launchCampaignsForNewLeads(options = {}) {
    const {
      maxLeads = 500,
      groupByCategory = true,
      useAI = true
    } = options;

    console.log('\n' + '='.repeat(60));
    console.log('🚀 FULL AUTOMATION - Campaign Launcher');
    console.log('='.repeat(60));

    const startTime = Date.now();

    try {
      // Step 1: Check replies first
      console.log('\n📬 Checking for replies...');
      await this.replyChecker.checkForReplies();

      // Step 2: Get new leads needing campaigns
      const db = require('../db/sqlite').getDB();
      const leads = db.all(`
        SELECT el.*,
               (SELECT COUNT(*) FROM email_campaigns ec WHERE ec.lead_id = el.id) as has_campaign
        FROM email_leads el
        WHERE el.status = 'new'
          AND el.rejected = 0
          AND el.email IS NOT NULL
          AND el.validation_status IN ('valid', 'unknown')
        ORDER BY el.created_at DESC
        LIMIT ?
      `, [maxLeads]);

      if (leads.length === 0) {
        console.log('\n✅ No new leads to campaign');
        return { success: true, launched: 0 };
      }

      console.log(`\n📋 Found ${leads.length} leads needing campaigns`);

      // Step 3: Group leads or create one big campaign
      let campaignGroups;
      if (groupByCategory) {
        campaignGroups = this.groupLeadsByCategory(leads);
        console.log(`\n📊 Grouped into ${Object.keys(campaignGroups).length} categories`);
      } else {
        campaignGroups = { 'all': leads };
      }

      // Step 4: Launch campaigns
      const results = [];
      let totalLaunched = 0;

      for (const [groupName, groupLeads] of Object.entries(campaignGroups)) {
        console.log(`\n--- Category: ${groupName} (${groupLeads.length} leads) ---`);

        // Get sequence (use AI if enabled)
        let sequenceSteps;
        if (useAI) {
          // Use first lead to generate sequence, apply to all in category
          const sampleLead = groupLeads[0];
          sequenceSteps = await this.generateSequenceForLead(sampleLead);

          // Save sequence to database for all leads in this group
          for (const lead of groupLeads) {
            try {
              emailLeads.saveSequence(lead.id, sequenceSteps, true, 'sales-expert');
            } catch (e) {
              console.warn(`   ⚠️  Could not save sequence for ${lead.email}: ${e.message}`);
            }
          }
        } else {
          sequenceSteps = this.getDefaultSequence();
        }

        const result = await this.launchCampaignForGroup(groupName, groupLeads, sequenceSteps);
        results.push({ group: groupName, ...result });
        totalLaunched += result.leadsCount || 0;

        // Rate limiting delay between campaigns
        if (Object.keys(campaignGroups).length > 1) {
          await new Promise(r => setTimeout(r, 1000));
        }
      }

      // Step 5: Update state
      await this.stateManager.setLastSendRun(
        new Date().toISOString().split('T')[0],
        totalLaunched
      );

      // Summary
      const duration = Math.round((Date.now() - startTime) / 1000);
      const successful = results.filter(r => r.success);
      const failed = results.filter(r => !r.success);

      console.log('\n' + '='.repeat(60));
      console.log('📊 CAMPAIGN LAUNCH SUMMARY');
      console.log('='.repeat(60));
      console.log(`✅ Successful launches: ${successful.length}`);
      console.log(`❌ Failed launches: ${failed.length}`);
      console.log(`📧 Total leads campaigned: ${totalLaunched}`);
      console.log(`⏱️  Duration: ${duration}s`);

      for (const result of successful) {
        console.log(`   - ${result.group}: ${result.leadsCount} leads (${result.instantlyCampaignId})`);
      }

      if (failed.length > 0) {
        console.log(`\n❌ Failed:`);
        for (const result of failed) {
          console.log(`   - ${result.group}: ${result.error}`);
        }
      }

      console.log('='.repeat(60) + '\n');

      return {
        success: failed.length === 0,
        launched: totalLaunched,
        results
      };

    } catch (error) {
      console.error('\n❌ Campaign launch failed:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * Sync status from Instantly back to local
   */
  async syncFromInstantly() {
    console.log('\n🔄 Syncing status from Instantly...');

    try {
      const syncData = await this.instantlyService.syncCampaignStatus();

      console.log(`   Found ${syncData.total} campaigns in Instantly`);
      console.log(`   Active: ${syncData.active}`);
      console.log(`   Paused: ${syncData.paused}`);
      console.log(`   Completed: ${syncData.completed}`);

      // Update local campaigns
      const db = require('../db/sqlite').getDB();
      let updated = 0;

      for (const instantlyCampaign of syncData.campaigns) {
        // Find local campaigns by instantly_campaign_id
        const local = db.all(`
          SELECT id, status FROM email_campaigns WHERE instantly_campaign_id = ?
        `, [instantlyCampaign.instantly_id]);

        for (const row of local) {
          // Only update if status changed
          if (row.status !== instantlyCampaign.status) {
            campaigns.updateStatus(row.id, instantlyCampaign.status);
            updated++;
          }
        }
      }

      console.log(`\n   ✅ Synced ${updated} local campaigns`);

      return syncData;

    } catch (error) {
      console.error(`   ❌ Sync failed: ${error.message}`);
      return null;
    }
  }

  /**
   * Get status overview
   */
  async getStatus() {
    try {
      const syncData = await this.syncFromInstantly();
      return syncData;
    } catch (error) {
      return {
        error: error.message,
        total: 0,
        active: 0,
        paused: 0,
        completed: 0
      };
    }
  }
}

// Singleton
let instance = null;

function getCampaignLauncher() {
  if (!instance) {
    instance = new CampaignLauncher();
  }
  return instance;
}

module.exports = {
  CampaignLauncher,
  getCampaignLauncher
};
