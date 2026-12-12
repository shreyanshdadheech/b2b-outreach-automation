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
 * YellowPages Bahrain Scraper
 * Scrapes business leads from https://bahrainyellowpagesonline.com
 *
 * Navigation Flow:
 * 1. Navigate to homepage
 * 2. Click on category menu (Arts & Crafts Market, etc.)
 * 3. Filter by subcategory (Gift And Novelty Dealers, etc.)
 * 4. Extract company names and phone numbers from cards
 * 5. Handle pagination (Page : 1 | 2 | 3 | 4 | 5 | 6)
 */
class YellowPagesBahrainScraper {
  constructor(options = {}) {
    this.sourceConfig = sourcesConfig.sources.yellowpagesbahrain;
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
    this.paginationFile = './src/config/yellowPagesBahrain_pagination.json';

    // ICP Categories for Bahrain
    this.icpCategories = [
      { name: 'Medical & Clinics', group: 'Medical & Dentistry' },
      { name: 'Hospitals', group: 'Medical & Dentistry' },
      { name: 'Dentists', group: 'Medical & Dentistry' },
      { name: 'Real Estate', group: 'Property & Real Estate' },
      { name: 'Real Estate Agents', group: 'Property & Real Estate' },
      { name: 'Business Services', group: 'Professional & B2B Services' },
      { name: 'Accountants', group: 'Professional & B2B Services' },
      { name: 'Lawyers & Legal Consultants', group: 'Professional & B2B Services' },
      { name: 'Consultants', group: 'Professional & B2B Services' },
      { name: 'Computer Services', group: 'Technology & Software' },
      { name: 'Information Technology', group: 'Technology & Software' },
      { name: 'Logistics', group: 'Logistics & Services' },
      { name: 'Transport', group: 'Logistics & Services' },
      { name: 'Gift And Novelty Dealers', group: 'Professional & B2B Services' },
      { name: 'Arts & Crafts Market', group: 'Professional & B2B Services' }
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
        '--disable-blink-features=AutomationControlled',
        '--disable-notifications',
        '--block-new-web-contents',
        '--disable-popup-blocking'
      ]
    });

    this.context = await this.browser.newContext({
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      viewport: { width: 1920, height: 1080 },
      locale: 'en-BH',
      timezoneId: 'Asia/Bahrain',
      permissions: ['geolocation'],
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
    // 1. Normalize phone number (Bahrain format +973)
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
      // Try to update status, but don't fail if it errors
      const statusUpdated = await updateLeadStatus(phoneResult.normalized, 'ready', true, false);
      if (statusUpdated) {
        this.stats.validated++;
      } else {
        console.log(`    ⚠️  Status update failed, but lead was inserted`);
      }

      // Add to Google Sheets regardless of status update success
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
        validated: statusUpdated, // Only mark as validated if status update succeeded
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
   * Process phone number for Bahrain (+973)
   */
  processPhoneNumber(phone) {
    if (!phone || typeof phone !== 'string') {
      return { valid: false, reason: 'Phone is missing' };
    }

    // Remove ALL whitespace first
    let cleaned = phone.trim().replace(/\s+/g, '');

    // Remove other special chars except +
    cleaned = cleaned.replace(/[\-\(\)]/g, '');

    // If has +973, extract and validate digits
    if (cleaned.includes('+973')) {
      // Bahrain phone numbers typically have 8 digits after +973
      const match = cleaned.match(/\+973(\d{8})/);
      if (match) {
        return {
          normalized: `+973${match[1]}`,
          valid: true,
          reason: null
        };
      }
    }

    // If no +973 but has digits, add it
    if (!cleaned.includes('+973')) {
      const digitsOnly = cleaned.replace(/\D/g, '');
      // Bahrain phone numbers are 8 digits
      if (digitsOnly.length === 8) {
        return {
          normalized: `+973${digitsOnly}`,
          valid: true,
          reason: null
        };
      }
    }

    return { valid: false, reason: 'Invalid Bahrain phone format' };
  }

  /**
   * Extract business data from search result card
   * Cards use .search-page-result structure
   */
  async extractFromSearchCard(card) {
    try {
      // Get company name - typically in a heading within the card
      let companyName = 'Unknown';
      try {
        // Try multiple selectors for company name
        const nameElement = card.locator('h1, h2, h3, h4, h5, h6').first();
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

          // Look for the first line that doesn't look like phone/category
          for (const line of lines) {
            if (!line.match(/^\d+$/) && !line.match(/^Price/i) && !line.match(/^View/i) && line.length > 2) {
              companyName = line;
              break;
            }
          }

          if (companyName === 'Unknown' && lines.length > 0) {
            companyName = lines[0];
          }
        }
      } catch (e) {
        console.log(`      ⚠️  Could not extract company name: ${e.message}`);
      }

      // Get phone number - visible text or clickable link
      let phoneNumber = null;
      try {
        const cardText = await card.textContent();

        // Try multiple Bahrain phone patterns
        // Pattern 1: +973XXXXXXXX or 973XXXXXXXX (with various separators)
        let phoneMatch = cardText.match(/\+?973[\s\-\.\)]?[\d\s]{8,12}/);
        if (phoneMatch) {
          phoneNumber = phoneMatch[0].replace(/[\s\-\.\(\)]/g, '');
          console.log(`      🔍 Phone found (with 973): ${phoneNumber}`);
        } else {
          // Pattern 2: Phone number in format XXXX-XXXX or XXXX XXXX
          phoneMatch = cardText.match(/\d{4}[\s\-\.]\d{4}/);
          if (phoneMatch) {
            phoneNumber = phoneMatch[0].replace(/[\s\-\.]/g, '');
            if (phoneNumber.length === 8) {
              phoneNumber = '+973' + phoneNumber;
              console.log(`      🔍 Phone found (8 digits): ${phoneNumber}`);
            }
          } else {
            // Pattern 3: Any 8 consecutive digits (Bahrain numbers are 8 digits)
            phoneMatch = cardText.match(/\b\d{8}\b/);
            if (phoneMatch) {
              phoneNumber = '+973' + phoneMatch[0];
              console.log(`      🔍 Phone found (8 digits): ${phoneNumber}`);
            } else {
              // Pattern 4: Look for phone in clickable links or specific elements
              const phoneElement = card.locator('a[href*="tel"], a[href*="phone"]').first();
              if (await phoneElement.count() > 0) {
                const href = await phoneElement.getAttribute('href');
                if (href) {
                  phoneNumber = href.replace(/tel:/i, '').replace(/[\s\-\(\)]/g, '');
                  if (!phoneNumber.startsWith('+973') && phoneNumber.length === 8) {
                    phoneNumber = '+973' + phoneNumber;
                  }
                  console.log(`      🔍 Phone found (from link): ${phoneNumber}`);
                }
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
   * Flow: Click category menu → Click subcategory → Navigate to results
   */
  async navigateToCategory(page, category) {
    console.log(`\n📂 Navigating to: ${category.name}`);

    try {
      // Step 1: Go to homepage
      console.log('  1️⃣  Going to homepage...');
      await page.goto(this.sourceConfig.baseUrl, {
        waitUntil: 'domcontentloaded',
        timeout: 60000
      });
      console.log('  ✅ Homepage loaded');

      await page.waitForLoadState('domcontentloaded').catch(() => {});
      await sleep(randomDelay(2000, 3000));
      await handleCloudflare(page);
      await performHumanLikeActions(page);

      // Step 2: Look for category menu item
      console.log(`  2️⃣  Looking for category: "${category.name}"...`);

      // Try to find the category in the page text/links
      // Based on Playwright: await page.getByText('Arts & Crafts Market Gift And').click();
      const categoryLink = page.getByText(category.name, { exact: false }).first();
      const categoryCount = await categoryLink.count();
      console.log(`  🔍 Category link count: ${categoryCount}`);

      if (categoryCount > 0) {
        console.log('  ✅ Clicking category link...');
        await categoryLink.click();
        console.log('  ✅ Category clicked successfully');

        await sleep(randomDelay(2000, 3000));

        // Step 3: Look for subcategory if applicable
        // Based on Playwright: await page.getByRole('listitem').filter({ hasText: 'Gift And Novelty Dealers' }).click();
        const subcategoryText = category.name; // In Bahrain, category name might be the subcategory
        const subcategoryItem = page.getByRole('listitem').filter({ hasText: subcategoryText }).first();
        const subcategoryCount = await subcategoryItem.count();

        if (subcategoryCount > 0) {
          console.log(`  3️⃣  Clicking subcategory: "${subcategoryText}"...`);
          await subcategoryItem.click();
          await sleep(randomDelay(2000, 3000));

          // Click the actual link
          const subcategoryLink = page.getByRole('link', { name: subcategoryText }).first();
          if (await subcategoryLink.count() > 0) {
            await subcategoryLink.click();
            console.log('  ✅ Subcategory link clicked');
          }
        }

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

    await handleCloudflare(page);
    await performHumanLikeActions(page);
    await sleep(randomDelay(2000, 3000));

    // Start from saved page or page 1
    let currentPage = startPage;
    let hasMorePages = true;

    while (hasMorePages && this.stats.scraped < this.maxCompanies) {
      console.log(`  📄 Page ${currentPage}`);

      // Wait for listings to load
      await page.waitForLoadState('domcontentloaded').catch(() => {});
      await sleep(randomDelay(2000, 3000));

      // Get all search result cards
      // Based on structure: .search-page-result > div
      const cards = page.locator('.search-page-result > div, .search-page-result');
      let cardCount = await cards.count();

      // Fallback selectors
      if (cardCount === 0) {
        const fallbackCards = page.locator('.col-md-12.col-sm-12, .search-result, .listing-item, .card');
        cardCount = await fallbackCards.count();
        if (cardCount > 0) {
          // Use fallback cards
          for (let i = 0; i < cardCount && this.stats.scraped < this.maxCompanies; i++) {
            try {
              const card = fallbackCards.nth(i);
              const data = await this.extractFromSearchCard(card);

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
                  } else {
                    console.log(`    ⚠️  Rejected: ${leadResult.reason}`);
                  }
                } else {
                  console.log(`    ⏭️  Skipped: ${leadResult.reason}`);
                }
              }

              await sleep(randomDelay(1000, 2000));
            } catch (e) {
              console.log(`    ⚠️  Card error: ${e.message}`);
              continue;
            }
          }
        }
      } else {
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
            const data = await this.extractFromSearchCard(card);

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
                } else {
                  console.log(`    ⚠️  Rejected: ${leadResult.reason}`);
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
      }

      // Save pagination state
      await this.savePaginationState({
        category: category.name,
        lastPage: currentPage,
        timestamp: new Date().toISOString()
      });

      // Check for next page
      // Based on Playwright: await page.getByRole('link', { name: '2', exact: true }).click();
      try {
        const nextPageLink = page.getByRole('link', { name: `${currentPage + 1}`, exact: true }).first();
        const hasNextPage = await nextPageLink.count() > 0 && await nextPageLink.isVisible();

        if (hasNextPage && this.stats.scraped < this.maxCompanies) {
          currentPage++;
          console.log(`    ➡️  Going to page ${currentPage}...`);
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
      console.log('🌐 Starting YellowPages Bahrain scraper...\n');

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

      console.log(`\n📊 Scraping complete!`);
      console.log(`  Total processed: ${this.stats.scraped}`);
      console.log(`  Inserted: ${this.stats.inserted}`);
      console.log(`  Validated: ${this.stats.validated}`);
      console.log(`  Rejected: ${this.stats.rejected}`);
      console.log(`  Skipped: ${this.stats.skipped}`);

      // Upload to Google Sheets
      if (this.sheetData.length > 0) {
        console.log(`\n📤 Uploading ${this.sheetData.length} validated leads to Google Sheets...`);
        await appendToSheet(this.sheetData);
      } else {
        console.log(`\n⚠️  No validated leads to upload to Google Sheets`);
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

module.exports = YellowPagesBahrainScraper;
