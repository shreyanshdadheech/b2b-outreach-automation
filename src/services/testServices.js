#!/usr/bin/env node

/**
 * Test External Services
 * Tests connections to Instantly.ai, Ollama, Supabase, and NeverBounce
 */

require('dotenv').config();
const { getInstantlyService } = require('./instantlyService');
const { getNeverBounceService } = require('./neverBounceService');
const { getOllamaService } = require('./ollamaService');

async function testInstantly() {
  console.log('\n🔌 Testing Instantly.ai Connection...\n');

  const instantly = getInstantlyService();

  // Check API key
  const apiKey = instantly.getApiKey();
  if (!apiKey) {
    console.log('⚠️  No Instantly API key configured in mailboxes.json');
    return;
  }
  console.log('   API Key: configured');

  // Test connection
  const result = await instantly.testConnection();

  if (result.success) {
    console.log('✅ Instantly.ai connection successful');
  } else {
    console.log('❌ Instantly.ai connection failed');
    console.log(`   Error: ${result.error}`);
  }
}

async function testOllama() {
  console.log('\n🤖 Testing Ollama Connection...\n');

  const ollama = getOllamaService();
  const result = await ollama.healthCheck();

  if (result.healthy) {
    console.log('✅ Ollama is running');
    console.log(`   Model: ${result.model}`);
    console.log(`   Available models: ${result.available_models.length}`);
    if (result.has_sales_expert) {
      console.log(`   ✅ sales-expert model available`);
    } else {
      console.log(`   ⚠️  sales-expert model not found`);
      console.log(`   Create with: cat sales-prompt.txt | ollama run sales-expert`);
    }
  } else {
    console.log('❌ Ollama is not running');
    console.log(`   Error: ${result.error}`);
    console.log('   Start with: ollama serve');
  }
}

async function testSupabase() {
  console.log('\n🔌 Testing Supabase Connection...\n');

  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_ANON_KEY) {
    console.log('⚠️  Supabase not configured in .env');
    console.log('   Required: SUPABASE_URL, SUPABASE_ANON_KEY');
    return;
  }

  try {
    const { createClient } = require('@supabase/supabase-js');
    const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_ANON_KEY);

    // Simple test query - check if we can connect
    const { data, error } = await supabase.from('reply_events').select('count').limit(1);

    if (error) {
      // Table might not exist yet, but connection worked
      if (error.code === '42P01' || error.message?.includes('could not find the table') || error.message?.includes("find the table")) {
        console.log('✅ Supabase connection successful');
        console.log('   ℹ️  "reply_events" table does not exist yet (run migration)');
      } else {
        throw error;
      }
    } else {
      console.log('✅ Supabase connection successful');
      console.log(`   reply_events table found`);
    }
  } catch (error) {
    console.log('❌ Supabase connection failed');
    console.log(`   Error: ${error.message}`);
  }
}

async function testNeverBounce() {
  console.log('\n✉️  Testing NeverBounce Connection...\n');

  const neverBounce = getNeverBounceService();

  if (!neverBounce.isConfigured()) {
    console.log('⚠️  NeverBounce not configured (NEVERBOUNCE_API_KEY not set)');
    console.log('   You have free test credits. Add API key to .env to enable.');
    return;
  }

  const result = await neverBounce.testConnection();

  if (result.success) {
    console.log('✅ NeverBounce connection successful');
    console.log(`   Credits: ${result.credits}`);
  } else {
    console.log('❌ NeverBounce connection failed');
    console.log(`   Error: ${result.error}`);
  }
}

async function main() {
  console.log('='.repeat(50));
  console.log('External Services Connection Test');
  console.log('='.repeat(50));

  await testOllama();
  await testInstantly();
  await testSupabase();
  await testNeverBounce();

  console.log('\n' + '='.repeat(50));
  console.log('Test complete\n');
}

main().catch(error => {
  console.error('❌ Fatal error:', error);
  process.exit(1);
});
