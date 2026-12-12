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
 * YellowPages UAE Scraper
 * Scrapes business leads from https://www.yellowpages.ae using category navigation
 * Targets ICP-aligned categories: Travel, E-commerce, Real Estate, Legal, HR, Medical, etc.
 */
class YellowPagesUAEScraper {
  constructor(options = {}) {
    this.sourceConfig = sourcesConfig.sources.yellowpagesuae;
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
    this.paginationFile = './src/config/yellowPagesUAE_pagination.json';

    // Cookie persistence
    this.cookiesFile = './src/config/yellowPagesUAE_cookies.json';

    // ICP categories - navigate by clicking on category and subcategory
    // Structure: /category → click category letter → click category → click subcategory
    this.icpCategories = [
      { name: 'Travel & Tourism', letter: 'T', group: 'Technology & Software' },
      { name: 'E Commerce', letter: 'E', group: 'Technology & Software' },
      { name: 'IT Services & Networking', letter: 'I', group: 'Technology & Software' },
      { name: 'Computer Services', letter: 'C', group: 'Technology & Software' },
      { name: 'Real Estate Agent & Property Dealers', letter: 'R', group: 'Property & Real Estate' },
      { name: 'Advocates & Legal Advisory Services', letter: 'A', group: 'Professional & B2B Services' },
      { name: 'Human Resources & Manpower', letter: 'H', group: 'Professional & B2B Services' },
      { name: 'Medical & Clinics', letter: 'M', group: 'Medical & Dentistry' },
      { name: 'Business Services', letter: 'B', group: 'Professional & B2B Services' }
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
      locale: 'en-AE',
      timezoneId: 'Asia/Dubai',
      permissions: ['geolocation'], // Deny notifications by not including 'notifications'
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
        'Cache-Control': 'max-age-0'
      },
      ignoreHTTPSErrors: true
    });

    // Load cookies from previous session
    await this.loadCookies(this.context);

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

      // BLOCK NOTIFICATION POPUPS COMPLETELY
      // Override Notification permission to always be 'denied'
      Object.defineProperty(Notification, 'permission', {
        get: () => 'denied'
      });

      // Override requestPermission to always return denied
      Notification.requestPermission = () => Promise.resolve('denied');

      // Mock permissions query to always deny notifications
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
   * Load cookies from file to bypass popups
   */
  async loadCookies(context) {
    try {
      const fs = require('fs');
      if (fs.existsSync(this.cookiesFile)) {
        const cookiesData = fs.readFileSync(this.cookiesFile, 'utf8');
        const cookies = JSON.parse(cookiesData);
        await context.addCookies(cookies);
        console.log('✅ Cookies loaded from previous session');
        return true;
      }
    } catch (e) {
      console.log('⚠️  Could not load cookies:', e.message);
    }
    return false;
  }

  /**
   * Save cookies to file for future sessions
   */
  async saveCookies(context) {
    try {
      const fs = require('fs');
      const cookies = await context.cookies();
      const cookiesData = JSON.stringify(cookies, null, 2);
      fs.writeFileSync(this.cookiesFile, cookiesData, 'utf8');
      console.log('✅ Cookies saved for next session');
    } catch (e) {
      console.log('⚠️  Could not save cookies:', e.message);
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
      // UAE phone numbers can have 7-9 digits after +971
      // Mobile: +971 5X XXX XXXX (9 digits)
      // Landline: +971 X XXX XXXX (8 digits typically, but can vary)
      const match = cleaned.match(/\+971(\d{7,9})/);
      if (match) {
        const digits = match[1];
        // Add leading 0 if it's a landline (starts with 2, 3, 4, 6, 7, 9)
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
   * Extract business data from product card
   */
  async extractFromProductCard(card, page) {
    try {
      // Get company name
      let companyName = 'Unknown';
      try {
        const nameElement = card.locator('.featured-item-details h2, .featured-item-details h3, .featured-item-details h4').first();
        if (await nameElement.count() > 0) {
          const name = await nameElement.textContent();
          if (name) {
            companyName = name.trim();
          }
        }
      } catch (e) {
        // Fallback to any heading
        const heading = card.locator('h2, h3, h4').first();
        if (await heading.count() > 0) {
          const name = await heading.textContent();
          if (name) {
            companyName = name.trim();
          }
        }
      }

      // Get phone number from sponsor-number class
      // Strategy: Click ONCE to reveal, then extract, but DON'T click again
      let phoneNumber = null;
      try {
        const phoneElement = card.locator('.sponsor-number').first();
        const phoneCount = await phoneElement.count();

        if (phoneCount > 0) {
          // Get the phone number text to see if we need to click
          const phoneText = await phoneElement.textContent();

          if (phoneText && phoneText.toLowerCase().includes('click')) {
            // Phone number is hidden, click ONCE to reveal it
            console.log(`      📞 Clicking to reveal phone number...`);
            await phoneElement.click();

            // Wait a moment for the number to be revealed
            await sleep(randomDelay(500, 1000));

            // Handle any popup that might appear after clicking
            await this.handlePushNotificationPopup(page);

            // Now extract the revealed phone number
            const revealedPhoneText = await phoneElement.textContent();
            if (revealedPhoneText && !revealedPhoneText.toLowerCase().includes('click')) {
              phoneNumber = revealedPhoneText.trim();
              console.log(`      📞 Phone revealed: ${phoneNumber}`);
            }
          } else if (phoneText && !phoneText.toLowerCase().includes('click')) {
            // Phone number is already visible, extract it directly
            phoneNumber = phoneText.trim();
            console.log(`      📞 Phone already visible: ${phoneNumber}`);
          }
        }
      } catch (e) {
        console.log(`      ⚠️  Could not extract phone: ${e.message}`);
      }

      // Get detail page URL
      let detailUrl = null;
      try {
        const link = card.locator('a[href*="/product/"]').first();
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
   * Handle push notification popup
   * ALWAYS clicks "OK" on the "Please click on OK to subscribe for push notifications" dialog
   * The popup appears with various IDs: #mat-dialog-0, #mat-dialog-1, #mat-dialog-2, etc.
   * This popup can appear randomly on ANY page
   */
  async handlePushNotificationPopup(page) {
    try {
      // Check multiple times with short intervals since popup appears randomly
      for (let attempt = 0; attempt < 3; attempt++) {
        // Wait a bit for the popup to appear
        await sleep(randomDelay(300, 500));

        // Method 1: Look for the specific text "Please click on OK to"
        const popupText = page.getByText('Please click on OK to');
        const textCount = await popupText.count();

        if (textCount > 0) {
          console.log('      🔔 Push notification popup detected (by text)...');

          // ALWAYS click OK button (not Cancel)
          const okButton = page.getByRole('button', { name: 'Ok' });
          const okCount = await okButton.count();

          if (okCount > 0) {
            await okButton.first().click();
            console.log('      ✅ Clicked OK on notification popup');
            await sleep(randomDelay(500, 1000));
            return; // Exit after handling
          }
        }

        // Method 2: Check for dialog containers
        const dialogBackdrop = page.locator('.cdk-overlay-backdrop');
        if (await dialogBackdrop.count() > 0) {
          const isVisible = await dialogBackdrop.first().isVisible();
          if (isVisible) {
            console.log('      🔔 Dialog backdrop detected, looking for OK button...');
            const okButton = page.getByRole('button', { name: 'Ok' });
            if (await okButton.count() > 0) {
              await okButton.first().click();
              console.log('      ✅ Clicked OK on dialog');
              await sleep(randomDelay(500, 1000));
              return; // Exit after handling
            }
          }
        }
      }
    } catch (e) {
      // Ignore popup handling errors
      console.log(`      ⚠️  Popup handler error: ${e.message}`);
    }
  }

  /**
   * Navigate to a specific category by clicking through the hierarchy
   * Flow: /category → click letter → click category → return list of subcategories
   * Returns: { success: boolean, subcategories: array of {name, link} }
   */
  async navigateToCategory(page, category) {
    console.log(`\n📂 Navigating to: ${category.name}`);

    try {
      // Step 1: Go to main categories page
      console.log('  1️⃣  Going to /category page...');
      await page.goto('https://www.yellowpages.ae/category', {
        waitUntil: 'domcontentloaded',
        timeout: 60000
      });
      console.log('  🔍 DEBUG: Page loaded');

      // Handle popup after initial load
      await page.waitForLoadState('domcontentloaded').catch(() => {});
      await sleep(randomDelay(1000, 1500));

      // Save cookies after first page load (captures popup preferences)
      await this.saveCookies(this.context);

      await this.handlePushNotificationPopup(page);

      await handleCloudflare(page);
      await performHumanLikeActions(page);
      await sleep(randomDelay(2000, 3000));

      // Step 2: Click on the category letter (A, B, C, etc.)
      console.log(`  2️⃣  Clicking on letter "${category.letter}"...`);

      // Try clicking the letter in the #all-letters section
      const letterLink = page.locator('#all-letters').getByText(category.letter, { exact: true }).first();
      const letterCount = await letterLink.count();
      console.log(`  🔍 DEBUG: Letter "${category.letter}" count: ${letterCount}`);

      if (letterCount > 0) {
        console.log('  🔍 DEBUG: Clicking letter link...');
        await letterLink.click();
        console.log('  🔍 DEBUG: Letter clicked successfully');

        // Wait for page to load after clicking letter
        await page.waitForLoadState('domcontentloaded').catch(() => {});

        // CRITICAL: Wait longer for popup to appear after clicking letter
        // The popup appears after the letter click, so we need to wait for it
        console.log('  🔍 DEBUG: Waiting 5 seconds for popup to appear...');
        await sleep(5000);

        // Handle popup after clicking letter (CRITICAL - this is when popup appears)
        console.log('  🔍 DEBUG: Calling popup handler after letter click...');
        await this.handlePushNotificationPopup(page);
        console.log('  🔍 DEBUG: Popup handler complete');
      } else {
        console.log(`    ⚠️  Could not find letter "${category.letter}"`);
        return { success: false, subcategories: [] };
      }

      // Step 3: Click on the category name
      console.log(`  3️⃣  Clicking on category "${category.name}"...`);
      await page.waitForLoadState('domcontentloaded').catch(() => {});

      // Look for the category link and click it
      const categoryLink = page.getByRole('link', { name: category.name, exact: true }).first();
      const categoryCount = await categoryLink.count();
      console.log(`  🔍 DEBUG: Category link count: ${categoryCount}`);

      if (categoryCount > 0) {
        console.log('  🔍 DEBUG: Clicking category link...');
        await categoryLink.click();
        console.log('  🔍 DEBUG: Category clicked successfully');

        await sleep(randomDelay(2000, 3000));

        // Handle popup after clicking category
        await this.handlePushNotificationPopup(page);
      } else {
        console.log(`    ⚠️  Could not find category "${category.name}"`);
        return { success: false, subcategories: [] };
      }

      // Step 4: Get all subcategories (don't click yet)
      console.log(`  4️⃣  Looking for subcategories...`);

      // Wait for subcategories to load
      await page.waitForLoadState('domcontentloaded').catch(() => {});
      await sleep(randomDelay(3000, 4000));

      // Look for subcategory links - try multiple selectors
      let subcategoryLinks = page.locator('app-all-categories a[href*="/category/"]');
      let subcategoryCount = await subcategoryLinks.count();

      // Fallback: Try finding links within the category section
      if (subcategoryCount === 0) {
        subcategoryLinks = page.locator('.categories-list-item a');
        subcategoryCount = await subcategoryLinks.count();
      }

      // Another fallback: Try finding any links that look like categories
      if (subcategoryCount === 0) {
        subcategoryLinks = page.locator('a[href*="/category/"]');
        subcategoryCount = await subcategoryLinks.count();
      }

      console.log(`  🔍 DEBUG: Found ${subcategoryCount} potential subcategory links`);

      const subcategories = [];
      if (subcategoryCount > 0) {
        for (let i = 0; i < subcategoryCount; i++) {
          const link = subcategoryLinks.nth(i);
          const text = await link.textContent();
          const href = await link.getAttribute('href');
          if (text && href) {
            subcategories.push({
              name: text.trim(),
              link: href
            });
          }
        }
        console.log(`    Found ${subcategories.length} subcategories`);
      }

      console.log(`  ✅ Successfully navigated to ${category.name}`);
      return { success: true, subcategories };

    } catch (error) {
      console.log(`    ❌ Navigation error: ${error.message}`);
      return { success: false, subcategories: [] };
    }
  }

  /**
   * Navigate back to the subcategories list page
   * This is needed after scraping a subcategory to get back to the list
   */
  async navigateBackToSubcategories(page, category) {
    try {
      // Navigate back to the category page to see subcategories again
      await page.goto('https://www.yellowpages.ae/category', {
        waitUntil: 'domcontentloaded',
        timeout: 60000
      });

      // Click the letter
      const letterLink = page.locator('#all-letters').getByText(category.letter, { exact: true }).first();
      if (await letterLink.count() > 0) {
        await letterLink.click();
        await sleep(randomDelay(2000, 3000));
      }

      // Click the category
      const categoryLink = page.getByRole('link', { name: category.name, exact: true }).first();
      if (await categoryLink.count() > 0) {
        await categoryLink.click();
        await sleep(randomDelay(2000, 3000));
      }

      return true;
    } catch (e) {
      console.log(`    ⚠️  Could not navigate back: ${e.message}`);
      return false;
    }
  }

  /**
   * Click on a specific subcategory
   */
  async clickSubcategory(page, subcategory) {
    try {
      const subcategoryLink = page.getByRole('link', { name: subcategory.name, exact: true }).first();
      const count = await subcategoryLink.count();

      if (count > 0) {
        await subcategoryLink.click();
        await sleep(randomDelay(3000, 4000));
        await this.handlePushNotificationPopup(page);
        return true;
      }
      return false;
    } catch (e) {
      console.log(`    ⚠️  Could not click subcategory: ${e.message}`);
      return false;
    }
  }

  /**
   * Scrape a specific subcategory
   */
  async scrapeSubcategory(page, category, subcategory, startPage = 1, subcategoryIndex = 0) {
    console.log(`\n  📂 Subcategory: ${subcategory.name} (${subcategoryIndex + 1})`);

    // Click on the subcategory
    const clicked = await this.clickSubcategory(page, subcategory);
    if (!clicked) {
      console.log(`    ⏭️  Skipping subcategory (click failed)`);
      return false;
    }

    await handleCloudflare(page);
    await performHumanLikeActions(page);
    await sleep(randomDelay(2000, 3000));

    // Handle pagination: navigate to the correct page if startPage > 1
    let currentPage = 1; // We're currently on page 1 after navigation
    if (startPage > 1) {
      console.log(`  🔄 Navigating to page ${startPage}...`);
      // Try to find and click the page link directly - use specific selectors to avoid phone numbers
      try {
        const targetPageLink = page.locator(`a:has-text("${startPage}")`).first();
        const targetPageCount = await targetPageLink.count();

        if (targetPageCount > 0) {
          await targetPageLink.click();
          currentPage = startPage;
          await sleep(randomDelay(2000, 3000));
          console.log(`  ✅ Navigated to page ${currentPage}`);
        } else {
          console.log(`  ⚠️  Could not find page ${startPage} link, starting from page 1`);
        }
      } catch (e) {
        console.log(`  ⚠️  Could not navigate to page ${startPage}: ${e.message}`);
      }
    }

    let hasMorePages = true;
    let pagesWithAllSkipped = 0; // Track consecutive pages with all skipped businesses

    while (hasMorePages && this.stats.scraped < this.maxCompanies) {
      console.log(`  📄 Page ${currentPage}`);

      // Wait for listings to load
      await page.waitForLoadState('domcontentloaded').catch(() => {});
      await sleep(randomDelay(2000, 3000));

      // Get all product cards
      const cards = page.locator('app-product-card-v2');
      const cardCount = await cards.count();

      console.log(`    Found ${cardCount} businesses`);

      if (cardCount === 0) {
        console.log('    ⏭️  No more businesses in this subcategory');
        hasMorePages = false;
        break;
      }

      // Track if all businesses on this page are skipped
      let pageAllSkipped = true;
      let pageInsertedCount = 0;

      // Process each card
      for (let i = 0; i < cardCount && this.stats.scraped < this.maxCompanies; i++) {
        try {
          const card = cards.nth(i);

          // Extract data from card
          const data = await this.extractFromProductCard(card, page);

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
                pageInsertedCount++;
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

      // After processing the page, check if all were skipped
      if (pageAllSkipped) {
        pagesWithAllSkipped++;
        console.log(`    ⚠️  All businesses on this page were duplicates (${pagesWithAllSkipped} consecutive pages)`);

        // If 2+ consecutive pages have all skipped, subcategory is exhausted
        if (pagesWithAllSkipped >= 2) {
          console.log('    ✅ Subcategory exhausted (all businesses already in database)');
          hasMorePages = false;
          break;
        }
      } else {
        pagesWithAllSkipped = 0; // Reset counter if we found new businesses
      }

      // Check for next page
      try {
        // Click on pagination navigation first (from Playwright script)
        await page.getByRole('navigation', { name: 'Pagination' }).click().catch(() => {});

        // Then click the specific page
        const nextPageLink = page.getByText(`page ${currentPage + 1}`);
        const hasNextPage = await nextPageLink.count() > 0;

        if (hasNextPage && this.stats.scraped < this.maxCompanies) {
          // Save pagination state BEFORE moving to next page
          await this.savePaginationState({
            category: category.name,
            subcategoryIndex: subcategoryIndex,
            subcategoryName: subcategory.name,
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

    console.log(`    ✅ Completed "${subcategory.name}" (Page ${currentPage})`);
    return true;
  }

  /**
   * Scrape a category (iterates through all subcategories)
   * Pagination state format: { category: "CategoryName", subcategoryIndex: 0, subcategoryName: "SubcategoryName", lastPage: 1 }
   */
  async scrapeCategory(page, category, startPage = 1, startSubcategoryIndex = 0, startSubcategoryName = null) {
    console.log(`\n📂 Category: ${category.name} (${category.group})`);

    // Navigate to category through the hierarchy and get subcategories
    const navResult = await this.navigateToCategory(page, category);
    if (!navResult.success) {
      console.log(`    ⏭️  Skipping category (navigation failed)`);
      return;
    }

    const { subcategories } = navResult;
    if (subcategories.length === 0) {
      console.log(`    ⏭️  No subcategories found`);
      return;
    }

    console.log(`    📋 Found ${subcategories.length} subcategories: ${subcategories.map(s => s.name).join(', ')}`);

    // Determine starting subcategory
    let startIndex = 0;
    if (startSubcategoryName) {
      startIndex = subcategories.findIndex(s => s.name === startSubcategoryName);
      if (startIndex === -1) {
        console.log(`    ⚠️  Previous subcategory "${startSubcategoryName}" not found, starting from first`);
        startIndex = 0;
      }
    } else {
      startIndex = startSubcategoryIndex;
    }

    const subcategoriesToProcess = subcategories.slice(startIndex);
    console.log(`    🔄 Processing ${subcategoriesToProcess.length} subcategories starting from index ${startIndex}`);

    // Process each subcategory
    for (let i = 0; i < subcategoriesToProcess.length; i++) {
      if (this.stats.scraped >= this.maxCompanies) {
        console.log(`\n✅ Reached maximum company limit (${this.maxCompanies})`);
        break;
      }

      const subcategory = subcategoriesToProcess[i];
      const actualIndex = startIndex + i;

      // Determine starting page for this subcategory
      const subcategoryStartPage = (i === 0 && startPage > 1) ? startPage : 1;

      // Save state before processing subcategory
      await this.savePaginationState({
        category: category.name,
        subcategoryIndex: actualIndex,
        subcategoryName: subcategory.name,
        lastPage: 1,
        timestamp: new Date().toISOString()
      });

      // Navigate back to subcategories list for all except the first one
      // (First one is already there from navigateToCategory)
      if (i > 0) {
        console.log(`    🔄 Navigating back to subcategories list...`);
        const navigatedBack = await this.navigateBackToSubcategories(page, category);
        if (!navigatedBack) {
          console.log(`    ⏭️  Skipping to next subcategory (navigation failed)`);
          continue;
        }
      }

      const completed = await this.scrapeSubcategory(page, category, subcategory, subcategoryStartPage, actualIndex);

      if (!completed) {
        console.log(`    ⏭️  Skipping to next subcategory`);
      }
    }

    // Mark category as completed (all subcategories done)
    await this.savePaginationState({
      category: null,
      subcategoryIndex: 0,
      subcategoryName: null,
      lastPage: 1,
      timestamp: new Date().toISOString()
    });
    console.log(`    🔄 Category "${category.name}" completed (all subcategories done)`);
  }

  /**
   * Main scrape function
   */
  async scrape() {
    await this.init();
    const page = await this.context.newPage();
    page.setDefaultTimeout(60000);

    try {
      console.log('🌐 Starting YellowPages UAE scraper...\n');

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
      const lastSubcategoryIndex = paginationState.subcategoryIndex || 0;
      const lastSubcategoryName = paginationState.subcategoryName || null;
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
        console.log(`🔄 Continuing from: ${lastCategory}`);
        if (lastSubcategoryName) {
          console.log(`   Subcategory: ${lastSubcategoryName} (index ${lastSubcategoryIndex}), Page ${lastPage}\n`);
        } else {
          console.log(`   Page ${lastPage}\n`);
        }
      } else {
        console.log(`🔄 Starting fresh from first category\n`);
      }

      // Scrape each category
      for (const category of categoriesToProcess) {
        if (this.stats.scraped >= this.maxCompanies) {
          console.log(`\n✅ Reached maximum company limit (${this.maxCompanies})`);
          break;
        }

        // Determine starting parameters for this category
        const isResumingCategory = (category.name === lastCategory);
        const startPage = isResumingCategory ? lastPage : 1;
        const startSubcategoryIndex = isResumingCategory ? lastSubcategoryIndex : 0;
        const startSubcategoryName = isResumingCategory ? lastSubcategoryName : null;

        await this.scrapeCategory(page, category, startPage, startSubcategoryIndex, startSubcategoryName);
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

      // Save cookies at the end for next session
      await this.saveCookies(this.context);

      return this.stats;
    } catch (error) {
      console.error('❌ Scraping error:', error);
      return this.stats;
    } finally {
      await this.browser.close();
    }
  }
}

module.exports = YellowPagesUAEScraper;
