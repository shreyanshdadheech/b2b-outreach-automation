#!/usr/bin/env node

/**
 * Config Loader
 * Loads and validates all configuration files
 */

const fs = require('fs');
const path = require('path');

/**
 * Config Loader Class
 */
class ConfigLoader {
  constructor() {
    this.configDir = path.join(__dirname, '../config');
    this.cache = new Map();
  }

  /**
   * Load a JSON config file
   */
  loadJson(filename) {
    const filePath = path.join(this.configDir, filename);

    // Check cache first
    if (this.cache.has(filePath)) {
      return this.cache.get(filePath);
    }

    try {
      if (!fs.existsSync(filePath)) {
        console.warn(`⚠️  Config file not found: ${filename}`);
        return null;
      }

      const content = fs.readFileSync(filePath, 'utf8');
      const config = JSON.parse(content);

      // Cache the result
      this.cache.set(filePath, config);

      return config;
    } catch (error) {
      console.error(`❌ Error loading config ${filename}:`, error.message);
      return null;
    }
  }

  /**
   * Invalidate cache for a specific file
   */
  invalidate(filename) {
    const filePath = path.join(this.configDir, filename);
    this.cache.delete(filePath);
  }

  /**
   * Clear all cache
   */
  clearCache() {
    this.cache.clear();
  }

  /**
   * Get company configuration
   */
  getCompany() {
    const config = this.loadJson('company.json');
    return config ? config.company : null;
  }

  /**
   * Get mailboxes configuration
   */
  getMailboxes() {
    const config = this.loadJson('mailboxes.json');
    return config ? config.mailboxes || [] : [];
  }

  /**
   * Get daily targets configuration
   */
  getDailyTargets() {
    const config = this.loadJson('dailyTargets.json');
    return config ? config.targets : null;
  }

  /**
   * Get sequences configuration
   */
  getSequences() {
    const config = this.loadJson('sequences.json');
    return config ? config.email_sequence : null;
  }

  /**
   * Get sources configuration
   */
  getSources() {
    const config = this.loadJson('sources.config.json');
    return config ? config.sources : null;
  }

  /**
   * Get ICP (Ideal Customer Profile) configuration
   */
  getICP() {
    const config = this.loadJson('master_ICP.json');
    return config ? config.master_icp_search_map : null;
  }

  /**
   * Get messages configuration for WhatsApp
   */
  getMessages() {
    const config = this.loadJson('messages.config.json');
    return config || null;
  }

  /**
   * Validate required configurations
   */
  validate() {
    const errors = [];
    const warnings = [];

    // Check company config
    const company = this.getCompany();
    if (!company) {
      errors.push('company.json not found or invalid');
    } else {
      if (!company.name || company.name === 'Your Company Name') {
        warnings.push('Company name not configured in company.json');
      }
      if (company.services && company.services.length === 0) {
        warnings.push('No services defined in company.json');
      }
    }

    // Check mailboxes config
    const mailboxes = this.getMailboxes();
    if (!mailboxes || mailboxes.length === 0) {
      errors.push('No mailboxes configured in mailboxes.json');
    } else {
      const hasApiKeys = mailboxes.some(m => m.instantly_api_key && !m.instantly_api_key.startsWith('YOUR_'));
      if (!hasApiKeys) {
        warnings.push('No valid Instantly API keys found in mailboxes.json');
      }
    }

    // Check sequences config
    const sequences = this.getSequences();
    if (!sequences) {
      errors.push('sequences.json not found or invalid');
    }

    // Check sources config
    const sources = this.getSources();
    if (!sources) {
      errors.push('sources.config.json not found or invalid');
    }

    // Check ICP config
    const icp = this.getICP();
    if (!icp) {
      errors.push('master_ICP.json not found or invalid');
    }

    return {
      valid: errors.length === 0,
      errors,
      warnings
    };
  }

  /**
   * Print configuration status
   */
  printStatus() {
    console.log('\n📋 Configuration Status\n');

    const validation = this.validate();

    // Company
    const company = this.getCompany();
    console.log(`Company: ${company ? company.name : 'Not configured'}`);

    // Mailboxes
    const mailboxes = this.getMailboxes();
    const activeMailboxes = mailboxes ? mailboxes.filter(m => m.is_active).length : 0;
    console.log(`Mailboxes: ${activeMailboxes} active`);

    // Daily Targets
    const targets = this.getDailyTargets();
    if (targets) {
      console.log(`Daily Targets:`);
      console.log(`  Email: ${targets.email?.daily_extraction_target || 0} leads/day`);
      console.log(`  WhatsApp: ${targets.whatsapp?.daily_extraction_target || 0} leads/day`);
    } else {
      console.log('Daily Targets: Not configured');
    }

    // Sequences
    const sequences = this.getSequences();
    console.log(`Sequences: ${sequences ? sequences.total_steps + ' steps' : 'Not configured'}`);

    // Sources
    const sources = this.getSources();
    const enabledSources = sources ? Object.values(sources).filter(s => s.enabled).length : 0;
    console.log(`Sources: ${enabledSources} enabled`);

    console.log('');

    // Print errors
    if (validation.errors.length > 0) {
      console.log('❌ Errors:');
      validation.errors.forEach(err => console.log(`   - ${err}`));
      console.log('');
    }

    // Print warnings
    if (validation.warnings.length > 0) {
      console.log('⚠️  Warnings:');
      validation.warnings.forEach(warn => console.log(`   - ${warn}`));
      console.log('');
    }

    if (validation.valid) {
      console.log('✅ All configurations valid\n');
    } else {
      console.log('❌ Configuration has errors. Please fix them before running.\n');
    }

    return validation;
  }

  /**
   * Get all configurations
   */
  getAll() {
    return {
      company: this.getCompany(),
      mailboxes: this.getMailboxes(),
      dailyTargets: this.getDailyTargets(),
      sequences: this.getSequences(),
      sources: this.getSources(),
      icp: this.getICP(),
      messages: this.getMessages()
    };
  }
}

// Singleton instance
let configLoaderInstance = null;

/**
 * Get config loader instance
 */
function getConfigLoader() {
  if (!configLoaderInstance) {
    configLoaderInstance = new ConfigLoader();
  }
  return configLoaderInstance;
}

/**
 * Load all configurations
 */
function loadConfig() {
  const loader = getConfigLoader();
  return loader.getAll();
}

/**
 * Validate all configurations
 */
function validateConfig() {
  const loader = getConfigLoader();
  return loader.validate();
}

module.exports = {
  ConfigLoader,
  getConfigLoader,
  loadConfig,
  validateConfig
};

// Run as CLI
if (require.main === module) {
  const loader = getConfigLoader();
  const validation = loader.printStatus();

  if (!validation.valid) {
    process.exit(1);
  }
}
