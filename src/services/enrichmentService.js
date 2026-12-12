/**
 * Enrichment Service
 * Enriches lead data with additional company information
 * Uses web scraping and AI analysis
 */

const { getOllamaService } = require('./ollamaService');
const { getConfigLoader } = require('../bootstrap/config');
const { emailLeads } = require('../db/repositories');

/**
 * Enrichment Service Class
 */
class EnrichmentService {
  constructor() {
    this.ollama = getOllamaService();
    this.configLoader = getConfigLoader();
  }

  /**
   * Enrich a single lead with company data
   */
  async enrichLead(leadData) {
    const { company_name, website, category, scraper_url } = leadData;

    const enriched = {
      company_name,
      company_industry: null,
      company_size: null,
      company_description: null,
      company_location: null,
      enrichment_data: {}
    };

    // Try to extract data from the scraped page
    if (website) {
      const websiteData = await this.enrichFromWebsite(website);
      Object.assign(enriched, websiteData);
    }

    // Use AI to infer industry and size from company name and category
    const aiData = await this.enrichWithAI(leadData);
    Object.assign(enriched, aiData);

    return enriched;
  }

  /**
   * Enrich from website (basic scraping)
   */
  async enrichFromWebsite(website) {
    const enriched = {
      company_industry: null,
      company_size: null,
      company_description: null,
      company_location: null
    };

    try {
      const { chromium } = require('playwright');
      const browser = await chromium.launch({ headless: true });
      const context = await browser.newContext({
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
      });
      const page = await context.newPage();

      await page.goto(website, { waitUntil: 'domcontentloaded', timeout: 15000 });

      // Try to find meta description
      try {
        const description = await page.locator('meta[name="description"]').getAttribute('content');
        if (description) {
          enriched.company_description = description.trim().substring(0, 500);
        }
      } catch {}

      // Try to find industry/keywords from page content
      try {
        const bodyText = await page.locator('body').textContent({ timeout: 5000 });
        if (bodyText) {
          // Look for common industry keywords
          const industry = this.detectIndustry(bodyText);
          if (industry) {
            enriched.company_industry = industry;
          }

          // Try to detect company size
          const size = this.detectCompanySize(bodyText);
          if (size) {
            enriched.company_size = size;
          }
        }
      } catch {}

      await browser.close();
    } catch (error) {
      console.warn(`Website enrichment failed for ${website}:`, error.message);
    }

    return enriched;
  }

  /**
   * Detect industry from text content
   */
  detectIndustry(text) {
    const textLower = text.toLowerCase();

    const industryKeywords = {
      'Technology': ['software', 'saas', 'technology', 'platform', 'app', 'digital', 'cloud', 'ai', 'machine learning'],
      'E-commerce': ['store', 'shop', 'marketplace', 'ecommerce', 'retail', 'shopping cart'],
      'Marketing': ['marketing', 'advertising', 'brand', 'agency', 'creative'],
      'Finance': ['finance', 'banking', 'investment', 'fintech', 'payments', 'trading'],
      'Healthcare': ['healthcare', 'medical', 'hospital', 'clinic', 'pharmaceutical', 'health'],
      'Manufacturing': ['manufacturing', 'production', 'factory', 'industrial', 'machinery'],
      'Consulting': ['consulting', 'consultancy', 'advisory', 'professional services'],
      'Education': ['education', 'learning', 'training', 'courses', 'university', 'school'],
      'Real Estate': ['real estate', 'property', 'housing', 'construction', 'broker'],
      'Logistics': ['logistics', 'shipping', 'freight', 'transport', 'supply chain', 'delivery']
    };

    for (const [industry, keywords] of Object.entries(industryKeywords)) {
      for (const keyword of keywords) {
        if (textLower.includes(keyword)) {
          return industry;
        }
      }
    }

    return null;
  }

  /**
   * Detect company size from text content
   */
  detectCompanySize(text) {
    const textLower = text.toLowerCase();

    // Look for employee count mentions
    const sizePatterns = [
      { pattern: /\b1\s*-\s*10\s*(employees|staff|people)\b/i, size: '1-10' },
      { pattern: /\b10\s*-\s*50\s*(employees|staff|people)\b/i, size: '11-50' },
      { pattern: /\b50\s*-\s*200\s*(employees|staff|people)\b/i, size: '51-200' },
      { pattern: /\b200\s*-\s*500\s*(employees|staff|people)\b/i, size: '201-500' },
      { pattern: /\b500\s*-\s*1000\s*(employees|staff|people)\b/i, size: '501-1000' },
      { pattern: /\b1000\s*\+\s*(employees|staff|people)\b/i, size: '1000+' },
      { pattern: /\bsmall\s*business\b/i, size: '1-50' },
      { pattern: /\bmedium\s*(sized)?\s*business\b/i, size: '51-500' },
      { pattern: /\blarge\s*(sized)?\s*(enterprise|business|corporation)\b/i, size: '1000+' },
      { pattern: /\bstartup\b/i, size: '1-50' },
      { pattern: /\benterprise\b/i, size: '1000+' }
    ];

    for (const { pattern, size } of sizePatterns) {
      if (pattern.test(text)) {
        return size;
      }
    }

    return null;
  }

  /**
   * Enrich with AI analysis
   */
  async enrichWithAI(leadData) {
    const enriched = {
      company_industry: null,
      company_size: null,
      company_description: null
    };

    try {
      const isAvailable = await this.ollama.isAvailable();
      if (!isAvailable) {
        return enriched;
      }

      const prompt = `Analyze this company and provide industry classification and size estimate:

Company: ${leadData.company_name || 'Unknown'}
Website: ${leadData.website || 'Not provided'}
Category: ${leadData.category || 'Unknown'}

Respond in JSON format:
{
  "industry": "specific industry name",
  "size": "small (1-50), medium (51-500), or large (500+)",
  "description": "brief description of what they likely do"
}`;

      const result = await this.ollama.generate(prompt, { format: 'json' });

      // Parse JSON from response
      const jsonMatch = result.response.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        if (parsed.industry) enriched.company_industry = parsed.industry;
        if (parsed.size) enriched.company_size = parsed.size;
        if (parsed.description) enriched.company_description = parsed.description;
      }
    } catch (error) {
      console.warn(`AI enrichment failed:`, error.message);
    }

    return enriched;
  }

  /**
   * Batch enrich leads
   */
  async enrichLeads(leads, options = {}) {
    const { useWebsite = true, useAI = true, limit = 5 } = options;
    const results = [];
    const errors = [];

    // Limit concurrent operations
    const batchSize = limit;
    for (let i = 0; i < leads.length; i += batchSize) {
      const batch = leads.slice(i, i + batchSize);

      for (const lead of batch) {
        try {
          const enriched = await this.enrichLead(lead);
          results.push(enriched);

          // Update database
          if (lead.email) {
            await emailLeads.updateEnrichment(lead.email, enriched);
          }

          // Small delay between operations
          await new Promise(resolve => setTimeout(resolve, 500));
        } catch (error) {
          console.error(`Failed to enrich ${lead.email}:`, error.message);
          errors.push({ email: lead.email, error: error.message });
        }
      }
    }

    return {
      enriched: results,
      errors,
      total: leads.length,
      success: results.length,
      failed: errors.length
    };
  }

  /**
   * Enrich a company from website
   * Used by lead_scraper.js
   */
  async enrichCompany(website, companyName) {
    const enriched = {
      company_industry: null,
      company_size: null,
      company_description: null,
      company_location: null,
      company_founded: null
    };

    if (!website) {
      return enriched;
    }

    try {
      const websiteData = await this.enrichFromWebsite(website);
      Object.assign(enriched, websiteData);
    } catch (error) {
      console.error(`   Error enriching ${website}:`, error.message);
    }

    return enriched;
  }

  /**
   * Get enrichment statistics
   */
  async getStats() {
    const allLeads = emailLeads.all();

    let withIndustry = 0;
    let withSize = 0;
    let withDescription = 0;
    let withAnyEnrichment = 0;

    for (const lead of allLeads) {
      const hasIndustry = lead.company_industry && lead.company_industry !== '';
      const hasSize = lead.company_size && lead.company_size !== '';
      const hasDescription = lead.company_description && lead.company_description !== '';

      if (hasIndustry) withIndustry++;
      if (hasSize) withSize++;
      if (hasDescription) withDescription++;

      if (hasIndustry || hasSize || hasDescription) {
        withAnyEnrichment++;
      }
    }

    return {
      total: allLeads.length,
      with_any_enrichment: withAnyEnrichment,
      with_industry: withIndustry,
      with_size: withSize,
      with_description: withDescription,
      enrichment_rate: allLeads.length > 0 ? (withAnyEnrichment / allLeads.length * 100).toFixed(1) + '%' : '0%'
    };
  }
}

// Singleton instance
let enrichmentInstance = null;

/**
 * Get enrichment service instance
 */
function getEnrichmentService() {
  if (!enrichmentInstance) {
    enrichmentInstance = new EnrichmentService();
  }
  return enrichmentInstance;
}

module.exports = {
  EnrichmentService,
  getEnrichmentService
};
