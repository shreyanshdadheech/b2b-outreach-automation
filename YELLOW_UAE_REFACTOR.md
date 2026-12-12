# Yellow UAE Scraper - Search-Based Refactor ✅

## What Changed

### Before: Country-Based Approach ❌
- Filtered by country (Dubai, Abu Dhabi, Sharjah, etc.)
- Extracted data from business cards on country pages
- Generic category targeting

### After: Search-Based Approach ✅
- **Searches for specific ICP industries**
- Extracts data from search results
- **Highly targeted B2B leads**
- Opens company websites in new tabs

## ICP Search Queries (9 Total)

| Search Query | Category Group | Target |
|-------------|---------------|--------|
| TravelTech | Technology & Software | Travel technology companies |
| E-commerce | Technology & Software | E-commerce companies |
| Healthcare AI | Technology & Software | Healthcare AI companies |
| Commercial Real Estate Brokerage | Property & Real Estate | Real estate brokers |
| Legal Ops / Document Review | Professional & B2B Services | Legal services |
| real estate tech | Technology & Software | Real estate technology |
| Hr recruitment | Professional & B2B Services | HR/Recruitment firms |
| dental | Medical & Dentistry | Dental clinics |
| clinic | Medical & Dentistry | Medical clinics |

## New Flow

```
1. Navigate to https://yellow.ae
2. Click Search button / Find search input
3. Fill search query (e.g., "clinic")
4. Press Enter
5. Wait for search results
6. For each result:
   - Extract company name
   - Extract phone number
   - Extract website link
   - Validate and insert to Supabase
   - Open website in new tab (if available)
7. Handle pagination (Next button)
8. Save pagination state
9. Move to next search query
10. Upload validated leads to Google Sheets
```

## Key Features

### ✅ Search-Based Targeting
- Searches for exact ICP industries
- Highly relevant B2B leads
- Better conversion potential

### ✅ Website Extraction
- Extracts website URLs from search results
- Opens websites in new tabs
- Validates company existence

### ✅ Pagination Tracking
- Saves state to `yellowUAE_pagination.json`
- Resumes from last page of last query
- Tracks progress per search query

### ✅ UAE Phone Normalization
- Format: `+971XXXXXXXX` (8-9 digits)
- Handles all formats (spaces, dashes, parentheses)
- Aggressive whitespace removal

### ✅ Google Sheets Integration
- Uploads after scraping completes
- Only validated leads (status='ready')
- Never deletes existing data

### ✅ Cloudflare Protection
- Enhanced anti-detection
- Realistic UAE browser settings
- Human-like delays

## File Changes

### Modified Files
- [src/scrapers/yellowUAE.js](src/scrapers/yellowUAE.js) - Complete refactor
- [src/config/sources.config.json](src/config/sources.config.json) - Updated baseUrl and search queries

### New Files
- [YELLOW_UAE_SEARCH_CONFIG.md](YELLOW_UAE_SEARCH_CONFIG.md) - Complete configuration guide

## Usage

```bash
# Run all ICP search queries
npm run yellouae

# With limit
npm run yellouae -- --limit 50

# Specific category
node run.js --source yellouae --category "Medical & Dentistry"
```

## Expected Output

```bash
🌐 Starting Yellow UAE scraper...

🔍 Search queries: TravelTech, E-commerce, Healthcare AI, Commercial Real Estate Brokerage, Legal Ops / Document Review, real estate tech, Hr recruitment, dental, clinic
🔄 Starting from: First query (Page 1)

🔍 Searching for: clinic
  📄 Page 1
    Found 20 businesses
    ✅ Ready: ABC Medical Center - +97150123456
    ✅ Ready: XYZ Dental Clinic - +97155987654
    ⏭️  Skipped: Already exists in database
    ⚠️  Rejected: Invalid UAE phone format
  📄 Page 2
    ...
  ✅ Completed "clinic" (Page 3)

🔍 Searching for: dental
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

## Database Schema

Same `whatsapp_leads` table with UAE phone numbers:
```sql
phone_number LIKE '+971%'
```

## Google Sheets Format

Same format as other scrapers:
- Company Name
- Phone Number (+971XXXXXXXX)
- WhatsApp Link
- Category (ICP category group)
- Follow-up 1
- Follow-up 2
- List Link (search results URL)

## Anti-Detection Settings

- **User Agent:** Chrome 120 on Windows 10
- **Locale:** en-AE (UAE English)
- **Timezone:** Asia/Dubai
- **Language:** en-US, en, ar
- **Delays:** 2-4 seconds random

## Status Values

- **new** → Inserted, validation pending
- **ready** → Validated, ready for WhatsApp outreach
- **rejected** → Failed validation

## Comparison: Country vs Search

| Feature | Country-Based | Search-Based ✅ |
|---------|--------------|----------------|
| Targeting | Generic (by location) | Specific (by industry) |
| Relevance | Low | High |
| Lead Quality | Mixed | Premium |
| Conversion | Lower | Higher |
| ICP Alignment | No | Yes |
| Website Extraction | No | Yes |

## Why Search-Based?

### User Requirement
> "let me share another way to scrape since we will do it thought search and our ICP 'TravelTech, E-commerce, Healthcare AI, Commercial Real Estate Brokerage, Legal Ops / Document Review, real estate tech, Hr recruitment, dental, clinic'"

### Benefits
1. **Highly Targeted:** Only ICP industries
2. **Better Quality:** Search results show relevant businesses
3. **Website Access:** Can open and verify company websites
4. **Scalable:** Easy to add new search queries
5. **Flexible:** Can test different search terms

## Next Steps

### Testing
```bash
# Test with small limit
npm run yellouae -- --limit 10
```

### Monitoring
- Check Supabase for inserted leads
- Verify phone normalization (+971 format)
- Check Google Sheets upload
- Monitor Cloudflare challenges

### Optimization
- Adjust search queries based on results
- Fine-tune delays for Cloudflare
- Add more ICP industries if needed

---

**Status:** ✅ Refactor complete
**Approach:** Search-based for 9 ICP industries
**Channel:** WhatsApp (GCC region)
**Target:** UAE B2B leads
