const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

// Import utilities (SQLite-based)
const { emailLeads, processedUrls, discardLog } = require('../../db/repositories');
const { qualifyDomain, validateEmailLead } = require('../../validators/emailValidator.js');

// Helper functions to use SQLite repositories
async function checkEmailExists(email) {
  return await emailLeads.exists(email);
}

async function insertEmailLead(leadData) {
  return await emailLeads.insertQueued({
    company_name: leadData.companyName,
    email: leadData.email,
    category: leadData.category,
    website: leadData.website || null,
    phone_number: leadData.phoneNumber || null,
    country: leadData.country || null,
    source: leadData.source || null,
    scraper_url: leadData.scraperUrl || null,
    validation_status: leadData.validation || 'valid',
    // Company details for AI personalization
    company_industry: leadData.companyIndustry || null,
    company_size: leadData.companySize || null,
    company_description: leadData.companyDescription || null,
    company_location: leadData.companyLocation || null
  });
}

// Use SQLite repositories
function checkScraperUrlExists(scraperUrl) {
  return processedUrls.isProcessed(scraperUrl);
}

async function markScraperUrlProcessed(urlData) {
  return await processedUrls.markProcessedQueued(urlData);
}

// Log to discard_log (SQLite + Google Sheets)
async function logDiscardedLead(leadData) {
  // Log to SQLite
  try {
    await discardLog.logQueued({
      company_name: leadData.company_name,
      email: leadData.email,
      phone_number: leadData.phone_number,
      website: leadData.website,
      reason: leadData.reason,
      source: leadData.source,
      scraper_url: leadData.scraper_url,
      category: leadData.category
    });
  } catch (e) {
    console.log(`         ⚠️  SQLite discard log failed: ${e.message}`);
  }

  // Log to Google Sheets
  try {
    await appendDisqualifiedLead(leadData);
  } catch (e) {
    // Google Sheets might not be configured, fail silently
  }
}
const { appendDisqualifiedLead } = require('../../utils/googleSheets.js');
const { randomDelay, sleep } = require('../../utils/helpers.js');
const { performHumanLikeActions } = require('../../utils/antiDetection.js');
const { initPageWithBlocking, getAntiTrackingContextOptions, getAntiDetectionLaunchOptions } = require('../../utils/playwrightAdBlocker.js');

// Import shared email extractor
const { isGenericEmail, scrapeWebsiteEmails } = require('../../utils/emailExtractor.js');

// Import configs
const sourcesConfig = require('../../config/sources.config.json');
const masterICP = require('../../config/master_ICP.json');

/**
 * Europages Email Scraper
 * Scrapes business email leads from Europages.co.uk
 * Uses ICP search queries to find qualified businesses
 */
class EuropagesScraper {
  constructor(options = {}) {
    this.options = options; // Store options for later access
    this.sourceConfig = sourcesConfig.sources.europagesuk;
    this.maxCompanies = options.maxCompanies || this.sourceConfig.maxCompanies;
    this.searchQueries = options.searchQueries || null;
    this.browser = null;
    this.context = null;
    this.stats = {
      scraped: 0,
      inserted: 0,
      validated: 0,
      rejected: 0,
      skipped: 0,
      noEmail: 0,
      disqualified: 0,
      filteredGeneric: 0,
      filteredNoMatch: 0
    };

    // Pagination tracking
    this.paginationFile = './src/config/europagesUK_pagination.json';
    this.visitedUrls = new Set(); // Track visited company URLs in memory
    this.visitedCompanyIds = new Set(); // Track by company ID for deduplication

    // Filter ICPs by region
    this.filteredICPs = masterICP.master_icp_search_map.filter(icp => {
      const region = icp.region || '';
      return region.includes('Global') || region.includes('Europe') || region.includes('GCC');
    });

    // Collect all search queries from filtered ICPs
    this.allSearchQueries = [];
    for (const icp of this.filteredICPs) {
      if (icp.search_queries && Array.isArray(icp.search_queries)) {
        for (const query of icp.search_queries) {
          this.allSearchQueries.push({
            query: query.trim(),
            icp: icp.icp
          });
        }
      }
    }

    console.log(`📊 Loaded ${this.allSearchQueries.length} search queries from ${this.filteredICPs.length} ICPs`);
  }

  /**
   * Accept cookies on Europages to prevent dialog issues
   * IMPORTANT: Waits for manual human verification if Captcha is present
   * Automatically switches to headed mode if WAF is detected while in headless mode
   *
   * For future scraper developers building upon this:
   * - This function handles cookie consent dialogs with multiple selector fallbacks
   * - Waits 5 seconds after page load before checking for cookies (important for Europages)
   * - Checks for human verification/Captcha and pauses for manual intervention
   * - If in headless mode and WAF is detected, switches to headed mode automatically
   * - Returns the (possibly new) page object
   */
  async acceptCookies(page) {
    let currentPage = page; // Use a different variable name to avoid reassignment issues
    try {
      console.log('      🍪 Waiting 5 seconds for page to stabilize before checking cookies...');
      await sleep(5000);

      console.log('      🍪 Checking for cookie consent dialog...');

      // First, check if this is the AWS WAF Human Verification page
      // Check page title and content
      const pageTitle = await currentPage.title().catch(() => '');
      const pageUrl = currentPage.url();

      // Check for AWS WAF Captcha indicators
      const isCaptchaPage = pageTitle === 'Human Verification' ||
                           pageUrl.includes('captcha') ||
                           pageUrl.includes('challenge');

      // Also check for the specific AWS WAF captcha container element
      const hasCaptchaContainer = await currentPage.locator('#captcha-container').count({ timeout: 2000 }) > 0;
      const hasGokuProps = await currentPage.evaluate(() => {
        return typeof window.gokuProps !== 'undefined';
      }).catch(() => false);

      if (isCaptchaPage || hasCaptchaContainer || hasGokuProps) {
        console.log('');
            console.log('      ⚠️  AWS WAF HUMAN VERIFICATION DETECTED!');
    console.log('      🔒 Page Title:', pageTitle);
    console.log('      💡 Browser is in headed mode - please solve the CAPTCHA manually');

        // Browser is already in headed mode, no need to switch

        console.log('      🔒 Please complete the verification in the browser...');
        console.log('      ⏳ Waiting for page to change after verification (90 seconds max)...');
        console.log('');
        console.log('      💡 The page will automatically reload once you complete the captcha');
        console.log('');

        // Wait up to 90 seconds for user to complete Captcha and page to change
        const maxWaitTime = 90000;
        const checkInterval = 2000;
        let waited = 0;
        let verificationComplete = false;

        while (waited < maxWaitTime && !verificationComplete) {
          await sleep(checkInterval);
          waited += checkInterval;

          // Check if page has changed (no longer captcha page)
          const currentTitle = await currentPage.title().catch(() => '');
          const currentUrl = currentPage.url();
          const stillHasContainer = await currentPage.locator('#captcha-container').count({ timeout: 1000 }) > 0;

          // Check if page is no longer the captcha page
          if (currentTitle !== 'Human Verification' &&
              !currentUrl.includes('captcha') &&
              !stillHasContainer) {
            console.log('      ✅ Verification completed! Page has changed.');
            verificationComplete = true;

            // Stay in headed mode (no need to switch back)

            // Wait for page to fully load after captcha completion
            await sleep(3000);

            // Scroll again to trigger lazy loading on the actual page
            await this.scrollAndWaitForContent(currentPage);
            break;
          }

          if (waited % 10000 === 0) {
            console.log(`      ⏳ Still waiting for verification... (${waited/1000}s elapsed)`);
          }
        }

        if (!verificationComplete && waited >= maxWaitTime) {
          console.log('      ⚠️  Verification timeout exceeded (90s), trying to continue...');
          // Try to refresh the page
          try {
            await currentPage.reload({ waitUntil: 'domcontentloaded', timeout: 30000 });
            await sleep(2000);
            await this.scrollAndWaitForContent(currentPage);
          } catch (e) {
            console.log('      ⚠️  Failed to reload page:', e.message);
          }
        }
      }

      // Try multiple selector patterns for the cookie dialog
      const cookieButtonSelectors = [
        'button:has-text("Accept all")',
        'button:has-text("Accept all cookies")',
        'button:has-text("Accept")',
        '[data-test="accept-cookies"]',
        '#cookiescript_accept',
        '.accept-cookies',
        'button[aria-label*="Accept"]',
      ];

      let clicked = false;
      for (const selector of cookieButtonSelectors) {
        try {
          const button = currentPage.locator(selector).first();
          const count = await button.count({ timeout: 3000 });

          if (count > 0) {
            // Check if visible
            const isVisible = await button.isVisible().catch(() => false);
            if (isVisible) {
              console.log(`      🍪 Clicking cookie accept button: ${selector}`);
              await button.click({ timeout: 5000 });
              clicked = true;
              await sleep(1000);
              break;
            }
          }
        } catch (e) {
          // Try next selector
          continue;
        }
      }

      // Also try clicking on dialog first if needed
      if (!clicked) {
        try {
          const dialog = currentPage.locator('[role="dialog"]').first();
          const dialogCount = await dialog.count({ timeout: 2000 });
          if (dialogCount > 0) {
            const isVisible = await dialog.isVisible().catch(() => false);
            if (isVisible) {
              console.log('      🍪 Clicking on cookie dialog');
              await dialog.click();
              await sleep(500);

              // Now try clicking accept button
              for (const selector of cookieButtonSelectors) {
                try {
                  const button = currentPage.locator(selector).first();
                  if (await button.count() > 0 && await button.isVisible()) {
                    await button.click({ timeout: 5000 });
                    console.log('      🍪 Cookies accepted');
                    clicked = true;
                    await sleep(1000);
                    break;
                  }
                } catch (e) {
                  continue;
                }
              }
            }
          }
        } catch (e) {
          // Dialog approach didn't work
        }
      }

      if (clicked) {
        console.log('      ✅ Cookie consent accepted');
      } else {
        console.log('      ℹ️  No cookie dialog found (may already be accepted)');
      }

      return currentPage; // Return the (potentially new) page object
    } catch (error) {
      console.log(`      ⚠️  Cookie acceptance error: ${error.message}`);
      return currentPage; // Return the page even on error
    }
  }

  /**
   * Helper function to scroll page gradually and wait for content to load
   *
   * For future scraper developers:
   * - Scrolls down in steps to trigger lazy-loaded content
   * - Waits 1 second between scrolls for content to load
   * - Essential for Europages where company cards load dynamically
   */
  async scrollAndWaitForContent(page) {
    try {
      const scrollSteps = 3;
      const scrollDelay = 1000; // 1 second per scroll

      for (let i = 0; i < scrollSteps; i++) {
        // Scroll down by viewport height
        await page.evaluate(() => {
          window.scrollBy(0, window.innerHeight);
        });
        console.log(`      📜 Scrolling... (${i + 1}/${scrollSteps})`);
        await sleep(scrollDelay);
      }

      // Scroll back to top
      await page.evaluate(() => {
        window.scrollTo(0, 0);
      });
      await sleep(500);

      console.log('      ✅ Scroll complete');
    } catch (error) {
      console.log(`      ⚠️  Scroll error: ${error.message}`);
    }
  }

  /**
   * Extract total pages from pagination HTML element
   *
   * For future scraper developers:
   * - Europages shows pagination with last page number at the end
   * - HTML structure: <div data-test="pagination" total="643">...<div class="disabled">22</div>...</div>
   * - We extract the highest page number from the pagination element
   * - Returns the total number of pages available for this search query
   */
  async getTotalPages(currentPage) {
    try {
      // Wait for pagination to be present
      await currentPage.waitForSelector('[data-test="pagination"]', { timeout: 10000 }).catch(() => {});

      const pagination = currentPage.locator('[data-test="pagination"]').first();
      const count = await pagination.count();

      if (count === 0) {
        console.log('    📊 No pagination found, assuming 1 page');
        return 1;
      }

      // Get all pagination number elements
      const pageNumbers = await currentPage.locator('[data-test="pagination-number"]').allTextContents();

      // Find the highest number (last page)
      let maxPage = 1;
      for (const num of pageNumbers) {
        const parsed = parseInt(num);
        if (!isNaN(parsed) && parsed > maxPage) {
          maxPage = parsed;
        }
      }

      console.log(`    📊 Total pages available: ${maxPage}`);
      return maxPage;
    } catch (error) {
      console.log(`    ⚠️  Error getting total pages: ${error.message}`);
      return 1;
    }
  }

  /**
   * Navigate to a specific page using URL
   *
   * For future scraper developers:
   * - Europages uses URL pattern: /en/search/page/{number}?q={query}
   * - More reliable than clicking pagination buttons
   * - Includes proper waiting and scrolling for content to load
   */
  async navigateToPage(currentPage, query, pageNumber) {
    try {
      const url = pageNumber === 1
        ? `https://www.europages.co.uk/en/search?q=${encodeURIComponent(query)}`
        : `https://www.europages.co.uk/en/search/page/${pageNumber}?q=${encodeURIComponent(query)}`;

      console.log(`    📄 Navigating to page ${pageNumber}: ${url}`);

      await currentPage.goto(url, {
        waitUntil: 'domcontentloaded',
        timeout: 60000
      });

      // Wait at least 2 seconds for page to load
      console.log('    ⏳ Waiting for page to load (2s)...');
      await sleep(2000);

      // Scroll gradually to trigger lazy loading
      await this.scrollAndWaitForContent(currentPage);

      // Wait additional time for any AJAX/dynamic content
      await sleep(2000);

      return true;
    } catch (error) {
      console.log(`    ⚠️  Navigation error: ${error.message}`);
      return false;
    }
  }

  /**
   * Initialize browser with ad-blocking
   *
   * For future scraper developers:
   * - Tracks whether browser was launched in headless mode
   * - Can dynamically switch to headed mode if WAF captcha is detected
   * - Restores original headless setting after captcha is solved
   */
  async init() {
    // Store original headless setting (default: false for headed mode)
    this.originalHeadless = this.options?.headless ?? false;
    this.isHeadless = this.originalHeadless;

    // Use anti-detection launch options
    const launchOptions = getAntiDetectionLaunchOptions({
      headless: this.isHeadless,
      slowMo: 0,
    });

    this.browser = await chromium.launch(launchOptions);

    // Use a realistic Brave browser user agent
    const braveUserAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

    // Load saved cookies from file for WAF session persistence
    let savedState = null;
    const cookiesFile = './src/config/europages_cookies.json';
    if (fs.existsSync(cookiesFile)) {
      try {
        savedState = JSON.parse(fs.readFileSync(cookiesFile, 'utf8'));
        console.log(`    💾 Loaded ${savedState.cookies?.length || 0} saved cookies from file`);
      } catch (e) {
        console.log(`    ⚠️  Could not load cookies from file: ${e.message}`);
      }
    }

    // Use anti-tracking context options
    const contextOptions = getAntiTrackingContextOptions({
      userAgent: braveUserAgent,
      viewport: { width: 1920, height: 1080 },
      locale: 'en-GB',
      timezoneId: 'Europe/London',
      deviceScaleFactor: 1,
      hasTouch: false,
      isMobile: false,
      // Use saved cookies if available, otherwise empty storage
      storageState: savedState || {
        origins: [
          { origin: 'https://www.europages.co.uk', localStorage: [], sessionStorage: [] }
        ]
      },
      // Realistic HTTP headers
      extraHTTPHeaders: {
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
        'Accept-Encoding': 'gzip, deflate, br',
        'Accept-Language': 'en-GB,en;q=0.9,en-US;q=0.8',
        'Cache-Control': 'max-age=0',
        'Connection': 'keep-alive',
        'DNT': '1',
        'Referer': 'https://www.europages.co.uk/',
        'Sec-Fetch-Dest': 'document',
        'Sec-Fetch-Mode': 'navigate',
        'Sec-Fetch-Site': 'none',
        'Sec-Fetch-User': '?1',
        'Upgrade-Insecure-Requests': '1',
        'sec-ch-ua': '"Chromium";v="131", "Not_A Brand";v="24", "Brave";v="131"',
        'sec-ch-ua-mobile': '?0',
        'sec-ch-ua-platform': '"Windows"'
      },
      // Ignore HTTPS errors for development
      ignoreHTTPSErrors: true,
      // Bypass CSP
      bypassCSP: true
    });

    this.context = await this.browser.newContext(contextOptions);

    // Enhanced anti-detection scripts
    await this.context.addInitScript(() => {
      // Hide webdriver
      Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
      delete navigator.__proto__.webdriver;

      // Fake plugins
      Object.defineProperty(navigator, 'plugins', {
        get: () => [
          {
            0: { type: "application/x-google-chrome-pdf", suffixes: "pdf", description: "Portable Document Format" },
            filename: "internal-pdf-viewer",
            name: "Chrome PDF Plugin"
          },
          {
            0: { type: "application/x-nacl", suffixes: "", description: "Native Client Executable" },
            filename: "internal-nacl-plugin",
            name: "Native Client"
          }
        ]
      });

      // Fake languages
      Object.defineProperty(navigator, 'languages', {
        get: () => ['en-GB', 'en', 'en-US']
      });

      // Fake platform
      Object.defineProperty(navigator, 'platform', {
        get: () => 'Win32'
      });

      // Fake hardware concurrency
      Object.defineProperty(navigator, 'hardwareConcurrency', {
        get: () => 8
      });

      // Fake vendor
      Object.defineProperty(navigator, 'vendor', {
        get: () => 'Google Inc.'
      });

      // Hide automation
      window.chrome = {
        runtime: {}
      };
    });

    // Set cookies before navigating
    await this.context.addCookies([
      {
        name: 'cookie_consent',
        value: '1',
        domain: '.europages.co.uk',
        path: '/',
        httpOnly: false,
        secure: true,
        sameSite: 'Lax'
      }
    ]);

    await sleep(randomDelay(2000, 3000));
  }

  /**
   * Relaunch browser with different headless setting
   * Used when WAF captcha is detected and we need to switch to headed mode
   *
   * For future scraper developers:
   * - Closes current browser and context
   * - Relaunches with new headless setting
   * - Creates new page with blocking enabled
   * - Returns the new page object
   */
  async relaunchBrowser(headless, preserveStorage = false) {
    console.log(`    🔄 Relaunching browser with headless=${headless}...`);

    let savedStorageState = null;

    try {
      // Save storage state before closing if requested
      if (preserveStorage && this.context) {
        try {
          savedStorageState = await this.context.storageState();
          console.log(`    💾 Saved storage state (${savedStorageState?.cookies?.length || 0} cookies)`);
          
          // Also save to file for persistence across restarts
          const cookiesFile = './src/config/europages_cookies.json';
          fs.writeFileSync(cookiesFile, JSON.stringify(savedStorageState, null, 2));
        } catch (e) {
          console.log(`    ⚠️  Could not save cookies to file: ${e.message}`);
        }
      }

      // Close existing browser
      if (this.context) {
        await this.context.close();
      }
      if (this.browser) {
        await this.browser.close();
      }

      // Update headless setting
      this.isHeadless = headless;

      // Relaunch browser
      const launchOptions = getAntiDetectionLaunchOptions({
        headless: this.isHeadless,
        slowMo: 0,
      });

      this.browser = await chromium.launch(launchOptions);

      // Recreate context
      const braveUserAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
      const contextOptions = getAntiTrackingContextOptions({
        userAgent: braveUserAgent,
        viewport: { width: 1920, height: 1080 },
        locale: 'en-GB',
        timezoneId: 'Europe/London',
        deviceScaleFactor: 1,
        hasTouch: false,
        isMobile: false,
        // Restore saved storage state if available, otherwise use empty storage
        storageState: savedStorageState || {
          origins: [
            { origin: 'https://www.europages.co.uk', localStorage: [], sessionStorage: [] }
          ]
        },
        extraHTTPHeaders: {
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
          'Accept-Language': 'en-GB,en;q=0.9,en-US;q=0.8',
          'Accept-Encoding': 'gzip, deflate, br',
          'Cache-Control': 'max-age=0',
          'Sec-Fetch-Dest': 'document',
          'Sec-Fetch-Mode': 'navigate',
          'Sec-Fetch-Site': 'none',
          'Sec-Fetch-User': '?1',
          'Upgrade-Insecure-Requests': '1',
          'sec-ch-ua': '"Chromium";v="131", "Not_A Brand";v="24", "Brave";v="131"',
          'sec-ch-ua-mobile': '?0',
          'sec-ch-ua-platform': '"Windows"'
        },
        ignoreHTTPSErrors: true,
        bypassCSP: true
      });

      this.context = await this.browser.newContext(contextOptions);

      // Re-apply anti-detection scripts
      await this.context.addInitScript(() => {
        Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
        delete navigator.__proto__.webdriver;
      });

      // Add cookie consent cookie if not already in storage state
      if (!savedStorageState) {
        await this.context.addCookies([
          {
            name: 'cookie_consent',
            value: '1',
            domain: '.europages.co.uk',
            path: '/',
            httpOnly: false,
            secure: true,
            sameSite: 'Lax'
          }
        ]);
      }

      await sleep(randomDelay(2000, 3000));

      // Create new page with blocking
      const newPage = await this.context.newPage();
      newPage.setDefaultTimeout(60000);
      await initPageWithBlocking(newPage, this.context);

      console.log(`    ✅ Browser relaunched (headless=${headless})`);
      return newPage;
    } catch (error) {
      console.log(`    ⚠️  Error relaunching browser: ${error.message}`);
      return null;
    }
  }

  /**
   * Load/save pagination state
   */
  async loadPaginationState() {
    try {
      const fs = require('fs');
      if (fs.existsSync(this.paginationFile)) {
        const data = fs.readFileSync(this.paginationFile, 'utf8');
        const state = JSON.parse(data);

        // Restore visited URLs and company IDs from previous session
        if (state.visitedUrls) {
          state.visitedUrls.forEach(url => this.visitedUrls.add(url));
        }
        if (state.visitedCompanyIds) {
          state.visitedCompanyIds.forEach(id => this.visitedCompanyIds.add(id));
        }

        console.log(`📂 Loaded pagination state: ${this.visitedUrls.size} visited URLs`);
        return state;
      }
    } catch (e) {
      console.log('⚠️  Could not load pagination state:', e.message);
    }
    return {};
  }

  async savePaginationState(state) {
    try {
      const fs = require('fs');
      const data = JSON.stringify({
        ...state,
        visitedUrls: Array.from(this.visitedUrls),
        visitedCompanyIds: Array.from(this.visitedCompanyIds),
        timestamp: new Date().toISOString()
      }, null, 2);
      fs.writeFileSync(this.paginationFile, data, 'utf8');
    } catch (e) {
      console.log('⚠️  Could not save pagination state:', e.message);
    }
  }

  /**
   * Search for companies using a query
   *
   * For future scraper developers:
   * - Initial search function that navigates to the first page of results
   * - Handles cookies, scrolling, and waiting for content to load
   * - Returns true if search was successful, false otherwise
   */
  async searchCompanies(currentPage, query) {
    try {
      const searchUrl = `https://www.europages.co.uk/en/search?q=${encodeURIComponent(query)}`;
      console.log(`    🔍 Searching: ${query}`);

      await currentPage.goto(searchUrl, {
        waitUntil: 'domcontentloaded',
        timeout: 60000
      });

      // Wait for page to stabilize
      await sleep(2000);

      // Scroll to trigger lazy loading
      await this.scrollAndWaitForContent(currentPage);

      // Accept cookies (includes Captcha wait, may return new page object)
      currentPage = await this.acceptCookies(currentPage);

      await performHumanLikeActions(currentPage);

      // Wait for search results to be present
      await currentPage.waitForSelector('[data-test="search-results"], .company-list, .search-results, .v-pagination', {
        timeout: 20000
      }).catch(() => {});

      // Return the page object (may have changed after relaunch)
      return currentPage;
    } catch (error) {
      console.log(`    ⚠️  Search error: ${error.message}`);
      return false;
    }
  }

  /**
   * Extract company links from search results page
   */
  async getCompanyLinks(currentPage) {
    const links = [];
    const seenOnPage = new Set();

    try {
      const companyElements = await currentPage.locator('a[href*="/en/company/"]').all();

      for (const el of companyElements) {
        try {
          const href = await el.getAttribute('href');
          if (href && href.includes('/en/company/') && !href.includes('/products/')) {
            const match = href.match(/\/en\/company\/[^/]+-(\d+)/);
            if (match) {
              const companyId = match[1];
              const fullUrl = href.startsWith('http') ? href : `https://www.europages.co.uk${href}`;

              // Skip if we've already visited this company (by ID or URL)
              if (this.visitedCompanyIds.has(companyId) || this.visitedUrls.has(fullUrl)) {
                continue;
              }

              // Only add if not seen on this page either
              if (!seenOnPage.has(companyId)) {
                seenOnPage.add(companyId);
                links.push(fullUrl);
              }
            }
          }
        } catch (e) {
          continue;
        }
      }

      console.log(`    📋 Found ${links.length} new company profile links (skipped ${seenOnPage.size - links.length} already visited)`);
    } catch (error) {
      console.log(`    ⚠️  Error extracting links: ${error.message}`);
    }

    return links;
  }

  /**
   * Extract company details from Europages structured data
   * Uses data-test attributes for reliable extraction
   *
   * Europages structured data patterns:
   * - [data-test="founding-year"] - Company founding year
   * - [data-test="employee-count"] - Number of employees
   * - [data-test="company-description"] - Company description
   * - [data-test="headquarters"] - Company location/address
   * - [data-test="activity-sector"] - Industry/sector
   */
  async extractEuropagesCompanyDetails(currentPage) {
    const details = {
      description: null,
      industry: null,
      size: null,
      location: null,
      founded: null
    };

    try {
      // 1. Extract founding year from data-test="founding-year"
      try {
        const foundingYearEl = currentPage.locator('[data-test="founding-year"]');
        if (await foundingYearEl.count() > 0) {
          const yearText = await foundingYearEl.textContent();
          if (yearText) {
            const yearMatch = yearText.match(/\d{4}/);
            if (yearMatch) {
              details.founded = yearMatch[0];
              console.log(`         📅 Founded: ${details.founded}`);
            }
          }
        }
      } catch (e) {
        // Continue
      }

      // 2. Extract employee count from data-test="employee-count"
      try {
        const employeeCountEl = currentPage.locator('[data-test="employee-count"]');
        if (await employeeCountEl.count() > 0) {
          const countText = await employeeCountEl.textContent();
          if (countText) {
            // Extract number from text like "50-100 employees" or "200+ employees"
            const countMatch = countText.match(/(\d+)(\s*[-–]\s*\d+)?/);
            if (countMatch) {
              details.size = countText.trim();
              console.log(`         👥 Size: ${details.size}`);
            }
          }
        }
      } catch (e) {
        // Continue
      }

      // 3. Extract description from company description section
      try {
        // Try multiple selectors for description
        const descSelectors = [
          '[data-test="company-description"]',
          '.company-description',
          '[data-test="activity-sector"]',
          '.ep-company-description',
          'p.description'
        ];

        for (const selector of descSelectors) {
          const descEl = currentPage.locator(selector).first();
          if (await descEl.count() > 0) {
            const descText = await descEl.textContent();
            if (descText && descText.trim().length > 20) {
              details.description = descText.trim().substring(0, 500);
              console.log(`         📝 Description: ${details.description.substring(0, 60)}...`);
              break;
            }
          }
        }
      } catch (e) {
        // Continue
      }

      // 4. Extract location/address
      try {
        const locationSelectors = [
          '[data-test="headquarters"]',
          '.company-address',
          '[data-test="address"]',
          '.ep-headquarters'
        ];

        for (const selector of locationSelectors) {
          const locEl = currentPage.locator(selector).first();
          if (await locEl.count() > 0) {
            const locText = await locEl.textContent();
            if (locText && locText.trim().length > 5) {
              details.location = locText.trim();
              console.log(`         📍 Location: ${details.location}`);
              break;
            }
          }
        }
      } catch (e) {
        // Continue
      }

      // 5. Extract industry/sector
      try {
        const industrySelectors = [
          '[data-test="activity-sector"]',
          '.company-sector',
          '[data-test="sector"]',
          '.ep-sector'
        ];

        for (const selector of industrySelectors) {
          const industryEl = currentPage.locator(selector).first();
          if (await industryEl.count() > 0) {
            const industryText = await industryEl.textContent();
            if (industryText && industryText.trim().length > 2) {
              details.industry = industryText.trim();
              console.log(`         🏭 Industry: ${details.industry}`);
              break;
            }
          }
        }
      } catch (e) {
        // Continue
      }

      // If no description found yet, try getting it from the main content
      if (!details.description) {
        try {
          const mainContentEl = currentPage.locator('.ep-company-presentation, .company-presentation, main').first();
          if (await mainContentEl.count() > 0) {
            const contentText = await mainContentEl.textContent();
            if (contentText && contentText.trim().length > 20) {
              details.description = contentText.trim().substring(0, 500);
              console.log(`         📝 Description (from main): ${details.description.substring(0, 60)}...`);
            }
          }
        } catch (e) {
          // Continue
        }
      }

    } catch (error) {
      console.log(`      ⚠️  Error extracting Europages details: ${error.message}`);
    }

    return details;
  }

  /**
   * Extract data from company page
   *
   * For future scraper developers:
   * - Extracts company name, emails, website, phone from Europages company page
   * - Visits company website to scrape additional emails (with domain deduplication check)
   * - Returns structured data with all scraped information
   */
  async extractCompanyData(currentPage, url) {
    const result = {
      companyName: '',
      emails: [],
      website: '',
      phone: '',
      address: '',
      description: '',
      // Company details for AI personalization
      companyDetails: null
    };

    try {
      if (currentPage.isClosed()) return result;

      await currentPage.waitForLoadState('domcontentloaded', { timeout: 15000 }).catch(() => {});
      if (currentPage.isClosed()) return result;

      // Extract company name
      try {
        const nameSelectors = ['h1', '.company-name', '[data-test="company-name"]'];
        for (const selector of nameSelectors) {
          const nameEl = currentPage.locator(selector).first();
          if (await nameEl.count() > 0) {
            const text = (await nameEl.textContent()) || '';
            if (text && text.trim().length > 2) {
              // Remove "About " prefix if present
              let cleanName = text.trim();
              if (cleanName.startsWith('About ')) {
                cleanName = cleanName.substring(6).trim();
              }
              result.companyName = cleanName;
              console.log(`      🏢 Company Name: ${result.companyName}`);
              break;
            }
          }
        }
      } catch (e) {
        console.log(`      ⚠️  Error getting company name: ${e.message}`);
      }

      // Extract website
      try {
        const websiteLink = currentPage.locator('a[href*="http"]:not([href*="europages"]):not([href*="facebook"]):not([href*="linkedin"]):not([href*="twitter"]):not([href*="sentry"])').first();
        if (await websiteLink.count() > 0) {
          const href = await websiteLink.getAttribute('href');
          if (href && href.startsWith('http') && !href.includes('europages')) {
            result.website = href;
            console.log(`      🌐 Website: ${result.website}`);
          }
        }
      } catch (e) {
        console.log(`      ⚠️  Error getting website: ${e.message}`);
      }

      // Extract phone - click phone button first (Europages specific approach)
      try {
        console.log('      📞 Attempting to extract phone number...');

        // Step 1: Click the phone button to reveal the number
        const phoneButton = currentPage.locator('button.phone-button').first();
        const buttonCount = await phoneButton.count();

        if (buttonCount > 0) {
          console.log('      📞 Clicking phone button...');
          await phoneButton.click({ timeout: 5000 });
          await sleep(1000); // Wait for tooltip to appear

          // Step 2: Extract phone from the tooltip that appears
          // The tooltip has role="tooltip" and contains a.copy-button > span
          try {
            // Wait for tooltip to appear
            await currentPage.waitForSelector('#tooltips a.copy-button', { timeout: 3000 }).catch(() => {});

            // Method 1: Extract from the tooltip's span element
            const phoneSpan = currentPage.locator('#tooltips a.copy-button span').first();
            const spanCount = await phoneSpan.count();

            if (spanCount > 0) {
              const phoneText = await phoneSpan.textContent();
              if (phoneText && phoneText.trim()) {
                result.phone = phoneText.trim();
                console.log(`      📞 Phone extracted: ${result.phone}`);
              }
            } else {
              // Method 2: Extract from the href attribute (tel:+...)
              const phoneLink = currentPage.locator('#tooltips a.copy-button').first();
              const href = await phoneLink.getAttribute('href');
              if (href && href.includes('tel:')) {
                const phone = href.replace('tel:', '').trim();
                if (phone) {
                  result.phone = phone;
                  console.log(`      📞 Phone extracted (from href): ${result.phone}`);
                }
              }
            }
          } catch (tooltipError) {
            console.log(`      ⚠️  Could not extract phone from tooltip: ${tooltipError.message}`);
          }
        } else {
          console.log('      ℹ️  Phone button not found');
        }
      } catch (e) {
        console.log(`      ⚠️  Error getting phone: ${e.message}`);
      }

      // Extract emails - use mailto links first, then visit company website
      console.log(`      🔍 Extracting emails from Europages page...`);

      const allValidEmails = new Set();
      const allGenericEmails = [];

      // 1. Extract emails from mailto links (most reliable)
      try {
        const mailtoLinks = await currentPage.locator('a[href^="mailto:"]').all();
        console.log(`         📧 Found ${mailtoLinks.length} mailto links`);

        for (const link of mailtoLinks) {
          try {
            const href = await link.getAttribute('href');
            if (href) {
              // Extract email from mailto:href, remove query params
              const email = href.replace('mailto:', '').split('?')[0].trim().toLowerCase();
              if (email && email.includes('@') && email.indexOf('@') < email.length - 1) {
                // Validate basic email format
                const parts = email.split('@');
                if (parts.length === 2 && parts[0].length > 0 && parts[1].includes('.')) {
                  const check = isGenericEmail(email);
                  if (check.generic) {
                    console.log(`         ❌ Generic (mailto): ${email} (${check.reason})`);
                    allGenericEmails.push({ email, reason: check.reason });
                  } else {
                    console.log(`         ✅ Found (mailto): ${email}`);
                    allValidEmails.add(email);
                  }
                }
              }
            }
          } catch (e) {
            // Continue
          }
        }
      } catch (e) {
        console.log(`      ⚠️  Error with mailto links: ${e.message}`);
      }

      // 2. Try to click email reveal buttons
      try {
        const revealButtonSelectors = [
          'button:has-text("Email")',
          'button:has-text("View email")',
          '[data-test="email-reveal"]',
          '.ep-show-email'
        ];

        for (const selector of revealButtonSelectors) {
          try {
            const btn = currentPage.locator(selector).first();
            if (await btn.count() > 0) {
              await btn.click({ timeout: 2000 }).catch(() => {});
              await currentPage.waitForTimeout(500);
            }
          } catch (e) {
            // Continue
          }
        }

        // Check for mailto links again after clicking
        const mailtoLinksAfterClick = await currentPage.locator('a[href^="mailto:"]').all();
        for (const link of mailtoLinksAfterClick) {
          try {
            const href = await link.getAttribute('href');
            if (href) {
              const email = href.replace('mailto:', '').split('?')[0].trim().toLowerCase();
              if (email && email.includes('@')) {
                const check = isGenericEmail(email);
                if (!check.generic && !allValidEmails.has(email)) {
                  console.log(`         ✅ Found (after click): ${email}`);
                  allValidEmails.add(email);
                }
              }
            }
          } catch (e) {
            // Continue
          }
        }
      } catch (e) {
        // Ignore click errors
      }

      // 3. Extract company details from Europages structured data (more reliable than visiting website)
      console.log(`      🔍 Extracting company details from Europages...`);
      try {
        const companyDetails = await this.extractEuropagesCompanyDetails(currentPage);
        result.companyDetails = companyDetails;
      } catch (detailError) {
        console.log(`      ⚠️  Error extracting Europages company details: ${detailError.message}`);
      }

      // 4. If we have a website and need more emails, scrape it (optional - less reliable)
      // Only do this if no emails found from Europages
      if (result.website && allValidEmails.size === 0) {
        console.log(`      🔍 No emails on Europages, checking company website: ${result.website}`);

        try {
          const websiteResult = await scrapeWebsiteEmails(this.browser, result.website, {
            maxPages: 2,
            targetDomain: result.website
          });

          websiteResult.emails.forEach(e => allValidEmails.add(e));
          allGenericEmails.push(...websiteResult.generics);
        } catch (e) {
          console.log(`      ⚠️  Error scraping website: ${e.message}`);
        }
      }

      // Convert set to array and deduplicate emails from same company
      let finalEmails = Array.from(allValidEmails);

      // Email deduplication: if multiple emails from same company domain, keep the shortest/cleanest one
      if (finalEmails.length > 1) {
        const emailsByDomain = {};

        for (const email of finalEmails) {
          const domain = email.split('@')[1]?.toLowerCase();
          if (domain) {
            if (!emailsByDomain[domain]) {
              emailsByDomain[domain] = [];
            }
            emailsByDomain[domain].push(email);
          }
        }

        // For each domain with multiple emails, keep the shortest (usually the main one)
        const deduplicated = [];
        for (const domain in emailsByDomain) {
          const emails = emailsByDomain[domain];
          if (emails.length === 1) {
            deduplicated.push(emails[0]);
          } else {
            // Sort by length (shorter first) - shorter emails are usually the primary ones
            emails.sort((a, b) => a.length - b.length);
            deduplicated.push(emails[0]);

            const removed = emails.slice(1);
            if (removed.length > 0) {
              console.log(`      🔄 Dedup: Keeping ${emails[0]} (removed: ${removed.join(', ')})`);
            }
          }
        }

        finalEmails = deduplicated;
      }

      result.emails = finalEmails;
      console.log(`      ✅ FINAL: ${result.emails.length} valid emails`);

    } catch (error) {
      console.log(`      ⚠️  Error extracting data: ${error.message}`);
    }

    return result;
  }

  /**
   * Process and validate a single email lead
   */
  async processLead(leadData) {
    const { scraperUrl, companyName, email, website, phone, icp, companyDetails } = leadData;

    if (!email) {
      this.stats.noEmail++;

      // Log "not found" to Discard_Log (SQLite + Google Sheets)
      await logDiscardedLead({
        scraper_url: scraperUrl,
        company_name: companyName,
        website,
        phone_number: phone,
        category: icp || 'Technology',
        country: this.sourceConfig.country,
        source: this.sourceConfig.name,
        reason: 'No email found'
      });

      return {
        success: false,
        reason: 'No email found'
      };
    }

    console.log(`      🔍 Processing lead: ${email}`);

    // Check if email already exists
    const exists = await checkEmailExists(email);
    if (exists) {
      this.stats.skipped++;
      console.log(`         ⏭️  Skipped (exists)`);
      return {
        success: false,
        reason: 'Email already exists in database'
      };
    }

    // Validate and qualify the lead
    // DNS validation: check domain exists, MX records
    const validation = await validateEmailLead({
      email,
      companyName,
      website
    }, {
      checkMX: true,          // Check MX records (email can be delivered)
      checkDomainExists: true, // Check domain has A/CNAME record
      checkAge: false,        // Skip whois age check (too slow)
      minAge: 0
    });

    if (!validation.valid) {
      this.stats.disqualified++;
      const reason = validation.issues.join(', ');
      console.log(`         ❌ Disqualified: ${reason}`);

      // Log to Discard_Log (SQLite + Google Sheets)
      await logDiscardedLead({
        scraper_url: scraperUrl,
        company_name: companyName,
        email,
        category: icp || 'Technology',
        website,
        phone_number: phone,
        country: this.sourceConfig.country,
        source: this.sourceConfig.name,
        reason
      });

      return {
        success: false,
        reason: `Domain disqualified: ${reason}`
      };
    }

    // Prepare lead data for insertion (with validation: 'valid')
    const leadInsertData = {
      companyName,
      email,
      category: icp || 'Technology',
      website,
      phoneNumber: phone,
      country: this.sourceConfig.country,
      source: this.sourceConfig.name,
      scraperUrl,  // Store scraper URL in database
      validation: 'valid',  // Set validation status
      // Company details for AI personalization
      companyIndustry: companyDetails?.industry || null,
      companySize: companyDetails?.size || null,
      companyDescription: companyDetails?.description || null,
      companyLocation: companyDetails?.location || null
    };

    // Insert into Supabase
    const inserted = await insertEmailLead(leadInsertData);
    if (!inserted) {
      return {
        success: false,
        reason: 'Failed to insert into database'
      };
    }

    this.stats.inserted++;
    this.stats.validated++;

    console.log(`         ✅ Inserted: ${email} (SQLite)`);

    return {
      success: true,
      validated: true,
      data: leadInsertData
    };
  }

  /**
   * Main scrape method with URL-based pagination and intelligent skip logic
   *
   * For future scraper developers building upon this:
   *
   * PAGINATION STRATEGY:
   * - Uses URL-based navigation: /en/search/page/{number}?q={query}
   * - Extracts total pages from pagination HTML element
   * - More reliable than clicking pagination buttons
   *
   * SKIP LOGIC (Middle-Page Checking):
   * - If 2 consecutive pages have all companies scraped, don't skip immediately
   * - Instead, navigate to the middle of the page range (e.g., page 14 of 27)
   * - Check if middle pages also have all scraped companies
   * - Only skip category if middle pages are also exhausted
   * - This prevents skipping categories that still have unscraped companies
   *
   * FAIL-PROOF BEHAVIOR:
   * - On critical errors, browser is restarted and scraping continues
   * - Pagination state is saved after each page
   * - Can resume from last processed query and page
   *
   * SCROLLING & LOADING:
   * - Each page is scrolled gradually to trigger lazy-loaded content
   * - Waits 2 seconds for initial page load
   * - Waits 1 second per scroll step
   * - Additional wait after scrolling for AJAX content
   */
  async scrape() {
    await this.init();

    // Load pagination state before starting
    const paginationState = await this.loadPaginationState();
    const lastQueryIndex = paginationState.lastQueryIndex || 0;
    const lastPage = paginationState.lastPage || 1;

    let page = await this.context.newPage();
    page.setDefaultTimeout(60000);

    // Apply ad-blocking and popup prevention to the main page
    await initPageWithBlocking(page, this.context);

    try {
      console.log('🌐 Starting Europages Email Scraping...\n');
      console.log(`📂 Loaded state: Resuming from query index ${lastQueryIndex}, page ${lastPage}\n`);

      // Start from the last query index
      for (let i = lastQueryIndex; i < this.allSearchQueries.length; i++) {
        const { query, icp } = this.allSearchQueries[i];

        if (this.stats.inserted >= this.maxCompanies || this.stats.scraped >= this.maxCompanies) {
          console.log(`\n✅ Reached maximum companies target (${this.maxCompanies})`);
          break;
        }

        if (this.searchQueries && !this.searchQueries.some(q =>
          query.toLowerCase().includes(q.toLowerCase())
        )) {
          continue;
        }

        console.log(`\n🔍 ICP: ${icp} [Query ${i + 1}/${this.allSearchQueries.length}]`);
        console.log(`   Query: "${query}"`);

        const returnedPage = await this.searchCompanies(page, query);
        // searchCompanies may have relaunched browser and returned a new page object
        // Update our main page reference if it changed
        if (returnedPage !== page) {
          console.log(`    🔄 Main page reference updated after browser relaunch`);
          page = returnedPage;
        }
        if (!returnedPage) continue;

        // Get total pages from pagination HTML
        const totalPages = await this.getTotalPages(page);
        console.log(`    📊 Total pages: ${totalPages}`);

        // Determine starting page (resume from last page if this is the same query)
        let startPage = (i === lastQueryIndex) ? lastPage : 1;
        let pageCount = startPage;

        // Navigate to the starting page if > 1
        if (startPage > 1) {
          const navigated = await this.navigateToPage(page, query, startPage);
          if (!navigated) {
            console.log(`    ⚠️  Could not navigate to page ${startPage}, starting from page 1`);
            startPage = 1;
            pageCount = 1;
            await this.navigateToPage(page, query, 1);
          }
        }

        let pagesWithAllSkipped = 0; // Track consecutive pages with all skipped (already visited)
        let pagesWithNoNewData = 0; // Track consecutive pages with no new leads inserted
        let middlePageChecked = false; // Track if middle page was already checked

        // Process pages from startPage to totalPages
        // Stop when we've inserted enough OR scraped enough (for testing with --limit)
        while (pageCount <= totalPages && this.stats.inserted < this.maxCompanies && this.stats.scraped < this.maxCompanies) {
          const companyLinks = await this.getCompanyLinks(page);

          if (companyLinks.length === 0) {
            console.log('    No more companies found on this page');
            pagesWithAllSkipped++;
            if (pagesWithAllSkipped >= 3) {
              console.log('    ✅ All companies in this query already visited, moving to next query');
              break;
            }
          } else {
            pagesWithAllSkipped = 0; // Reset if we found new companies
          }

          let pageInsertedCount = 0;

          for (const url of companyLinks) {
            if (this.stats.inserted >= this.maxCompanies || this.stats.scraped >= this.maxCompanies) break;

            // Check if this scraper URL was already processed (has leads in database)
            const alreadyProcessed = await checkScraperUrlExists(url);
            if (alreadyProcessed) {
              console.log(`      ⏭️  Skipping already processed: ${url}`);
              continue;
            }

            // Extract company ID for tracking
            const urlMatch = url.match(/\/en\/company\/[^/]+-(\d+)/);
            const companyId = urlMatch ? urlMatch[1] : null;

            this.stats.scraped++;
            console.log(`      📌 Processing: ${url}`);

            let companyPage = await this.context.newPage();
            companyPage.setDefaultTimeout(30000);

            // Apply ad-blocking to company page
            await initPageWithBlocking(companyPage, this.context);

            try {
              await companyPage.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
              await sleep(randomDelay(1000, 2000));

              // Accept cookies on company pages (may return new page object if WAF detected)
              companyPage = await this.acceptCookies(companyPage);

              const companyData = await this.extractCompanyData(companyPage, url);

              console.log(`         Emails to process: ${companyData.emails.length}`);

              // Track scraped info for logging
              const scrapedInfo = {
                companyName: companyData.companyName,
                website: companyData.website,
                phone: companyData.phone,
                emailsFound: companyData.emails.length
              };

              for (const email of companyData.emails) {
                if (this.stats.inserted >= this.maxCompanies || this.stats.scraped >= this.maxCompanies) break;

                const result = await this.processLead({
                  scraperUrl: url,
                  companyName: companyData.companyName,
                  email,
                  website: companyData.website,
                  phone: companyData.phone,
                  icp,
                  companyDetails: companyData.companyDetails
                });

                if (result.success) {
                  pageInsertedCount++;
                }
              }

              // Mark scraper URL as processed after all emails are handled
              await markScraperUrlProcessed({
                scraper_url: url,
                source: this.sourceConfig.name,
                status: companyData.emails.length > 0 ? 'success' : 'no_email',
                emails_found: companyData.emails.length,
                scraped_info: JSON.stringify(scrapedInfo)
              });

            } catch (error) {
              console.log(`      ⚠️  Error: ${error.message}`);

              // Mark as processed even if there was an error
              await markScraperUrlProcessed({
                scraper_url: url,
                source: this.sourceConfig.name,
                status: 'error',
                reason: error.message
              });
            } finally {
              await companyPage.close();
            }

            // Mark as visited
            if (companyId) {
              this.visitedCompanyIds.add(companyId);
            }
            this.visitedUrls.add(url);

            await sleep(randomDelay(2000, 4000));
          }

          // Track pages with no new data
          const pageHadNewData = pageInsertedCount > 0;

          if (!pageHadNewData) {
            pagesWithNoNewData++;
            console.log(`    📊 Page ${pageCount}: No new data (${pagesWithNoNewData}/2 consecutive)`);

            // NEW SKIP LOGIC: Check middle page before skipping
            if (pagesWithNoNewData >= 2 && !middlePageChecked) {
              // Calculate middle page
              const middlePage = Math.ceil(totalPages / 2);
              console.log(`    🔍 2 consecutive pages with no new data. Checking middle page (${middlePage}/${totalPages})...`);

              // Navigate to middle page
              const navigated = await this.navigateToPage(page, query, middlePage);
              if (navigated) {
                const middlePageLinks = await this.getCompanyLinks(page);

                // Check if middle page also has all scraped companies
                let middlePageAllScraped = true;
                if (middlePageLinks.length > 0) {
                  for (const url of middlePageLinks) {
                    const exists = await checkScraperUrlExists(url);
                    if (!exists) {
                      middlePageAllScraped = false;
                      break;
                    }
                  }
                }

                if (middlePageAllScraped) {
                  console.log(`    ✅ Middle page also exhausted. Skipping to next query.`);
                  middlePageChecked = true;
                  break;
                } else {
                  console.log(`    🎯 Middle page has unscraped companies! Continuing from page ${middlePage}...`);
                  pageCount = middlePage;
                  middlePageChecked = true;
                  pagesWithNoNewData = 0; // Reset counter
                  continue; // Continue processing from middle page
                }
              } else {
                console.log(`    ⚠️  Could not check middle page. Skipping to next query.`);
                break;
              }
            } else if (pagesWithNoNewData >= 2 && middlePageChecked) {
              console.log(`    ✅ 2+ consecutive pages with no new data (middle already checked), skipping to next query`);
              break;
            }
          } else {
            pagesWithNoNewData = 0; // Reset if we got new data
          }

          // Save pagination state after each page
          await this.savePaginationState({
            lastQueryIndex: i,
            lastPage: pageCount,
            lastQuery: query
          });

          pageCount++;

          // Navigate to next page using URL
          if (pageCount <= totalPages && this.stats.inserted < this.maxCompanies && this.stats.scraped < this.maxCompanies) {
            const navigated = await this.navigateToPage(page, query, pageCount);
            if (!navigated) {
              console.log('    ✅ No more pages available');
              break;
            }
          }
        }

        // Mark query as completed
        console.log(`    ✅ Query "${query}" completed`);
      }

      console.log(`\n📊 Scraping complete!`);
      console.log(`  Processed: ${this.stats.scraped}`);
      console.log(`  Inserted: ${this.stats.inserted}`);
      console.log(`  Validated: ${this.stats.validated}`);
      console.log(`  No Email: ${this.stats.noEmail}`);
      console.log(`  Disqualified: ${this.stats.disqualified}`);
      console.log(`  Skipped (duplicates): ${this.stats.skipped}`);
      console.log(`  Filtered (generic/no-match): ${this.stats.filteredGeneric + this.stats.filteredNoMatch}`);
      console.log(`  ✅ Valid leads in DB | Disqualified leads logged to Discard_Log`);
      console.log(`  📂 Visited companies tracked: ${this.visitedUrls.size}`);

      // Check if all queries are completed
      const currentState = await this.loadPaginationState();
      if (currentState.lastQueryIndex >= this.allSearchQueries.length - 1) {
        console.log(`  🎉 All queries completed! Resetting pagination state...`);
        // Reset state to start fresh next time
        this.visitedUrls.clear();
        this.visitedCompanyIds.clear();
        await this.savePaginationState({
          lastQueryIndex: 0,
          lastPage: 1,
          lastQuery: null,
          visitedUrls: [],
          visitedCompanyIds: [],
          timestamp: new Date().toISOString()
        });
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

module.exports = EuropagesScraper;
