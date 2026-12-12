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
 * Yellow UAE Scraper
 * Scrapes business leads from https://www.yello.ae/ using category navigation
 * Targets ICP-aligned categories: Travel Agents, E-commerce, AI, Real Estate, Legal, HR, Dental, Medical
 */
class YellowUAEScraper {
  constructor(options = {}) {
    this.sourceConfig = sourcesConfig.sources.yellouae;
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
    this.paginationFile = './src/config/yellowUAE_pagination.json';

    // ICP categories mapped to yello.ae categories
    this.icpCategories = [
      { name: 'Travel Agents', url: '/category/travel-agents', group: 'Technology & Software' },
      { name: 'Online Shopping', url: '/category/online-shopping', group: 'Technology & Software' },
      { name: 'Marketplace', url: '/category/marketplace', group: 'Technology & Software' },
      { name: 'Artificial Intelligence', url: '/category/artificial-intelligence', group: 'Technology & Software' },
      { name: 'Real Estate Agents', url: '/category/estate-agents', group: 'Property & Real Estate' },
      { name: 'Commercial Property', url: '/category/commercial-property', group: 'Property & Real Estate' },
      { name: 'Real Estate Developers', url: '/category/real-estate-developers', group: 'Property & Real Estate' },
      { name: 'Property Management', url: '/category/property-management', group: 'Property & Real Estate' },
      { name: 'Legal Services', url: '/category/legal-services', group: 'Professional & B2B Services' },
      { name: 'Lawyers', url: '/category/lawyers', group: 'Professional & B2B Services' },
      { name: 'Human Resources', url: '/category/human-resources', group: 'Professional & B2B Services' },
      { name: 'Dentists', url: '/category/dentists', group: 'Medical & Dentistry' },
      { name: 'Doctors and Clinics', url: '/category/doctors-and-clinics', group: 'Medical & Dentistry' }
    ];
  }

  /**
   * Initialize browser with enhanced anti-detection
   */
  async init() {
    this.browser = await chromium.launch({
      headless: false,
      slowMo: 50,
      args: [
        '--disable-blink-features=AutomationControlled',
        '--disable-dev-shm-usage',
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-web-security',
        '--disable-features=IsolateOrigins,site-per-process',
        '--disable-infobars',
        '--window-size=1920,1080',
        '--disable-gpu',
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-blink-features=AutomationControlled'
      ]
    });

    this.context = await this.browser.newContext({
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      viewport: { width: 1920, height: 1080 },
      locale: 'en-AE',
      timezoneId: 'Asia/Dubai',
      extraHTTPHeaders: {
        'Accept-Language': 'en-US,en;q=0.9,ar;q=0.8',
        'Accept-Encoding': 'gzip, deflate, br',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
        'Connection': 'keep-alive',
        'Upgrade-Insecure-Requests': '1',
        'Sec-Fetch-Dest': 'document',
        'Sec-Fetch-Mode': 'navigate',
        'Sec-Fetch-Site': 'none',
        'Sec-Fetch-User': '?1',
        'Cache-Control': 'max-age=0'
      },
      ignoreHTTPSErrors: true
    });

    // Enhanced anti-detection scripts
    await this.context.addInitScript(() => {
      // Hide webdriver
      Object.defineProperty(navigator, 'webdriver', {
        get: () => undefined
      });

      // Mock plugins
      Object.defineProperty(navigator, 'plugins', {
        get: () => ({
          length: 3,
          0: { name: 'Chrome PDF Plugin', filename: 'internal-pdf-viewer', description: 'Portable Document Format' },
          1: { name: 'Chrome PDF Viewer', filename: 'mhjfbmdgcfjbbpaeojofohoefgiehjai', description: '' },
          2: { name: 'Native Client', filename: 'internal-nacl-plugin', description: '' }
        })
      });

      // Mock languages
      Object.defineProperty(navigator, 'languages', {
        get: () => ['en-US', 'en', 'ar']
      });

      // Mock platform
      Object.defineProperty(navigator, 'platform', {
        get: () => 'Win32'
      });

      // Mock hardware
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

      // Mock permissions
      const originalQuery = window.navigator.permissions.query;
      window.navigator.permissions.query = (parameters) => (
        parameters.name === 'notifications' ?
          Promise.resolve({ state: 'granted' }) :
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
      return {
        success: false,
        reason: `Invalid phone: ${phoneResult.reason}`
      };
    }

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
    const followUp1Link = createWhatsAppLink(phoneResult.normalized, followUp1Message);
    const followUp2Link = createWhatsAppLink(phoneResult.normalized, followUp2Message);

    // 5. Prepare lead data
    const leadData = {
      companyName: rawData.companyName,
      phoneNumber: phoneResult.normalized,
      category: categoryGroup,
      whatsappLink,
      followUp1: followUp1Link,
      followUp2: followUp2Link,
      listLink: rawData.listLink
    };

    // 6. Validate business data
    const allowedCategories = Object.keys(this.sourceConfig.categories);
    const validation = validateBusinessData(leadData, allowedCategories);

    // 7. Insert into Supabase
    const inserted = await insertLead(leadData);
    if (!inserted) {
      return {
        success: false,
        reason: 'Failed to insert into database'
      };
    }

    this.stats.inserted++;

    // 8. Update status based on validation
    if (validation.valid) {
      await updateLeadStatus(phoneResult.normalized, 'ready', true, false);
      this.stats.validated++;

      // Upload to Google Sheets in real-time
      const sheetRow = [
        leadData.companyName,
        leadData.phoneNumber,
        leadData.whatsappLink,
        leadData.category,
        leadData.followUp1,
        leadData.followUp2,
        leadData.listLink
      ];

      try {
        await appendToSheet([sheetRow]);
        console.log('      📤 Uploaded to Google Sheets');
      } catch (sheetError) {
        console.log('      ⚠️  Failed to upload to Google Sheets:', sheetError.message);
        // Keep as backup
        this.sheetData.push(sheetRow);
      }

      return {
        success: true,
        validated: true,
        data: leadData
      };
    } else {
      await updateLeadStatus(
        phoneResult.normalized,
        'rejected',
        false,
        true,
        validation.reasons.join('; ')
      );
      this.stats.rejected++;
      return {
        success: true,
        validated: false,
        reason: validation.reasons.join('; ')
      };
    }
  }

  /**
   * Process phone number for UAE (+971)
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
      const match = cleaned.match(/\+971(\d{8,9})/);
      if (match) {
        return {
          normalized: `+971${match[1]}`,
          valid: true,
          reason: null
        };
      }
    }

    // If no +971 but has digits, add it
    if (!cleaned.includes('+971')) {
      const digitsOnly = cleaned.replace(/\D/g, '');
      if (digitsOnly.length >= 8 && digitsOnly.length <= 9) {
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
   */
  async extractFromListingCard(listing) {
    try {
      // Get company name from h3 > a
      let companyName = 'Unknown';
      try {
        const heading = listing.locator('h3 a').first();
        if (await heading.count() > 0) {
          const name = await heading.textContent();
          if (name) {
            companyName = name.trim();
          }
        }
      } catch (e) {
        // Fallback to any heading
        const heading = listing.locator('h2, h3, h4').first();
        if (await heading.count() > 0) {
          const name = await heading.textContent();
          if (name) {
            companyName = name.trim();
          }
        }
      }

      // Get phone number from the phone icon span
      let phoneNumber = null;
      try {
        // Phone is in: <div class="s"><i class="fa fa-phone"></i><span>PHONE_NUMBER</span></div>
        const phoneSpan = listing.locator('.s .fa-phone').locator('xpath=..').locator('span');
        if (await phoneSpan.count() > 0) {
          const phoneText = await phoneSpan.first().textContent();
          if (phoneText) {
            phoneNumber = phoneText.trim();
          }
        }
      } catch (e) {
        console.log('      ⚠️  Could not extract phone');
      }

      // Get detail page URL for website extraction
      let detailUrl = null;
      try {
        const link = listing.locator('h3 a').first();
        if (await link.count() > 0) {
          detailUrl = await link.getAttribute('href');
        }
      } catch (e) {
        // Ignore
      }

      return {
        companyName,
        phoneNumber,
        detailUrl
      };
    } catch (e) {
      console.log('    ⚠️  Extraction error:', e.message);
      return {
        companyName: 'Unknown',
        phoneNumber: null,
        detailUrl: null
      };
    }
  }

  /**
   * Scrape a specific category
   */
  async scrapeCategory(page, category, startPage = 1) {
    console.log(`\n📂 Category: ${category.name} (${category.group})`);

    // Navigate to category page
    const categoryUrl = `https://www.yello.ae${category.url}`;

    // If resuming from a specific page, navigate directly there
    const targetUrl = startPage > 1 ? `${categoryUrl}/${startPage}` : categoryUrl;
    await page.goto(targetUrl, {
      waitUntil: 'domcontentloaded',
      timeout: 60000
    });

    await handleCloudflare(page);
    await performHumanLikeActions(page);
    await sleep(randomDelay(2000, 3000));

    // Start from saved page or page 1
    let currentPage = startPage;
    let hasMorePages = true;
    let pagesWithAllSkipped = 0; // Track consecutive pages with all skipped businesses

    while (hasMorePages && this.stats.scraped < this.maxCompanies) {
      console.log(`  📄 Page ${currentPage}`);

      // Wait for listings to load
      await page.waitForLoadState('domcontentloaded').catch(() => {});
      await sleep(randomDelay(2000, 3000));

      // Get all business listings
      const listings = page.locator('.company');
      const listingCount = await listings.count();

      console.log(`    Found ${listingCount} businesses`);

      if (listingCount === 0) {
        console.log('    ⏭️  No more businesses, moving to next category');
        hasMorePages = false;
        // Mark this category as completed - no more businesses found
        await this.savePaginationState({
          category: null,
          lastPage: 1,
          timestamp: new Date().toISOString()
        });
        console.log('    🔄 Category completed, ready for next category');
        break;
      }

      // Track if all businesses on this page are skipped
      let pageAllSkipped = true;

      // Process each listing
      for (let i = 0; i < listingCount && this.stats.scraped < this.maxCompanies; i++) {
        try {
          const listing = listings.nth(i);

          // Extract data from listing
          const data = await this.extractFromListingCard(listing);

          if (data.phoneNumber) {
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
                pageAllSkipped = false;
              } else {
                console.log(`    ⚠️  Rejected: ${leadResult.reason}`);
              }
            } else {
              console.log(`    ⏭️  Skipped: ${leadResult.reason}`);
            }
          }

          // Open website in new tab if available
          if (data.website) {
            try {
              const newPage = await this.context.newPage();
              await newPage.goto(data.website, {
                waitUntil: 'domcontentloaded',
                timeout: 30000
              });
              await sleep(randomDelay(2000, 3000));
              await newPage.close();
            } catch (e) {
              console.log('    ⚠️  Could not open website');
            }
          }

          // Random delay between listings
          await sleep(randomDelay(1000, 2000));
        } catch (e) {
          console.log(`    ⚠️  Listing error: ${e.message}`);
          continue;
        }
      }

      // After processing the page, check if all were skipped
      if (pageAllSkipped) {
        pagesWithAllSkipped++;
        console.log(`    ⚠️  All businesses on this page were duplicates (${pagesWithAllSkipped} consecutive pages)`);

        // If 2+ consecutive pages have all skipped, category is exhausted
        if (pagesWithAllSkipped >= 2) {
          console.log('    ✅ Category exhausted (all businesses already in database)');
          await this.savePaginationState({
            category: null,
            lastPage: 1,
            timestamp: new Date().toISOString()
          });
          console.log('    🔄 Category completed, ready for next category');
          hasMorePages = false;
          break;
        }
      } else {
        pagesWithAllSkipped = 0; // Reset counter if we found new businesses
      }

      // Check for next page
      try {
        // Try to find the next page number link
        const nextPageLink = page.locator(`a:has-text("${currentPage + 1}")`).first();
        const hasNextPage = await nextPageLink.count() > 0 && await nextPageLink.isVisible();

        if (hasNextPage && this.stats.scraped < this.maxCompanies) {
          // Save pagination state BEFORE moving to next page
          await this.savePaginationState({
            category: category.name,
            lastPage: currentPage,
            timestamp: new Date().toISOString()
          });

          currentPage++;
          await nextPageLink.click();
          await sleep(randomDelay(2000, 3000));
          console.log(`    ✅ Moved to page ${currentPage}`);
        } else {
          hasMorePages = false;
          console.log('    ✅ No more pages in this category');
          // Don't clear the state - keep current category/page for resuming
        }
      } catch (e) {
        hasMorePages = false;
        console.log('    ✅ No more pages');
        // Don't clear the state - keep current category/page for resuming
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
      console.log('🌐 Starting Yellow UAE scraper...\n');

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
      let startIndex;
      if (lastCategory) {
        // Continue from specific category
        startIndex = categoriesToScrape.findIndex(cat => cat.name === lastCategory);
        if (startIndex === -1) {
          console.log(`⚠️  Previous category "${lastCategory}" not found in list, starting from beginning`);
          startIndex = 0;
        }
      } else {
        // No previous category (or was completed), start from first category
        startIndex = 0;
      }

      const categoriesToProcess = categoriesToScrape.slice(startIndex);

      console.log(`📂 Categories to scrape: ${categoriesToProcess.map(c => c.name).join(', ')}`);
      if (lastCategory && startIndex !== -1) {
        console.log(`🔄 Continuing from: ${lastCategory} (Page ${lastPage})\n`);
      } else {
        console.log(`🔄 Starting fresh from first category\n`);
      }

      // Scrape each category
      for (const category of categoriesToProcess) {
        if (this.stats.scraped >= this.maxCompanies) {
          console.log(`\n✅ Reached maximum company limit (${this.maxCompanies})`);
          break;
        }

        const startPage = (category.name === lastCategory) ? lastPage : 1;
        await this.scrapeCategory(page, category, startPage);
      }

      console.log(`\n📊 Scraping complete!`);
      console.log(`  Total processed: ${this.stats.scraped}`);
      console.log(`  Inserted: ${this.stats.inserted}`);
      console.log(`  Validated: ${this.stats.validated}`);
      console.log(`  Rejected: ${this.stats.rejected}`);
      console.log(`  Skipped: ${this.stats.skipped}`);

      // Upload any remaining failed uploads to Google Sheets
      if (this.sheetData.length > 0) {
        console.log(`\n📤 Uploading ${this.sheetData.length} remaining leads to Google Sheets (backup)...`);
        try {
          await appendToSheet(this.sheetData);
          console.log(`✅ Backup upload complete`);
        } catch (error) {
          console.log(`⚠️  Backup upload failed: ${error.message}`);
        }
      } else {
        console.log(`\n✅ All leads uploaded in real-time`);
      }

      return this.stats;
    } catch (error) {
      console.error('❌ Scraping error:', error);
      return this.stats;
    } finally {
      await this.browser.close();
    }
  }
}

module.exports = YellowUAEScraper;
