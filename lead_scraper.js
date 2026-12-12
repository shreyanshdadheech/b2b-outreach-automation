#!/usr/bin/env node

/**
 * Lead Scraper - Main Orchestration Script
 * Scrapes email leads, validates, enriches, and generates sequences
 *
 * Usage:
 *   node lead_scraper.js                    # Run full workflow
 *   node lead_scraper.js --scrape-only      # Only scrape
 *   node lead_scraper.js --enrich-only      # Only enrich existing
 *   node lead_scraper.js --sequence-only    # Only generate sequences
 *   node lead_scraper.js --source <name>    # Specific source
 *   node lead_scraper.js --limit <number>   # Limit results
 *   node lead_scraper.js --skip-validation  # Skip email validation
 *   node lead_scraper.js --status           # Show status
 */

require('dotenv').config();
const { getScraperRunner } = require('./src/orchestration/scraperRunner');
const { getStateManager } = require('./src/orchestration/stateManager');
const { getOllamaService } = require('./src/services/ollamaService');
const { getEnrichmentService } = require('./src/services/enrichmentService');
const { getNeverBounceService } = require('./src/services/neverBounceService');
const { generateSequences } = require('./src/services/sequenceService');
const { getConfigLoader } = require('./src/bootstrap/config');
const { emailLeads } = require('./src/db/repositories');
const { today } = require('./src/utils/dateUtils');
const { exportLeadsWithSequences } = require('./src/utils/googleSheets');

/**
 * Parse CLI arguments
 */
function parseArgs() {
  const args = process.argv.slice(2);
  const flags = {
    scrapeOnly: false,
    enrichOnly: false,
    sequenceOnly: false,
    skipValidation: false,
    skipEnrichment: false,
    skipSequences: false,
    source: null,
    type: 'email', // email or whatsapp
    limit: null,
    status: false,
    verbose: false
  };

  for (const arg of args) {
    if (arg === '--scrape-only') flags.scrapeOnly = true;
    else if (arg === '--enrich-only') flags.enrichOnly = true;
    else if (arg === '--sequence-only') flags.sequenceOnly = true;
    else if (arg === '--skip-validation') flags.skipValidation = true;
    else if (arg === '--skip-enrichment') flags.skipEnrichment = true;
    else if (arg === '--skip-sequences') flags.skipSequences = true;
    else if (arg === '--status') flags.status = true;
    else if (arg === '--verbose' || arg === '-v') flags.verbose = true;
    else if (arg === '--whatsapp') flags.type = 'whatsapp';
    else if (arg.startsWith('--source=')) flags.source = arg.split('=')[1];
    else if (arg.startsWith('--limit=')) flags.limit = parseInt(arg.split('=')[1], 10);
  }

  return flags;
}

/**
 * Show system status
 */
function showStatus() {
  console.log('\n' + '='.repeat(60));
  console.log('📊 SYSTEM STATUS');
  console.log('='.repeat(60));

  const stateManager = getStateManager();
  const summary = stateManager.getSummary();

  console.log('\n📅 Today\'s Progress:');
  console.log(`   Date: ${summary.today.date}`);
  console.log(`   Email: ${summary.today.email_progress.collected}/${summary.today.email_progress.target} (${summary.today.email_progress.remaining} remaining)`);
  console.log(`   WhatsApp: ${summary.today.whatsapp_progress.collected}/${summary.today.whatsapp_progress.target} (${summary.today.whatsapp_progress.remaining} remaining)`);

  console.log('\n📋 Leads:');
  console.log(`   Email total: ${summary.leads.email?.total || 0}`);
  console.log(`   WhatsApp total: ${summary.leads.whatsapp?.total || 0}`);

  console.log('\n📧 Campaigns:');
  console.log(`   Total: ${summary.campaigns?.total || 0}`);
  console.log(`   Active: ${summary.campaigns?.active || 0}`);
  console.log(`   Replied: ${summary.campaigns?.replied || 0}`);
  console.log(`   Completed: ${summary.campaigns?.completed || 0}`);

  console.log('\n📬 Sequences:');
  console.log(`   Total: ${summary.sequences?.total || 0}`);
  console.log(`   Pending: ${summary.sequences?.pending || 0}`);
  console.log(`   Sent: ${summary.sequences?.sent || 0}`);

  console.log('\n📮 Mailboxes:');
  console.log(`   Active: ${summary.mailboxes?.active_mailboxes || 0}`);
  console.log(`   Sent today: ${summary.mailboxes?.total_sent_today || 0}`);
  console.log(`   Total capacity: ${summary.mailboxes?.total_daily_capacity || 0}`);

  console.log('\n🕐 Last Runs:');
  console.log(`   Scrape: ${summary.last_run?.scrape?.date || 'Never'} (${summary.last_run?.scrape?.status || '-'})`);
  console.log(`   Send: ${summary.last_run?.send?.date || 'Never'}`);

  console.log('\n📂 Scrapers:');
  console.log(`   Total: ${summary.scrapers?.total || 0}`);
  console.log(`   Completed: ${summary.scrapers?.completed || 0}`);
  console.log(`   In progress: ${summary.scrapers?.incomplete || 0}`);

  console.log('='.repeat(60) + '\n');
}

/**
 * Validate emails using NeverBounce
 */
async function validateEmails(leads, limit = null) {
  console.log('\n🔍 Validating emails...');

  const neverBounce = getNeverBounceService();
  const toValidate = limit ? leads.slice(0, limit) : leads;

  console.log(`   Checking ${toValidate.length} emails...`);

  let validated = 0;
  let invalid = 0;
  let catchAll = 0;
  let unknown = 0;

  for (const lead of toValidate) {
    try {
      const result = await neverBounce.validate(lead.email);

      // Determine if email is valid based on status
      const validStatuses = ['valid'];
      const isValid = validStatuses.includes(result.status);

      emailLeads.updateValidation(lead.id, isValid, result.status);

      if (isValid) {
        validated++;
      } else if (result.status === 'invalid') {
        invalid++;
      } else if (result.status === 'catchall') {
        catchAll++;
      } else {
        unknown++;
      }
    } catch (error) {
      console.error(`   ❌ Error validating ${lead.email}: ${error.message}`);
    }
  }

  console.log(`\n   ✅ Valid: ${validated}`);
  console.log(`   ❌ Invalid: ${invalid}`);
  console.log(`   ⚠️  Catch-all: ${catchAll}`);
  console.log(`   ❓ Unknown: ${unknown}`);

  return { validated, invalid, catchAll, unknown };
}

/**
 * Enrich company data
 */
async function enrichLeads(leads) {
  console.log('\n🏢 Enriching company data...');

  const enrichment = getEnrichmentService();

  // Filter leads that need enrichment (no industry/size)
  const needsEnrichment = leads.filter(l => !l.industry || !l.company_size);

  console.log(`   Enriching ${needsEnrichment.length} leads...`);

  let enriched = 0;
  let failed = 0;

  for (const lead of needsEnrichment.slice(0, 50)) { // Limit to 50 per run
    try {
      const data = await enrichment.enrichCompany(lead.website, lead.company_name);
      emailLeads.updateEnrichmentById(lead.id, data);
      enriched++;
    } catch (error) {
      console.error(`   ❌ Error enriching ${lead.company_name}: ${error.message}`);
      failed++;
    }
  }

  console.log(`\n   ✅ Enriched: ${enriched}`);
  console.log(`   ❌ Failed: ${failed}`);

  return { enriched, failed };
}

/**
 * Generate sequences for leads
 */
async function generateSequencesForLeads(leads) {
  console.log('\n📝 Generating email sequences...');

  // Get leads without campaigns
  const needsCampaign = leads.filter(l => !l.has_campaign);

  if (needsCampaign.length === 0) {
    console.log('   All leads already have campaigns');
    return { generated: 0 };
  }

  console.log(`   Generating sequences for ${needsCampaign.length} leads...`);

  const result = await generateSequences(needsCampaign.length);

  console.log(`\n   ✅ Generated: ${result.created}`);
  console.log(`   ❌ Failed: ${result.failed}`);

  return { generated: result.created, failed: result.failed };
}

/**
 * Main workflow
 */
async function main() {
  console.log('\n' + '='.repeat(60));
  console.log('🔍 LEAD SCRAPER - Email Lead Collection & Processing');
  console.log('='.repeat(60));

  const flags = parseArgs();

  // If status only
  if (flags.status) {
    showStatus();
    return;
  }

  // Load config
  console.log('\n📋 Loading configuration...');
  const configLoader = getConfigLoader();
  const configValid = configLoader.validate();

  if (!configValid.valid) {
    console.error('❌ Configuration errors found:');
    configValid.errors.forEach(err => console.error(`   - ${err}`));
    process.exit(1);
  }
  console.log('✅ Configuration loaded');

  // Check Ollama
  console.log('\n🤖 Checking Ollama status...');
  const ollama = getOllamaService();
  const ollamaStatus = await ollama.healthCheck();

  if (!ollamaStatus.healthy) {
    console.warn('⚠️  Ollama is not running. Starting...');
    const started = await ollama.start();
    if (!started) {
      console.error('❌ Failed to start Ollama. AI features will not work.');
      if (!flags.scrapeOnly) {
        process.exit(1);
      }
    }
  } else {
    console.log('✅ Ollama is running');
  }

  const startTime = Date.now();
  let totalScraped = 0;
  let totalValidated = 0;
  let totalEnriched = 0;
  let totalSequences = 0;

  // Step 1: Scrape
  if (!flags.enrichOnly && !flags.sequenceOnly) {
    console.log('\n' + '='.repeat(60));
    console.log('📡 STEP 1: Scraping Leads');
    console.log('='.repeat(60));

    const scraperRunner = getScraperRunner();
    const stateManager = getStateManager();

    // Check if targets are met
    if (!stateManager.shouldContinueScraping(flags.type)) {
      console.log('\n✅ Daily targets already met!\n');
      return;
    }

    // Run scrapers
    let results;
    const scraperOptions = flags.limit ? { maxCompanies: flags.limit } : {};
    if (flags.type === 'email') {
      results = await scraperRunner.runEmailScrapers(2, scraperOptions);
    } else {
      results = await scraperRunner.runWhatsAppScrapers(3, scraperOptions);
    }

    // Count results
    for (const result of results) {
      if (result.stats) {
        totalScraped += result.stats.inserted || 0;
        totalValidated += result.stats.validated || 0;
      }
    }

    console.log(`\n✅ Scraping complete: ${totalScraped} leads collected`);
  }

  // Get leads for processing
  const leads = emailLeads.getUnprocessed();

  if (leads.length === 0) {
    console.log('\n⚠️  No leads to process\n');
    return;
  }

  console.log(`\n📊 ${leads.length} leads ready for processing`);

  // Step 2: Validate
  if (!flags.scrapeOnly && !flags.enrichOnly && !flags.sequenceOnly && !flags.skipValidation) {
    console.log('\n' + '='.repeat(60));
    console.log('✅ STEP 2: Validating Emails');
    console.log('='.repeat(60));

    const validationResults = await validateEmails(leads, flags.limit);
    totalValidated = validationResults.validated;
  }

  // Step 3: Enrich
  if (!flags.scrapeOnly && !flags.sequenceOnly && !flags.skipEnrichment) {
    console.log('\n' + '='.repeat(60));
    console.log('🏢 STEP 3: Enriching Company Data');
    console.log('='.repeat(60));

    const enrichmentResults = await enrichLeads(leads);
    totalEnriched = enrichmentResults.enriched;
  }

  // Step 4: Generate sequences
  if (!flags.scrapeOnly && !flags.enrichOnly && !flags.skipSequences) {
    console.log('\n' + '='.repeat(60));
    console.log('📝 STEP 4: Generating Email Sequences');
    console.log('='.repeat(60));

    const sequenceResults = await generateSequencesForLeads(leads);
    totalSequences = sequenceResults.generated;

    // Export to Google Sheets if sequences were generated
    if (totalSequences > 0) {
      console.log('\n📊 Exporting to Google Sheets...');
      try {
        const leadsWithSequences = emailLeads.getLeadsWithSequences(totalSequences);
        await exportLeadsWithSequences(leadsWithSequences);
      } catch (error) {
        console.warn(`   ⚠️  Google Sheets export failed: ${error.message}`);
      }
    }
  }

  // Summary
  const duration = Math.round((Date.now() - startTime) / 1000);

  console.log('\n' + '='.repeat(60));
  console.log('📊 FINAL SUMMARY');
  console.log('='.repeat(60));
  console.log(`📡 Scraped: ${totalScraped}`);
  console.log(`✅ Validated: ${totalValidated}`);
  console.log(`🏢 Enriched: ${totalEnriched}`);
  console.log(`📝 Sequences: ${totalSequences}`);
  console.log(`⏱️  Duration: ${duration}s`);
  console.log('='.repeat(60) + '\n');

  // Update state
  const stateManager = getStateManager();
  stateManager.updateHeartbeat();
}

// Run
main().catch(error => {
  console.error('\n❌ Fatal error:', error.message);
  if (process.env.DEBUG) {
    console.error(error.stack);
  }
  process.exit(1);
});
