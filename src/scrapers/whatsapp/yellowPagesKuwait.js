const { chromium } = require('playwright');

// Import utilities
const { checkPhoneNumberExists, insertLead, updateLeadStatus } = require('../../db/supabase.js');
const { processPhoneNumber } = require('../../validators/phoneValidator.js');
const { validateBusinessData } = require('../../validators/businessValidator.js');
const { createWhatsAppLink, checkICPCategory, randomDelay, sleep } = require('../../utils/helpers.js');
const { performHumanLikeActions, handleCloudflare } = require('../../utils/antiDetection.js');
const { appendToSheet } = require('../../utils/googleSheets.js');

// Import config
const sourcesConfig = require('../../config/sources.config.json');
const messagesConfig = require('../../config/messages.config.json');

/**
 * YellowPages Kuwait (KuwaitListing) Scraper
 * Scrapes business leads from https://kuwaitlisting.com
 */
class YellowPagesKuwaitScraper {
  constructor(options = {}) {
    this.sourceConfig = sourcesConfig.sources.yellowpageskuwait;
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

      delete navigator.__proto__.webdriver;

      window.chrome = {
        runtime: {}
      };
    });
  }

  /**
   * Process and validate a single lead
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
   * Extract phone numbers from business detail page
   */
  async extractPhoneNumbers(businessPage) {
    let phoneNumbers = [];

    try {
      // KuwaitListing displays phones in list items with +965 format
      const phoneListItems = businessPage.locator('li');
      const itemCount = await phoneListItems.count();

      for (let i = 0; i < itemCount; i++) {
        const itemText = await phoneListItems.nth(i).textContent();

        // Extract phone numbers with +965
        const phoneMatches = itemText.match(/\+965[\s\d\-\(\)]{8,15}/g);
        if (phoneMatches) {
          phoneNumbers.push(...phoneMatches);
        }

        // Also match 8-digit Kuwait numbers without +965
        const localMatches = itemText.match(/\b\d{8}\b/g);
        if (localMatches) {
          phoneNumbers.push(...localMatches);
        }
      }

      if (phoneNumbers.length > 0) {
        console.log(`    📋 Found ${phoneNumbers.length} phone number(s)`);
      }
    } catch (e) {
      console.log('    ⚠️  Phone extraction error:', e.message);
    }

    return phoneNumbers;
  }

  /**
   * Scrape KuwaitListing.com
   */
  async scrape() {
    await this.init();
    const page = await this.context.newPage();
    page.setDefaultTimeout(60000);

    try {
      console.log('🌐 Navigating to KuwaitListing.com...');

      await page.goto('https://kuwaitlisting.com', {
        waitUntil: 'domcontentloaded',
        timeout: 60000
      });

      await page.waitForLoadState('load', { timeout: 30000 }).catch(() => {});
      await handleCloudflare(page);
      await performHumanLikeActions(page);
      await sleep(randomDelay(1000, 2000));

      // Get ICP categories from config
      const icpCategories = this.sourceConfig.categories;
      const matchedCategories = [];

      console.log('📂 Checking ICP categories...');

      // Map ICP categories to KuwaitListing category values
      // Use the categories directly from config since they're already in the correct format
      for (const [group, categories] of Object.entries(icpCategories)) {
        if (this.categories && !this.categories.includes(group)) {
          continue;
        }

        matchedCategories.push({ group, categories });
      }

      console.log(`✅ Found ${matchedCategories.length} ICP category groups to scrape`);
      console.log('📋 Categories to scrape:', matchedCategories.map(m => `${m.group} (${m.categories.length} categories)`));

      // Scrape each category
      for (const { group, categories } of matchedCategories) {
        if (this.stats.scraped >= this.maxCompanies) {
          console.log(`\n✅ Reached maximum company limit (${this.maxCompanies})`);
          break;
        }

        for (const categoryValue of categories) {
          if (this.stats.scraped >= this.maxCompanies) {
            break;
          }

          try {
            console.log(`\n🔍 Exploring category: ${group} (${categoryValue})`);

            // Navigate back to home page to select new category
            await page.goto('https://kuwaitlisting.com', {
              waitUntil: 'domcontentloaded',
              timeout: 60000
            });
            await sleep(randomDelay(1000, 1500));

            // Select category from dropdown
            await page.locator('#category').selectOption(categoryValue);
            await sleep(randomDelay(500, 1000));

            // Click search button
            await page.getByRole('button', { name: 'SEARCH', exact: true }).click();
            await sleep(randomDelay(2000, 3000));

            // Wait for results
            await page.waitForLoadState('domcontentloaded').catch(() => {});

            // Get all business detail links
            const detailLinks = page.locator('.vi-det');
            const linkCount = await detailLinks.count();

            console.log(`  Found ${linkCount} business(es) in this category`);

            if (linkCount === 0) {
              console.log('  ⏭️  No results, moving to next category');
              continue;
            }

            // Process each business (limit by maxCompanies)
            const maxToProcess = Math.min(linkCount, this.maxCompanies - this.stats.scraped);

            for (let i = 0; i < maxToProcess; i++) {
              try {
                // Click on business detail
                await detailLinks.nth(i).click();
                await sleep(randomDelay(1000, 1500));

                // Extract company name from heading
                let businessName = 'Unknown';
                try {
                  const heading = page.getByRole('heading');
                  const headingText = await heading.first().textContent();
                  if (headingText) {
                    businessName = headingText.trim().replace(/\s+/g, ' ');
                  }
                } catch (e) {
                  console.log('    ⚠️  Could not extract company name');
                }

                console.log(`  📞 Processing: ${businessName}`);

                // Extract phone numbers
                const phoneNumbers = await this.extractPhoneNumbers(page);

                if (phoneNumbers.length > 0) {
                  const uniquePhones = [...new Set(phoneNumbers)];

                  for (const phone of uniquePhones) {
                    if (this.stats.scraped >= this.maxCompanies) {
                      break;
                    }

                    const result = await this.processLead({
                      companyName: businessName,
                      phoneNumber: phone,
                      categoryGroup: group,
                      listLink: page.url()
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

                // Go back to results
                await page.goBack();
                await sleep(randomDelay(500, 1000));

                if (this.stats.scraped >= this.maxCompanies) {
                  break;
                }
              } catch (error) {
                console.log(`    ⚠️  Error processing business: ${error.message}`);
                // Try to go back
                await page.goBack().catch(() => {});
                await sleep(randomDelay(500, 1000));
                continue;
              }
            }

            if (this.stats.scraped >= this.maxCompanies) {
              break;
            }
          } catch (error) {
            console.log(`⚠️  Category error: ${error.message}`);
            continue;
          }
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

module.exports = YellowPagesKuwaitScraper;
