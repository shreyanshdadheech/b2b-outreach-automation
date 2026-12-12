require('dotenv').config();
const { chromium } = require('playwright');
const { GoogleAuth } = require('google-auth-library');
const { sheets } = require('@googleapis/sheets');
const { createClient } = require('@supabase/supabase-js');

// Configuration
const MAX_COMPANIES = 10;
const SPREADSHEET_ID = process.env.SPREADSHEET_ID || '1-6KJRvcVzk41H7AOGcmDisaDmUSA7iRMTE2XtalnNBM';

// Supabase configuration (MANDATORY)
const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_KEY;

if (!supabaseUrl || !supabaseKey) {
  console.error('❌ ERROR: SUPABASE_URL and SUPABASE_KEY are required!');
  console.error('Please add these to your .env file:');
  console.error('SUPABASE_URL=your-project-url');
  console.error('SUPABASE_KEY=your-service-role-key');
  process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseKey);

// Category-wise first messages for WhatsApp
const CATEGORY_MESSAGES = {
  'Medical & Dentistry': `quick question ive noticed most medical clinics lose 20 to 30% of inbound leads simply because calls and whatsapp messages arent handled instantly during busy hours how are you currently capturing and following up missed patient enquiries`,
  'Logistics & Services': `quick observation most logistics and transport companies lose revenue not from lack of demand but from delayed responses to enquiries and manual follow ups how are you currently handling and tracking incoming cargo or service requests`,
  'Property & Real Estate': `quick question ive noticed most real estate businesses lose 20 to 30% of tenant or buyer leads simply because enquiries arent handled instantly during property visits how are you currently capturing and following up missed enquiries`,
  'Professional & B2B Services': `im seeing a pattern with b2b service firms growth stalls once founders become the bottleneck for lead qualification and follow ups curious whats currently manual in your sales or ops process that shouldnt be`,
  'Local & Home Services': `quick observation most home service companies lose 20 to 30% of inbound leads simply because calls and whatsapp messages arent handled instantly during site visits how are you currently capturing and following up missed enquiries`,
  'Restaurants & Hospitality': `quick question ive noticed most restaurants and hospitality businesses lose customers not from lack of demand but from missed reservations late replies and unmanaged enquiries how are you currently handling bookings and follow ups`,
  'Salon & Beauty': `quick observation most salons lose repeat revenue not from lack of demand but from missed dms late replies and no show bookings how are appointments and follow ups handled right now`
};

const FOLLOW_UP_MESSAGES = {
  'Follow-up 1': `the reason im asking were helping businesses automate lead capture and follow ups so every missed enquiry turns into a booked job automatically without hiring another receptionist if nothing changes this season what usually happens to your booking volume`,
  'Follow-up 2': `might be off base usually companies speak to us when theyre tired of revenue depending on who picks up the phone if this isnt a priority right now ill close the loop otherwise happy to share how others fixed this in under 2 weeks`
};

// ICP Categories - Only scrape these categories
const ICP_CATEGORIES = {
  'Medical & Dentistry': [
    'Clinics',
    'Dentists',
    'Diagnostics',
    'Physio',
    'Dentistry',
    'Medical',
    'Doctor',
    'Health Care',
    'Hospitals',
    'Hospitals and Clinics'
  ],
  'Logistics & Services': [
    'Logistics',
    '3PL',
    'Cargo',
    'Courier',
    'Transport',
    'Relocation',
    'Logistic Service',
    'Logistic Services'
  ],
  'Property & Real Estate': [
    'Real Estate',
    'Property Management',
    'Chalet',
    'Rental',
    'Real Estate Brokers'
  ],
  'Professional & B2B Services': [
    'Law',
    'Legal',
    'Accounting',
    'Consultancy',
    'Finance',
    'B2B',
    'Business B2B'
  ],
  'Local & Home Services': [
    'HVAC',
    'Plumbing',
    'Home Services',
    'Cleaning',
    'Janitorial',
    'Air Conditioning',
    'Contractor',
    'Handy Man',
    'Handyman',
    'Repairs',
    'Service Providers'
  ],
  'Restaurants & Hospitality': [
    'Restaurant',
    'Food',
    'Coffee',
    'Pizza',
    'Hotels',
    'Resorts',
    'Hospitality'
  ],
  'Salon & Beauty': [
    'Salon',
    'Beauty',
    'Spa',
    'Personal Care'
  ]
};

/**
 * Check if a category matches ICP
 * @param {string} categoryName - The category name to check
 * @returns {Object|null} - Returns {category, group} if match, null otherwise
 */
function checkICPCategory(categoryName) {
  if (!categoryName) return null;

  const normalized = categoryName.toLowerCase().trim();

  // Skip categories containing 'india' or 'indian'
  if (normalized.includes('india') || normalized.includes('indian')) {
    return null;
  }

  for (const [group, keywords] of Object.entries(ICP_CATEGORIES)) {
    for (const keyword of keywords) {
      if (normalized.includes(keyword.toLowerCase())) {
        return { category: categoryName, group, matchedKeyword: keyword };
      }
    }
  }

  return null;
}

/**
 * Normalize phone number to ensure it has +965 country code
 * @param {string} phone - The phone number to normalize
 * @returns {string|null} - Normalized phone number with +965 or null if invalid
 */
function normalizePhoneNumber(phone) {
  if (!phone || typeof phone !== 'string') {
    return null;
  }

  // Remove all whitespace and special characters except + and digits
  let cleaned = phone.trim().replace(/[\s\-\(\)]/g, '');

  // If already has +965, clean it up
  if (cleaned.includes('+965')) {
    // Remove any extra +965 if there are duplicates
    cleaned = cleaned.replace(/\+965\+965/g, '+965');
    // Ensure format is +965 followed by 8 digits
    const match = cleaned.match(/\+965(\d{8})/);
    if (match) {
      return `+965${match[1]}`;
    }
  }

  // If no +965 but has 8 digits (Kuwait phone format), add it
  if (!cleaned.includes('+965')) {
    // Extract 8 digits
    const digitsOnly = cleaned.replace(/\D/g, '');
    if (digitsOnly.length === 8) {
      return `+965${digitsOnly}`;
    }
    // If more than 8 digits, take first 8
    if (digitsOnly.length > 8) {
      return `+965${digitsOnly.substring(0, 8)}`;
    }
  }

  return null;
}

/**
 * Initialize Google Sheets API
 */
async function getSheetsClient() {
  const auth = new GoogleAuth({
    keyFile: process.env.GOOGLE_APPLICATION_CREDENTIALS || 'credentials.json',
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  });

  const client = await sheets({
    version: 'v4',
    auth: auth,
  });

  return client;
}

/**
 * Check if phone number exists in Supabase
 * @param {string} phoneNumber - Phone number to check
 * @returns {boolean} - True if exists, false otherwise
 */
async function checkPhoneNumberExists(phoneNumber) {
  try {
    const { data, error } = await supabase
      .from('whatsapp_leads')
      .select('phone_number')
      .eq('phone_number', phoneNumber)
      .limit(1);

    if (error) {
      console.log('⚠️  Error checking phone number:', error.message);
      return false;
    }

    return data && data.length > 0;
  } catch (error) {
    console.log('⚠️  Error checking phone number:', error.message);
    return false;
  }
}

/**
 * Add business to Supabase whatsapp_leads table
 */
async function addBusinessToSupabase(businessData) {
  try {
    const { error } = await supabase
      .from('whatsapp_leads')
      .insert([{
        company_name: businessData.companyName,
        phone_number: businessData.phoneNumber,
        category: businessData.category,
        whatsapp_link: businessData.whatsappLink,
        follow_up_1: businessData.followUp1,
        follow_up_2: businessData.followUp2,
        list_link: businessData.listLink,
        created_at: new Date().toISOString()
      }]);

    if (error) {
      console.log('⚠️  Error adding to Supabase:', error.message);
    }
  } catch (error) {
    console.log('⚠️  Error adding to Supabase:', error.message);
  }
}

/**
 * Append data to Google Sheet (without clearing existing data)
 */
async function appendToSheet(data) {
  if (!SPREADSHEET_ID) {
    console.log('⚠️  No SPREADSHEET_ID provided, skipping Google Sheets upload');
    console.log('📊 Scraped data:', data);
    return;
  }

  try {
    const sheetsClient = await getSheetsClient();

    // Create sheet if it doesn't exist
    await sheetsClient.spreadsheets.batchUpdate({
      spreadsheetId: SPREADSHEET_ID,
      requestBody: {
        requests: [
          {
            addSheet: {
              properties: {
                title: 'Whatsapp_Queue',
              },
            },
          },
        ],
      },
    }).catch(() => {
      // Sheet might already exist, ignore error
    });

    // Add headers only if sheet is empty (check first row)
    try {
      const existingData = await sheetsClient.spreadsheets.values.get({
        spreadsheetId: SPREADSHEET_ID,
        range: 'Whatsapp_Queue!A1:G1',
      });

      if (!existingData.data.values || existingData.data.values.length === 0) {
        // Sheet is empty, add headers
        await sheetsClient.spreadsheets.values.update({
          spreadsheetId: SPREADSHEET_ID,
          range: 'Whatsapp_Queue!A1:G1',
          valueInputOption: 'USER_ENTERED',
          resource: {
            values: [['Company Name', 'Phone Number', 'WhatsApp Link', 'Category', 'Follow-up 1', 'Follow-up 2', 'List Link']],
          },
        });
      }
    } catch (e) {
      // If check fails, try adding headers anyway
      await sheetsClient.spreadsheets.values.update({
        spreadsheetId: SPREADSHEET_ID,
        range: 'Whatsapp_Queue!A1:G1',
        valueInputOption: 'USER_ENTERED',
        resource: {
          values: [['Company Name', 'Phone Number', 'WhatsApp Link', 'Category', 'Follow-up 1', 'Follow-up 2', 'List Link']],
        },
      }).catch(() => {});
    }

    // Append all new data (without clearing existing)
    if (data.length > 0) {
      await sheetsClient.spreadsheets.values.append({
        spreadsheetId: SPREADSHEET_ID,
        range: 'Whatsapp_Queue!A2:G',
        valueInputOption: 'USER_ENTERED',
        insertDataOption: 'INSERT_ROWS',
        resource: {
          values: data,
        },
      }).catch(() => {});

      console.log(`✅ Data uploaded to Google Sheets (${data.length} rows)`);
    }
  } catch (error) {
    console.error('❌ Error uploading to Google Sheets:', error.message);
    console.error('💡 Tip: Make sure the service account email has been added as an editor to your Google Sheet');
    console.log('   Service account email: outreach-automation@outreach-automation-483117.iam.gserviceaccount.com');
  }
}

/**
 * Create WhatsApp link with pre-filled message
 * @param {string} phoneNumber - Phone number in format +965XXXXXXXX
 * @param {string} message - Pre-filled message
 * @returns {string} - WhatsApp link
 */
function createWhatsAppLink(phoneNumber, message) {
  // Remove +965 and get the 8 digits
  const cleanNumber = phoneNumber.replace('+965', '');
  // Encode the message for URL
  const encodedMessage = encodeURIComponent(message);
  return `https://wa.me/965${cleanNumber}?text=${encodedMessage}`;
}

/**
 * Save data to CSV file
 */
async function saveToCSV(data) {
  const fs = require('fs');
  const path = require('path');

  const filename = `kuwaitlocal_scraped_${Date.now()}.csv`;
  const filepath = path.join(__dirname, filename);

  // Add headers
  const csvContent = [
    'Company Name,Phone Number,WhatsApp Link,Category,Follow-up 1,Follow-up 2,List Link',
    ...data.map(row => row.map(cell => `"${cell}"`).join(','))
  ].join('\n');

  fs.writeFileSync(filepath, csvContent, 'utf8');
  console.log(`✅ Data saved to CSV: ${filename}`);
  return filepath;
}

/**
 * Scrape companies from KuwaitLocal.com
 */
/**
 * Helper function to scroll and load all content
 */
async function scrollAndLoadAll(categoryPage) {
  let previousHeight = 0;
  let loadMoreVisible = true;
  let attempts = 0;
  const maxAttempts = 10; // Maximum "Load more" clicks

  // First, scroll to bottom to trigger any lazy loading
  await categoryPage.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await categoryPage.waitForTimeout(2000);

  // Keep clicking "Load more" until no more or max attempts reached
  while (loadMoreVisible && attempts < maxAttempts) {
    attempts++;

    // Look for "Load more" button
    const loadMoreButton = categoryPage.getByRole('button', { name: '+ Load more' });
    const isVisible = await loadMoreButton.isVisible().catch(() => false);

    if (isVisible) {
      console.log(`    📜 Clicking "Load more" (attempt ${attempts})...`);
      await loadMoreButton.click();
      await categoryPage.waitForTimeout(2000); // Wait 2 seconds after clicking

      // Scroll to bottom after loading more
      await categoryPage.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await categoryPage.waitForTimeout(2000);
    } else {
      loadMoreVisible = false;
    }

    // Check if page height changed (more content loaded)
    const currentHeight = await categoryPage.evaluate(() => document.body.scrollHeight);
    if (currentHeight === previousHeight) {
      // No more content loaded
      break;
    }
    previousHeight = currentHeight;
  }

  console.log(`    ✅ Content loading complete (${attempts} "Load more" clicks)`);
}

/**
 * Random delay to mimic human behavior
 */
function randomDelay(min = 1000, max = 3000) {
  const delay = Math.floor(Math.random() * (max - min + 1)) + min;
  return delay;
}

/**
 * Perform human-like actions to avoid detection (optimized for speed)
 */
async function performHumanLikeActions(page) {
  try {
    // Just 1-2 quick scroll actions
    const scrollActions = Math.floor(Math.random() * 2) + 1;

    for (let i = 0; i < scrollActions; i++) {
      const scrollPosition = Math.floor(Math.random() * 50);
      await page.evaluate((pos) => {
        window.scrollTo({ top: pos * (document.body.scrollHeight / 100), behavior: 'smooth' });
      }, scrollPosition);

      // Short pause
      await page.waitForTimeout(randomDelay(200, 500));
    }

    // Quick scroll back to top
    await page.evaluate(() => {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });

    // Quick mouse movement
    await page.mouse.move(
      Math.floor(Math.random() * 300) + 50,
      Math.floor(Math.random() * 200) + 50
    );

    // Short final pause
    await page.waitForTimeout(randomDelay(100, 300));
  } catch (e) {
    // If actions fail, just continue
    console.log('    ⚠️  Human-like actions skipped:', e.message);
  }
}

/**
 * Handle Cloudflare verification page
 * Skips after 15 seconds if still on challenge page
 */
async function handleCloudflare(page) {
  const maxWaitTime = 15000; // Maximum wait time of 15 seconds
  const checkInterval = 500; // Check every 500ms
  const startTime = Date.now();

  while (Date.now() - startTime < maxWaitTime) {
    try {
      // Check if Cloudflare challenge page is present
      const isCloudflare = await page.evaluate(() => {
        const title = document.title;
        const bodyText = document.body?.innerText || '';

        return (
          title.includes('Just a moment') ||
          title.includes('Please wait') ||
          title.includes('Checking your browser') ||
          bodyText.includes('Please wait while your request is being verified') ||
          bodyText.includes('Checking your browser before accessing') ||
          bodyText.includes('Cloudflare') ||
          window.location.hostname.includes('challenge')
        );
      });

      if (isCloudflare) {
        const elapsed = Date.now() - startTime;
        console.log(`⏳ Cloudflare detected! Waiting... (${elapsed / 1000}s)`);
        await page.waitForTimeout(checkInterval);
        continue;
      }

      // Cloudflare challenge passed
      return true;

    } catch (e) {
      // Page might not be ready yet
      await page.waitForTimeout(checkInterval);
    }
  }

  console.log('⚠️  Cloudflare timeout (15s), skipping this page...');
  return false;
}

async function scrapeKuwaitLocal() {
  const browser = await chromium.launch({
    headless: false,
    slowMo: 50, // Reduced back to 50 for faster execution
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

  const context = await browser.newContext({
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    viewport: { width: 1920, height: 1080 },
    locale: 'en-KW',
    timezoneId: 'Asia/Kuwait',
    // Extra headers to look more like a real browser
    extraHTTPHeaders: {
      'Accept-Language': 'en-US,en;q=0.9,ar;q=0.8',
      'Accept-Encoding': 'gzip, deflate, br',
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
      'Connection': 'keep-alive',
      'Upgrade-Insecure-Requests': '1'
    },
    // Ignore HTTPS errors
    ignoreHTTPSErrors: true
  });

  // Add anti-detection scripts
  await context.addInitScript(() => {
    // Hide webdriver property
    Object.defineProperty(navigator, 'webdriver', {
      get: () => false
    });

    // Mock plugins to appear more realistic
    Object.defineProperty(navigator, 'plugins', {
      get: () => ({
        length: 3,
        0: { name: 'Chrome PDF Plugin' },
        1: { name: 'Chrome PDF Viewer' },
        2: { name: 'Native Client' }
      })
    });

    // Mock languages
    Object.defineProperty(navigator, 'languages', {
      get: () => ['en-US', 'en', 'ar']
    });

    // Mock platform
    Object.defineProperty(navigator, 'platform', {
      get: () => 'MacIntel'
    });

    // Mock hardwareConcurrency
    Object.defineProperty(navigator, 'hardwareConcurrency', {
      get: () => 8
    });

    // Mock deviceMemory
    Object.defineProperty(navigator, 'deviceMemory', {
      get: () => 8
    });

    // Remove automation indicator
    delete navigator.__proto__.webdriver;

    // Mock Chrome object
    window.chrome = {
      runtime: {}
    };

    // Mock permissions API
    const originalQuery = window.navigator.permissions.query;
    window.navigator.permissions.query = (parameters) => (
      parameters.name === 'notifications' ?
        Promise.resolve({ state: 'granted' }) :
        originalQuery(parameters)
    );
  });

  const page = await context.newPage();

  // Set default timeout
  page.setDefaultTimeout(60000);

  const scrapedData = [];

  try {
    console.log('🌐 Navigating to categories page...');

    // Use domcontentloaded instead of networkidle for faster loading
    await page.goto('https://kuwaitlocal.com/business/categories', {
      waitUntil: 'domcontentloaded',
      timeout: 60000
    });

    // Wait for page to be fully loaded
    await page.waitForLoadState('load', { timeout: 30000 }).catch(() => {});

    // Handle Cloudflare protection
    await handleCloudflare(page);

    // Anti-detection: Perform human-like actions on the categories page
    await performHumanLikeActions(page);

    // Additional wait before starting (reduced)
    await page.waitForTimeout(randomDelay(1000, 2000));

    // Get all category links
    console.log('📂 Finding categories...');
    const categoryLinks = await page.locator('a[href*="/business/categories/"]').all();

    console.log(`Found ${categoryLinks.length} categories`);

    // Collect all categories and filter by ICP
    const matchedCategories = [];
    const skippedCategories = [];
    const seenCategoryUrls = new Set(); // Track unique category URLs to avoid duplicates

    for (let i = 0; i < categoryLinks.length; i++) {
      const categoryName = await categoryLinks[i].textContent() || `Category ${i + 1}`;
      const categoryUrl = await categoryLinks[i].getAttribute('href') || '';

      // Skip if we've already seen this category URL
      if (seenCategoryUrls.has(categoryUrl)) {
        skippedCategories.push(`${categoryName.trim()} (duplicate URL)`);
        continue;
      }

      const icpMatch = checkICPCategory(categoryName);

      if (icpMatch) {
        matchedCategories.push({
          link: categoryLinks[i],
          name: categoryName,
          url: categoryUrl,
          icpInfo: icpMatch
        });
        seenCategoryUrls.add(categoryUrl);
      } else {
        skippedCategories.push(categoryName.trim());
      }
    }

    console.log(`\n📊 Category Analysis:`);
    console.log(`  ✅ ICP-Matched Categories: ${matchedCategories.length}`);
    console.log(`  ⏭️  Skipped Categories: ${skippedCategories.length}`);

    if (matchedCategories.length === 0) {
      console.log('⚠️  No ICP-matched categories found!');
      return scrapedData;
    }

    // Log matched categories
    console.log('\n✅ Matched ICP Categories:');
    matchedCategories.forEach((cat, idx) => {
      console.log(`  ${idx + 1}. ${cat.name.trim()} (${cat.icpInfo.group})`);
    });

    // Scrape all matched categories
    let totalScraped = 0;

    for (const catInfo of matchedCategories) {
      if (totalScraped >= MAX_COMPANIES) {
        console.log(`\n✅ Reached maximum company limit (${MAX_COMPANIES})`);
        break;
      }

      try {
        const { link, name, url, icpInfo } = catInfo;

        console.log(`\n🔍 Exploring ICP Category: ${name.trim()}`);
        console.log(`  📂 Group: ${icpInfo.group}`);

        // Open category in new page
        const categoryPage = await context.newPage();
        categoryPage.setDefaultTimeout(60000);

        // Ensure URL is properly formatted
        const categoryUrl = url.startsWith('http') ? url : `https://kuwaitlocal.com${url}`;
        await categoryPage.goto(categoryUrl, {
          waitUntil: 'domcontentloaded',
          timeout: 60000
        });

        await categoryPage.waitForLoadState('load', { timeout: 30000 }).catch(() => {});

        // Handle Cloudflare protection
        await handleCloudflare(categoryPage);

        // Anti-detection: Quick pause before loading content
        await categoryPage.waitForTimeout(randomDelay(500, 1500));

        // Perform human-like scrolling on category page
        await performHumanLikeActions(categoryPage);

        // Scroll and load all content (click "Load more" button)
        console.log('  📜 Loading all content...');
        await scrollAndLoadAll(categoryPage);

        // Get all links on the page after loading all content
        const allLinks = await categoryPage.locator('a').all();
        console.log(`  Found ${allLinks.length} total links on this category page`);

        // Process each link
        const processedUrls = new Set(); // Track processed URLs to avoid duplicates
        let validBusinessCount = 0;

        for (let j = 0; j < allLinks.length && validBusinessCount < MAX_COMPANIES; j++) {
          try {
            const link = allLinks[j];

            // Get the href attribute
            let href = await link.getAttribute('href');

            // Skip if no href or already processed
            if (!href || processedUrls.has(href)) {
              continue;
            }

            // Only process business detail pages
            // Must include /business/ but exclude navigation links
            if (!href.includes('/business/') ||
                href.includes('/business/categories') ||
                href.includes('/business/governorates') ||
                href.includes('/business/recent')) {
              continue;
            }

            validBusinessCount++;

            // Mark as processed
            processedUrls.add(href);

            // Open business page
            const businessPage = await context.newPage();
            businessPage.setDefaultTimeout(60000);

            // Use href directly (it's already a full URL)
            const fullUrl = href.startsWith('http') ? href : `https://kuwaitlocal.com${href}`;

            await businessPage.goto(fullUrl, {
              waitUntil: 'domcontentloaded',
              timeout: 60000
            });

            await businessPage.waitForLoadState('load', { timeout: 30000 }).catch(() => {});

            // Handle Cloudflare protection
            await handleCloudflare(businessPage);

            // Anti-detection: Quick scrolling before extraction
            await performHumanLikeActions(businessPage);

            await businessPage.waitForTimeout(randomDelay(500, 1000)); // Reduced delay

            // Extract company name using heading element
            let businessName = 'Unknown';
            try {
              const headingElement = businessPage.locator('h1').first();
              const headingText = await headingElement.textContent();
              if (headingText) {
                // Remove any extra whitespace and special characters
                businessName = headingText.trim().replace(/\s+/g, ' ');
              }
            } catch (e) {
              console.log('    ⚠️  Could not extract company name from heading');
              // Fallback to link text
              const linkText = await link.textContent();
              businessName = linkText || 'Unknown';
            }

            console.log(`  📞 Opening business: ${businessName}`);

            // Try multiple selectors to find phone numbers
            let phoneNumbers = [];

            // Method 0: Extract phone numbers from button text BEFORE clicking (handles cases like " +965 1803456 Toll Free")
            try {
              const allButtons = businessPage.locator('button');
              const buttonCount = await allButtons.count();

              for (let i = 0; i < buttonCount; i++) {
                const buttonText = await allButtons.nth(i).textContent();
                if (buttonText) {
                  // Extract phone numbers using multiple patterns
                  const patterns = [
                    /\+965[\s\-\.]?\d{8}/g,  // +965 followed by 8 digits
                    /\+965[\s\-\.]?\d[\s\-\.]?\d[\s\-\.]?\d[\s\-\.]?\d[\s\-\.]?\d[\s\-\.]?\d[\s\-\.]?\d[\s\-\.]?\d/g,  // +965 with spaced digits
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
                console.log(`    📋 Found ${phoneNumbers.length} phone number(s) from button text (no click needed)`);
              }
            } catch (e) {
              console.log('    Method 0 (button text extraction) failed:', e.message);
            }

            // Method 1: Look for and click "Show Phone" button (only if no phones found yet)
            if (phoneNumbers.length === 0) {
              try {
                const showPhoneButton = businessPage.locator('button:has-text("Show Phone"), button:has-text("")');
                const buttonCount = await showPhoneButton.count();

                if (buttonCount > 0) {
                  console.log('    📱 Found "Show Phone" button, clicking...');

                  // Quick pause before clicking
                  await businessPage.waitForTimeout(randomDelay(100, 300));

                  // Click the button to reveal phones
                  await showPhoneButton.first().click();

                  // Quick wait after click
                  await businessPage.waitForTimeout(randomDelay(500, 1000));

                  // Look for listitems with phone numbers
                  const phoneListItems = businessPage.locator('li, [role="listitem"]');
                  const itemCount = await phoneListItems.count();

                  for (let i = 0; i < itemCount; i++) {
                    const itemText = await phoneListItems.nth(i).textContent();
                    // Extract phone numbers from list items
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

            // Method 2: Look for links with +965
            if (phoneNumbers.length === 0) {
              try {
                const phoneLinks = businessPage.locator('a:has-text("+965")');
                const count = await phoneLinks.count();
                if (count > 0) {
                  for (let i = 0; i < count; i++) {
                    const text = await phoneLinks.nth(i).textContent();
                    if (text && text.includes('+965')) {
                      const phoneMatch = text.match(/\+965[\s\d]+/);
                      if (phoneMatch) {
                        phoneNumbers.push(phoneMatch[0]);
                      }
                    }
                  }
                  console.log(`    📋 Found ${phoneNumbers.length} phone numbers from links`);
                }
              } catch (e) {
                console.log('    Method 2 failed:', e.message);
              }
            }

            // Method 3: Look for buttons with phone numbers
            if (phoneNumbers.length === 0) {
              try {
                const phoneButtons = businessPage.locator('button:has-text("+965")');
                const count = await phoneButtons.count();
                if (count > 0) {
                  for (let i = 0; i < count; i++) {
                    const text = await phoneButtons.nth(i).textContent();
                    const phoneMatch = text.match(/\+965[\s\d]+/);
                    if (phoneMatch) {
                      phoneNumbers.push(phoneMatch[0]);
                    }
                  }
                  console.log(`    📋 Found ${phoneNumbers.length} phone numbers from buttons`);
                }
              } catch (e) {
                console.log('    Method 3 failed:', e.message);
              }
            }

            // Method 4: Search the entire page for phone patterns
            if (phoneNumbers.length === 0) {
              try {
                const pageText = await businessPage.locator('body').textContent();
                const phoneMatches = pageText.match(/\+965[\s\d]{8,12}/g);
                if (phoneMatches && phoneMatches.length > 0) {
                  phoneNumbers = phoneMatches;
                  console.log(`    📋 Found ${phoneNumbers.length} phone numbers from page text`);
                }
              } catch (e) {
                console.log('    Method 4 failed:', e.message);
              }
            }

            // Method 5: Look for 8-digit Kuwait phone numbers
            if (phoneNumbers.length === 0) {
              try {
                const pageText = await businessPage.locator('body').textContent();
                const phoneMatches = pageText.match(/(?:\+965\s?)?\d{8}/g);
                if (phoneMatches && phoneMatches.length > 0) {
                  phoneNumbers = phoneMatches;
                  console.log(`    📋 Found ${phoneNumbers.length} phone numbers (8-digit format)`);
                }
              } catch (e) {
                console.log('    Method 5 failed:', e.message);
              }
            }

            // Process found phone numbers
            if (phoneNumbers.length > 0) {
              // Remove duplicates and normalize phone numbers
              const uniquePhones = [...new Set(phoneNumbers)]
                .map(phone => phone.trim().replace(/\s+/g, ''))
                .map(phone => normalizePhoneNumber(phone))
                .filter(phone => phone !== null); // Remove invalid numbers

              // Check each phone number individually against Supabase
              const newPhones = [];
              for (const phone of uniquePhones) {
                const exists = await checkPhoneNumberExists(phone);
                if (!exists) {
                  newPhones.push(phone);
                }
              }

              if (newPhones.length > 0) {
                console.log(`    ✅ Found ${uniquePhones.length} unique phone number(s) (${newPhones.length} new)`);

                // Get category group for messages
                const categoryGroup = icpInfo ? icpInfo.group : 'Local & Home Services';
                const firstMessage = CATEGORY_MESSAGES[categoryGroup] || CATEGORY_MESSAGES['Local & Home Services'];
                const followUp1Message = FOLLOW_UP_MESSAGES['Follow-up 1'];
                const followUp2Message = FOLLOW_UP_MESSAGES['Follow-up 2'];

                // Add each new phone number as a separate row
                for (const phone of newPhones) {
                  const whatsappLink = createWhatsAppLink(phone, firstMessage);
                  const followUp1Link = createWhatsAppLink(phone, followUp1Message);
                  const followUp2Link = createWhatsAppLink(phone, followUp2Message);

                  // Add to scraped data with phone number
                  scrapedData.push([
                    businessName?.trim() || 'N/A',
                    phone, // Phone Number column
                    whatsappLink,
                    categoryGroup,
                    followUp1Link,
                    followUp2Link,
                    fullUrl, // List Link
                  ]);

                  // Add to Supabase
                  await addBusinessToSupabase({
                    companyName: businessName?.trim() || 'N/A',
                    phoneNumber: phone,
                    category: categoryGroup,
                    whatsappLink: whatsappLink,
                    followUp1: followUp1Link,
                    followUp2: followUp2Link,
                    listLink: fullUrl
                  });

                  totalScraped++;
                }

                console.log(`    ✅ Scraped: ${businessName?.trim()} - ${newPhones.join(', ')}`);
              } else {
                console.log(`    ⏭️  All ${uniquePhones.length} phone number(s) already exist in database (skipping)`);
              }
            } else {
              console.log(`    ⚠️  No phone number found (skipping)`);
            }

            await businessPage.close();

            // Random delay between requests (reduced for speed)
            await page.waitForTimeout(randomDelay(2000, 4000));
          } catch (error) {
            console.log(`    ⚠️  Error scraping business: ${error.message}`);
            continue;
          }
        }

        await categoryPage.close();

        // Random delay between categories (reduced for speed)
        await page.waitForTimeout(randomDelay(3000, 5000));
      } catch (error) {
        console.log(`⚠️  Error processing category: ${error.message}`);
        continue;
      }
    }

    console.log(`\n📊 Total companies scraped: ${totalScraped}`);

    // Save to CSV and upload to Google Sheets
    if (scrapedData.length > 0) {
      // Always save to CSV as backup
      await saveToCSV(scrapedData);

      // Try to upload to Google Sheets
      await appendToSheet(scrapedData);
    } else {
      console.log('⚠️  No data scraped');
    }

  } catch (error) {
    console.error('❌ Error during scraping:', error);
  } finally {
    await browser.close();
  }

  return scrapedData;
}

// Run the scraper
(async () => {
  console.log('🚀 Starting KuwaitLocal.com scraper...\n');
  const data = await scrapeKuwaitLocal();
  console.log('\n✅ Scraping complete!');
  console.log(`📋 Total records: ${data.length}`);
})();
