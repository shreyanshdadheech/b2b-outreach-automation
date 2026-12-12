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
 * OmanYP Scraper
 * Scrapes business leads from https://omanyp.com
 *
 * Navigation Flow:
 * 1. Navigate to category URLs
 * 2. Extract company names and phone numbers from cards (NO CLICKING)
 * 3. Handle pagination
 *
 * Similar structure to QatarYP and Yello UAE
 */
class OmanYPScraper {
  constructor(options = {}) {
    this.sourceConfig = sourcesConfig.sources.omanyp;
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
    this.paginationFile = './src/config/omanYP_pagination.json';

    // ICP Categories for Oman
    // Using ONLY EXACT href values from OmanYP HTML structure provided
    // Filtered for categories with count >= 5
    this.icpCategories = [
      // Professional & B2B Services - EXACT hrefs from HTML (count >= 5)
      { name: 'General Business', url: '/category/General_business', group: 'Professional & B2B Services' },
      { name: 'Advertising', url: '/category/Advertising', group: 'Professional & B2B Services' },
      { name: 'Cleaning Equipment & Services', url: '/category/Cleaning_equipment_Services', group: 'Professional & B2B Services' },
      { name: 'Retail Services', url: '/category/Retail_services', group: 'Professional & B2B Services' },
      { name: 'Consultants', url: '/category/Consultants', group: 'Professional & B2B Services' },
      { name: 'Overseas Business', url: '/category/Overseas_business', group: 'Professional & B2B Services' },
      { name: 'General Office Services', url: '/category/General_office_services', group: 'Professional & B2B Services' },
      { name: 'Training', url: '/category/Training', group: 'Professional & B2B Services' },
      { name: 'Small Business', url: '/category/Small_business', group: 'Professional & B2B Services' },
      { name: 'Market Research', url: '/category/Market_research', group: 'Professional & B2B Services' },
      { name: 'Printing', url: '/category/Printing', group: 'Professional & B2B Services' },
      { name: 'Security Services', url: '/category/Security_services', group: 'Professional & B2B Services' },
      { name: 'Human Resources', url: '/category/Human_resources', group: 'Professional & B2B Services' },
      { name: 'Health and Safety', url: '/category/Health_and_safety', group: 'Professional & B2B Services' },
      { name: 'Fire Safety Consultants', url: '/category/Fire_safety_consultants', group: 'Professional & B2B Services' },
      { name: 'Marketing', url: '/category/Marketing', group: 'Professional & B2B Services' },
      { name: 'Consulting', url: '/category/Consulting', group: 'Professional & B2B Services' },
      { name: 'Business Centres', url: '/category/Business_centres', group: 'Professional & B2B Services' },
      { name: 'Sales Outsourcing', url: '/category/Sales_outsourcing', group: 'Professional & B2B Services' },
      { name: 'Secretarial Services', url: '/category/Secretarial_services', group: 'Professional & B2B Services' },
      { name: 'Public Relations', url: '/category/Public_relations', group: 'Professional & B2B Services' },

      // Technology & Software - EXACT hrefs from HTML (count >= 5)
      { name: 'Communications', url: '/category/Communications', group: 'Technology & Software' },
      { name: 'Computer Services', url: '/category/Computer_services', group: 'Technology & Software' },
      { name: 'Computer Software Solution', url: '/category/Computer_software_solution', group: 'Technology & Software' },
      { name: 'Information Technology', url: '/category/Information_technology', group: 'Technology & Software' },
      { name: 'Networking', url: '/category/Networking', group: 'Technology & Software' },
      { name: 'Web Design', url: '/category/Web_Design', group: 'Technology & Software' },
      { name: 'Computer Consumables', url: '/category/Computer_consumables', group: 'Technology & Software' },
      { name: 'Web Development', url: '/category/Web_development', group: 'Technology & Software' },
      { name: 'Software Applications', url: '/category/Software_applications', group: 'Technology & Software' },
      { name: 'Software', url: '/category/Software', group: 'Technology & Software' },
      { name: 'Web Services', url: '/category/Web_services', group: 'Technology & Software' },
      { name: 'Computers Hardware', url: '/category/Computers_hardware', group: 'Technology & Software' },

      // Property & Real Estate - EXACT hrefs from HTML (count >= 5)
      { name: 'Cleaning', url: '/category/Cleaning', group: 'Property & Real Estate' },
      { name: 'Real Estate Agents', url: '/category/Estate_agents', group: 'Property & Real Estate' },
      { name: 'Interior Design', url: '/category/Interior_design', group: 'Property & Real Estate' },
      { name: 'Fire Safety Equipment', url: '/category/Fire_safety_equipment', group: 'Property & Real Estate' },
      { name: 'Property Consultants', url: '/category/Property_consultants', group: 'Property & Real Estate' },
      { name: 'Property Development', url: '/category/Property_development', group: 'Property & Real Estate' },

      // Logistics & Services - EXACT hrefs from HTML (count >= 5)
      { name: 'Logistics', url: '/category/Logistics', group: 'Logistics & Services' },

      // Medical & Dentistry - EXACT hrefs from HTML (count >= 5)
      { name: 'Doctors and Clinics', url: '/category/Doctors_and_Clinics', group: 'Medical & Dentistry' },
      { name: 'Beauty Products', url: '/category/Beauty_products', group: 'Medical & Dentistry' },
      { name: 'Health Care', url: '/category/Health_care', group: 'Medical & Dentistry' },
      { name: 'Medical Equipment', url: '/category/Medical_equipment', group: 'Medical & Dentistry' },
      { name: 'Dentists', url: '/category/Dentists', group: 'Medical & Dentistry' },
      { name: 'Beauty Professionals', url: '/category/Beauty_professionals', group: 'Medical & Dentistry' },
      { name: 'Opticians', url: '/category/Opticians', group: 'Medical & Dentistry' },
      { name: 'Complementary Therapy', url: '/category/Complementary_therapy', group: 'Medical & Dentistry' },
      { name: 'Pharmacies', url: '/category/Pharmacies', group: 'Medical & Dentistry' }
    ];
  }

  /**
   * Initialize browser with anti-detection and ad blocking
   */
  async init() {
    this.browser = await chromium.launch({
      headless: false,
      args: [
        '--disable-blink-features=AutomationControlled',
        '--disable-dev-shm-usage',
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-extensions',
        '--disable-images',  // Block images to speed up scraping
        '--disable-javascript-harmony-shipping',
        '--disable-jit',
        '--disable-web-security',
        '--disable-features=IsolateOrigins,site-per-process'
      ]
    });

    this.context = await this.browser.newContext({
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      viewport: { width: 1920, height: 1080 },
      locale: 'en-OM',
      timezoneId: 'Asia/Muscat',
      // Block ads and trackers
      extraHTTPHeaders: {
        'Accept-Language': 'en-US,en;q=0.9',
        'DNT': '1'
      }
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
    // 1. Normalize phone number (Oman format +968)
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
   * Process phone number for Oman (+968)
   * Oman phone numbers typically have 8 digits after +968
   */
  processPhoneNumber(phone) {
    if (!phone || typeof phone !== 'string') {
      return { valid: false, reason: 'Phone is missing' };
    }

    // Remove ALL whitespace first
    let cleaned = phone.trim().replace(/\s+/g, '');

    // Remove other special chars except +
    cleaned = cleaned.replace(/[\-\(\)]/g, '');

    // If has +968, extract and validate digits
    if (cleaned.includes('+968')) {
      // Oman phone numbers typically have 8 digits after +968
      const match = cleaned.match(/\+968(\d{8})/);
      if (match) {
        return {
          normalized: `+968${match[1]}`,
          valid: true,
          reason: null
        };
      }
    }

    // If no +968 but has digits, add it
    if (!cleaned.includes('+968')) {
      const digitsOnly = cleaned.replace(/\D/g, '');
      // Oman numbers are typically 8 digits
      if (digitsOnly.length === 8) {
        return {
          normalized: `+968${digitsOnly}`,
          valid: true,
          reason: null
        };
      }
      // Also accept 9 digits (some formats)
      if (digitsOnly.length === 9) {
        return {
          normalized: `+968${digitsOnly}`,
          valid: true,
          reason: null
        };
      }
    }

    return { valid: false, reason: 'Invalid Oman phone format' };
  }

  /**
   * Extract business data from listing card
   * Similar structure to Yello UAE: .company class with h3 > a for name
   */
  async extractFromListingCard(listing) {
    try {
      // Get company name from h3 > a (like Yello UAE)
      let companyName = 'Unknown';
      try {
        const heading = listing.locator('h3 a, h2 a, h4 a').first();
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

      // Get phone number - try multiple patterns like Yello UAE
      let phoneNumber = null;
      try {
        // Pattern 1: Phone icon with span (like Yello UAE)
        // <div class="s"><i class="fa fa-phone"></i><span>PHONE_NUMBER</span></div>
        const phoneSpan = listing.locator('.s .fa-phone, .fa-phone').locator('xpath=..').locator('span');
        if (await phoneSpan.count() > 0) {
          const phoneText = await phoneSpan.first().textContent();
          if (phoneText) {
            const phoneResult = this.processPhoneNumber(phoneText.trim());
            if (phoneResult.valid) {
              phoneNumber = phoneResult.normalized;
              console.log(`      🔍 Phone found (from icon): ${phoneNumber}`);
            }
          }
        }

        // Pattern 2: Look for phone icon classes
        if (!phoneNumber) {
          const phoneIcon = listing.locator('[class*="phone"], [class*="Phone"]').first();
          if (await phoneIcon.count() > 0) {
            const parent = phoneIcon.locator('..');
            const parentText = await parent.textContent();

            if (parentText) {
              const phoneMatch = parentText.match(/\+968[\s\-]?(\d{8})/);
              if (phoneMatch) {
                phoneNumber = `+968${phoneMatch[1]}`;
                console.log(`      🔍 Phone found (from icon parent): ${phoneNumber}`);
              }
            }
          }
        }

        // Pattern 3: Scan entire card text for Oman phone patterns
        if (!phoneNumber) {
          const cardText = await listing.textContent();
          console.log(`      📄 Card text preview: ${cardText.substring(0, 200)}...`);

          // Try Oman phone patterns: +968 followed by space/dash and 8 digits
          let phoneMatch = cardText.match(/\+968[\s\-]?(\d{8})/);
          if (phoneMatch) {
            phoneNumber = `+968${phoneMatch[1]}`;
            console.log(`      🔍 Phone found (with +968): ${phoneNumber}`);
          } else {
            // Pattern 4: Any 8 consecutive digits
            phoneMatch = cardText.match(/\b(\d{8})\b/);
            if (phoneMatch) {
              phoneNumber = `+968${phoneMatch[1]}`;
              console.log(`      🔍 Phone found (8 digits): ${phoneNumber}`);
            } else {
              console.log(`      🔍 No phone pattern found in card`);
            }
          }
        }
      } catch (e) {
        console.log(`      ⚠️  Could not extract phone: ${e.message}`);
      }

      // Get detail page URL for website extraction
      let detailUrl = null;
      try {
        const link = listing.locator('h3 a, h2 a, h4 a').first();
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
   * Navigate to a specific category
   * Direct URL navigation like Yello UAE
   */
  async navigateToCategory(page, category) {
    console.log(`\n📂 Navigating to category: ${category.name}`);

    try {
      // Direct navigation to category URL
      const categoryUrl = `${this.sourceConfig.baseUrl}${category.url}`;
      console.log(`  📍 Navigating to: ${categoryUrl}`);

      await page.goto(categoryUrl, {
        waitUntil: 'domcontentloaded',
        timeout: 60000
      });

      // Check for 404 error page
      const pageContent = await page.content();
      if (pageContent.includes('404 error') ||
          pageContent.includes('Page not found') ||
          pageContent.includes('not there') ||
          pageContent.includes('Go to home page')) {
        console.log('  ⚠️  Category returns 404 error, skipping...');
        return false;
      }

      console.log('  ✅ Category page loaded');
      await sleep(randomDelay(2000, 3000));
      return true;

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

      // Get all business listings - use .company class like Yello UAE
      const listings = page.locator('.company');
      const listingCount = await listings.count();

      console.log(`    Found ${listingCount} businesses`);

      if (listingCount === 0) {
        console.log('    ⏭️  No more businesses, moving to next category');
        hasMorePages = false;
        break;
      }

      // Process each listing
      for (let i = 0; i < listingCount && this.stats.scraped < this.maxCompanies; i++) {
        try {
          const listing = listings.nth(i);

          // Extract data from listing WITHOUT clicking
          const data = await this.extractFromListingCard(listing);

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

          // Random delay between listings
          await sleep(randomDelay(1000, 2000));
        } catch (e) {
          console.log(`    ⚠️  Listing error: ${e.message}`);
          continue;
        }
      }

      // Save pagination state
      await this.savePaginationState({
        category: category.name,
        lastPage: currentPage,
        timestamp: new Date().toISOString()
      });

      // Check for next page - try to find page number link like Yello UAE
      try {
        const nextPageLink = page.locator(`a:has-text("${currentPage + 1}")`).first();
        const hasNextPage = await nextPageLink.count() > 0 && await nextPageLink.isVisible();

        if (hasNextPage && this.stats.scraped < this.maxCompanies) {
          currentPage++;
          await nextPageLink.click();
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
      console.log('🌐 Starting OmanYP scraper...\n');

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

module.exports = OmanYPScraper;
