const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

// Import utilities
const { checkPhoneNumberExists, insertLead, updateLeadStatus } = require('../../db/supabase.js');
const { processPhoneNumber } = require('../../validators/phoneValidator.js');
const { validateBusinessData } = require('../../validators/businessValidator.js');
const { createWhatsAppLink, checkICPCategory, randomDelay, sleep } = require('../../utils/helpers.js');
const { performHumanLikeActions, handleCloudflare, scrollAndLoadAll } = require('../../utils/antiDetection.js');
const { appendToSheet } = require('../../utils/googleSheets.js');

// Import config
const sourcesConfig = require('../../config/sources.config.json');
const messagesConfig = require('../../config/messages.config.json');

/**
 * KuwaitLocal Scraper
 * Scrapes business leads from KuwaitLocal.com
 */
class KuwaitLocalScraper {
  constructor(options = {}) {
    this.sourceConfig = sourcesConfig.sources.kuwaitlocal;
    this.messages = messagesConfig.whatsappMessages;
    this.maxCompanies = options.maxCompanies || this.sourceConfig.maxCompanies;
    this.categories = options.categories || null;
    this.browser = null;
    this.context = null;
    this.sheetData = []; // Store data for Google Sheets
    this.stats = {
      scraped: 0,
      inserted: 0,
      validated: 0,
      rejected: 0,
      skipped: 0
    };
  }

  /**
   * Initialize browser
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
        '--no-default-browser-check'
      ]
    });

    this.context = await this.browser.newContext({
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      viewport: { width: 1920, height: 1080 },
      locale: 'en-KW',
      timezoneId: 'Asia/Kuwait',
      extraHTTPHeaders: {
        'Accept-Language': 'en-US,en;q=0.9,ar;q=0.8',
        'Accept-Encoding': 'gzip, deflate, br',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
        'Connection': 'keep-alive',
        'Upgrade-Insecure-Requests': '1'
      },
      ignoreHTTPSErrors: true
    });

    // Add anti-detection scripts
    await this.context.addInitScript(() => {
      Object.defineProperty(navigator, 'webdriver', {
        get: () => false
      });

      Object.defineProperty(navigator, 'plugins', {
        get: () => ({
          length: 3,
          0: { name: 'Chrome PDF Plugin' },
          1: { name: 'Chrome PDF Viewer' },
          2: { name: 'Native Client' }
        })
      });

      Object.defineProperty(navigator, 'languages', {
        get: () => ['en-US', 'en', 'ar']
      });

      Object.defineProperty(navigator, 'platform', {
        get: () => 'MacIntel'
      });

      Object.defineProperty(navigator, 'hardwareConcurrency', {
        get: () => 8
      });

      delete navigator.__proto__.webdriver;

      window.chrome = {
        runtime: {}
      };
    });
  }

  /**
   * Process and validate a single lead
   * @param {Object} rawData - Raw scraped data
   * @returns {Promise<Object>} - Processing result
   */
  async processLead(rawData) {
    // 1. Normalize phone number
    const phoneResult = processPhoneNumber(rawData.phoneNumber);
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
    const categoryGroup = rawData.categoryGroup || 'Local & Home Services';
    const firstMessage = this.messages.categories[categoryGroup] || this.messages.categories['Local & Home Services'];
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

      // Add to Google Sheets data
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
   * Extract phone numbers from business page
   */
  async extractPhoneNumbers(businessPage) {
    let phoneNumbers = [];

    // Method 0: Extract from button text BEFORE clicking
    try {
      const allButtons = businessPage.locator('button');
      const buttonCount = await allButtons.count();

      for (let i = 0; i < buttonCount; i++) {
        const buttonText = await allButtons.nth(i).textContent();
        if (buttonText) {
          const patterns = [
            /\+965[\s\-\.]?\d{8}/g,
            /\+965[\s\-\.]?\d[\s\-\.]?\d[\s\-\.]?\d[\s\-\.]?\d[\s\-\.]?\d[\s\-\.]?\d[\s\-\.]?\d[\s\-\.]?\d/g,
          ];

          for (const pattern of patterns) {
            const matches = buttonText.match(pattern);
            if (matches) {
              phoneNumbers.push(...matches);
            }
          }
        }
      }

      if (phoneNumbers.length > 0) {
        console.log(`    📋 Found ${phoneNumbers.length} phone number(s) from button text`);
      }
    } catch (e) {
      console.log('    Method 0 failed:', e.message);
    }

    // Method 1: Click "Show Phone" button
    if (phoneNumbers.length === 0) {
      try {
        const showPhoneButton = businessPage.locator('button:has-text("Show Phone"), button:has-text("")');
        const buttonCount = await showPhoneButton.count();

        if (buttonCount > 0) {
          console.log('    📱 Found "Show Phone" button, clicking...');
          await sleep(randomDelay(100, 300));
          await showPhoneButton.first().click();
          await sleep(randomDelay(500, 1000));

          const phoneListItems = businessPage.locator('li, [role="listitem"]');
          const itemCount = await phoneListItems.count();

          for (let i = 0; i < itemCount; i++) {
            const itemText = await phoneListItems.nth(i).textContent();
            const phoneMatches = itemText.match(/\+965[\s\d]{8,12}/g);
            if (phoneMatches) {
              phoneNumbers.push(...phoneMatches);
            }
          }

          console.log(`    📋 Found ${phoneNumbers.length} phone numbers from list`);
        }
      } catch (e) {
        console.log('    Method 1 failed:', e.message);
      }
    }

    return phoneNumbers;
  }

  /**
   * Scrape KuwaitLocal
   */
  async scrape() {
    await this.init();
    const page = await this.context.newPage();
    page.setDefaultTimeout(60000);

    try {
      console.log('🌐 Navigating to KuwaitLocal categories page...');

      await page.goto('https://kuwaitlocal.com/business/categories', {
        waitUntil: 'domcontentloaded',
        timeout: 60000
      });

      await page.waitForLoadState('load', { timeout: 30000 }).catch(() => {});
      await handleCloudflare(page);
      await performHumanLikeActions(page);
      await sleep(randomDelay(1000, 2000));

      // Get all category links
      console.log('📂 Finding categories...');
      const categoryLinks = await page.locator('a[href*="/business/categories/"]').all();
      console.log(`Found ${categoryLinks.length} categories`);

      // Filter by ICP
      const matchedCategories = [];
      const seenCategoryUrls = new Set();

      for (let i = 0; i < categoryLinks.length; i++) {
        const categoryName = await categoryLinks[i].textContent() || `Category ${i + 1}`;
        const categoryUrl = await categoryLinks[i].getAttribute('href') || '';

        if (seenCategoryUrls.has(categoryUrl)) {
          continue;
        }

        const icpMatch = checkICPCategory(
          categoryName,
          this.sourceConfig.categories,
          this.sourceConfig.excludedCategories
        );

        if (icpMatch) {
          // Filter by CLI flag if provided
          if (this.categories && !this.categories.includes(icpMatch.group)) {
            continue;
          }

          matchedCategories.push({
            link: categoryLinks[i],
            name: categoryName,
            url: categoryUrl,
            icpInfo: icpMatch
          });
          seenCategoryUrls.add(categoryUrl);
        }
      }

      console.log(`\n📊 ICP-Matched Categories: ${matchedCategories.length}`);

      if (matchedCategories.length === 0) {
        console.log('⚠️  No ICP-matched categories found!');
        return this.stats;
      }

      // Scrape categories
      for (const catInfo of matchedCategories) {
        if (this.stats.scraped >= this.maxCompanies) {
          console.log(`\n✅ Reached maximum company limit (${this.maxCompanies})`);
          break;
        }

        try {
          const { link, name, url, icpInfo } = catInfo;

          console.log(`\n🔍 Exploring: ${name.trim()} (${icpInfo.group})`);

          const categoryPage = await this.context.newPage();
          categoryPage.setDefaultTimeout(60000);

          const categoryUrl = url.startsWith('http') ? url : `https://kuwaitlocal.com${url}`;
          await categoryPage.goto(categoryUrl, {
            waitUntil: 'domcontentloaded',
            timeout: 60000
          });

          await categoryPage.waitForLoadState('load', { timeout: 30000 }).catch(() => {});
          await handleCloudflare(categoryPage);
          await sleep(randomDelay(500, 1500));
          await performHumanLikeActions(categoryPage);

          console.log('  📜 Loading all content...');
          await scrollAndLoadAll(categoryPage);

          const allLinks = await categoryPage.locator('a').all();
          console.log(`  Found ${allLinks.length} total links`);

          const processedUrls = new Set();
          let validBusinessCount = 0;

          for (let j = 0; j < allLinks.length && validBusinessCount < this.maxCompanies; j++) {
            try {
              const link = allLinks[j];
              let href = await link.getAttribute('href');

              if (!href || processedUrls.has(href)) {
                continue;
              }

              if (!href.includes('/business/') ||
                  href.includes('/business/categories') ||
                  href.includes('/business/governorates') ||
                  href.includes('/business/recent')) {
                continue;
              }

              validBusinessCount++;
              processedUrls.add(href);

              const businessPage = await this.context.newPage();
              businessPage.setDefaultTimeout(60000);

              const fullUrl = href.startsWith('http') ? href : `https://kuwaitlocal.com${href}`;
              await businessPage.goto(fullUrl, {
                waitUntil: 'domcontentloaded',
                timeout: 60000
              });

              await businessPage.waitForLoadState('load', { timeout: 30000 }).catch(() => {});
              await handleCloudflare(businessPage);
              await performHumanLikeActions(businessPage);
              await sleep(randomDelay(500, 1000));

              // Extract company name
              let businessName = 'Unknown';
              try {
                const headingElement = businessPage.locator('h1').first();
                const headingText = await headingElement.textContent();
                if (headingText) {
                  businessName = headingText.trim().replace(/\s+/g, ' ');
                }
              } catch (e) {
                const linkText = await link.textContent();
                businessName = linkText || 'Unknown';
              }

              console.log(`  📞 Processing: ${businessName}`);

              // Extract phone numbers
              const phoneNumbers = await this.extractPhoneNumbers(businessPage);

              if (phoneNumbers.length > 0) {
                const uniquePhones = [...new Set(phoneNumbers)]
                  .map(phone => phone.trim().replace(/\s+/g, ''));

                for (const phone of uniquePhones) {
                  if (this.stats.scraped >= this.maxCompanies) {
                    break;
                  }

                  const result = await this.processLead({
                    companyName: businessName,
                    phoneNumber: phone,
                    categoryGroup: icpInfo.group,
                    listLink: fullUrl
                  });

                  this.stats.scraped++;

                  if (result.success) {
                    if (result.validated) {
                      console.log(`    ✅ Ready: ${phone}`);
                    } else {
                      console.log(`    ⚠️  Rejected: ${result.reason}`);
                    }
                  } else {
                    console.log(`    ⏭️  Skipped: ${result.reason}`);
                  }
                }
              } else {
                console.log(`    ⚠️  No phone number found`);
              }

              await businessPage.close();
              await sleep(randomDelay(2000, 4000));
            } catch (error) {
              console.log(`    ⚠️  Error: ${error.message}`);
              continue;
            }
          }

          await categoryPage.close();
          await sleep(randomDelay(3000, 5000));
        } catch (error) {
          console.log(`⚠️  Category error: ${error.message}`);
          continue;
        }
      }

      console.log(`\n📊 Scraping complete!`);
      console.log(`  Total processed: ${this.stats.scraped}`);
      console.log(`  Inserted: ${this.stats.inserted}`);
      console.log(`  Validated: ${this.stats.validated}`);
      console.log(`  Rejected: ${this.stats.rejected}`);
      console.log(`  Skipped: ${this.stats.skipped}`);

      // Upload to Google Sheets after scraping is complete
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

module.exports = KuwaitLocalScraper;
