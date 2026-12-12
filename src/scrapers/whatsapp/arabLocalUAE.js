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
 * ArabLocal UAE Scraper
 * Scrapes business leads from https://uae.arablocal.com
 *
 * Navigation Flow:
 * 1. Navigate to https://uae.arablocal.com/business
 * 2. Navigate to emirate (dubai, abu-dhabi, sharjah, etc.)
 * 3. Extract company names and phone numbers from cards (NO CLICKING)
 * 4. Handle pagination (listitem filter with '>')
 *
 * Uses same card structure and extraction as ArabLocal Saudi
 */
class ArabLocalUAEScraper {
  constructor(options = {}) {
    this.sourceConfig = sourcesConfig.sources.arablocaluae;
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
    this.paginationFile = './src/config/arabLocalUAE_pagination.json';

    // ICP Categories for UAE
    this.icpCategories = [
      { name: 'Doctors', group: 'Medical & Dentistry' },
      { name: 'Hospitals', group: 'Medical & Dentistry' },
      { name: 'Medical Clinics', group: 'Medical & Dentistry' },
      { name: 'Dentists', group: 'Medical & Dentistry' },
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

    // Emirates to scrape
    this.emirates = [
      'dubai',
      'abu-dhabi',
      'sharjah',
      'ajman',
      'umm-al-quwain',
      'ras-al-khaimah',
      'fujairah'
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
      locale: 'en-AE',
      timezoneId: 'Asia/Dubai'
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
    // 1. Normalize phone number (UAE format +971)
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
   * Process phone number for UAE (+971)
   * UAE numbers can be 7-9 digits after +971
   */
  processPhoneNumber(phone) {
    if (!phone || typeof phone !== 'string') {
      return { valid: false, reason: 'Phone is missing' };
    }

    // Remove ALL whitespace first
    let cleaned = phone.trim().replace(/\s+/g, '');

    // Remove other special chars except +
    cleaned = cleaned.replace(/[\-\(\)]/g, '');

    // If has +971, extract and validate digits
    if (cleaned.includes('+971')) {
      // UAE phone numbers can have 7-9 digits after +971
      const match = cleaned.match(/\+971(\d{7,9})/);
      if (match) {
        const digits = match[1];
        // Add leading 0 if it's a landline (7 digits)
        if (digits.length === 7 && !digits.startsWith('5') && !digits.startsWith('50')) {
          return {
            normalized: `+9710${digits}`,
            valid: true,
            reason: null
          };
        }
        return {
          normalized: `+971${digits}`,
          valid: true,
          reason: null
        };
      }
    }

    // If no +971 but has digits, add it
    if (!cleaned.includes('+971')) {
      const digitsOnly = cleaned.replace(/\D/g, '');
      // Accept 7-9 digit numbers
      if (digitsOnly.length >= 7 && digitsOnly.length <= 9) {
        // Add leading 0 for 7-digit landlines
        if (digitsOnly.length === 7) {
          return {
            normalized: `+9710${digitsOnly}`,
            valid: true,
            reason: null
          };
        }
        return {
          normalized: `+971${digitsOnly}`,
          valid: true,
          reason: null
        };
      }
    }

    return { valid: false, reason: 'Invalid UAE phone format' };
  }

  /**
   * Extract business data from listing card
   * IMPORTANT: Do NOT click on cards, just extract text
   * Cards have visible phone numbers like +971 XXXXXXXX
   * Same structure as ArabLocal Saudi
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

      // Get phone number - visible text like "+971 XXXXXXXX"
      // From HTML: <div class="bus_addr mtop_5 bold"><span class="phone_icon bus_icons"></span><p> </p><p>   +971 XXXXXXXX</p></div>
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
            if (pText && (pText.includes('+971') || pText.includes('971'))) {
              // Extract and clean the phone number
              const cleanedText = pText.trim();
              // Match +971 with 7-9 digits
              const phoneMatch = cleanedText.match(/\+971[\s\-]?(\d{7,9})/);
              if (phoneMatch) {
                const digits = phoneMatch[1];
                // Add leading 0 for 7-digit landlines
                if (digits.length === 7) {
                  phoneNumber = `+9710${digits}`;
                } else {
                  phoneNumber = `+971${digits}`;
                }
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

          // Try UAE phone patterns
          // Pattern 1: +971 followed by space and 7-9 digits
          let phoneMatch = cardText.match(/\+971[\s\-]?(\d{7,9})/);
          if (phoneMatch) {
            const digits = phoneMatch[1];
            // Add leading 0 for 7-digit landlines
            if (digits.length === 7) {
              phoneNumber = `+9710${digits}`;
            } else {
              phoneNumber = `+971${digits}`;
            }
            console.log(`      🔍 Phone found (with +971): ${phoneNumber}`);
          } else {
            // Pattern 2: 0XXXXXXXXX (9-10 digits starting with 0)
            phoneMatch = cardText.match(/0(\d{8,9})/);
            if (phoneMatch) {
              phoneNumber = `+971${phoneMatch[1]}`;
              console.log(`      🔍 Phone found (with 0): ${phoneNumber}`);
            } else {
              // Pattern 3: Any 7-9 consecutive digits
              phoneMatch = cardText.match(/\b(\d{7,9})\b/);
              if (phoneMatch) {
                const digits = phoneMatch[1];
                if (digits.length === 7) {
                  phoneNumber = `+9710${digits}`;
                } else {
                  phoneNumber = `+971${digits}`;
                }
                console.log(`      🔍 Phone found (7-9 digits): ${phoneNumber}`);
              } else {
                console.log(`      🔍 No phone pattern found in card`);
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
   * Navigate to a specific category
   * Flow: Homepage → Click "View All" → Click Category → See listings
   */
  async navigateToCategory(page, categoryName) {
    console.log(`\n📂 Navigating to category: ${categoryName}`);

    try {
      // Step 1: Go to homepage
      console.log('  1️⃣  Going to homepage...');
      await page.goto(this.sourceConfig.baseUrl, {
        waitUntil: 'domcontentloaded',
        timeout: 60000
      });
      console.log('  ✅ Homepage loaded');

      await sleep(randomDelay(2000, 3000));

      // Step 2: Click "View All" button
      console.log('  2️⃣  Clicking "View All" button...');
      const viewAllButton = page.getByRole('button', { name: 'View All' }).first();
      const viewAllCount = await viewAllButton.count();

      if (viewAllCount > 0) {
        await viewAllButton.click();
        console.log('  ✅ "View All" clicked');

        // Wait for the dropdown to appear
        await sleep(randomDelay(2000, 3000));

        // Wait for the all_cats_div to be visible
        await page.waitForSelector('.all_cats_div', { timeout: 10000 }).catch(() => {
          console.log('  ⚠️  Categories dropdown not found');
        });
      } else {
        console.log('  ⚠️  "View All" button not found, trying direct category link');
      }

      // Step 3: Click on the category link
      // From HTML: <a href="/business/category/accounting"><div class="selectCatInfo">
      console.log(`  3️⃣  Looking for category: "${categoryName}"...`);

      // Try multiple approaches to find and click the category
      let clicked = false;

      // Approach 1: Find by exact text in the category div
      try {
        const categoryDiv = page.locator('.all_cats_div').filter({ hasText: categoryName }).first();
        const count = await categoryDiv.count();

        if (count > 0) {
          console.log(`  ✅ Found category div, clicking...`);
          await categoryDiv.locator('a').first().click();
          clicked = true;
        }
      } catch (e) {
        console.log(`  ⚠️  Could not click via div: ${e.message}`);
      }

      // Approach 2: Find by link role with name
      if (!clicked) {
        try {
          const categoryLink = page.getByRole('link', { name: categoryName }).first();
          const linkCount = await categoryLink.count();

          if (linkCount > 0) {
            console.log(`  ✅ Found category link, clicking...`);
            await categoryLink.click({ force: true });
            clicked = true;
          }
        } catch (e) {
          console.log(`  ⚠️  Could not click via link: ${e.message}`);
        }
      }

      // Approach 3: Direct URL navigation
      if (!clicked) {
        console.log(`  ⚠️  Could not find clickable category, trying direct URL...`);
        const slug = categoryName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
        const directUrl = `${this.sourceConfig.baseUrl}/business/category/${slug}`;
        console.log(`  📍 Navigating to: ${directUrl}`);
        await page.goto(directUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });
        clicked = true;
      }

      if (clicked) {
        console.log('  ✅ Category clicked');
        await sleep(randomDelay(2000, 3000));
        return true;
      } else {
        console.log(`    ⚠️  Could not find category "${categoryName}"`);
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
    const navigated = await this.navigateToCategory(page, category.name);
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

      // Get all listing cards
      // ArabLocal UAE uses same structure as Saudi: .searchResultSection
      let cards = page.locator('.searchResultSection');
      let cardCount = await cards.count();

      console.log(`    Found ${cardCount} business cards`);

      if (cardCount === 0) {
        console.log('    ⏭️  No more businesses, moving to next category');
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
              categoryGroup: category.group,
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
        category: category.name,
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
      console.log('🌐 Starting ArabLocal UAE scraper...\n');

      // Filter categories if specified
      let categoriesToScrape = this.icpCategories;
      if (this.categories) {
        const categoryList = this.categories.split(',').map(c => c.trim().toLowerCase());
        categoriesToScrape = this.icpCategories.filter(cat =>
          categoryList.includes(cat.name.toLowerCase()) ||
          categoryList.includes(cat.group.toLowerCase())
        );
      }

      // Load pagination state
      const paginationState = await this.loadPaginationState();
      const lastCategory = paginationState.category;
      const lastPage = paginationState.lastPage || 1;

      // Find where to start
      const startIndex = lastCategory
        ? categoriesToScrape.findIndex(cat => cat.name === lastCategory)
        : 0;
      const categoriesToProcess = startIndex >= 0
        ? categoriesToScrape.slice(startIndex)
        : categoriesToScrape;

      console.log(`📂 Categories: ${categoriesToProcess.map(c => c.name).join(', ')}`);
      console.log(`🔄 Starting from: ${lastCategory || 'First category'} (Page ${lastPage})\n`);

      // Scrape each category
      for (const category of categoriesToProcess) {
        if (this.stats.scraped >= this.maxCompanies) {
          console.log(`\n✅ Reached maximum company limit (${this.maxCompanies})`);
          break;
        }

        const startPage = (category.name === lastCategory) ? lastPage : 1;
        await this.scrapeCategory(page, category, startPage);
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

module.exports = ArabLocalUAEScraper;
