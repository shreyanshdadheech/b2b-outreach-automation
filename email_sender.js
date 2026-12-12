#!/usr/bin/env node

/**
 * Email Sender - Full Automation Campaign Launcher
 * Creates and manages campaigns via Instantly.ai API v2
 *
 * Usage:
 *   node email_sender.js                    # Launch campaigns for new leads
 *   node email_sender.js --max 100          # Max leads to campaign
 *   node email_sender.js --sync             # Sync status from Instantly
 *   node email_sender.js --status           # Show campaign status
 *   node email_sender.js --check-replies    # Only check for replies
 *   node email_sender.js --no-ai            # Use default sequence (no AI)
 *   node email_sender.js --single-category  # Don't group by category
 */

require('dotenv').config();
const { getCampaignLauncher } = require('./src/orchestration/campaignLauncher');
const { getStateManager } = require('./src/orchestration/stateManager');
const { getOllamaService } = require('./src/services/ollamaService');
const { getConfigLoader } = require('./src/bootstrap/config');
const { campaigns } = require('./src/db/repositories');

/**
 * Parse CLI arguments
 */
function parseArgs() {
  const args = process.argv.slice(2);
  const flags = {
    max: 500,
    sync: false,
    status: false,
    checkReplies: false,
    useAI: true,
    groupByCategory: true,
    verbose: false
  };

  for (const arg of args) {
    if (arg === '--sync') flags.sync = true;
    else if (arg === '--status') flags.status = true;
    else if (arg === '--check-replies') flags.checkReplies = true;
    else if (arg === '--no-ai') flags.useAI = false;
    else if (arg === '--single-category') flags.groupByCategory = false;
    else if (arg === '--verbose' || arg === '-v') flags.verbose = true;
    else if (arg.startsWith('--max=')) flags.max = parseInt(arg.split('=')[1], 10);
  }

  return flags;
}

/**
 * Show campaign status
 */
async function showStatus() {
  console.log('\n' + '='.repeat(60));
  console.log('📊 CAMPAIGN STATUS');
  console.log('='.repeat(60));

  // Local database stats
  const stats = campaigns.getStats();
  console.log('\n📊 Local Campaigns:');
  console.log(`   Total: ${stats.total}`);
  console.log(`   Active: ${stats.active}`);
  console.log(`   Completed: ${stats.completed}`);
  console.log(`   Replied: ${stats.replied}`);
  console.log(`   Paused: ${stats.paused}`);
  console.log(`   Bounced: ${stats.bounced}`);
  console.log(`   Created today: ${stats.today}`);

  // Sync from Instantly
  const launcher = getCampaignLauncher();
  const instantlyStatus = await launcher.getStatus();

  if (instantlyStatus && !instantlyStatus.error) {
    console.log('\n🔄 Instantly.ai Status:');
    console.log(`   Total campaigns: ${instantlyStatus.total}`);
    console.log(`   Active: ${instantlyStatus.active}`);
    console.log(`   Paused: ${instantlyStatus.paused}`);
    console.log(`   Completed: ${instantlyStatus.completed}`);
  }

  const stateManager = getStateManager();
  const progress = stateManager.getTodayProgress();
  const lastSend = stateManager.getLastSendRun();

  console.log('\n📅 Today\'s Progress:');
  console.log(`   Email leads collected: ${progress.email.collected}/${progress.email.target}`);
  console.log(`   WhatsApp leads collected: ${progress.whatsapp.collected}/${progress.whatsapp.target}`);

  if (lastSend) {
    console.log('\n🕐 Last Campaign Launch:');
    console.log(`   Date: ${lastSend.date}`);
    console.log(`   Launched: ${lastSend.sent_count || 0} leads`);
  }

  console.log('='.repeat(60) + '\n');
}

/**
 * Main execution function
 */
async function main() {
  console.log('\n' + '='.repeat(60));
  console.log('🚀 EMAIL SENDER - Full Automation Campaign Launcher');
  console.log('='.repeat(60));

  const flags = parseArgs();

  // If status only, show and exit
  if (flags.status) {
    await showStatus();
    return;
  }

  // If check replies only
  if (flags.checkReplies) {
    console.log('\n📬 Checking for replies...\n');
    const launcher = getCampaignLauncher();
    const { replyChecker } = launcher;
    await replyChecker.checkForReplies();
    console.log('\n✅ Reply check complete\n');
    return;
  }

  // If sync only
  if (flags.sync) {
    console.log('\n🔄 Syncing status from Instantly...\n');
    const launcher = getCampaignLauncher();
    await launcher.syncFromInstantly();
    console.log('\n✅ Sync complete\n');
    return;
  }

  // Check Ollama if using AI
  if (flags.useAI) {
    console.log('\n🤖 Checking Ollama status...');
    const ollama = getOllamaService();
    const ollamaStatus = await ollama.healthCheck();

    if (!ollamaStatus.healthy) {
      console.warn('⚠️  Ollama is not running. AI sequences will use defaults.');
      console.warn('   Start Ollama for personalized sequences: ollama serve');
    } else {
      console.log('✅ Ollama is running - AI sequences enabled');
    }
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

  // Launch campaigns
  console.log('\n🚀 Starting campaign launch workflow...\n');

  const launcher = getCampaignLauncher();
  const result = await launcher.launchCampaignsForNewLeads({
    maxLeads: flags.max,
    groupByCategory: flags.groupByCategory,
    useAI: flags.useAI
  });

  if (result.success) {
    console.log(`\n✅ Campaign launch complete`);
    console.log(`   Launched: ${result.launched} leads`);
  } else {
    console.error(`\n❌ Campaign launch failed: ${result.error}`);
    process.exit(1);
  }

  console.log('');
}

// Run
main().catch(error => {
  console.error('\n❌ Fatal error:', error.message);
  if (process.env.DEBUG) {
    console.error(error.stack);
  }
  process.exit(1);
});
