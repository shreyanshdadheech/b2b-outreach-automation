const dns = require('dns').promises;
const { whois } = require('whois');
const fs = require('fs');

/**
 * Email Validator for Lead Qualification
 * Checks domain health, MX records, and other signals
 */

// Cache for validation results to avoid repeated checks
const validationCache = new Map();
const CACHE_TTL = 24 * 60 * 60 * 1000; // 24 hours

/**
 * Extract domain from email
 */
function extractDomain(email) {
  if (!email || typeof email !== 'string') return null;
  const match = email.toLowerCase().trim().match(/@([^@\s]+)$/);
  return match ? match[1] : null;
}

/**
 * Extract domain from URL
 */
function extractDomainFromUrl(url) {
  try {
    const urlObj = new URL(url);
    return urlObj.hostname;
  } catch {
    return null;
  }
}

/**
 * Check if domain has valid MX records
 */
async function checkMXRecords(domain) {
  if (!domain) return { valid: false, reason: 'No domain provided' };

  try {
    const mxRecords = await dns.resolveMx(domain);

    if (!mxRecords || mxRecords.length === 0) {
      return { valid: false, reason: 'No MX records found' };
    }

    // Check if MX records point to legitimate mail servers
    const hasValidMX = mxRecords.some(mx => {
      const exchange = mx.exchange.toLowerCase();
      // Exclude obviously problematic patterns
      if (exchange.includes('spam') || exchange.includes('bounceme')) {
        return false;
      }
      return true;
    });

    if (!hasValidMX) {
      return { valid: false, reason: 'MX records look suspicious' };
    }

    return {
      valid: true,
      mxCount: mxRecords.length,
      mxRecords: mxRecords.slice(0, 3).map(mx => mx.exchange)
    };
  } catch (error) {
    return { valid: false, reason: `MX lookup failed: ${error.code}` };
  }
}

/**
 * Check if domain exists (has A or CNAME record)
 */
async function checkDomainExists(domain) {
  if (!domain) return { valid: false, reason: 'No domain provided' };

  try {
    // Try A record first
    await dns.resolve(domain, 'A');
    return { valid: true, reason: 'A record found' };
  } catch {
    try {
      // Try CNAME if A record fails
      await dns.resolve(domain, 'CNAME');
      return { valid: true, reason: 'CNAME record found' };
    } catch {
      return { valid: false, reason: 'No A or CNAME record found' };
    }
  }
}

/**
 * Check domain age via whois
 */
async function checkDomainAge(domain) {
  if (!domain) return { valid: false, age: null };

  const cacheKey = `whois:${domain}`;
  const cached = validationCache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
    return cached.data;
  }

  try {
    const data = await whois(domain);
    const result = { valid: true, age: null };

    // Parse creation date from whois response
    const patterns = [
      /Creation Date:\s*(.+)/i,
      /Created:\s*(.+)/i,
      /Registered:\s*(.+)/i,
      /created:\s*(.+)/i
    ];

    for (const pattern of patterns) {
      const match = data.match(pattern);
      if (match) {
        const createdDate = new Date(match[1].trim());
        if (!isNaN(createdDate)) {
          const ageInYears = (Date.now() - createdDate) / (1000 * 60 * 60 * 24 * 365);
          result.age = Math.round(ageInYears * 10) / 10;
          break;
        }
      }
    }

    // Cache result
    validationCache.set(cacheKey, { data: result, timestamp: Date.now() });
    return result;
  } catch (error) {
    return { valid: false, age: null, reason: error.message };
  }
}

/**
 * Check if email is from free provider (less valuable)
 */
function isFreeEmailProvider(domain) {
  const freeProviders = [
    'gmail.com', 'yahoo.com', 'hotmail.com', 'outlook.com',
    'live.com', 'aol.com', 'icloud.com', 'protonmail.com',
    'yandex.com', 'mail.ru', 'rediffmail.com'
  ];
  return freeProviders.includes(domain.toLowerCase());
}

/**
 * Basic email format validation
 */
function validateEmailFormat(email) {
  if (!email || typeof email !== 'string') {
    return { valid: false, reason: 'Email is missing' };
  }

  const trimmed = email.trim().toLowerCase();

  // Basic regex for email validation
  const emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
  if (!emailRegex.test(trimmed)) {
    return { valid: false, reason: 'Invalid email format' };
  }

  return { valid: true, email: trimmed };
}

/**
 * Check if domain/website is worth scraping
 * Combines multiple signals for lead qualification
 */
async function qualifyDomain(domain, options = {}) {
  const {
    checkMX = true,
    checkDomainExists: doDomainCheck = true,  // Renamed to avoid shadowing function name
    checkAge = true,
    minAge = 1, // Minimum domain age in years
    allowFreeProviders = false
  } = options;

  if (!domain) {
    return {
      qualified: false,
      score: 0,
      reasons: ['No domain provided']
    };
  }

  const cacheKey = `qualify:${domain}:${JSON.stringify(options)}`;
  const cached = validationCache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
    return cached.data;
  }

  const score = { total: 0, max: 100 };
  const reasons = [];
  const signals = {};

  // Check for free email provider
  const isFree = isFreeEmailProvider(domain);
  signals.isFreeProvider = isFree;

  if (isFree) {
    if (!allowFreeProviders) {
      reasons.push('Free email provider (less valuable)');
      score.total += 10; // Still give some points
    } else {
      score.total += 30;
    }
  } else {
    score.total += 40; // Business domain gets good score
  }

  // Check domain exists (A or CNAME record) - basic DNS check
  if (doDomainCheck && !isFree) {
    const domainCheck = await checkDomainExists(domain);
    signals.domainCheck = domainCheck;

    if (!domainCheck.valid) {
      reasons.push(`Domain does not exist: ${domainCheck.reason}`);
      score.max += 20;
    } else {
      score.total += 20;
      score.max += 20;
    }
  }

  // Check MX records
  if (checkMX && !isFree) {
    const mxCheck = await checkMXRecords(domain);
    signals.mxCheck = mxCheck;

    if (mxCheck.valid) {
      score.total += 30;
      score.max += 30;
    } else {
      reasons.push(`MX check failed: ${mxCheck.reason}`);
      score.max += 30;
    }
  }

  // Check domain age
  if (checkAge && !isFree) {
    const ageCheck = await checkDomainAge(domain);
    signals.ageCheck = ageCheck;

    if (ageCheck.age !== null) {
      score.max += 30;
      if (ageCheck.age >= minAge) {
        // Bonus for older domains
        const ageBonus = Math.min(30, ageCheck.age * 5);
        score.total += ageBonus;
      } else {
        reasons.push(`Domain too young: ${ageCheck.age} years`);
        score.total += 10;
      }
    }
  }

  const qualified = score.total >= (score.max * 0.5); // At least 50% score

  const result = {
    qualified,
    score: score.total,
    maxScore: score.max,
    reasons,
    signals
  };

  // Cache result
  validationCache.set(cacheKey, { data: result, timestamp: Date.now() });
  return result;
}

/**
 * Validate complete email lead data
 */
async function validateEmailLead(leadData, options = {}) {
  const issues = [];
  const warnings = [];

  // Validate email format
  const emailValidation = validateEmailFormat(leadData.email);
  if (!emailValidation.valid) {
    issues.push(emailValidation.reason);
    return { valid: false, issues, warnings };
  }

  const domain = extractDomain(leadData.email);

  // Qualify domain
  const qualification = await qualifyDomain(domain, options);

  if (!qualification.qualified) {
    issues.push(...qualification.reasons);
  } else if (qualification.reasons.length > 0) {
    warnings.push(...qualification.reasons);
  }

  // Validate company name
  if (!leadData.companyName || leadData.companyName.trim().length < 2) {
    issues.push('Company name missing or too short');
  }

  // Validate website
  if (leadData.website) {
    try {
      new URL(leadData.website);
    } catch {
      warnings.push('Website URL format is invalid');
    }
  }

  return {
    valid: issues.length === 0,
    issues,
    warnings,
    qualification
  };
}

/**
 * Extract emails from text (for scraping)
 */
function extractEmails(text) {
  if (!text) return [];

  const emailRegex = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/gi;
  const matches = text.match(emailRegex) || [];

  // Deduplicate and clean
  return [...new Set(matches.map(e => e.trim().toLowerCase()))];
}

/**
 * Clear validation cache
 */
function clearCache() {
  validationCache.clear();
}

module.exports = {
  extractDomain,
  extractDomainFromUrl,
  checkMXRecords,
  checkDomainExists,
  checkDomainAge,
  isFreeEmailProvider,
  validateEmailFormat,
  qualifyDomain,
  validateEmailLead,
  extractEmails,
  clearCache
};
