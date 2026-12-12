# YellowPages UAE - Complete Configuration

## Overview

YellowPages UAE scraper uses **hierarchical category navigation** to target specific ICP-aligned categories on https://www.yellowpages.ae

**Platform:** YellowPages UAE (https://www.yellowpages.ae)
**Approach:** Hierarchical category navigation through clicking
**Channel:** WhatsApp (GCC region)

## Navigation Strategy

**Important:** YellowPages UAE uses UUIDs in category URLs (e.g., `/computer-service/UUID`), so we cannot directly access category URLs. Instead, we navigate through the hierarchy:

```
/category → Click Letter (A, B, C...) → Click Category → Click Subcategory
```

## ICP Categories (9 Total)

### Technology & Software (4 categories)

| ICP Target | YellowPages.ae Category | Letter |
|-----------|------------------------|--------|
| TravelTech | Travel & Tourism | T |
| E-commerce | E Commerce | E |
| IT Services | IT Services & Networking | I |
| Software | Computer Services | C |

### Property & Real Estate (1 category)

| ICP Target | YellowPages.ae Category | Letter |
|-----------|------------------------|--------|
| Commercial Real Estate Brokerage | Real Estate Agent & Property Dealers | R |

### Professional & B2B Services (3 categories)

| ICP Target | YellowPages.ae Category | Letter |
|-----------|------------------------|--------|
| Legal Ops / Document Review | Advocates & Legal Advisory Services | A |
| HR Recruitment | Human Resources & Manpower | H |
| B2B Services | Business Services | B |

### Medical & Dentistry (1 category)

| ICP Target | YellowPages.ae Category | Letter |
|-----------|------------------------|--------|
| Clinic | Medical & Clinics | M |

## Scraper Flow

```
┌─────────────────────────────────────────────────────────────┐
│ 1. Navigate to /category page                               │
│ 2. Click on category letter (A, B, C, etc.)                 │
│ 3. Click on category name (e.g., "Travel & Tourism")        │
│ 4. Click on subcategory (if present)                        │
│ 5. Wait for listings to load                                │
│ 6. Extract all product cards (app-product-card-v2)          │
│ 7. For each card:                                           │
│    a. Extract company name from featured-item-details       │
│    b. CLICK on .sponsor-number to reveal phone number       │
│    c. Extract phone number from .sponsor-number class       │
│    d. Extract detail page URL                               │
│    e. Normalize and validate phone                          │
│    f. Check Supabase for duplicates                         │
│    g. Insert new records (status='new')                     │
│    h. Validate (phone, company, category)                   │
│    i. Update status:                                        │
│       - Valid → status='ready', validated=true              │
│       - Invalid → status='rejected', rejected=true          │
│ 8. Check for next page (numbered page links)                │
│ 9. Save pagination state for resume capability              │
│ 10. Repeat for next category                                │
│ 11. Upload validated leads to Google Sheets                │
└─────────────────────────────────────────────────────────────┘
```

## HTML Structure

### Product Card Component
```html
<app-product-card-v2>
  <div class="featured-item">
    <div class="featured-item-details">
      <h2>Company Name</h2>
      <p class="sponsor-number">+971 XXXXXXXX</p>
    </div>
    <a href="/product/company-name">View Details</a>
  </div>
</app-product-card-v2>
```

### Key Selectors
- **Card locator:** `app-product-card-v2`
- **Company name:** `.featured-item-details h2, .featured-item-details h3, .featured-item-details h4`
- **Phone number:** `.sponsor-number` (requires click to reveal)
- **Detail page link:** `a[href*="/product/"]`

### Important: Click-to-View Phone Numbers
**Phone numbers are hidden by default!** You must click on `.sponsor-number` element first to reveal the phone number before extracting it.

```javascript
// Click to reveal phone number
await card.locator('.sponsor-number').first().click();
await sleep(500);

// Now extract the phone number
const phoneText = await card.locator('.sponsor-number').first().textContent();
```

## Phone Number Format (UAE)

### Expected Formats
- `+971 XXXXXXXX` (with spaces)
- `+971-XXXXXXXX` (with dashes)
- `+971) XXXXXXXX` (with parentheses)
- `+971XXXXXXXX` (clean)
- `XXXXXXXX` or `XXXXXXXXX` (8-9 digit local format)

### Normalization
All formats normalized to: **`+971XXXXXXXX`** (8-9 digits after +971)

## Category Mapping to Messages

| Category Group | WhatsApp Message Focus |
|---------------|----------------------|
| Technology & Software | Tech lead automation, manual processes |
| Property & Real Estate | Real estate lead capture, missed enquiries |
| Professional & B2B Services | B2B service bottlenecks, lead qualification |
| Medical & Dentistry | Medical clinic lead handling, missed calls |

## Pagination Tracking

### State File
**Location:** `./src/config/yellowPagesUAE_pagination.json`

### Format
```json
{
  "category": "Travel & Tourism",
  "lastPage": 3,
  "timestamp": "2025-01-13T10:30:00.000Z"
}
```

### Resume Behavior
- If scraper stops, resumes from last page of last category
- Example: If stopped at "Travel & Tourism" page 3, resumes from "Travel & Tourism" page 3
- After completing "Travel & Tourism", moves to "E Commerce"

## Anti-Detection Features

### Browser Configuration
- User Agent: Chrome 120 on Windows 10
- Locale: `en-AE` (UAE English)
- Timezone: `Asia/Dubai`
- Viewport: 1920x1080
- **Notifications:** Disabled by default (permissions set to only allow geolocation)

### Enhanced Scripts
- Hides webdriver property
- Mocks plugins (Chrome PDF Plugin, Native Client)
- Mocks languages (en-US, en, ar)
- Mocks hardware (8 cores, 8GB RAM)
- Mocks chrome object
- Removes automation indicators

### Delays
- Random delays: 2-4 seconds between requests
- 1-2 seconds between listings
- 2-3 seconds after page loads

### Cloudflare Protection
- Human-like actions after navigation
- Random mouse movements
- Scroll simulations

## Usage Examples

### Run All ICP Categories
```bash
npm run yellowpagesuae
```

### With Limit
```bash
# Get 50 leads across all categories
npm run yellowpagesuae -- --limit 50

# Get 20 leads
node run.js --source yellowpagesuae --limit 20
```

### Specific Category Group
```bash
# Only Technology categories
node run.js --source yellowpagesuae --category "Technology & Software"

# Medical + Real Estate
node run.js --source yellowpagesuae --category "Medical & Dentistry,Property & Real Estate"

# Specific category by name
node run.js --source yellowpagesuae --category "Travel & Tourism,Medical & Clinics"
```

## Scraper Settings

```javascript
{
  baseUrl: 'https://www.yellowpages.ae',
  maxCompanies: 10,        // Per run
  headless: false,         // Set to true for production
  slowMo: 50,              // Slow down actions
  delay: {
    min: 2000,            // 2 seconds
    max: 4000             // 4 seconds
  }
}
```

## Status Values

- **new**: Just inserted, validation pending
- **ready**: Passed validation, ready for WhatsApp outreach
- **rejected**: Failed validation (invalid phone, category mismatch, etc.)

## Query Examples

### Find Ready Leads for Outreach (UAE)
```sql
SELECT company_name, phone_number, category
FROM whatsapp_leads
WHERE status = 'ready'
  AND phone_number LIKE '+971%'
ORDER BY created_at DESC;
```

### Count by Category (UAE)
```sql
SELECT category, COUNT(*) as count
FROM whatsapp_leads
WHERE phone_number LIKE '+971%'
  AND status = 'ready'
GROUP BY category
ORDER BY count DESC;
```

### Count by Status (UAE)
```sql
SELECT status, COUNT(*) as count
FROM whatsapp_leads
WHERE phone_number LIKE '+971%'
GROUP BY status;
```

## Google Sheets Integration

### Sheet Name: `Whatsapp_Queue`

### Columns (A-G)
| Column | Header | Description |
|--------|--------|-------------|
| A | Company Name | Business name |
| B | Phone Number | Normalized phone (+971XXXXXXXX) |
| C | WhatsApp Link | Click-to-chat with first message |
| D | Category | ICP category group |
| E | Follow-up 1 | WhatsApp link for follow-up 1 |
| F | Follow-up 2 | WhatsApp link for follow-up 2 |
| G | List Link | Category listing URL |

### Upload Timing
- **After scraping completes:** All validated leads uploaded in one batch
- **Only validated leads:** status='ready' and validated=true
- **Never deletes:** Only appends new rows

## Output Example

```bash
🌐 Starting YellowPages UAE scraper...

📂 Categories: Travel & Tourism, E Commerce, IT Services & Networking, Computer Services, Real Estate Agent & Property Dealers, Advocates & Legal Advisory Services, Human Resources & Manpower, Medical & Clinics, Business Services
🔄 Starting from: First category (Page 1)

📂 Navigating to: Travel & Tourism (Technology & Software)
  1️⃣  Going to /category page...
  2️⃣  Clicking on letter "T"...
  3️⃣  Clicking on category "Travel & Tourism"...
  4️⃣  Looking for subcategories...
    Found 15 subcategories
    Clicking on subcategory: "Travel Agents"
  ✅ Successfully navigated to Travel & Tourism

  📄 Page 1
    Found 20 businesses
    ✅ Ready: ABC Travel Agency - +97150123456
    ✅ Ready: XYZ Tourism - +97155987654
    ⏭️  Skipped: Already exists in database
    ⚠️  Rejected: Invalid UAE phone format
  📄 Page 2
    ...
  ✅ Completed "Travel & Tourism" (Page 3)

📂 Navigating to: E Commerce (Technology & Software)
  1️⃣  Going to /category page...
  2️⃣  Clicking on letter "E"...
  3️⃣  Clicking on category "E Commerce"...
  4️⃣  Looking for subcategories...
    Found 8 subcategories
    Clicking on first subcategory...
  ✅ Successfully navigated to E Commerce

  📄 Page 1
  ...

📊 Scraping complete!
  Total processed: 50
  Inserted: 42
  Validated: 38
  Rejected: 4
  Skipped: 8

📤 Uploading 38 validated leads to Google Sheets...
✅ Data uploaded to Google Sheets (38 rows)
```

## ICP Alignment

### Your ICP → YellowPages.ae Categories

| Your ICP | YellowPages.ae Category | Why |
|----------|------------------------|-----|
| TravelTech | Travel & Tourism | Direct match for travel industry |
| E-commerce | E Commerce | E-commerce companies |
| IT Services | IT Services & Networking | IT service providers |
| Software | Computer Services | Software and computer services |
| Commercial Real Estate Brokerage | Real Estate Agent & Property Dealers | Direct match |
| Legal Ops / Document Review | Advocates & Legal Advisory Services | Legal operations and document review |
| HR Recruitment | Human Resources & Manpower | Direct match for HR/recruitment |
| Clinic | Medical & Clinics | Direct match |
| B2B Services | Business Services | B2B service providers |

## Error Handling

### Common Issues

**Issue:** Cannot find category letter
- **Solution:** Check that the letter is correct (A, B, C, etc.)
- **Locator:** `a:has-text("LETTER")`

**Issue:** Cannot find category name
- **Solution:** Category name might have changed or use different spelling
- **Try:** Multiple selectors with `.categories-list-item`

**Issue:** No listings found after navigation
- **Solution:** Check if subcategory selection was successful
- **Locator:** `app-product-card-v2`

**Issue:** Invalid phone format or missing phone numbers
- **Solution:** Phone numbers are hidden - must click `.sponsor-number` first
- **Process:** Click → Wait 500ms → Extract text content
- **Code:** See "Click-to-View Phone Numbers" section above

**Issue:** Phone number format not recognized
- **Solution:** Check phone normalization in processPhoneNumber()
- **Format:** Must be 8-9 digits after +971

**Issue:** Pagination not working
- **Solution:** Check page number link selector
- **Locator:** `a:has-text("${currentPage + 1}")`

**Issue:** Push notification popup blocking navigation
- **Solution:** Scraper handles this automatically
- **Primary:** Browser configured to block notifications by default
- **Fallback:** Clicks "Cancel" button when popup is detected
- **Critical Timing:** Popup is handled IMMEDIATELY after category page loads, before clicking letters
- **Dialog Structure:** Popup uses `#mat-dialog-0` with OK/Cancel buttons
- **Triggers:** After loading category page, clicking letter, category, or subcategory

### Google Sheets Upload Errors

**Error:** Service account not added as editor
- **Fix:** Add service account email as Editor in Google Sheet

**Error:** Wrong SPREADSHEET_ID
- **Fix:** Check .env file for correct ID

## Related Files

- [src/scrapers/yellowPagesUAE.js](src/scrapers/yellowPagesUAE.js) - Category-based scraper
- [src/config/sources.config.json](src/config/sources.config.json) - Source configuration
- [src/config/messages.config.json](src/config/messages.config.json) - WhatsApp messages
- [src/utils/googleSheets.js](src/utils/googleSheets.js) - Google Sheets integration
- [src/config/yellowPagesUAE_pagination.json](src/config/yellowPagesUAE_pagination.json) - Pagination state

---

**Status:** ✅ Hierarchical navigation approach implemented
**Target:** 9 ICP-aligned categories
**Channel:** WhatsApp (GCC region)
**Source:** https://www.yellowpages.ae
**Navigation:** /category → Letter → Category → Subcategory
