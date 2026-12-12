require('dotenv').config();

/**
 * NeverBounce Service
 * Email validation using NeverBounce API
 * NOTE: You have limited credits (5 for testing), use wisely!
 */

const NEVERBOUNCE_API_KEY = process.env.NEVERBOUNCE_API_KEY || '';
const NEVERBOUNCE_API_URL = 'https://api.neverbounce.com/v4';

/**
 * NeverBounce Service Class
 */
class NeverBounceService {
  constructor() {
    this.apiKey = NEVERBOUNCE_API_KEY;
    this.baseUrl = NEVERBOUNCE_API_URL;
  }

  /**
   * Check if API key is configured
   */
  isConfigured() {
    return !!this.apiKey;
  }

  /**
   * Make API request to NeverBounce
   */
  async apiRequest(endpoint, method = 'GET', body = null) {
    if (!this.isConfigured()) {
      throw new Error('NeverBounce API key not configured');
    }

    const url = `${this.baseUrl}${endpoint}`;
    const headers = {
      'Authorization': `Bearer ${this.apiKey}`,
      'Content-Type': 'application/json'
    };

    const options = {
      method,
      headers
    };

    if (body) {
      options.body = JSON.stringify(body);
    }

    try {
      const response = await fetch(url, options);

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(`NeverBounce API error: ${response.status} ${errorData.message || ''}`);
      }

      return await response.json();
    } catch (error) {
      console.error(`NeverBounce request failed:`, error.message);
      throw error;
    }
  }

  /**
   * Validate a single email
   */
  async validateEmail(email) {
    if (!this.isConfigured()) {
      console.warn('NeverBounce not configured, skipping validation');
      return {
        email,
        status: 'unknown',
        result: 'not_checked',
        reason: 'API key not configured'
      };
    }

    try {
      const result = await this.apiRequest(`/single/check?email=${encodeURIComponent(email)}`);

      return {
        email,
        status: result.result, // valid, invalid, catchall, unknown
        result: result.result,
        sub_status: result.sub_status || null,
        confidence: result.confidence || null,
        is_disposable: result.is_disposable || false,
        is_free: result.is_free || false,
        reason: result.reason || null
      };
    } catch (error) {
      console.error(`NeverBounce validation failed for ${email}:`, error.message);
      return {
        email,
        status: 'error',
        result: 'unknown',
        error: error.message
      };
    }
  }

  /**
   * Validate multiple emails (parallel)
   */
  async validateEmails(emails) {
    if (!this.isConfigured()) {
      return emails.map(email => ({
        email,
        status: 'unknown',
        result: 'not_checked',
        reason: 'API key not configured'
      }));
    }

    // Validate in parallel (batches of 5 to avoid rate limits)
    const results = [];
    const batchSize = 5;

    for (let i = 0; i < emails.length; i += batchSize) {
      const batch = emails.slice(i, i + batchSize);
      const batchResults = await Promise.all(
        batch.map(email => this.validateEmail(email))
      );
      results.push(...batchResults);
    }

    return results;
  }

  /**
   * Validate method (alias for validateEmail)
   * Used by lead_scraper.js
   */
  async validate(email) {
    return await this.validateEmail(email);
  }

  /**
   * Parse validation result
   */
  parseResult(result) {
    const validStatuses = ['valid'];
    const invalidStatuses = ['invalid'];
    const riskyStatuses = ['catchall', 'unknown'];

    if (validStatuses.includes(result)) {
      return {
        valid: true,
        category: 'valid',
        shouldSend: true
      };
    }

    if (invalidStatuses.includes(result)) {
      return {
        valid: false,
        category: 'invalid',
        shouldSend: false
      };
    }

    if (riskyStatuses.includes(result)) {
      return {
        valid: false,
        category: 'risky',
        shouldSend: false,
        note: 'Email may not be deliverable'
      };
    }

    return {
      valid: false,
      category: 'unknown',
      shouldSend: false
    };
  }

  /**
   * Check account balance
   */
  async getBalance() {
    if (!this.isConfigured()) {
      return {
        error: 'API key not configured'
      };
    }

    try {
      const result = await this.apiRequest('/account/balance');
      return {
        credits: result.credits || 0,
        usage: result.usage || 0
      };
    } catch (error) {
      return {
        error: error.message
      };
    }
  }

  /**
   * Test API connection
   */
  async testConnection() {
    if (!this.isConfigured()) {
      return {
        success: false,
        error: 'API key not configured'
      };
    }

    try {
      const balance = await this.getBalance();
      return {
        success: true,
        credits: balance.credits || 0
      };
    } catch (error) {
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * PO Parser (legacy endpoint for bulk validation)
   * Use this for larger batches
   */
  async submitPOParser(emails) {
    if (!this.isConfigured()) {
      throw new Error('NeverBounce API key not configured');
    }

    const result = await this.apiRequest('/poi/upload', 'POST', {
      input: emails.map(email => ({ email }))
    });

    return result;
  }

  /**
   * Check PO Parser job status
   */
  async checkPOParserStatus(jobId) {
    const result = await this.apiRequest(`/poi/status/${jobId}`);
    return result;
  }

  /**
   * Get PO Parser results
   */
  async getPOParserResults(jobId) {
    const result = await this.apiRequest(`/poi/download/${jobId}`);
    return result;
  }
}

// Singleton instance
let neverBounceInstance = null;

/**
 * Get NeverBounce service instance
 */
function getNeverBounceService() {
  if (!neverBounceInstance) {
    neverBounceInstance = new NeverBounceService();
  }
  return neverBounceInstance;
}

module.exports = {
  NeverBounceService,
  getNeverBounceService
};
