# Runtime Configuration Guide

The scraping system now supports three modes of operation: **WhatsApp**, **Email**, and **Normal** (combined). Each mode can be independently configured with its own schedule, targets, and sources.

## Quick Start

### Continuous Mode (Recommended)
Runs the scraper continuously based on the schedule defined in `runtime.config.json`:

```bash
node src/schedulerRunner.js
```

### Single Run Mode
Run once with optional filters:

```bash
# Run all enabled sources once
node src/schedulerRunner.js --once

# Run specific region
node src/schedulerRunner.js --once --region GCC

# Run specific source
node src/schedulerRunner.js --once --source kuwaitlocal

# Run with limit
node src/schedulerRunner.js --once --limit 50

# Run specific mode only
node src/schedulerRunner.js --once --mode whatsapp
```

### Check Status
View current scheduler status and next run times:

```bash
node src/schedulerRunner.js --status
```

## Configuration Files

### 1. `runtime.config.json` - Main Runtime Configuration

```json
{
  "general": {
    "timezone": "Asia/Dubai",           // Timezone for schedule calculations
    "continuousMode": true,              // If false, runs once and exits
    "loopIntervalSeconds": 300           // How often to check for scheduled runs
  },
  "modes": {
    "whatsapp": {
      "enabled": true,                   // Enable/disable whatsapp mode
      "targetInsertionsPerRun": 100,     // Target successful insertions per run (0 = no limit)
      "maxRunsPerDay": 10,               // Maximum number of runs per day
      "schedule": [                      // Scheduled time windows
        { "start": "09:00", "end": "12:00" },
        { "start": "14:00", "end": "18:00" },
        { "start": "20:00", "end": "23:00" }
      ],
      "regions": ["GCC"],                // Filter by region (empty = all regions)
      "sources": [],                     // Specific sources to run (empty = all for this mode)
      "excludedSources": []              // Sources to exclude
    },
    "email": {
      "enabled": true,
      "targetInsertionsPerRun": 50,
      "maxRunsPerDay": 5,
      "schedule": [
        { "start": "08:00", "end": "11:00" },
        { "start": "15:00", "end": "19:00" }
      ],
      "regions": ["USA", "Europe", "South America", "Africa", "Asia Pacific"],
      "sources": [],
      "excludedSources": []
    },
    "normal": {
      "enabled": true,
      "targetInsertionsPerRun": 0,       // 0 = use source maxCompanies or unlimited
      "maxRunsPerDay": 3,
      "schedule": [
        { "start": "10:00", "end": "22:00" }
      ],
      "regions": [],                     // Empty = all regions
      "sources": [],                     // Empty = all sources
      "excludedSources": []
    }
  },
  "targets": {
    "dailyInsertionTarget": {
      "whatsapp": 500,                   // Daily target for whatsapp (0 = unlimited)
      "email": 200,                      // Daily target for email
      "combined": 0                      // Combined target (not implemented yet)
    },
    "stopWhenTargetReached": true,       // Stop running when daily target is met
    "resetTime": "00:00"                 // When to reset daily stats
  },
  "logging": {
    "logLevel": "info",                  // debug, info, warn, error
    "logToFile": true,
    "logFilePath": "./logs/runtime.log",
    "statsFilePath": "./logs/stats.json"
  },
  "rateLimits": {
    "globalDelayBetweenRuns": 60,        // Delay between sources in seconds
    "maxConcurrentScrapers": 1,
    "pauseOnError": true,
    "pauseDurationSeconds": 300
  }
}
```

### 2. `src/config/sources.config.json` - Source Configuration

Each source has a `type` field that determines which mode it runs in:

- `"type": "whatsapp"` - Runs in whatsapp mode
- `"type": "email"` - Runs in email mode

Example:
```json
{
  "kuwaitlocal": {
    "name": "KuwaitLocal",
    "enabled": true,
    "region": "GCC",
    "country": "Kuwait",
    "type": "whatsapp",          // Determines which mode this source belongs to
    "maxCompanies": 200,
    "categories": { ... }
  }
}
```

## Mode Behavior

### WhatsApp Mode
- Runs sources with `"type": "whatsapp"`
- Targets GCC regions by default
- Stores leads in `whatsapp_leads` table
- Higher frequency runs (up to 10 per day)

### Email Mode
- Runs sources with `"type": "email"`
- Targets USA, Europe, South America, Africa, Asia Pacific
- Stores leads in `email_leads` table
- Lower frequency runs (up to 5 per day)

### Normal Mode
- Runs all enabled sources regardless of type
- No region filter by default
- Useful for full scraping operations

## How Targets Work

1. **Per-Run Target**: `targetInsertionsPerRun` - The system tries to insert this many records per run
2. **Daily Target**: `dailyInsertionTarget` - Once reached, no more runs for that mode today
3. **Stop Behavior**: If `stopWhenTargetReached` is true, the mode stops for the day when target is met

The actual metric is **successful insertions** (not just scraped records).

## Database Schema

### whatsapp_leads (existing)
```sql
- company_name
- phone_number (unique for duplicate checking)
- category
- whatsapp_link
- follow_up_1
- follow_up_2
- list_link
- status
- validated
- rejected
- rejection_reason
- created_at
```

### email_leads (new - run migration first)
```sql
- company_name
- email (unique for duplicate checking)
- category
- website
- phone_number
- country
- source
- status
- validated
- rejected
- rejection_reason
- created_at
```

## Migration

Run the migration to create the email_leads table:

```bash
# In Supabase SQL Editor or via psql
psql -U postgres -d your_database -f migrations/add_email_leads_table.sql
```

## Logging

Logs are written to:
- `./logs/runtime.log` - Runtime logs
- `./logs/stats.json` - Last run statistics

## Timezone Support

All schedules use the configured timezone. The system:
- Checks current time in that timezone
- Compares against scheduled windows
- Resets daily stats at the configured reset time

## Examples

### Example 1: Business Hours Only
```json
"schedule": [
  { "start": "09:00", "end": "17:00" }
]
```

### Example 2: Multiple Windows
```json
"schedule": [
  { "start": "09:00", "end": "12:00" },
  { "start": "13:00", "end": "17:00" }
]
```

### Example 3: 24/7 Operation
```json
"schedule": []
```
Empty schedule = always allowed to run (subject to maxRunsPerDay)
