# All Sources Configuration

## Summary

**Total Sources: 23**
- ✅ **Enabled (V1):** 2 sources (KuwaitLocal, YellowPages Kuwait)
- ❌ **Disabled (Future V2+):** 21 sources

## By Region

### 🇺🇸 USA/Canada (5 sources) - All Disabled

| Key | Name | URL | Status |
|-----|------|-----|--------|
| `yellowpagesusa` | YellowPages USA | https://yellowpages.com | ❌ Disabled |
| `yelp` | Yelp | https://yelp.com | ❌ Disabled |
| `manta` | Manta | https://manta.com | ❌ Disabled |
| `hotfrog` | Hotfrog | https://hotfrog.com | ❌ Disabled |
| `bbb` | BBB (Better Business Bureau) | https://bbb.org | ❌ Disabled |

### 🇪🇺 Europe (6 sources) - All Disabled

| Key | Name | URL | Status |
|-----|------|-----|--------|
| `europagesuk` | Europages UK | https://europages.co.uk | ❌ Disabled |
| `kompass` | Kompass | https://sg.kompass.com | ❌ Disabled |
| `cylexuk` | Cylex UK | https://cylex-uk.co.uk | ❌ Disabled |
| `cylexde` | Cylex Germany | https://cylex.de | ❌ Disabled |
| `cylexfr` | Cylex France | https://cylex.fr | ❌ Disabled |
| `businessmagnet` | BusinessMagnet UK | https://businessmagnet.co.uk | ❌ Disabled |
| `applegate` | Applegate UK | https://applegate.co.uk | ❌ Disabled |

### 🇸🇦 GCC/Middle East (12 sources) - 2 Enabled, 10 Disabled

| Key | Name | Country | URL | Status |
|-----|------|---------|-----|--------|
| `kuwaitlocal` | KuwaitLocal | Kuwait | https://kuwaitlocal.com | ✅ **Enabled (V1)** |
| `yellowpageskuwait` | YellowPages Kuwait | Kuwait | https://yellowpageskuwait.com | ✅ **Enabled (V1)** |
| `yellouae` | Yello UAE | UAE | https://yello.ae | ❌ Disabled |
| `yellowpagesuae` | YellowPages UAE | UAE | https://yellowpages.ae | ❌ Disabled |
| `yellowpagesqatar` | YellowPages Qatar | Qatar | https://yellowpages.qa | ❌ Disabled |
| `yellowpagessaudi` | YellowPages Saudi Arabia | Saudi Arabia | https://yellowpages.com.sa | ❌ Disabled |
| `yellowpagesbahrain` | YellowPages Bahrain | Bahrain | https://yellowpages.com.bh | ❌ Disabled |
| `arablocalsaudi` | ArabLocal Saudi | Saudi Arabia | https://arablocal.com | ❌ Disabled |
| `arablocaluae` | ArabLocal UAE | UAE | https://uae.arablocal.com | ❌ Disabled |
| `qataryp` | QatarYP | Qatar | https://qataryp.com | ❌ Disabled |
| `omanyp` | OmanYP | Oman | https://omanyp.com | ❌ Disabled |
| `zawya` | Zawya | UAE | https://zawya.com | ❌ Disabled |

## Usage

### Run All Enabled Sources (V1: KuwaitLocal + YellowPages Kuwait)
```bash
npm start
```

### Run Specific Source
```bash
# KuwaitLocal (implemented)
npm run kuwaitlocal

# YellowPages Kuwait (scaffold - not implemented)
npm run yellowpageskuwait
```

### Run by Region
```bash
# All GCC sources (only enabled ones will run)
npm run gcc
```

### Enable a Disabled Source

Edit [src/config/sources.config.json](src/config/sources.config.json) and change `"enabled": false` to `"enabled": true`:

```json
"yellouae": {
  "name": "Yello UAE",
  "enabled": true,  // Change this
  ...
}
```

**Note:** Enabling a source requires implementing the scraper in `/src/scrapers/` first.

## Implementation Status

| Source | Status | Notes |
|--------|--------|-------|
| KuwaitLocal | ✅ Implemented | Fully working |
| YellowPages Kuwait | 🔨 Scaffold | Created, needs implementation |
| All others | ❌ Not started | Config only |

## Next Steps (V2)

1. Implement YellowPages Kuwait scraper
2. Add GCC sources (UAE, Qatar, Saudi, Bahrain, Oman)
3. Add USA sources (YellowPages, Yelp, Manta, etc.)
4. Add Europe sources (Cylex, Europages, etc.)

## Configuration File

All sources are defined in:
**[src/config/sources.config.json](src/config/sources.config.json)**

Each source has:
- `name`: Display name
- `enabled`: true/false
- `region`: USA/GCC/Europe
- `country`: Full country name
- `baseUrl`: Website URL
- `type`: "whatsapp" (future: "email")
- `delay`: {min, max} in milliseconds
- `maxCompanies`: Limit per scrape
- `categories`: ICP category mappings
- `excludedCategories`: Categories to skip (e.g., ["india", "indian"])
