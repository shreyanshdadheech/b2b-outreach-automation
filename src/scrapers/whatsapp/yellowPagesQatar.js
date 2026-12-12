const { chromium } = require('playwright');

// Import utilities
const { checkPhoneNumberExists, insertLead, updateLeadStatus } = require('../../db/supabase.js');
const { processPhoneNumber } = require('../../validators/phoneValidator.js');
const { validateBusinessData } = require('../../validators/businessValidator.js');
const { createWhatsAppLink, randomDelay, sleep } = require('../../utils/helpers.js');
const { performHumanLikeActions, handleCloudflare } = require('../../utils/antiDetection.js');
const { appendToSheet } = require('../../utils/googleSheets.js');

// Import config
const sourcesConfig = require('../../config/sources.config.json');
const messagesConfig = require('../../config/messages.config.json');

/**
 * YellowPages Qatar Scraper
 * Scrapes business leads from yellowpages.qa
 *
 * Navigation Flow (from Playwright script):
 * 1. Click category menu (#better div)
 * 2. Filter by category text
 * 3. Click specific category link
 * 4. Extract phone numbers, business names, websites
 * 5. Handle pagination (next ›, last »)
 */
class YellowPagesQatarScraper {
  constructor(options = {}) {
    this.source = sourcesConfig.sources.yellowpagesqatar;
    this.messages = messagesConfig.whatsappMessages;
    this.maxCompanies = options.maxCompanies || this.source.maxCompanies;
    this.categories = options.categories || null;
    this.browser = null;
    this.context = null;
    this.sheetData = [];
    this.stats = {
      scraped: 0,
      inserted: 0,
      validated: 0,
      rejected: 0,
      skipped: 0
    };

    // Pagination tracking
    this.paginationFile = './src/config/yellowPagesQatar_pagination.json';

    // ICP Categories for Qatar
    this.icpCategories = [
      { name: 'Dentists & Dental Clinics', group: 'Medical & Dentistry' },
      { name: 'Doctors & Clinics', group: 'Medical & Dentistry' },
      { name: 'Hospitals', group: 'Medical & Dentistry' },
      { name: 'Medical Centres', group: 'Medical & Dentistry' },
      { name: 'Real Estate', group: 'Property & Real Estate' },
      { name: 'Real Estate Agents', group: 'Property & Real Estate' },
      { name: 'Accountants & Auditors', group: 'Professional & B2B Services' },
      { name: 'Lawyers & Legal Consultants', group: 'Professional & B2B Services' },
      { name: 'Consultants', group: 'Professional & B2B Services' },
      { name: 'Business Services', group: 'Professional & B2B Services' },
      { name: 'Computer Services', group: 'Technology & Software' },
      { name: 'Information Technology', group: 'Technology & Software' },
    ];
  }

  async init() {
    this.browser = await chromium.launch({
      headless: false,
      args: [
        '--disable-blink-features=AutomationControlled',
        '--disable-dev-shm-usage',
        '--no-sandbox',
        '--disable-setuid-sandbox'
      ]
    });

    this.context = await this.browser.newContext({
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      viewport: { width: 1920, height: 1080 },
      locale: 'en-QA',
      timezoneId: 'Asia/Qatar'
    });

    // Enhanced navigator mocking
    await this.context.addInitScript(() => {
      Object.defineProperty(navigator, 'platform', {
        get: () => 'MacIntel'
      });

      Object.defineProperty(navigator, 'hardwareConcurrency', {
        get: () => 8
      });

      Object.defineProperty(navigator, 'deviceMemory', {
        get: () => 8
      });

      // Mock chrome object
      window.chrome = {
        runtime: {}
      };

      // BLOCK NOTIFICATION POPUPS
      Object.defineProperty(Notification, 'permission', {
        get: () => 'denied'
      });

      Notification.requestPermission = () => Promise.resolve('denied');

      const originalQuery = window.navigator.permissions.query;
      window.navigator.permissions.query = (parameters) => (
        parameters.name === 'notifications' ?
          Promise.resolve({ state: 'denied' }) :
          originalQuery(parameters)
      );

      // Remove automation indicators
      delete navigator.__proto__.webdriver;
    });
  }

  /**
   * Load/save pagination state
   */
  async loadPaginationState() {
    try {
      const fs = require('fs');
      if (fs.existsSync(this.paginationFile)) {
        const data = fs.readFileSync(this.paginationFile, 'utf8');
        return JSON.parse(data);
      }
    } catch (e) {
      console.log('⚠️  Could not load pagination state:', e.message);
    }
    return {};
  }

  async savePaginationState(state) {
    try {
      const fs = require('fs');
      const data = JSON.stringify(state, null, 2);
      fs.writeFileSync(this.paginationFile, data, 'utf8');
    } catch (e) {
      console.log('⚠️  Could not save pagination state:', e.message);
    }
  }

  /**
   * Process and validate a single lead
   */
  async processLead(rawData) {
    // 1. Normalize phone number (Qatar format +974)
    const phoneResult = this.processPhoneNumber(rawData.phoneNumber);
    if (!phoneResult.valid) {
      console.log(`      ❌ Phone validation failed: ${phoneResult.reason}`);
      return {
        success: false,
        reason: `Invalid phone: ${phoneResult.reason}`
      };
    }
    console.log(`      ✅ Phone normalized: ${phoneResult.normalized}`);

    // 2. Check if exists in Supabase
    const exists = await checkPhoneNumberExists(phoneResult.normalized);
    if (exists) {
      this.stats.skipped++;
      return {
        success: false,
        reason: 'Already exists in database'
      };
    }

    // 3. Get category group and messages
    const categoryGroup = rawData.categoryGroup || 'Professional & B2B Services';
    const firstMessage = this.messages.categories[categoryGroup] || this.messages.categories['Professional & B2B Services'];
    const followUp1Message = this.messages.followUps['1'];
    const followUp2Message = this.messages.followUps['2'];

    // 4. Create WhatsApp links
    const whatsappLink = createWhatsAppLink(phoneResult.normalized, firstMessage);
    const followUp1 = createWhatsAppLink(phoneResult.normalized, followUp1Message);
    const followUp2 = createWhatsAppLink(phoneResult.normalized, followUp2Message);

    // 5. Prepare lead data - matching insertLead expectations
    const leadData = {
      companyName: rawData.companyName,
      phoneNumber: phoneResult.normalized,
      category: categoryGroup,
      website: rawData.website || null,
      listLink: rawData.listLink,
      whatsappLink: whatsappLink,
      followUp1: followUp1,
      followUp2: followUp2
    };

    // 6. Validate business data
    const validation = validateBusinessData(leadData);
    if (!validation.valid) {
      this.stats.rejected++;
      return {
        success: true,
        validated: false,
        reason: validation.reasons ? validation.reasons.join(', ') : 'Validation failed'
      };
    }

    // 7. Insert into Supabase
    const insertSuccess = await insertLead(leadData);
    if (!insertSuccess) {
      console.log(`      ❌ Insert failed: Database error`);
      return {
        success: false,
        reason: 'Database insert failed'
      };
    }
    console.log(`      ✅ Inserted into Supabase`);

    this.stats.inserted++;
    this.stats.validated++;

    // 8. Add to sheet data (array format to match other scrapers)
    this.sheetData.push([
      leadData.companyName,
      leadData.phoneNumber,
      leadData.whatsappLink,
      leadData.category,
      leadData.followUp1,
      leadData.followUp2,
      leadData.listLink
    ]);

    return {
      success: true,
      validated: true,
      reason: null
    };
  }

  /**
   * Process phone number for Qatar (+974)
   */
  processPhoneNumber(phone) {
    if (!phone || typeof phone !== 'string') {
      return { valid: false, reason: 'Phone is missing' };
    }

    // Remove ALL whitespace first
    let cleaned = phone.trim().replace(/\s+/g, '');

    // Remove other special chars except +
    cleaned = cleaned.replace(/[\-\(\)]/g, '');

    // If has +974, extract and validate digits
    if (cleaned.includes('+974')) {
      // Qatar phone numbers typically have 8 digits after +974
      const match = cleaned.match(/\+974(\d{8})/);
      if (match) {
        return {
          normalized: `+974${match[1]}`,
          valid: true,
          reason: null
        };
      }
    }

    // If no +974 but has digits, add it
    if (!cleaned.includes('+974')) {
      const digitsOnly = cleaned.replace(/\D/g, '');
      // Qatar phone numbers are 8 digits
      if (digitsOnly.length === 8) {
        return {
          normalized: `+974${digitsOnly}`,
          valid: true,
          reason: null
        };
      }
    }

    return { valid: false, reason: 'Invalid Qatar phone format' };
  }

  /**
   * Extract business data from listing card
   * Cards use .search-result-tbl structure
   * Phone numbers are visible text (no clicking needed)
   */
  async extractFromListingCard(card) {
    try {
      // Get company name from listing content
      let companyName = 'Unknown';
      try {
        // Try to find company name in the listing content
        const nameElement = card.locator('.listing-content h2, .listing-content h3, .listing-content .company-name').first();
        if (await nameElement.count() > 0) {
          const name = await nameElement.textContent();
          if (name && name.trim().length > 0) {
            companyName = name.trim();
          }
        }

        // Fallback: get from card text and filter out phone numbers
        if (companyName === 'Unknown') {
          const cardText = await card.textContent();
          const lines = cardText.split('\n').map(line => line.trim()).filter(line => line.length > 0);

          // Look for the first line that doesn't look like a phone number or "Is this your business?"
          for (const line of lines) {
            if (!line.match(/^\d{11}$/) && !line.match(/^974\d{8}$/) && !line.match(/^\d{4}\s?\d{4}$/) && !line.match(/^Is/)) {
              companyName = line;
              break;
            }
          }

          // Use first non-empty line as fallback
          if (companyName === 'Unknown' && lines.length > 0) {
            companyName = lines[0];
          }
        }
      } catch (e) {
        console.log(`      ⚠️  Could not extract company name: ${e.message}`);
      }

      // Get phone number - visible text in format "97444932888" or "4486 4088"
      let phoneNumber = null;
      try {
        const cardText = await card.textContent();

        // Try multiple phone patterns
        // Pattern 1: 974XXXXXXXX (11 digits with country code)
        let phoneMatch = cardText.match(/974(\d{8})/);
        if (phoneMatch) {
          phoneNumber = phoneMatch[1]; // Just the 8 digits
          console.log(`      🔍 Phone found (with 974): ${phoneNumber}`);
        } else {
          // Pattern 2: XXXX XXXX or XXXXXXXX (8 digits)
          phoneMatch = cardText.match(/(\d{4}\s?\d{4})/);
          if (phoneMatch) {
            phoneNumber = phoneMatch[1].replace(/\s/g, '');
            console.log(`      🔍 Phone found (8 digits): ${phoneNumber}`);
          } else {
            console.log(`      🔍 No phone pattern found in card`);
          }
        }
      } catch (e) {
        console.log(`      ⚠️  Could not extract phone: ${e.message}`);
      }

      // Get website link if present
      let website = null;
      try {
        const link = card.locator('a[href*="http"]').first();
        if (await link.count() > 0) {
          const href = await link.getAttribute('href');
          if (href && href.startsWith('http') && !href.includes('yellowpages.qa')) {
            website = href;
          }
        }
      } catch (e) {
        // Ignore
      }

      return {
        companyName,
        phoneNumber,
        website
      };
    } catch (e) {
      console.log('    ⚠️  Extraction error:', e.message);
      return {
        companyName: 'Unknown',
        phoneNumber: null,
        website: null
      };
    }
  }

  /**
   * Navigate to a specific category
   */
  async navigateToCategory(page, category) {
    console.log(`\n📂 Navigating to: ${category.name}`);

    try {
      // Step 1: Go to homepage
      console.log('  1️⃣  Going to homepage...');
      await page.goto(this.source.baseUrl, {
        waitUntil: 'domcontentloaded',
        timeout: 60000
      });
      console.log('  ✅ Homepage loaded');

      // Wait for page to stabilize
      await sleep(randomDelay(2000, 3000));

      // Step 2: Click on category menu
      console.log(`  2️⃣  Looking for category menu...`);
      const categoryMenu = page.locator('#better div').first();
      const menuCount = await categoryMenu.count();
      console.log(`  🔍 Category menu count: ${menuCount}`);

      if (menuCount > 0) {
        console.log('  ✅ Clicking category menu...');
        await categoryMenu.click();
        await sleep(randomDelay(1000, 1500));
      }

      // Step 3: Look for the specific category link
      console.log(`  3️⃣  Looking for category: "${category.name}"...`);
      const categoryLink = page.locator('a').filter({ hasText: category.name }).first();
      const categoryCount = await categoryLink.count();
      console.log(`  🔍 Category link count: ${categoryCount}`);

      if (categoryCount > 0) {
        console.log('  ✅ Clicking category link...');
        await categoryLink.click();
        console.log('  ✅ Category clicked successfully');

        await sleep(randomDelay(2000, 3000));
        return true;
      } else {
        console.log(`    ⚠️  Could not find category "${category.name}"`);
        return false;
      }

    } catch (error) {
      console.log(`    ❌ Navigation error: ${error.message}`);
      return false;
    }
  }

  /**
   * Scrape a specific category
   */
  async scrapeCategory(page, category, startPage = 1) {
    console.log(`\n📂 Category: ${category.name} (${category.group})`);

    // Navigate to category
    const navigated = await this.navigateToCategory(page, category);
    if (!navigated) {
      console.log(`    ⏭️  Skipping category (navigation failed)`);
      return;
    }

    await sleep(randomDelay(2000, 3000));

    // Start from saved page or page 1
    let currentPage = startPage;
    let hasMorePages = true;

    while (hasMorePages && this.stats.scraped < this.maxCompanies) {
      console.log(`  📄 Page ${currentPage}`);

      // Wait for listings to load
      await page.waitForLoadState('domcontentloaded').catch(() => {});
      await sleep(randomDelay(2000, 3000));

      // Get all listing cards - Qatar uses search-result-tbl structure
      let cards = page.locator('.search-result-tbl');
      let cardCount = await cards.count();

      // Fallback selectors
      if (cardCount === 0) {
        cards = page.locator('dl div');
        cardCount = await cards.count();
      }

      if (cardCount === 0) {
        cards = page.locator('.listing-item, .company-item, .result-item, .card');
        cardCount = await cards.count();
      }

      if (cardCount === 0) {
        cards = page.locator('div[class*="listing"], div[class*="company"], div[class*="result"]');
        cardCount = await cards.count();
      }

      console.log(`    Found ${cardCount} businesses`);

      if (cardCount === 0) {
        console.log('    ⏭️  No more businesses, moving to next category');
        hasMorePages = false;
        break;
      }

      // Process each card
      for (let i = 0; i < cardCount && this.stats.scraped < this.maxCompanies; i++) {
        try {
          const card = cards.nth(i);

          // Extract data from card
          const data = await this.extractFromListingCard(card);

          if (data.phoneNumber) {
            console.log(`    📝 Processing: ${data.companyName}`);
            const leadResult = await this.processLead({
              companyName: data.companyName,
              phoneNumber: data.phoneNumber,
              website: data.website,
              listLink: page.url(),
              categoryGroup: category.group
            });

            this.stats.scraped++;

            if (leadResult.success) {
              if (leadResult.validated) {
                console.log(`    ✅ Ready: ${data.companyName} - ${data.phoneNumber}`);
              } else {
                console.log(`    ⚠️  Rejected: ${leadResult.reason || 'Unknown reason'}`);
              }
            } else {
              console.log(`    ⏭️  Skipped: ${leadResult.reason}`);
            }
          } else {
            console.log(`    ⏭️  Skipped: No phone number found`);
          }

          // Random delay between cards
          await sleep(randomDelay(1000, 2000));
        } catch (e) {
          console.log(`    ⚠️  Card error: ${e.message}`);
          continue;
        }
      }

      // Save pagination state
      await this.savePaginationState({
        category: category.name,
        lastPage: currentPage,
        timestamp: new Date().toISOString()
      });

      // Check for next page
      try {
        // Look for "next ›" button in listitem
        // From Playwright: await page.getByRole('listitem').filter({ hasText: 'next ›' }).click();
        const nextButton = page.getByRole('listitem').filter({ hasText: 'next ›' }).first();
        const hasNextPage = await nextButton.count() > 0;

        if (hasNextPage && this.stats.scraped < this.maxCompanies) {
          console.log('    ➡️  Going to next page...');
          currentPage++;
          await nextButton.click();
          await sleep(randomDelay(2000, 3000));
        } else {
          hasMorePages = false;
          console.log('    ✅ No more pages');
        }
      } catch (e) {
        hasMorePages = false;
        console.log('    ✅ No more pages');
      }
    }

    console.log(`  ✅ Completed "${category.name}" (Page ${currentPage})`);
  }

  /**
   * Main scrape function
   */
  async scrape() {
    await this.init();
    const page = await this.context.newPage();
    page.setDefaultTimeout(60000);

    try {
      console.log('🌐 Starting YellowPages Qatar scraper...\n');

      // Load pagination state
      const paginationState = await this.loadPaginationState();
      const lastCategory = paginationState.category;
      const lastPage = paginationState.lastPage || 1;

      // Find starting category
      let startIndex = 0;
      let startPage = 1;

      if (lastCategory) {
        const index = this.icpCategories.findIndex(c => c.name === lastCategory);
        if (index !== -1) {
          startIndex = index;
          startPage = lastPage;
        }
      }

      console.log(`📂 Categories: ${this.icpCategories.map(c => c.name).join(', ')}`);
      console.log(`🔄 Starting from: ${this.icpCategories[startIndex].name} (Page ${startPage})\n`);

      // Scrape each category
      for (let i = startIndex; i < this.icpCategories.length; i++) {
        const category = this.icpCategories[i];

        if (this.stats.scraped >= this.maxCompanies) {
          console.log(`\n✅ Reached maximum company limit (${this.maxCompanies})`);
          break;
        }

        const pageForCategory = i === startIndex ? startPage : 1;
        await this.scrapeCategory(page, category, pageForCategory);

        // Clear state after completing category
        if (this.stats.scraped < this.maxCompanies) {
          await this.savePaginationState({
            category: null,
            lastPage: 1,
            timestamp: null
          });
        }
      }

      console.log('\n📊 Scraping complete!');
      console.log(`  Total processed: ${this.stats.scraped}`);
      console.log(`  Inserted: ${this.stats.inserted}`);
      console.log(`  Validated: ${this.stats.validated}`);
      console.log(`  Rejected: ${this.stats.rejected}`);
      console.log(`  Skipped: ${this.stats.skipped}`);

      // Upload validated leads to Google Sheets
      if (this.stats.validated > 0) {
        console.log(`\n📤 Uploading ${this.stats.validated} validated leads to Google Sheets...`);
        await appendToSheet(this.sheetData);
        console.log('✅ Data uploaded to Google Sheets');
      }

      return this.stats;

    } finally {
      await page.close();
      await this.context.close();
      await this.browser.close();
    }
  }
}

module.exports = YellowPagesQatarScraper;
