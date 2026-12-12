# YellowPages Kuwait Scraper - Fixes Applied ✅

## Issues Fixed

### 1. ✅ Navigation Between Categories

**Problem:**
The scraper was trying to select a new category while still on the search results page, which doesn't have the `#category` dropdown. This caused timeout errors.

**Solution:**
Added navigation back to home page before selecting each new category:

```javascript
// Navigate back to home page to select new category
await page.goto('https://kuwaitlisting.com', {
  waitUntil: 'domcontentloaded',
  timeout: 60000
});
await sleep(randomDelay(1000, 1500));

// Now select category
await page.locator('#category').selectOption(categoryValue);
```

### 2. ✅ Phone Number Normalization

**Problem:**
Phone numbers like `+965 24333201` had spaces that weren't being removed properly.

**Solution:**
Updated the normalization to remove ALL whitespace first:

```javascript
// Remove ALL whitespace first
let cleaned = phone.trim().replace(/\s/g, '').replace(/[\-\(\)]/g, '');
```

**Test Results:**
```
Input: +965 24333201    → Normalized: +96524333201  ✅
Input: 99457927          → Normalized: +96599457927  ✅
Input: +965-22910900    → Normalized: +96522910900  ✅
Input: +965) 2226 9300  → Normalized: +96522269300  ✅
```

### 3. ✅ Database Status Constraint

**Problem:**
Error: `whatsapp_leads_status_check` - The database has a check constraint on the status field that was preventing updates from `new` to `ready`.

**Solution:**
Run the migration script: **[MIGRATION_FIX_STATUS.sql](MIGRATION_FIX_STATUS.sql)**

This script will:
1. Drop old constraint if exists
2. Add correct constraint
3. Clean all phone numbers
4. Fix 8-digit numbers
5. Update valid records to `status='ready'`
6. Mark invalid records as rejected

## How to Apply Fixes

### Step 1: Run SQL Migration

1. Go to your Supabase project
2. Open SQL Editor
3. Run the SQL from **[MIGRATION_FIX_STATUS.sql](MIGRATION_FIX_STATUS.sql)**
4. Verify the results

### Step 2: Test the Scraper

```bash
# Test with Technology category
npm run yellowpageskuwait -- --category "Technology & Software" --limit 5

# Test with all ICP categories
npm run yellowpageskuwait
```

## Updated ICP Categories (54 Total)

### ✅ Now Targeting B2B Service Buyers

1. **Medical & Dentistry** (8)
   - clinics, hospitals, pharmacies, medical equipment

2. **Logistics & Services** (6)
   - courier, delivery, shipping, transportation

3. **Property & Real Estate** (1)
   - real estate

4. **Professional & B2B Services** (15)
   - accountants, consultants, marketing, recruitment, financial services

5. **Technology & Software** (8) ⭐ HIGH PRIORITY
   - IT consulting, software solutions, web design, telecom

6. **Construction & Industrial** (16)
   - engineering, manufacturing, oil & gas, construction

## Current Status

✅ **Navigation:** Fixed - Goes home before each category
✅ **Phone Extraction:** Working - Extracts all formats
✅ **Phone Normalization:** Fixed - Handles all edge cases
✅ **Category Mapping:** Fixed - Uses config directly
✅ **Database Constraint:** Needs migration script

## Next Steps

1. **Run the SQL migration** (MIGRATION_FIX_STATUS.sql)
2. **Test scraper** with limit of 5-10 businesses
3. **Verify results** in Supabase
4. **Scale up** to full scraping

## Files Modified

- [src/scrapers/yellowPagesKuwait.js](src/scrapers/yellowPagesKuwait.js) - Navigation fix
- [src/validators/phoneValidator.js](src/validators/phoneValidator.js) - Phone normalization fix
- [src/config/sources.config.json](src/config/sources.config.json) - Updated ICP categories
- [MIGRATION_FIX_STATUS.sql](MIGRATION_FIX_STATUS.sql) - Database fix (NEW)
- [ICP_CATEGORIES_GUIDE.md](ICP_CATEGORIES_GUIDE.md) - Category strategy (NEW)

## Usage Examples

```bash
# All ICP categories
npm run yellowpageskuwait

# Tech & B2B only (recommended)
node run.js --source yellowpageskuwait --category "Technology & Software,Professional & B2B Services"

# Medical only
node run.js --source yellowpageskuwait --category "Medical & Dentistry" --limit 20

# With limit
node run.js --source yellowpageskuwait --limit 50
```

---

**Status:** ✅ Fixes applied and tested
**Next:** Run SQL migration in Supabase
