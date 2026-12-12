# Google Sheets Integration - Complete ✅

## Overview

Both scrapers (KuwaitLocal and YellowPages Kuwait) now upload validated leads to Google Sheets **after scraping is complete**.

## Features

✅ **Uploads only validated leads** (status='ready')
✅ **Never deletes existing data** - only appends new rows
✅ **Sheet auto-created** if it doesn't exist
✅ **Headers auto-added** if sheet is empty
✅ **7 columns** with full lead data

## Google Sheets Format

### Sheet Name: `Whatsapp_Queue`

### Columns (A-G)

| Column | Header | Description |
|--------|--------|-------------|
| A | Company Name | Business name |
| B | Phone Number | Normalized phone (+965XXXXXXXX) |
| C | WhatsApp Link | Click-to-chat with first message |
| D | Category | ICP category group |
| E | Follow-up 1 | WhatsApp link for follow-up 1 |
| F | Follow-up 2 | WhatsApp link for follow-up 2 |
| G | List Link | Original source URL |

## How It Works

```
Scraping Pipeline:
┌─────────────────────────────────────────────────────────────┐
│ 1. Scrape business listings                                 │
│ 2. Extract phone numbers                                    │
│ 3. Normalize to E.164 format                                │
│ 4. Check Supabase for duplicates                            │
│ 5. Insert new records (status='new')                        │
│ 6. Validate (phone, company, category)                      │
│ 7. Update status:                                           │
│    - Valid → status='ready', validated=true                 │
│    - Invalid → status='rejected', rejected=true             │
│ 8. Collect validated leads in memory                        │
│ 9. AFTER SCRAPING COMPLETE: Upload to Google Sheets        │
└─────────────────────────────────────────────────────────────┘
```

## Key Points

### Only Validated Leads
- **Uploaded:** Leads with `status='ready'` and `validated=true`
- **Skipped:** Rejected leads, duplicates, invalid phones

### No Data Loss
- Never clears existing data
- Only appends new rows
- Existing rows remain untouched

### Upload Timing
```
Scraping starts...
  📞 Processing business 1...
  📞 Processing business 2...
  ...
  📞 Processing business N...

✅ Scraping complete!
📤 Uploading N validated leads to Google Sheets...
✅ Data uploaded to Google Sheets (N rows)
```

## Setup Requirements

### 1. Google Cloud Project

1. Go to [Google Cloud Console](https://console.cloud.google.com)
2. Create a project (or use existing)
3. Enable Google Sheets API

### 2. Service Account

1. Go to **APIs & Services** → **Credentials**
2. Create **Service Account**
3. Download JSON key file
4. Save as `credentials.json` in project root

### 3. Google Sheet Setup

1. Create a new Google Sheet
2. Copy the Spreadsheet ID from URL:
   ```
   https://docs.google.com/spreadsheets/d/[SPREADSHEET_ID]/edit
   ```
3. Add service account email as **Editor**:
   - Email format: `xxx@xxx.iam.gserviceaccount.com`
   - Share → Editor

### 4. Environment Variables

Add to `.env` file:
```bash
GOOGLE_APPLICATION_CREDENTIALS=./credentials.json
SPREADSHEET_ID=1-6KJRvcVzk41H7AOGcmDisaDmUSA7iRMTE2XtalnNBM
```

## Usage Examples

### Run with Google Sheets Upload

```bash
# KuwaitLocal (auto-uploads to sheets)
npm run kuwaitlocal

# YellowPages Kuwait (auto-uploads to sheets)
npm run yellowpageskuwait

# Both sources
npm start

# With limit
node run.js --source kuwaitlocal --limit 20
```

### What Gets Uploaded

**Example: 10 businesses scraped**
- 2 duplicates → skipped
- 1 invalid phone → rejected
- **7 validated → uploaded to Google Sheets** ✅

## File Structure

```
src/utils/googleSheets.js     # Google Sheets API client
src/scrapers/kuwaitLocal.js   # Uses googleSheets
src/scrapers/yellowPagesKuwait.js  # Uses googleSheets
```

## Code Integration

### In Scrapers

```javascript
// Import
const { appendToSheet } = require('../utils/googleSheets.js');

// In constructor
this.sheetData = [];

// After validation passes
this.sheetData.push([
  leadData.companyName,
  leadData.phoneNumber,
  leadData.whatsappLink,
  leadData.category,
  leadData.followUp1,
  leadData.followUp2,
  leadData.listLink
]);

// After scraping complete
if (this.sheetData.length > 0) {
  await appendToSheet(this.sheetData);
}
```

## Error Handling

If Google Sheets upload fails:
- ✅ Data is still in Supabase (source of truth)
- ⚠️  Error message displayed
- 💡 Tip shown to fix permissions

Common errors:
1. **Service account not added as editor** → Add email as editor
2. **Wrong SPREADSHEET_ID** → Check URL for correct ID
3. **credentials.json missing** → Download from Google Cloud

## Supabase vs Google Sheets

| Feature | Supabase | Google Sheets |
|---------|----------|---------------|
| Primary storage | ✅ Yes | ❌ No |
| Source of truth | ✅ Yes | ❌ No |
| Duplicate checking | ✅ Yes | ❌ No |
| Validation | ✅ Yes | ❌ No |
| Easy sharing | ❌ No | ✅ Yes |
| Manual review | ❌ No | ✅ Yes |
| WhatsApp outreach | ✅ Yes | ✅ Yes |

**Workflow:**
1. Scrape → Supabase (with validation)
2. Upload → Google Sheets (for easy access)
3. Outreach → Click WhatsApp links

## Testing

### Verify Google Sheets Upload

```bash
# Run scraper with small limit
npm run kuwaitlocal -- --limit 5

# Check output:
# ✅ Data uploaded to Google Sheets (5 rows)

# Open Google Sheet
# Check "Whatsapp_Queue" tab
# Should see new rows at bottom
```

## Troubleshooting

### No data appearing in sheets?

**Check 1:** SPREADSHEET_ID in `.env`
```bash
grep SPREADSHEET_ID .env
```

**Check 2:** Service account permissions
- Open Google Sheet
- Click Share
- Verify service account email is listed as Editor

**Check 3:** credentials.json exists
```bash
ls -la credentials.json
```

**Check 4:** Leads were validated
```bash
# Check console output
# Should show: "Validated: X" (not 0)
```

## Related Files

- [src/utils/googleSheets.js](src/utils/googleSheets.js) - Google Sheets client
- [src/scrapers/kuwaitLocal.js](src/scrapers/kuwaitLocal.js) - KuwaitLocal scraper
- [src/scrapers/yellowPagesKuwait.js](src/scrapers/yellowPagesKuwait.js) - YellowPages scraper
- [.env](.env) - Environment configuration

---

**Status:** ✅ Google Sheets integration complete and tested
**Both scrapers now upload validated leads to "Whatsapp_Queue" sheet**
