# Email Scraper Testing & Updates

## Changes Made

### 1. Enhanced Email Extraction with Debug Logging
The Europages scraper now shows detailed extraction process:
- **Strategy 1**: Mailto links - Shows count and each email found
- **Strategy 2**: Data attributes (`data-email`, `itemprop="email"`)
- **Strategy 3**: Email elements (class/id containing "email")
- **Strategy 4**: Full page text scan with aggressive regex
- **Strategy 5**: Raw HTML source scan

### 2. New Email Filtering Rules

Emails must pass these criteria to be accepted:

#### Generic Email Prefixes (REJECTED):
- contact@
- hello@
- info@
- admin@
- support@
- sales@
- enquiries@
- office@
- help@
- team@
- jobs@
- careers@
- marketing@
- promo@

#### Domain Matching Rule (REQUIRED):
Email domain **must match** the website domain:
- `name@company.com` matches `http://www.company.com` ✅
- `name@mail.company.com` matches `http://company.com` ✅
- `name@different.com` matches `http://company.com` ❌

#### Still Filtered Out:
- @example.com, @sentry, @wix
- noreply, no-reply, unsubscribe
- notifications@, alerts@, mailer@, bounce@
- Emails with 10+ digits before @
- Hash-like emails (32/64 hex chars)

### 3. Test Mode for Scheduler
New `--test` flag runs scrapers directly without scheduling:

```bash
# Test Europages scraper with 5 companies
node schedulerRunner.js --test --source europagesuk --limit 5

# Test with specific mode
node schedulerRunner.js --test --mode email --source europagesuk --limit 10

# Legacy single run (also works)
node schedulerRunner.js --once --mode email --source europagesuk --limit 10

# Continuous mode (scheduled)
node schedulerRunner.js --continuous
```

### 4. Console Output Example
```
🔍 Extracting emails from https://www.europages.co.uk/en/company/...
   Strategy 1 (mailto): Found 0 links
   Strategy 2 (data attrs): Found 0 elements
   Strategy 3 ([class*="email"]): Found 0 elements
   Strategy 4 (page text): Found 2 emails
      📧 Found in text: contact@company.com
      📧 Found in text: john@company.com
   Strategy 5 (HTML): Found 2 emails
      📧 Found in HTML: contact@company.com
      📧 Found in HTML: john@company.com
   ❌ Filtered (generic prefix): contact@company.com
   ✅ FINAL: 1 valid emails found

   🔍 Processing lead: john@company.com
   🌐 Website: http://www.company.com
      ✅ Inserted: john@company.com
```

## Running Tests

### Using scheduler runner:
```bash
node schedulerRunner.js --test --source europagesuk --limit 5
```

### Using test script:
```bash
node test-europages.js
```

## Stats Tracking
New stats categories:
- `filteredGeneric`: Emails with generic prefixes (contact@, hello@, etc.)
- `filteredNoMatch`: Emails that don't match website domain

Final output shows:
```
📊 Scraping complete!
  Processed: 10
  Inserted: 5
  Validated: 5
  No Email: 2
  Disqualified: 1
  Skipped: 1
  Filtered (generic/no-match): 8
```

## Bug Fixes

### Regex Fix (Node.js Compatibility)
- Removed negative lookbehind `(?<!...)` pattern - not supported in Node.js
- Now uses word boundary `\b` with post-filtering instead
- Still filters out file extensions (.svg, .woff, .css, etc.)

### page.textContent() Fix
- Changed `await page.textContent()` to `await page.locator('body').textContent()`
- Playwright API requires specifying locator for text content

## Standalone Email Scraper Tool

New standalone CLI tool for testing email extraction from any website:

```bash
# Basic usage - scrape single page
node email-scraper/standaloneEmailScraper.js --url https://example.com

# Crawl multiple pages (finds internal links and scrapes them too)
node email-scraper/standaloneEmailScraper.js --url https://example.com --crawl --max-pages 10

# Disable domain matching (accept emails from any domain)
node email-scraper/standaloneEmailScraper.js --url https://example.com --no-domain-check

# Save results to JSON file
node email-scraper/standaloneEmailScraper.js --url https://example.com --output results.json
```

### Options:
| Option | Description |
|--------|-------------|
| `--url <url>` | Website URL to scrape (required) |
| `--crawl` | Enable crawling to linked pages |
| `--max-pages <n>` | Maximum pages to crawl (default: 10) |
| `--no-domain-check` | Accept emails from any domain |
| `--output <file>` | Save results to JSON file |
| `--help, -h` | Show help message |

### Example Output:
```
🚀 Standalone Email Scraper

📋 Configuration:
  URL: https://www.ilovecustomer.com
  Crawl: Yes
  Max Pages: 5
  Domain Check: Yes

      🔍 Scraping: https://www.ilovecustomer.com
         📧 Found 2 raw emails
         ✅ Valid: john@ilovecustomer.com
         ❌ Generic: contact@ilovecustomer.com (generic prefix: contact)

============================================================
📊 FINAL RESULTS
============================================================

✅ Unique Valid Emails: 1
   📧 john@ilovecustomer.com

❌ Generic/Filtered Emails: 1
   📧 contact@ilovecustomer.com (generic prefix: contact)
```
