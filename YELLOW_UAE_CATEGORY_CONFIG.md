# Yellow UAE (Category-Based) - Complete Configuration

## Overview

Yellow UAE scraper uses **category navigation approach** to target specific ICP-aligned categories on https://www.yello.ae

**Key Difference:** Instead of search queries, this scraper navigates directly to category pages and scrapes all businesses listed.

## ICP Categories (14 Total)

### Technology & Software (5 categories)

| ICP Target | Yello.ae Category | URL Path |
|-----------|------------------|----------|
| TravelTech | Travel Agents | /category/travel-agents |
| TravelTech | Tour Operators | /category/tour-operators |
| E-commerce | Online Shopping | /category/online-shopping |
| E-commerce | Marketplace | /category/marketplace |
| Healthcare AI | Artificial Intelligence | /category/artificial-intelligence |

### Property & Real Estate (4 categories)

| ICP Target | Yello.ae Category | URL Path |
|-----------|------------------|----------|
| Commercial Real Estate Brokerage | Real Estate Agents | /category/estate-agents |
| Commercial Real Estate Brokerage | Commercial Property | /category/commercial-property |
| Real Estate Tech | Real Estate Developers | /category/real-estate-developers |
| Real Estate Tech | Property Management | /category/property-management |

### Professional & B2B Services (3 categories)

| ICP Target | Yello.ae Category | URL Path |
|-----------|------------------|----------|
| Legal Ops / Document Review | Legal Services | /category/legal-services |
| Legal Ops / Document Review | Lawyers | /category/lawyers |
| HR Recruitment | Human Resources | /category/human-resources |

### Medical & Dentistry (2 categories)

| ICP Target | Yello.ae Category | URL Path |
|-----------|------------------|----------|
| Dental | Dentists | /category/dentists |
| Clinic | Doctors and Clinics | /category/doctors-and-clinics |

## Scraper Flow

```
┌─────────────────────────────────────────────────────────────┐
│ 1. Navigate to category page (e.g., /category/travel-agents)│
│ 2. Wait for listings to load                                │
│ 3. Extract all business listings from page                  │
│ 4. For each listing:                                        │
│    a. Extract company name from heading/link                │
│    b. Extract phone number (+971 format)                    │
│    c. Extract website link                                  │
│    d. Normalize and validate phone                          │
│    e. Check Supabase for duplicates                         │
│    f. Insert new records (status='new')                     │
│    g. Validate (phone, company, category)                   │
│    h. Update status:                                        │
│       - Valid → status='ready', validated=true              │
│       - Invalid → status='rejected', rejected=true          │
│    i. Open website in new tab (if available)                │
│ 5. Check for next page (pagination)                         │
│ 6. Save pagination state for resume capability              │
│ 7. Repeat for next category                                 │
│ 8. Upload validated leads to Google Sheets                 │
└─────────────────────────────────────────────────────────────┘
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
**Location:** `./src/config/yellowUAE_pagination.json`

### Format
```json
{
  "category": "Travel Agents",
  "lastPage": 3,
  "timestamp": "2025-01-13T10:30:00.000Z"
}
```

### Resume Behavior
- If scraper stops, resumes from last page of last category
- Example: If stopped at "Travel Agents" page 3, resumes from "Travel Agents" page 3
- After completing "Travel Agents", moves to "Tour Operators"

## Anti-Detection Features

### Browser Configuration
- User Agent: Chrome 120 on Windows 10
- Locale: `en-AE` (UAE English)
- Timezone: `Asia/Dubai`
- Viewport: 1920x1080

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
npm run yellouae
```

### With Limit
```bash
# Get 50 leads across all categories
npm run yellouae -- --limit 50

# Get 20 leads
node run.js --source yellouae --limit 20
```

### Specific Category Group
```bash
# Only Technology categories
node run.js --source yellouae --category "Technology & Software"

# Medical + Real Estate
node run.js --source yellouae --category "Medical & Dentistry,Property & Real Estate"

# Specific category by name
node run.js --source yellouae --category "Travel Agents,Dentists"
```

## Scraper Settings

```javascript
{
  baseUrl: 'https://www.yello.ae',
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
🌐 Starting Yellow UAE scraper...

📂 Categories: Travel Agents, Tour Operators, Online Shopping, Marketplace, Artificial Intelligence, Real Estate Agents, Commercial Property, Real Estate Developers, Property Management, Legal Services, Lawyers, Human Resources, Dentists, Doctors and Clinics
🔄 Starting from: First category (Page 1)

📂 Category: Travel Agents (Technology & Software)
  📄 Page 1
    Found 20 businesses
    ✅ Ready: ABC Travel Agency - +97150123456
    ✅ Ready: XYZ Tourism - +97155987654
    ⏭️  Skipped: Already exists in database
    ⚠️  Rejected: Invalid UAE phone format
  📄 Page 2
    ...
  ✅ Completed "Travel Agents" (Page 3)

📂 Category: Tour Operators (Technology & Software)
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

### Your ICP → Yello.ae Categories

| Your ICP | Yello.ae Category | Why |
|----------|------------------|-----|
| TravelTech | Travel Agents, Tour Operators | Direct match for travel industry |
| E-commerce | Online Shopping, Marketplace | E-commerce platforms |
| Healthcare AI | Artificial Intelligence | AI/ML companies including healthcare AI |
| Commercial Real Estate Brokerage | Real Estate Agents, Commercial Property | Direct match |
| Legal Ops / Document Review | Legal Services, Lawyers | Legal operations and document review |
| Real Estate Tech | Real Estate Developers, Property Management | PropTech companies |
| HR Recruitment | Human Resources | Direct match for HR/recruitment |
| Dental | Dentists | Direct match |
| Clinic | Doctors and Clinics | Direct match |

## Category URLs Reference

### Full URLs for Manual Verification

```
Technology & Software:
https://www.yello.ae/category/travel-agents
https://www.yello.ae/category/tour-operators
https://www.yello.ae/category/online-shopping
https://www.yello.ae/category/marketplace
https://www.yello.ae/category/artificial-intelligence

Property & Real Estate:
https://www.yello.ae/category/estate-agents
https://www.yello.ae/category/commercial-property
https://www.yello.ae/category/real-estate-developers
https://www.yello.ae/category/property-management

Professional & B2B Services:
https://www.yello.ae/category/legal-services
https://www.yello.ae/category/lawyers
https://www.yello.ae/category/human-resources

Medical & Dentistry:
https://www.yello.ae/category/dentists
https://www.yello.ae/category/doctors-and-clinics
```

## Error Handling

### Common Issues

**Issue:** No listings found on category page
- **Solution:** Category URL structure might have changed
- **Locator:** `.company-card, .listing-item, .business-item, [class*="card"]`

**Issue:** Phone number format not recognized
- **Solution:** Check phone normalization in processPhoneNumber()
- **Format:** Must be 8-9 digits after +971

**Issue:** Pagination not working
- **Solution:** Check Next button locator
- **Locator:** `a:has-text("Next"), .pagination .next, [class*="next"]`

### Google Sheets Upload Errors

**Error:** Service account not added as editor
- **Fix:** Add service account email as Editor in Google Sheet

**Error:** Wrong SPREADSHEET_ID
- **Fix:** Check .env file for correct ID

## Related Files

- [src/scrapers/yellowUAE.js](src/scrapers/yellowUAE.js) - Category-based scraper
- [src/config/sources.config.json](src/config/sources.config.json) - Source configuration
- [src/config/messages.config.json](src/config/messages.config.json) - WhatsApp messages
- [src/utils/googleSheets.js](src/utils/googleSheets.js) - Google Sheets integration
- [src/config/yellowUAE_pagination.json](src/config/yellowUAE_pagination.json) - Pagination state

---

**Status:** ✅ Category-based approach implemented
**Target:** 14 ICP-aligned categories
**Channel:** WhatsApp (GCC region)
**Source:** https://www.yello.ae
