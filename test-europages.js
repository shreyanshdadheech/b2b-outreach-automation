#!/usr/bin/env node

require('dotenv').config();
const { chromium } = require('playwright');
const { sleep } = require('./src/utils/helpers');
const { extractEmails } = require('./src/validators/emailValidator');

/**
 * Check if email is a valid business email
 * Filters out tracking emails, system emails, etc.
 */
function isValidBusinessEmail(email) {
  const emailLower = email.toLowerCase();

  // Skip tracking/obviously fake emails
  const invalidPatterns = [
    '@example.com',
    '@sentry',
    '@wix',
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
    '.test@',
    /\d{10,}@/, // Emails with 10+ digits before @
    /^[a-f0-9]{32}@/i, // 32 char hex (likely hash)
    /^[a-f0-9]{64}@/i  // 64 char hex (likely hash)
  ];

  for (const pattern of invalidPatterns) {
    if (typeof pattern === 'string') {
      if (emailLower.includes(pattern)) {
        return false;
      }
    } else if (pattern instanceof RegExp) {
      if (pattern.test(emailLower)) {
        return false;
      }
    }
  }

  return true;
}

/**
 * More aggressive email extraction using multiple regex patterns
 */
function extractEmailsAggressive(text) {
  if (!text) return [];

  const emails = new Set();

  // Standard email pattern
  const standardPattern = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/gi;
  const matches = text.match(standardPattern) || [];
  matches.forEach(e => emails.add(e.toLowerCase()));

  // Pattern with "at" instead of @ (obfuscation)
  const atPattern = /[a-zA-Z0-9._%+-]+\s*(?:at|@)\s*[a-zA-Z0-9.-]+\s*(?:dot|\.|\.)\s*[a-zA-Z]{2,}/gi;
  const atMatches = text.match(atPattern) || [];
  atMatches.forEach(e => {
    // Convert "at" and "dot" back to proper format
    const cleaned = e.replace(/\s*(?:at|@)\s*/i, '@').replace(/\s*(?:dot|\.)\s*/i, '.');
    if (cleaned.includes('@') && cleaned.split('.').pop().length >= 2) {
      emails.add(cleaned.toLowerCase());
    }
  });

  // Pattern for emails in brackets or quotes
  const bracketPattern = /['"`<\[]([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})['"`>\]]/gi;
  const bracketMatches = text.match(bracketPattern) || [];
  bracketMatches.forEach(e => emails.add(e.toLowerCase()));

  // Pattern: email [at] domain dot com
  const spacedPattern = /[a-zA-Z0-9._%+-]+\s+\[\s*at\s*\]\s+[a-zA-Z0-9.-]+\s+\[\s*dot\s*\]\s+[a-zA-Z]+/gi;
  const spacedMatches = text.match(spacedPattern) || [];
  spacedMatches.forEach(e => {
    const cleaned = e.replace(/\s+\[\s*at\s*\]\s+/gi, '@').replace(/\s+\[\s*dot\s*\]\s+/gi, '.');
    emails.add(cleaned.toLowerCase());
  });

  return Array.from(emails);
}

/**
 * Standalone Europages test scraper
 */

async function testEuropages() {
  const browser = await chromium.launch({
    headless: false,
    slowMo: 100,
    args: [
      '--disable-blink-features=AutomationControlled',
      '--disable-dev-shm-usage',
      '--no-sandbox',
      '--disable-setuid-sandbox'
    ]
  });

  const context = await browser.newContext({
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    viewport: { width: 1920, height: 1080 },
    locale: 'en-GB',
    timezoneId: 'Europe/London'
  });

  const page = await context.newPage();

  // Anti-detection scripts
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'webdriver', { get: () => false });
    delete navigator.__proto__.webdriver;
    window.chrome = { runtime: {} };
  });

  const query = 'digital marketing agency';
  const searchUrl = `https://www.europages.co.uk/en/search?q=${encodeURIComponent(query)}`;

  console.log('🌐 Navigating to Europages...');
  console.log('🔍 Search query:', query);

  await page.goto(searchUrl, { timeout: 60000 });

  // Wait for page to be ready
  console.log('⏳ Waiting for page to load...');
  await sleep(5000);

  // Now try to extract companies - only get company profile pages, not product pages
  console.log('\n📋 Looking for company profile pages (not product pages)...');

  const links = [];
  const seenIds = new Set();

  try {
    const companyElements = await page.locator('a[href*="/en/company/"]').all();

    for (const el of companyElements) {
      try {
        const href = await el.getAttribute('href');
        // Only get company profile pages - exclude product pages
        if (href && href.includes('/en/company/') && !href.includes('/products/')) {
          // Extract unique company ID
          const match = href.match(/\/en\/company\/[^/]+-(\d+)/);
          if (match && !seenIds.has(match[1])) {
            seenIds.add(match[1]);
            const fullUrl = href.startsWith('http') ? href : `https://www.europages.co.uk${href}`;
            links.push(fullUrl);
          }
        }
      } catch (e) {}
    }
  } catch (e) {
    console.log('Error getting links:', e.message);
  }

  console.log(`\n📊 Found ${links.length} company profile links:`);
  for (const link of links) {
    console.log(`  - ${link}`);
  }

  if (links.length > 0) {
    // Test up to 5 companies
    const testCount = Math.min(links.length, 5);

    for (let i = 0; i < testCount; i++) {
      console.log(`\n${'='.repeat(60)}`);
      console.log(`📌 Company ${i + 1}/${testCount}: ${links[i]}`);
      console.log('='.repeat(60));

      const companyPage = await context.newPage();
      await companyPage.goto(links[i], { timeout: 30000 });
      await sleep(3000);

      // === DEBUG: Get page title ===
      try {
        const title = await companyPage.title();
        console.log(`📄 Page Title: ${title}`);
      } catch (e) {}

      // === DEBUG: Get company name ===
      try {
        const nameSelectors = ['h1', '.company-name', '[data-test="company-name"]', '.ep-company-name'];
        for (const selector of nameSelectors) {
          const nameEl = companyPage.locator(selector).first();
          if (await nameEl.count() > 0) {
            const text = (await companyPage.textContent()) || '';
            if (text && text.trim().length > 2) {
              console.log(`🏢 Company Name: ${text.trim()}`);
              break;
            }
          }
        }
      } catch (e) {
        console.log(`⚠️  Error getting company name: ${e.message}`);
      }

      // === DEBUG: Get website ===
      try {
        const websiteLink = companyPage.locator('a[href*="http"]:not([href*="europages"]):not([href*="facebook"]):not([href*="linkedin"]):not([href*="sentry"])').first();
        if (await websiteLink.count() > 0) {
          const href = await websiteLink.getAttribute('href');
          if (href && href.startsWith('http')) {
            console.log(`🌐 Website: ${href}`);
          }
        }
      } catch (e) {
        console.log(`⚠️  Error getting website: ${e.message}`);
      }

      // === DEBUG: Get phone ===
      try {
        const phoneSelectors = ['[data-test="phone"]', '.phone', 'a[href*="tel:"]', '.company-phone'];
        for (const selector of phoneSelectors) {
          const phoneEl = companyPage.locator(selector).first();
          if (await phoneEl.count() > 0) {
            const text = (await phoneEl.textContent()) || '';
            if (text && text.trim().length > 5) {
              console.log(`📞 Phone: ${text.trim()}`);
              break;
            }
          }
        }
      } catch (e) {
        console.log(`⚠️  Error getting phone: ${e.message}`);
      }

      // === DEBUG: Look for "Show email" button ===
      try {
        const showEmailButtons = companyPage.locator('button:has-text("email"), button:has-text("Email"), button:has-text("e-mail"), [data-test*="email"], .ep-show-email').all();
        const showEmailCount = await showEmailButtons.length;
        console.log(`  Found ${showEmailCount} potential email buttons`);

        if (showEmailCount > 0) {
          for (let j = 0; j < Math.min(showEmailCount, 3); j++) {
            try {
              const btnText = await showEmailButtons.nth(j).textContent();
              console.log(`    Button text: "${btnText}"`);

              // Try clicking the button
              await showEmailButtons.nth(j).click();
              await sleep(2000);

              // Check for newly revealed emails
              const newContent = await companyPage.textContent();
              const newEmails = extractEmailsAggressive(newContent).filter(e => isValidBusinessEmail(e));
              if (newEmails.length > 0) {
                console.log(`    📧 Emails revealed after click: ${newEmails.length}`);
                newEmails.forEach(e => console.log(`      - ${e}`));
              }
            } catch (e) {
              console.log(`    Error clicking button: ${e.message}`);
            }
          }
        }
      } catch (e) {
        console.log(`  ⚠️  Error checking email buttons: ${e.message}`);
      }

      // === DEBUG: Get emails - Multiple strategies ===
      console.log('\n🔍 Searching for emails...');

      const allEmails = new Set();

      // Strategy 1: mailto links
      try {
        const mailtoLinks = await companyPage.locator('a[href^="mailto:"]').all();
        console.log(`  Strategy 1: Found ${mailtoLinks.length} mailto links`);

        for (const link of mailtoLinks) {
          const href = await link.getAttribute('href');
          if (href) {
            const email = href.replace('mailto:', '').split('?')[0].trim();
            if (email && email.includes('@') && isValidBusinessEmail(email)) {
              allEmails.add(email);
              console.log(`    📧 Email (mailto): ${email}`);
            }
          }
        }
      } catch (e) {
        console.log(`  ⚠️  Error with mailto links: ${e.message}`);
      }

      // Strategy 2: Check common data attributes
      try {
        const dataAttrs = await companyPage.locator('[data-email], [data-email-address], [itemprop="email"], [property="email"]').all();
        console.log(`  Strategy 2: Found ${dataAttrs.length} data attribute elements`);

        for (const el of dataAttrs) {
          const text = await el.textContent() || '';
          const attr = await el.getAttribute('data-email') || await el.getAttribute('data-email-address') || '';
          const emails1 = extractEmailsAggressive(text + ' ' + attr);
          emails1.forEach(e => {
            if (isValidBusinessEmail(e)) {
              allEmails.add(e);
              console.log(`    📧 Email (data attr): ${e}`);
            }
          });
        }
      } catch (e) {
        console.log(`  ⚠️  Error with data attributes: ${e.message}`);
      }

      // Strategy 3: Check all text on page using aggressive extraction
      try {
        const pageText = await companyPage.textContent();
        const emails = extractEmailsAggressive(pageText);
        console.log(`  Strategy 3: Aggressive scan found ${emails.length} emails`);

        emails.forEach(e => {
          if (isValidBusinessEmail(e)) {
            allEmails.add(e);
          }
        });
      } catch (e) {
        console.log(`  ⚠️  Error with aggressive scan: ${e.message}`);
      }

      // Strategy 4: Check for emails in href attributes (tel:, mailto:, etc.)
      try {
        const allLinks = await companyPage.locator('a[href]').all();
        console.log(`  Strategy 4: Checking ${allLinks.length} links for email patterns`);

        for (const link of allLinks) {
          const href = await link.getAttribute('href') || '';
          const emails = extractEmailsAggressive(href);
          emails.forEach(e => {
            if (isValidBusinessEmail(e)) {
              allEmails.add(e);
            }
          });
        }
      } catch (e) {
        console.log(`  ⚠️  Error checking hrefs: ${e.message}`);
      }

      // Strategy 5: Check specifically in contact sections
      try {
        const contactSections = companyPage.locator('.contact, .contact-info, .vcard, .ep-contact, [data-test*="contact"]').all();
        console.log(`  Strategy 5: Found ${contactSections.length} contact sections`);

        for (const section of contactSections) {
          const text = await section.textContent();
          const emails = extractEmailsAggressive(text);
          emails.forEach(e => {
            if (isValidBusinessEmail(e)) {
              allEmails.add(e);
              console.log(`    📧 Email (contact section): ${e}`);
            }
          });
        }
      } catch (e) {
        console.log(`  ⚠️  Error with contact sections: ${e.message}`);
      }

      // Strategy 6: Get page HTML and search there
      try {
        const html = await companyPage.content();
        const emails = extractEmailsAggressive(html);
        console.log(`  Strategy 6: HTML scan found ${emails.length} emails`);

        emails.forEach(e => {
          if (isValidBusinessEmail(e) && !allEmails.has(e)) {
            allEmails.add(e);
          }
        });
      } catch (e) {
        console.log(`  ⚠️  Error with HTML scan: ${e.message}`);
      }

      // Final count
      const uniqueEmails = Array.from(allEmails);
      console.log(`\n📧 TOTAL unique emails found: ${uniqueEmails.length}`);
      if (uniqueEmails.length > 0) {
        uniqueEmails.forEach(email => console.log(`  - ${email}`));
      } else {
        console.log(`📧 No emails found on this page`);
      }

      await companyPage.close();
    }
  }

  console.log('\n✅ Test complete!');
  console.log('\n💡 Summary:');
  console.log('   - If emails are found, the scraper is working');
  console.log('   - If no emails, Europages might hide them behind interactions');
  console.log('   - Check the browser to see the actual page structure');

  await browser.close();
}

testEuropages().catch(console.error);
