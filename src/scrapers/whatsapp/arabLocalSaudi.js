const { chromium } = require('playwright');

// Import utilities
const { checkPhoneNumberExists, insertLead, updateLeadStatus } = require('../../db/supabase.js');
const { validateBusinessData } = require('../../validators/businessValidator.js');
const { createWhatsAppLink, randomDelay, sleep } = require('../../utils/helpers.js');
const { performHumanLikeActions, handleCloudflare } = require('../../utils/antiDetection.js');
const { appendToSheet } = require('../../utils/googleSheets.js');

// Import config
const sourcesConfig = require('../../config/sources.config.json');
const messagesConfig = require('../../config/messages.config.json');

/**
 * ArabLocal Saudi Arabia Scraper
 * Scrapes business leads from https://arablocal.com
 *
 * Navigation Flow:
 * 1. Navigate to https://arablocal.com/business
 * 2. Click "Business Categories Access"
 * 3. Navigate to province (e.g., eastern-province)
 * 4. Extract company names and phone numbers from cards (NO CLICKING)
 * 5. Handle pagination (listitem filter with '>')
 */
class ArabLocalSaudiScraper {
  constructor(options = {}) {
    this.sourceConfig = sourcesConfig.sources.arablocalsaudi;
    this.messages = messagesConfig.whatsappMessages;
    this.maxCompanies = options.maxCompanies || this.sourceConfig.maxCompanies;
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
    this.paginationFile = './src/config/arabLocalSaudi_pagination.json';

    // ICP Categories for Saudi Arabia
    this.icpCategories = [
      { name: 'Doctors', group: 'Medical & Dentistry' },
      { name: 'Hospitals', group: 'Medical & Dentistry' },
      { name: 'Medical Clinics', group: 'Medical & Dentistry' },
      { name: 'Accounting', group: 'Professional & B2B Services' },
      { name: 'Business Services', group: 'Professional & B2B Services' },
      { name: 'Consultants', group: 'Professional & B2B Services' },
      { name: 'Digital', group: 'Technology & Software' },
      { name: 'Computer Services', group: 'Technology & Software' },
      { name: 'Information Technology', group: 'Technology & Software' },
      { name: 'Real Estate', group: 'Property & Real Estate' },
      { name: 'Logistics', group: 'Logistics & Services' },
      { name: 'Transport', group: 'Logistics & Services' }
    ];

    // Provinces to scrape
    this.provinces = [
      'eastern-province',
      'riyadh',
      'makkah',
      'madinah'
    ];
  }

  /**
   * Initialize browser with anti-detection
   */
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
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      viewport: { width: 1920, height: 1080 },
      locale: 'en-SA',
      timezoneId: 'Asia/Riyadh'
    });

    // Enhanced navigator mocking
    await this.context.addInitScript(() => {
      Object.defineProperty(navigator, 'platform', {
        get: () => 'Win32'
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
    // 1. Normalize phone number (Saudi format +966)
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
   * Process phone number for Saudi Arabia (+966)
   */
  processPhoneNumber(phone) {
    if (!phone || typeof phone !== 'string') {
      return { valid: false, reason: 'Phone is missing' };
    }

    // Remove ALL whitespace first
    let cleaned = phone.trim().replace(/\s+/g, '');

    // Remove other special chars except +
    cleaned = cleaned.replace(/[\-\(\)]/g, '');

    // If has +966, extract and validate digits
    if (cleaned.includes('+966')) {
      // Saudi phone numbers typically have 9 digits after +966
      const match = cleaned.match(/\+966(\d{9})/);
      if (match) {
        return {
          normalized: `+966${match[1]}`,
          valid: true,
          reason: null
        };
      }
    }

    // If no +966 but has digits, add it
    if (!cleaned.includes('+966')) {
      const digitsOnly = cleaned.replace(/\D/g, '');
      // Saudi phone numbers are typically 9 digits (mobile) or can vary
      if (digitsOnly.length >= 9 && digitsOnly.length <= 10) {
        // Remove leading 0 if present
        const normalizedDigits = digitsOnly.startsWith('0') ? digitsOnly.substring(1) : digitsOnly;
        return {
          normalized: `+966${normalizedDigits}`,
          valid: true,
          reason: null
        };
      }
    }

    return { valid: false, reason: 'Invalid Saudi phone format' };
  }

  /**
   * Extract business data from listing card
   * IMPORTANT: Do NOT click on cards, just extract text
   * Cards have visible phone numbers like +966 138284282
   */
  async extractFromListingCard(card) {
    try {
      // Get company name from card
      let companyName = 'Unknown';
      try {
        // Try to find company name in heading
        const nameElement = card.locator('h1, h2, h3, h4, h5, h6, [role="heading"]').first();
        if (await nameElement.count() > 0) {
          const name = await nameElement.textContent();
          if (name && name.trim().length > 0) {
            companyName = name.trim();
          }
        }

        // Fallback: extract from card text
        if (companyName === 'Unknown') {
          const cardText = await card.textContent();
          const lines = cardText.split('\n').map(line => line.trim()).filter(line => line.length > 0);

          // Look for the first line that doesn't look like a phone number
          for (const line of lines) {
            // Skip phone numbers, pagination, and common UI elements
            if (!line.match(/^\+?\d{10,}$/) &&
                !line.match(/^<\d/) &&
                !line.match(/^>\d?$/) &&
                line.length > 2 &&
                !line.includes('...')) {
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

      // Get phone number - visible text like "+966 114646111"
      // From HTML: <div class="bus_addr mtop_5 bold"><span class="phone_icon bus_icons"></span><p> </p><p>   +966 114646111</p></div>
      let phoneNumber = null;
      try {
        // First try: Look for .phone_icon element and get the next <p> sibling
        const phoneIconElement = card.locator('.phone_icon').first();
        if (await phoneIconElement.count() > 0) {
          // The phone number is in a <p> tag that comes after the .phone_icon
          // Get the parent .bus_addr element, then find the <p> with phone
          const phoneContainer = phoneIconElement.locator('..').locator('..');
          const phoneParagraphs = await phoneContainer.locator('p').all();

          // Look through the <p> tags for the phone number
          for (const p of phoneParagraphs) {
            const pText = await p.textContent();
            if (pText && pText.includes('+966')) {
              // Extract and clean the phone number
              const cleanedText = pText.trim();
              const phoneMatch = cleanedText.match(/\+966[\s\-]?(\d{8,9})/);
              if (phoneMatch) {
                phoneNumber = `+966${phoneMatch[1]}`;
                console.log(`      🔍 Phone found (from icon sibling): ${phoneNumber}`);
                break;
              }
            }
          }
        }

        // Second try: If .phone_icon didn't work, scan entire card text
        if (!phoneNumber) {
          const cardText = await card.textContent();
          console.log(`      📄 Card text preview: ${cardText.substring(0, 200)}...`);

          // Try Saudi phone patterns
          // Pattern 1: +966 followed by space and 8-9 digits
          let phoneMatch = cardText.match(/\+966[\s\-]?(\d{8,9})/);
          if (phoneMatch) {
            phoneNumber = `+966${phoneMatch[1]}`;
            console.log(`      🔍 Phone found (with +966): ${phoneNumber}`);
          } else {
            // Pattern 2: 0XXXXXXXXX (10 digits starting with 0)
            phoneMatch = cardText.match(/0(\d{9})/);
            if (phoneMatch) {
              phoneNumber = `+966${phoneMatch[1]}`;
              console.log(`      🔍 Phone found (10 digits with 0): ${phoneNumber}`);
            } else {
              // Pattern 3: +966 with any digits (flexible matching)
              phoneMatch = cardText.match(/\+966[^\d]*(\d{7,9})/);
              if (phoneMatch) {
                phoneNumber = `+966${phoneMatch[1]}`;
                console.log(`      🔍 Phone found (+966 flexible): ${phoneNumber}`);
              } else {
                // Pattern 4: Any 9 consecutive digits
                phoneMatch = cardText.match(/\b(\d{9})\b/);
                if (phoneMatch) {
                  phoneNumber = `+966${phoneMatch[1]}`;
                  console.log(`      🔍 Phone found (9 digits): ${phoneNumber}`);
                } else {
                  console.log(`      🔍 No phone pattern found in card`);
                }
              }
            }
          }
        }
      } catch (e) {
        console.log(`      ⚠️  Could not extract phone: ${e.message}`);
      }

      return {
        companyName,
        phoneNumber
      };
    } catch (e) {
      console.log('    ⚠️  Extraction error:', e.message);
      return {
        companyName: 'Unknown',
        phoneNumber: null
      };
    }
  }

  /**
   * Navigate to a specific province
   */
  async navigateToProvince(page, province) {
    console.log(`\n📍 Navigating to province: ${province}`);

    try {
      // Step 1: Go to business page for province
      console.log('  1️⃣  Going to province page...');
      const provinceUrl = `${this.sourceConfig.baseUrl}/business/province/${province}`;
      await page.goto(provinceUrl, {
        waitUntil: 'domcontentloaded',
        timeout: 60000
      });
      console.log('  ✅ Province page loaded');

      // Wait for page to stabilize
      await sleep(randomDelay(2000, 3000));

      return true;
    } catch (error) {
      console.log(`    ❌ Navigation error: ${error.message}`);
      return false;
    }
  }

  /**
   * Scrape a specific province
   */
  async scrapeProvince(page, province, startPage = 1) {
    console.log(`\n📍 Province: ${province}`);

    // Navigate to province
    const navigated = await this.navigateToProvince(page, province);
    if (!navigated) {
      console.log(`    ⏭️  Skipping province (navigation failed)`);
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

      // Get all listing cards
      // ArabLocal cards have structure: <div class="f_left width100p back_grey_toggle">
      // Inside: <div class="pad_10 searchResultSection width96p f_left">
      let cards = page.locator('.searchResultSection');
      let cardCount = await cards.count();

      console.log(`    Found ${cardCount} business cards`);

      if (cardCount === 0) {
        console.log('    ⏭️  No more businesses, moving to next province');
        hasMorePages = false;
        break;
      }

      // Process each card
      for (let i = 0; i < cardCount && this.stats.scraped < this.maxCompanies; i++) {
        try {
          const card = cards.nth(i);

          // Extract data from card WITHOUT clicking
          const data = await this.extractFromListingCard(card);

          if (data.phoneNumber && data.companyName !== 'Unknown') {
            console.log(`    📝 Processing: ${data.companyName}`);
            const leadResult = await this.processLead({
              companyName: data.companyName,
              phoneNumber: data.phoneNumber,
              categoryGroup: 'Professional & B2B Services',
              listLink: page.url()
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
        province: province,
        lastPage: currentPage,
        timestamp: new Date().toISOString()
      });

      // Check for next page
      // From Playwright: await page.getByRole('listitem').filter({ hasText: '>' }).click();
      try {
        const nextButton = page.getByRole('listitem').filter({ hasText: '>' }).first();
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

    console.log(`  ✅ Completed "${province}" (Page ${currentPage})`);
  }

  /**
   * Main scrape function
   */
  async scrape() {
    await this.init();
    const page = await this.context.newPage();
    page.setDefaultTimeout(60000);

    try {
      console.log('🌐 Starting ArabLocal Saudi scraper...\n');

      // Load pagination state
      const paginationState = await this.loadPaginationState();
      const lastProvince = paginationState.province;
      const lastPage = paginationState.lastPage || 1;

      // Find starting province
      let startIndex = 0;
      let startPage = 1;

      if (lastProvince) {
        const index = this.provinces.findIndex(p => p === lastProvince);
        if (index !== -1) {
          startIndex = index;
          startPage = lastPage;
        }
      }

      console.log(`📍 Provinces: ${this.provinces.join(', ')}`);
      console.log(`🔄 Starting from: ${this.provinces[startIndex] || 'First province'} (Page ${startPage})\n`);

      // Scrape each province
      for (let i = startIndex; i < this.provinces.length; i++) {
        const province = this.provinces[i];

        if (this.stats.scraped >= this.maxCompanies) {
          console.log(`\n✅ Reached maximum company limit (${this.maxCompanies})`);
          break;
        }

        const pageForProvince = i === startIndex ? startPage : 1;
        await this.scrapeProvince(page, province, pageForProvince);

        // Clear state after completing province
        if (this.stats.scraped < this.maxCompanies) {
          await this.savePaginationState({
            province: null,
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

module.exports = ArabLocalSaudiScraper;
