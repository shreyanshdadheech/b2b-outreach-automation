/**
 * Shared Email Extraction Utilities
 * Used by both standalone scraper and Europages scraper
 */

/**
 * Extract emails from text using safe regex (no negative lookbehind)
 * @param {string} text - Text to extract emails from
 * @param {string} targetDomain - Optional domain to match against
 * @returns {string[]} Array of valid emails
 */
function extractEmailsFromText(text, targetDomain = null) {
  if (!text || typeof text !== 'string') return [];

  const emails = new Set();

  // Valid email TLDs (real email extensions, not file extensions)
  const validTLDs = [
    'com', 'org', 'net', 'edu', 'gov', 'mil', 'int',
    'co', 'io', 'ai', 'app', 'dev', 'tech', 'online',
    'biz', 'info', 'me', 'tv', 'us', 'uk', 'ca', 'au', 'de',
    'fr', 'es', 'it', 'nl', 'be', 'ch', 'at', 'dk', 'se', 'no',
    'fi', 'pl', 'cz', 'gr', 'ru', 'ua', 'jp', 'cn', 'in', 'br',
    'mx', 'ar', 'ae', 'sa', 'za', 'sg', 'hk', 'tw', 'kr', 'id',
    'my', 'th', 'vn', 'ph', 'il', 'tr', 'ie', 'pt', 'cl'
  ];

  // Build TLD pattern
  const tldPattern = validTLDs.join('|');

  // SAFE REGEX: No negative lookbehind - use word boundaries and filtering instead
  // This regex finds email patterns, then we filter them below
  const emailPattern = new RegExp(
    `\\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\\.(?:${tldPattern})\\b`,
    'gi'
  );

  const matches = text.match(emailPattern) || [];

  // Filter and deduplicate
  for (const email of matches) {
    const clean = email.toLowerCase().trim();

    // Basic email validation
    if (!clean.includes('@')) continue;

    const parts = clean.split('@');
    if (parts.length !== 2) continue;

    const [local, domain] = parts;

    // Local part validation
    if (local.length < 1 || local.length > 64) continue;

    // Domain validation
    if (domain.length < 4 || domain.length > 255) continue;
    if (!domain.includes('.')) continue;

    // Domain parts validation
    const domainParts = domain.split('.');
    if (domainParts.length < 2) continue;

    const tld = domainParts[domainParts.length - 1];
    if (tld.length < 2 || tld.length > 15) continue;

    // Check TLD is valid
    if (!validTLDs.includes(tld)) continue;

    // Skip file-like patterns - check for file extensions in the email
    if (clean.match(/\.(svg|woff|woff2|ttf|eot|otf|css|js|html?|jpg|jpeg|png|gif|pdf|ico|mp[3-4]|wav|zip|tar|gz)/i)) {
      continue;
    }

    // Skip if contains slashes or backslashes (file paths)
    if (clean.includes('/') || clean.includes('\\')) continue;

    // Skip if has too many consecutive dots (likely a file path)
    if (clean.match(/\.{2,}/)) {
      continue;
    }

    // Skip if local part starts/ends with dot
    if (local.startsWith('.') || local.endsWith('.')) {
      continue;
    }

    // Skip if has invalid characters in local part
    if (!local.match(/^[a-zA-Z0-9._%+-]+$/)) {
      continue;
    }

    // Domain matching check (if enabled)
    if (targetDomain) {
      if (!emailMatchesDomain(clean, targetDomain)) {
        continue;
      }
    }

    emails.add(clean);
  }

  return Array.from(emails);
}

/**
 * Check if email matches the target domain
 * @param {string} email - Email to check
 * @param {string} websiteUrl - Website URL to match against
 * @returns {boolean} True if email domain matches website domain OR is a free email provider
 */
function emailMatchesDomain(email, websiteUrl) {
  if (!email) return true; // If no website, accept all emails

  const emailDomain = email.split('@')[1]?.toLowerCase();
  if (!emailDomain) return false;

  // Free email providers - these are always valid even if domain doesn't match
  const freeEmailProviders = [
    'gmail.com', 'googlemail.com',
    'outlook.com', 'hotmail.com', 'live.com', 'msn.com',
    'yahoo.com', 'yahoo.co.uk', 'yahoo.in',
    'proton.me', 'protonmail.com',
    'icloud.com', 'me.com',
    'aol.com',
    'mail.com',
    'zoho.com',
    'yandex.com',
    'gmx.com', 'gmx.net',
    'inbox.com',
    'fastmail.com'
  ];

  // Always accept free email providers
  if (freeEmailProviders.includes(emailDomain)) {
    return true;
  }

  // If no website provided, accept all emails
  if (!websiteUrl) return true;

  try {
    const websiteDomain = new URL(websiteUrl).hostname.toLowerCase();
    if (!websiteDomain) return true;

    // Exact match
    if (emailDomain === websiteDomain) return true;

    // Check if email domain ends with website domain (subdomain case)
    if (emailDomain.endsWith('.' + websiteDomain)) return true;

    // Check if website domain ends with email domain (www.example.com vs example.com)
    if (websiteDomain.endsWith('.' + emailDomain)) return true;

    // Match main domain parts (e.g., mail.example.com and www.example.com)
    const emailParts = emailDomain.split('.');
    const siteParts = websiteDomain.split('.');

    // Get the last 2 parts for comparison (e.g., ['example', 'com'])
    if (emailParts.length >= 2 && siteParts.length >= 2) {
      const emailMain = emailParts.slice(-2).join('.');
      const siteMain = siteParts.slice(-2).join('.');
      if (emailMain === siteMain) return true;
    }

    // Domain doesn't match
    return false;
  } catch (error) {
    return true; // On error, accept the email
  }
}

/**
 * Check if email is a generic business email
 * @param {string} email - Email to check
 * @returns {object} { generic: boolean, reason?: string }
 */
function isGenericEmail(email) {
  const genericPrefixes = [
   'jobs', 'careers','hr','recruitment',
    'marketing', 'promo'
  ];

  const invalidPatterns = [
    '@example.com',
    '@sentry',
    '@wix',
    '@wixpress.com',
    'noreply',
    'no-reply',
    'no_reply',
    'donotreply',
    'do-not-reply',
    'unsubscribe',
    'notifications@',
    'alerts@',
    'mailer@',
    'bounce@',
    '@localhost',
    '@test.',
    '.test@'
  ];

  const emailLower = email.toLowerCase();
  const prefix = emailLower.split('@')[0];

  // Check generic prefixes
  for (const generic of genericPrefixes) {
    if (prefix === generic || prefix.startsWith(generic + '.')) {
      return { generic: true, reason: `generic prefix: ${generic}` };
    }
  }

  // Check invalid patterns
  for (const pattern of invalidPatterns) {
    if (emailLower.includes(pattern)) {
      return { generic: true, reason: `invalid pattern: ${pattern}` };
    }
  }

  // Check for hash-like emails
  if (/^[a-f0-9]{32}@/i.test(emailLower) || /^[a-f0-9]{64}@/i.test(emailLower)) {
    return { generic: true, reason: 'hash-like email' };
  }

  // Check for too many digits
  if (/\d{10,}@/.test(emailLower)) {
    return { generic: true, reason: 'too many digits' };
  }

  return { generic: false };
}

/**
 * Scrape emails from a page with multiple strategies
 * PRIORITIZES mailto links over text extraction to avoid concatenation bugs
 * @param {Page} page - Playwright page object
 * @param {string} url - URL of the page
 * @param {object} options - Options
 * @returns {Promise<{emails: string[], generics: string[]}>}
 */
async function scrapeEmailsFromPage(page, url, options = {}) {
  const {
    clickRevealButtons = true,
    waitForContent = true,
    targetDomain = null
  } = options;

  const foundEmails = new Set();
  const genericEmails = [];

  try {
    // Navigate to page
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });

    // Wait for dynamic content
    if (waitForContent) {
      await page.waitForTimeout(2000);
    }

    // Try to click reveal buttons (common on Europages, etc)
    if (clickRevealButtons) {
      const revealSelectors = [
        'button:has-text("View")',
        'button:has-text("Show")',
        'button:has-text("Contact")',
        'button:has-text("Email")',
        'button:has-text("Reveal")',
        '[data-test*="reveal"]',
        '[data-test*="show"]',
        '[data-test*="contact"]',
        '.ep-show-contact',
        '.vcard-show',
        '.contact-reveal'
      ];

      for (const selector of revealSelectors) {
        try {
          const button = page.locator(selector).first();
          if (await button.count() > 0) {
            await button.click({ timeout: 2000 }).catch(() => {});
            await page.waitForTimeout(1000);
          }
        } catch (e) {
          // Continue to next selector
        }
      }
    }

    // STRATEGY 1: Extract from mailto links (MOST RELIABLE - avoids text concatenation)
    try {
      const mailtoLinks = await page.locator('a[href^="mailto:"]').all();

      for (const link of mailtoLinks) {
        try {
          const href = await link.getAttribute('href');
          if (href) {
            // Extract email from mailto:href, remove query params
            const email = href.replace('mailto:', '').split('?')[0].trim().toLowerCase();
            if (email && email.includes('@') && email.indexOf('@') < email.length - 1) {
              // Validate basic email format - must have local part and domain with dot
              const parts = email.split('@');
              if (parts.length === 2 && parts[0].length > 0 && parts[1].includes('.')) {
                // Additional validation: local part should not contain spaces or weird characters
                if (/^[a-zA-Z0-9._%+-]+$/.test(parts[0])) {
                  foundEmails.add(email);
                }
              }
            }
          }
        } catch (e) {
          // Continue
        }
      }
    } catch (e) {
      // Ignore mailto extraction errors
    }

    // STRATEGY 2: If no emails from mailto, try text extraction with stricter validation
    if (foundEmails.size === 0) {
      const pageText = await page.locator('body').textContent() || '';

      // Extract emails with domain matching
      const extractedEmails = extractEmailsFromText(pageText, targetDomain);

      // Classify emails from text (more likely to have issues)
      for (const email of extractedEmails) {
        const check = isGenericEmail(email);

        if (check.generic) {
          genericEmails.push({ email, reason: check.reason });
        } else {
          // Additional check: email should not contain common concatenation artifacts
          // e.g., "viernescontactojuan@" suggests two words concatenated
          const localPart = email.split('@')[0];
          if (localPart.length > 50) {
            // Local part too long - likely concatenation error
            genericEmails.push({ email, reason: 'local part too long (likely concatenation)' });
          } else if (!/[a-zA-Z]{2,}/.test(localPart)) {
            // Local part should have at least 2 letters
            genericEmails.push({ email, reason: 'no letters in local part' });
          } else {
            foundEmails.add(email);
          }
        }
      }
    }

  } catch (error) {
    console.log(`      ⚠️  Error scraping page: ${error.message}`);
  }

  return {
    emails: Array.from(foundEmails),
    generics: genericEmails
  };
}

/**
 * Scrape emails from a website (with crawling)
 * @param {Browser} browser - Playwright browser object
 * @param {string} url - Website URL
 * @param {object} options - Options
 * @returns {Promise<{emails: string[], generics: string[]}>}
 */
async function scrapeWebsiteEmails(browser, url, options = {}) {
  const {
    maxPages = 5,
    targetDomain = null
  } = options;

  const allEmails = new Set();
  const allGenerics = [];

  const context = await browser.newContext({
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
  });

  const page = await context.newPage();
  page.setDefaultTimeout(30000);

  try {
    // Scrape main page
    console.log(`      🔍 Scraping: ${url}`);
    const result = await scrapeEmailsFromPage(page, url, {
      clickRevealButtons: true,
      waitForContent: true,
      targetDomain: targetDomain || url
    });

    result.emails.forEach(e => allEmails.add(e));
    allGenerics.push(...result.generics);

    console.log(`         📧 Found ${result.emails.length} valid, ${result.generics.length} generic`);

    // Extract links to crawl
    const links = new Set();

    try {
      const linkElements = await page.locator('a[href]').all();

      for (const el of linkElements) {
        try {
          const href = await el.getAttribute('href');
          if (!href) continue;

          let absoluteUrl;
          try {
            absoluteUrl = new URL(href, url).href;
          } catch {
            continue;
          }

          const baseDomain = new URL(url).hostname;
          const linkDomain = new URL(absoluteUrl).hostname;

          if (linkDomain === baseDomain || linkDomain.endsWith('.' + baseDomain)) {
            if (!absoluteUrl.match(/\.(pdf|jpg|jpeg|png|gif|svg|zip|css|js|json|xml)$/i) &&
                !absoluteUrl.includes('#') &&
                !absoluteUrl.includes('/api/')) {
              links.add(absoluteUrl);
            }
          }
        } catch (e) {
          continue;
        }
      }
    } catch (e) {
      // Ignore link extraction errors
    }

    // Crawl additional pages (contact, about pages first)
    const priorityPages = Array.from(links).filter(l =>
      l.match(/\/contact/i) ||
      l.match(/\/about/i) ||
      l.match(/\/team/i) ||
      l.match(/\/reach/i)
    ).slice(0, 3);

    const otherPages = Array.from(links).filter(l =>
      !priorityPages.includes(l)
    ).slice(0, maxPages - 1);

    const pagesToScrape = [...priorityPages, ...otherPages];

    for (let i = 0; i < pagesToScrape.length; i++) {
      const link = pagesToScrape[i];
      console.log(`      🔍 Crawling (${i + 2}/${pagesToScrape.length + 1}): ${link}`);

      const crawlResult = await scrapeEmailsFromPage(page, link, {
        clickRevealButtons: true,
        waitForContent: true,
        targetDomain: targetDomain || url
      });

      crawlResult.emails.forEach(e => {
        if (!allEmails.has(e)) {
          console.log(`         ✅ New: ${e}`);
          allEmails.add(e);
        }
      });

      allGenerics.push(...crawlResult.generics);

      await page.waitForTimeout(500);
    }

  } catch (error) {
    console.log(`      ⚠️  Error: ${error.message}`);
  } finally {
    await context.close();
  }

  return {
    emails: Array.from(allEmails),
    generics: allGenerics
  };
}

/**
 * Scrape company details from a webpage (about/contact pages)
 * @param {Browser} browser - Playwright browser object
 * @param {string} url - Website URL
 * @returns {Promise<object>} Company details
 */
async function scrapeCompanyDetails(browser, url) {
  const context = await browser.newContext({
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
  });

  const page = await context.newPage();
  page.setDefaultTimeout(15000);

  const details = {
    description: null,
    industry: null,
    size: null,
    location: null,
    founded: null
  };

  try {
    // Try to find about page first
    const baseUrl = url.replace(/\/$/, '');

    // Try common about/contact page URLs
    const aboutUrls = [
      `${baseUrl}/about`,
      `${baseUrl}/about-us`,
      `${baseUrl}/company`,
      `${baseUrl}/contact`
    ];

    // First try the main page
    await page.goto(url, { waitUntil: 'domcontentloaded' }).catch(() => {});

    // Extract details from main page
    const mainPageText = await page.content();
    details.description = extractDescription(mainPageText);
    details.location = extractLocation(mainPageText);
    details.industry = extractIndustry(mainPageText);

    // Now try about page for more details
    for (const tryUrl of aboutUrls) {
      try {
        const response = await context.request().get(tryUrl);
        if (response.status() === 200) {
          await page.goto(tryUrl, { waitUntil: 'domcontentloaded' });
          const aboutText = await page.content();

          if (!details.description || details.description.length < 50) {
            details.description = extractDescription(aboutText);
          }
          if (!details.industry) {
            details.industry = extractIndustry(aboutText);
          }

          // Look for company size indicators
          const sizeMatch = aboutText.match(/(\d+|\d+,\d+)\s*(employees?|staff|team members?|people)/i);
          if (sizeMatch) {
            const sizeNum = parseInt(sizeMatch[1].replace(',', ''));
            if (sizeNum < 50) details.size = '1-50';
            else if (sizeNum < 200) details.size = '50-200';
            else if (sizeNum < 500) details.size = '200-500';
            else details.size = '500+';
          }

          // Look for founding year
          const foundedMatch = aboutText.match(/(?:founded|established|since|est\.?)\s*(\d{4})/i);
          if (foundedMatch) {
            details.founded = foundedMatch[1];
          }

          break; // Found info, stop looking
        }
      } catch (e) {
        continue;
      }
    }

  } catch (error) {
    // Continue with whatever we found
  } finally {
    await context.close();
  }

  return details;
}

/**
 * Extract company description from text
 */
function extractDescription(text) {
  // Try to find a paragraph that describes the company
  const sentences = text.split(/[.!?]+/);

  for (const sentence of sentences) {
    const clean = sentence.trim();
    // Look for descriptive sentences with company-related keywords
    if (clean.length > 50 && clean.length < 500 &&
        (clean.match(/we|our|provides|offers|specializes?|delivers/i) ||
         clean.match(/company|business|service|solution|technology/i))) {
      return clean.substring(0, 500); // Limit to 500 chars
    }
  }
  return null;
}

/**
 * Extract location from text
 */
function extractLocation(text) {
  // Look for city, country patterns
  const locationMatch = text.match(/(?:based in|located in|office in)\s+([A-Z][a-z]+(?:,\s+[A-Z][a-z]+)?(?:\s+\(?:(?:US|United Kingdom|UK|Germany|France))\)?)/i);
  if (locationMatch) {
    return locationMatch[1].trim();
  }
  return null;
}

/**
 * Extract industry from text
 */
function extractIndustry(text) {
  const industries = [
    'Technology', 'Software', 'Manufacturing', 'Consulting', 'Services',
    'Healthcare', 'Finance', 'Retail', 'Education', 'Logistics', 'Construction'
  ];

  const lowerText = text.toLowerCase();
  for (const industry of industries) {
    if (lowerText.includes(industry.toLowerCase())) {
      return industry;
    }
  }
  return null;
}

module.exports = {
  extractEmailsFromText,
  emailMatchesDomain,
  isGenericEmail,
  scrapeEmailsFromPage,
  scrapeWebsiteEmails,
  scrapeCompanyDetails
};
