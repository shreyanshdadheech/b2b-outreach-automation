require('dotenv').config();
const fs = require('fs');
const path = require('path');

// Repositories
const { emailLeads, campaigns, sequences } = require('../db/repositories');
const { getOllamaService } = require('./ollamaService');

/**
 * Email Sequence Service
 * Orchestrates creation of email campaigns with AI-generated follow-up sequences
 */
class SequenceService {
  constructor() {
    this.ollama = getOllamaService();
    this.companyInfo = this._loadCompanyInfo();
    this.sequenceConfig = this._loadSequenceConfig();
  }

  /**
   * Load company information from config
   */
  _loadCompanyInfo() {
    const configPath = path.join(__dirname, '../config/company.json');

    if (fs.existsSync(configPath)) {
      const data = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      return data.company || {};
    }

    // Default company info
    return {
      name: process.env.COMPANY_NAME || 'My Company',
      website: process.env.COMPANY_WEBSITE || '',
      email: process.env.COMPANY_EMAIL || '',
      phone: process.env.COMPANY_PHONE || '',
      services: [],
      tagline: '',
      value_proposition: ''
    };
  }

  /**
   * Load sequence configuration
   */
  _loadSequenceConfig() {
    const configPath = path.join(__dirname, '../config/sequences.json');

    if (fs.existsSync(configPath)) {
      const data = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      return data.email_sequence || {};
    }

    // Default config (4-day intervals)
    return {
      total_steps: 7,
      intervals_days: [0, 4, 8, 12, 16, 20, 24]
    };
  }

  /**
   * Create campaign with AI-generated sequence for a lead
   */
  async createCampaignForLead(leadId) {
    // Get lead data
    const lead = await emailLeads.getById(leadId);
    if (!lead) {
      throw new Error(`Lead not found: ${leadId}`);
    }

    // Check if campaign already exists
    if (lead.campaign_id) {
      return await campaigns.getWithLead(lead.campaign_id);
    }

    console.log(`\n📧 Creating campaign for lead: ${lead.email}`);

    // Check Ollama availability
    const isAvailable = await this.ollama.isAvailable();
    if (!isAvailable) {
      throw new Error('Ollama is not available. Please start Ollama first.');
    }

    // Generate sequence using AI
    let sequenceSteps;
    try {
      console.log(`   🤖 Generating sequence with ${process.env.OLLAMA_MODEL || 'sales-expert'}...`);
      sequenceSteps = await this.ollama.generateSequence(lead, this.companyInfo);
      if (!sequenceSteps || !Array.isArray(sequenceSteps) || sequenceSteps.length === 0) {
        throw new Error('Invalid sequence response from AI');
      }
      console.log(`   ✅ Sequence generated with ${sequenceSteps.length} steps`);
    } catch (error) {
      console.error(`   ⚠️  AI generation failed: ${error.message}`);
      console.log(`   📋 Using fallback template sequence`);
      sequenceSteps = this._getFallbackSequence(lead);
    }

    // Create campaign
    const campaign = await campaigns.create(leadId, this.sequenceConfig.total_steps);
    console.log(`   📋 Campaign created: ID ${campaign.id}`);

    // Create sequence steps with scheduled dates
    const intervals = this.sequenceConfig.intervals_days || [0, 4, 8, 12, 16, 20, 24];
    const stepsToInsert = [];

    for (let i = 0; i < sequenceSteps.length && i < intervals.length; i++) {
      const step = sequenceSteps[i];
      const interval = intervals[i];

      // Calculate scheduled date
      const scheduledDate = this._addDays(new Date(), interval);

      stepsToInsert.push({
        step_number: i + 1,
        subject: step.subject || this._getSubjectForStep(i, lead),
        body: step.body || this._getBodyForStep(i, lead),
        scheduled_date: scheduledDate.toISOString().split('T')[0]
      });
    }

    await sequences.createBatch(campaign.id, stepsToInsert);
    console.log(`   ✅ Created ${stepsToInsert.length} sequence steps`);

    // Save sequences to email_leads table
    await emailLeads.saveSequence(leadId, sequenceSteps, true, 'sales-expert');

    // Update lead with campaign reference
    await emailLeads.assignCampaign(lead.email, campaign.id);

    return await campaigns.getWithLead(campaign.id);
  }

  /**
   * Create campaigns for multiple leads
   */
  async createCampaignsForLeads(limit = 10) {
    console.log(`\n🚀 Creating campaigns for up to ${limit} leads...`);

    // Get leads ready for sequence
    const leads = await emailLeads.getReadyForSequence(limit);

    if (leads.length === 0) {
      console.log('ℹ️  No leads ready for campaign creation');
      return { created: 0, leads: [] };
    }

    console.log(`📋 Found ${leads.length} leads ready for campaigns`);

    const results = {
      created: 0,
      failed: 0,
      campaigns: []
    };

    for (const lead of leads) {
      try {
        const campaign = await this.createCampaignForLead(lead.id);
        results.created++;
        results.campaigns.push(campaign);

        // Small delay between generations to avoid overwhelming Ollama
        await new Promise(resolve => setTimeout(resolve, 1000));
      } catch (error) {
        console.error(`   ❌ Failed to create campaign for ${lead.email}: ${error.message}`);
        results.failed++;
      }
    }

    console.log(`\n✅ Campaign creation complete: ${results.created} created, ${results.failed} failed\n`);

    return results;
  }

  /**
   * Regenerate sequence for existing campaign
   */
  async regenerateCampaign(campaignId) {
    const campaign = await campaigns.getWithLead(campaignId);
    if (!campaign) {
      throw new Error(`Campaign not found: ${campaignId}`);
    }

    console.log(`\n🔄 Regenerating sequence for campaign ${campaignId}`);

    // Delete existing steps
    await sequences.deleteByCampaign(campaignId);

    // Generate new sequence
    const sequenceSteps = await this.ollama.generateSequence(campaign, this.companyInfo);

    // Create new steps
    const intervals = this.sequenceConfig.intervals_days || [0, 4, 8, 12, 16, 20, 24];
    const stepsToInsert = [];

    for (let i = 0; i < sequenceSteps.length && i < intervals.length; i++) {
      const step = sequenceSteps[i];
      const scheduledDate = this._addDays(new Date(), intervals[i]);

      stepsToInsert.push({
        step_number: i + 1,
        subject: step.subject,
        body: step.body,
        scheduled_date: scheduledDate.toISOString().split('T')[0]
      });
    }

    await sequences.createBatch(campaignId, stepsToInsert);

    // Reset campaign progress
    await campaigns.update(campaignId, { current_step: 0 });

    console.log(`✅ Campaign sequence regenerated\n`);

    return await campaigns.getWithLead(campaignId);
  }

  /**
   * Get fallback sequence when AI fails
   * All lowercase, no brackets, uses actual company info
   */
  _getFallbackSequence(lead) {
    const company = this.companyInfo;
    const companyName = company?.name || 'sdx vision';
    const serviceName = company?.services?.[0]?.name || 'ai automation';
    const leadName = lead.company_name || 'your company';
    const industry = lead.company_industry || lead.category || 'your industry';

    // Convert to lowercase and remove common bracket patterns
    const cleanName = (str) => str.toString().toLowerCase().replace(/\([^)]*\)/g, '').replace(/\[[^\]]*\]/g, '').trim();

    return [
      {
        step: 1,
        subject: `quick question about ${cleanName(leadName)}`,
        body: `hi,

i came across ${cleanName(leadName)} and noticed you are in the ${industry.toLowerCase()} space.

we at ${companyName.toLowerCase()} specialize in ${serviceName.toLowerCase()} that helps companies like yours automate processes and scale operations.

would you be open to a brief chat this week?

best,
${companyName.toLowerCase()}`
      },
      {
        step: 2,
        subject: `following up`,
        body: `hi,

just floating this to the top of your inbox.

we have helped similar companies in ${industry.toLowerCase()} improve their operations significantly and reduce manual work.

would 10 minutes work for a quick call?

best,
${companyName.toLowerCase()}`
      },
      {
        step: 3,
        subject: `something that might help`,
        body: `hi,

i wanted to share an insight about the ${industry.toLowerCase()} space that has been helping our clients.

many companies we work with struggle with the same operational challenges and we found that automating repetitive tasks is often the solution.

would this be relevant for ${cleanName(leadName)}?

best,
${companyName.toLowerCase()}`
      },
      {
        step: 4,
        subject: `checking in`,
        body: `hi,

i have not heard back so i assume the timing might not be right.

no worries just wanted to check if you would still be interested in exploring this when the time is right?

best regards,
${companyName.toLowerCase()}`
      },
      {
        step: 5,
        subject: `quick success story`,
        body: `hi,

we recently helped a company in ${industry.toLowerCase()} streamline their operations and the results were pretty dramatic.

productivity up and costs down significantly.

open to hearing how we did it?

best,
${companyName.toLowerCase()}`
      },
      {
        step: 6,
        subject: `one question`,
        body: `hi,

different angle what is one process at ${cleanName(leadName)} that you wish was more automated?

curious to hear your thoughts.

best,
${companyName.toLowerCase()}`
      },
      {
        step: 7,
        subject: `permission to close your file`,
        body: `hi,

i have not heard back so i will assume this is not a priority right now.

that is completely fine if things change feel free to reach out.

wishing you all the best with ${cleanName(leadName)},

all the best,
${companyName.toLowerCase()}`
      }
    ];
  }

  /**
   * Get subject line for a step (fallback)
   */
  _getSubjectForStep(step, lead) {
    const subjects = [
      `Quick question about ${lead.company_name || 'your company'}`,
      `Following up`,
      `Something that might help`,
      `Checking in`,
      `Quick update`,
      `One more thing`,
      `Permission to close?`
    ];
    return subjects[step] || `Follow-up ${step + 1}`;
  }

  /**
   * Get body for a step (fallback)
   */
  _getBodyForStep(step, lead) {
    const company = this.companyInfo;
    return `Hi,\n\nFollowing up on my previous email.\n\nBest,\n${company.name}`;
  }

  /**
   * Add days to a date
   */
  _addDays(date, days) {
    const result = new Date(date);
    result.setDate(result.getDate() + days);
    return result;
  }

  /**
   * Get campaign statistics
   */
  async getStats() {
    const campaignStats = await campaigns.getStats();
    const sequenceStats = await sequences.getStats();

    return {
      campaigns: campaignStats,
      sequences: sequenceStats
    };
  }

  /**
   * Get campaigns needing attention
   */
  async getCampaignsNeedingAttention() {
    return await campaigns.getNeedsAttention();
  }
}

/**
 * Create sequences for leads ready for campaigns
 */
async function generateSequences(limit = 10) {
  const service = new SequenceService();
  return await service.createCampaignsForLeads(limit);
}

/**
 * Create sequence for a specific lead
 */
async function generateSequenceForLead(leadId) {
  const service = new SequenceService();
  return await service.createCampaignForLead(leadId);
}

/**
 * Get sequence statistics
 */
async function getSequenceStats() {
  const service = new SequenceService();
  return await service.getStats();
}

module.exports = {
  SequenceService,
  generateSequences,
  generateSequenceForLead,
  getSequenceStats
};

// Run as CLI
if (require.main === module) {
  (async () => {
    const args = process.argv.slice(2);
    const limit = parseInt(args.find(a => a.match(/^\d+$/))) || 10;

    console.log('🤖 Email Sequence Generation Service\n');

    try {
      const results = await generateSequences(limit);
      console.log(`\n✅ Done! Created ${results.created} campaigns.`);
    } catch (error) {
      console.error(`\n❌ Error: ${error.message}`);
      process.exit(1);
    }
  })();
}
