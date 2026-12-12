#!/usr/bin/env node

/**
 * Ollama Bootstrap Service
 * Handles Ollama health check, auto-start, and model verification
 *
 * Usage:
 *   node src/bootstrap/ollama.js           # Check and start if needed
 *   node src/bootstrap/ollama.js --status  # Check status only
 *   node src/bootstrap/ollama.js --start   # Force start
 *   node src/bootstrap/ollama.js --stop    # Stop Ollama
 */

require('dotenv').config();
const { execSync, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

// Configuration from .env or defaults
const OLLAMA_HOST = process.env.OLLAMA_HOST || 'http://localhost:11434';
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || 'sales-expert';
const OLLAMA_AUTOSTART = process.env.OLLAMA_AUTOSTART !== 'false';

/**
 * Check if Ollama is running
 */
async function isOllamaRunning() {
  try {
    const response = await fetch(`${OLLAMA_HOST}/api/tags`);
    return response.ok;
  } catch (error) {
    return false;
  }
}

/**
 * Check if specific model is available
 */
async function isModelAvailable(model = OLLAMA_MODEL) {
  try {
    const response = await fetch(`${OLLAMA_HOST}/api/tags`);
    if (!response.ok) return false;

    const data = await response.json();
    const models = data.models || [];

    // Check if model exists (with or without tag)
    return models.some(m =>
      m.name === model ||
      m.name.startsWith(`${model}:`) ||
      m.name === `${model}:latest`
    );
  } catch (error) {
    return false;
  }
}

/**
 * Start Ollama service
 */
async function startOllama() {
  console.log('🚀 Starting Ollama...');

  try {
    // Try using Ollama CLI first
    execSync('ollama serve > /dev/null 2>&1 &', {
      stdio: 'ignore',
      shell: true
    });

    // Wait for Ollama to start
    await waitForOllama(30); // 30 second timeout

    console.log('✅ Ollama started successfully');
    return true;
  } catch (error) {
    // If CLI fails, try direct binary
    console.log('⚠️  Ollama CLI not found, trying direct binary...');

    try {
      const ollamaPath = getOllamaPath();
      if (fs.existsSync(ollamaPath)) {
        spawn(ollamaPath, ['serve'], {
          stdio: 'ignore',
          detached: true,
          shell: true
        }).unref();

        await waitForOllama(30);
        console.log('✅ Ollama started successfully');
        return true;
      }
    } catch (e) {
      // Ignore
    }

    console.error('❌ Failed to start Ollama');
    console.error('   Please install Ollama: https://ollama.ai');
    console.error('   Or start manually: ollama serve');
    return false;
  }
}

/**
 * Get Ollama binary path based on OS
 */
function getOllamaPath() {
  const platform = process.platform;

  if (platform === 'darwin') {
    return '/usr/local/bin/ollama';
  } else if (platform === 'linux') {
    return '/usr/bin/ollama';
  } else if (platform === 'win32') {
    return path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Ollama', 'ollama.exe');
  }

  return 'ollama';
}

/**
 * Wait for Ollama to be ready
 */
async function waitForOllama(timeoutSeconds = 30) {
  const startTime = Date.now();
  const timeout = timeoutSeconds * 1000;

  while (Date.now() - startTime < timeout) {
    if (await isOllamaRunning()) {
      return true;
    }
    await new Promise(resolve => setTimeout(resolve, 500));
  }

  throw new Error('Timeout waiting for Ollama to start');
}

/**
 * Pull model if not available
 */
async function pullModel(model = OLLAMA_MODEL) {
  console.log(`📥 Checking model: ${model}`);

  if (await isModelAvailable(model)) {
    console.log(`✅ Model '${model}' is available`);
    return true;
  }

  console.log(`⬇️  Pulling model: ${model}`);
  console.log('   This may take a few minutes on first run...');

  return new Promise((resolve, reject) => {
    const process = spawn('ollama', ['pull', model], {
      stdio: ['ignore', 'pipe', 'pipe']
    });

    let output = '';
    let errorOutput = '';

    process.stdout.on('data', (data) => {
      const text = data.toString();
      output += text;
      // Show progress dots
      if (text.includes('%')) {
        process.stdout.write('\r   ' + text.trim().split('\n').pop());
      }
    });

    process.stderr.on('data', (data) => {
      errorOutput += data.toString();
    });

    process.on('close', (code) => {
      console.log('');

      if (code === 0) {
        console.log(`✅ Model '${model}' pulled successfully`);
        resolve(true);
      } else {
        console.error(`❌ Failed to pull model: ${model}`);
        if (errorOutput) {
          console.error(`   ${errorOutput}`);
        }
        reject(new Error('Model pull failed'));
      }
    });

    process.on('error', (err) => {
      console.error(`❌ Error pulling model: ${err.message}`);
      reject(err);
    });
  });
}

/**
 * Test model with a simple prompt
 */
async function testModel(model = OLLAMA_MODEL) {
  console.log(`🧪 Testing model: ${model}`);

  try {
    const response = await fetch(`${OLLAMA_HOST}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: model,
        prompt: 'Respond with just "OK"',
        stream: false
      })
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const data = await response.json();
    console.log(`✅ Model test successful`);
    console.log(`   Response: ${data.response?.substring(0, 100)}...`);
    return true;
  } catch (error) {
    console.error(`❌ Model test failed: ${error.message}`);
    return false;
  }
}

/**
 * Get Ollama system info
 */
async function getSystemInfo() {
  try {
    const response = await fetch(`${OLLAMA_HOST}/api/tags`);
    if (!response.ok) return null;

    const data = await response.json();
    return data;
  } catch (error) {
    return null;
  }
}

/**
 * Print status
 */
async function printStatus() {
  console.log('🔍 Checking Ollama status...\n');

  const isRunning = await isOllamaRunning();

  console.log(`Host: ${OLLAMA_HOST}`);
  console.log(`Model: ${OLLAMA_MODEL}`);
  console.log(`Running: ${isRunning ? '✅ Yes' : '❌ No'}`);
  console.log(`Auto-start: ${OLLAMA_AUTOSTART ? '✅ Enabled' : '❌ Disabled'}`);

  if (isRunning) {
    const hasModel = await isModelAvailable();
    console.log(`Model Available: ${hasModel ? '✅ Yes' : '❌ No'}`);

    const info = await getSystemInfo();
    if (info && info.models) {
      console.log(`\n📦 Installed Models (${info.models.length}):`);
      info.models.forEach(m => {
        console.log(`   - ${m.name}`);
      });
    }
  }

  console.log('');
}

/**
 * Main execution
 */
async function main() {
  const args = process.argv.slice(2);

  const checkOnly = args.includes('--status');
  const forceStart = args.includes('--start');
  const stopOllama = args.includes('--stop');
  const testOnly = args.includes('--test');

  // Status check
  if (checkOnly) {
    await printStatus();
    return;
  }

  // Stop Ollama
  if (stopOllama) {
    console.log('🛑 Stopping Ollama...');
    try {
      execSync('pkill -f "ollama serve" || true', { shell: true });
      console.log('✅ Ollama stopped');
    } catch (error) {
      console.log('⚠️  Ollama may not have been running');
    }
    return;
  }

  // Test model only
  if (testOnly) {
    if (!(await isOllamaRunning())) {
      console.log('❌ Ollama is not running');
      console.log('   Start with: npm run ollama:start');
      return;
    }
    await testModel();
    return;
  }

  // Normal flow: check, start if needed, verify model
  console.log('🤖 Ollama Bootstrap\n');

  const isRunning = await isOllamaRunning();

  if (!isRunning) {
    if (OLLAMA_AUTOSTART || forceStart) {
      const started = await startOllama();
      if (!started) {
        process.exit(1);
      }
    } else {
      console.log('⚠️  Ollama is not running');
      console.log('   Enable auto-start or start manually: ollama serve');
      process.exit(1);
    }
  } else {
    console.log('✅ Ollama is already running');
  }

  // Check and pull model
  await pullModel();

  // Test model
  await testModel();

  console.log('\n' + '='.repeat(50));
  console.log('✅ Ollama is ready!');
  console.log('='.repeat(50) + '\n');
}

// Export functions for programmatic use
module.exports = {
  isOllamaRunning,
  isModelAvailable,
  startOllama,
  pullModel,
  testModel,
  getSystemInfo,
  waitForOllama
};

// Run if called directly
if (require.main === module) {
  main().catch(error => {
    console.error('❌ Fatal error:', error.message);
    process.exit(1);
  });
}
