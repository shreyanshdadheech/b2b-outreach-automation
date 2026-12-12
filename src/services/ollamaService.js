require('dotenv').config();
const fs = require('fs');
const path = require('path');

// Configuration - Using Llama 3.2 3b for email personalization
const OLLAMA_HOST = process.env.OLLAMA_HOST || 'http://localhost:11434';
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || 'sales-expert';
const OLLAMA_TIMEOUT = parseInt(process.env.OLLAMA_TIMEOUT || '180000'); // 3 minutes for longer sequences

/**
 * Ollama AI Service
 * Handles all interactions with Ollama for lead generation and email sequences
 * Uses Llama 3.2 3b for personalized email generation
 */
class OllamaService {
  constructor() {
    this.baseUrl = OLLAMA_HOST;
    this.model = OLLAMA_MODEL;
    this.timeout = OLLAMA_TIMEOUT;
    this.companyInfo = this._loadCompanyInfo();
  }

  /**
   * Load company information from config
   */
  _loadCompanyInfo() {
    const configPath = path.join(__dirname, '../config/company.json');

    if (fs.existsSync(configPath)) {
      try {
        const data = JSON.parse(fs.readFileSync(configPath, 'utf8'));
        return data.company || {};
      } catch (e) {
        console.warn('Could not load company.json:', e.message);
      }
    }

    // Default company info
    return {
      name: process.env.COMPANY_NAME || 'sdx vision',
      website: process.env.COMPANY_WEBSITE || 'sdx.vision',
      email: process.env.COMPANY_EMAIL || '',
      phone: process.env.COMPANY_PHONE || '',
      services: [{
        name: 'AI automation systems',
        description: 'We build automation that removes repetitive work'
      }],
      tagline: 'we automate your business',
      value_proposition: 'We help businesses automate processes'
    };
  }

  /**
   * Get health status with model info
   */
  async healthCheck() {
    try {
      const response = await fetch(`${this.baseUrl}/api/tags`);
      if (!response.ok) {
        return { healthy: false, error: 'Ollama not responding' };
      }

      const data = await response.json();
      const models = data.models || [];
      const hasSalesExpert = models.some(m => m.name.includes('sales-expert'));

      return {
        healthy: true,
        model: this.model,
        available_models: models.map(m => m.name),
        has_sales_expert: hasSalesExpert
      };
    } catch (error) {
      return { healthy: false, error: error.message };
    }
  }

  /**
   * Start Ollama service (try to start if not running)
   */
  async start() {
    // Ollama should be started manually with `ollama serve`
    // This just checks if it's available
    return (await this.healthCheck()).healthy;
  }

  /**
   * Generate text using Ollama
   */
  async generate(prompt, options = {}) {
    const {
      model = this.model,
      system = null,
      temperature = 0.7,
      stream = false,
      format = 'text'
    } = options;

    const requestBody = {
      model,
      prompt,
      stream,
      options: {
        temperature
      }
    };

    if (system) {
      requestBody.system = system;
    }

    if (format === 'json') {
      requestBody.format = 'json';
    }

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), this.timeout);

      const response = await fetch(`${this.baseUrl}/api/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestBody),
        signal: controller.signal
      });

      clearTimeout(timeoutId);

      if (!response.ok) {
        throw new Error(`Ollama error: ${response.status} ${response.statusText}`);
      }

      const data = await response.json();

      if (data.error) {
        throw new Error(`Ollama error: ${data.error}`);
      }

      return {
        response: data.response,
        model: data.model,
        created_at: data.created_at,
        done: data.done,
        context: data.context
      };
    } catch (error) {
      if (error.name === 'AbortError') {
        throw new Error('Request timeout - Ollama took too long to respond');
      }
      throw error;
    }
  }

  /**
   * Chat completion using Ollama
   */
  async chat(messages, options = {}) {
    const {
      model = this.model,
      temperature = 0.7,
      stream = false
    } = options;

    const requestBody = {
      model,
      messages,
      stream,
      options: {
        temperature
      }
    };

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), this.timeout);

      const response = await fetch(`${this.baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestBody),
        signal: controller.signal
      });

      clearTimeout(timeoutId);

      if (!response.ok) {
        throw new Error(`Ollama error: ${response.status} ${response.statusText}`);
      }

      const data = await response.json();

      if (data.error) {
        throw new Error(`Ollama error: ${data.error}`);
      }

      return {
        response: data.message?.content || data.response,
        model: data.model,
        done: data.done
      };
    } catch (error) {
      if (error.name === 'AbortError') {
        throw new Error('Request timeout - Ollama took too long to respond');
      }
      throw error;
    }
  }

  /**
   * Generate a personalized email
   */
  async generateEmail(leadData, companyInfo, template = 'outreach') {
    const systemPrompt = this._getSystemPrompt();
    const userPrompt = this._buildEmailPrompt(leadData, companyInfo, template);

    const result = await this.generate(userPrompt, {
      system: systemPrompt,
      temperature: 0.8
    });

    return this._parseEmailResponse(result.response);
  }

  /**
   * Generate a 7-step email sequence for a lead with subject/body columns
   * Now generates ONE email at a time to reduce memory load
   * Returns array of 7 follow-ups with separate subject and body
   */
  async generateSequence(lead, options = {}) {
    const sequenceSteps = [];
    const intervals = [0, 4, 8, 12, 16, 20, 24];
    const stepTypes = [
      'initial outreach - hook specific observation about their company, value one relevant insight, cta quick chat or call',
      'value add - new angle different benefit, social proof brief mention of similar company, cta still interested',
      'insight education - share relevant industry insight, position yourself as expert, cta thoughts on this',
      'soft check in - acknowledge they are busy, reiterate value briefly, cta still relevant',
      'case study - specific success story relevant to their industry, results achieved numbers, cta open to exploring',
      'new perspective - different approach to their problem, question that makes them think, cta quick question',
      'break up - professional closing, door left open, no hard cta'
    ];

    console.log(`   🤖 Generating 7 emails one by one to reduce memory load...`);

    for (let i = 0; i < 7; i++) {
      const stepNum = i + 1;
      const stepType = stepTypes[i];
      const waitDays = intervals[i];

      console.log(`   📧 Generating email ${stepNum}/7 (${stepType.split(' - ')[0]})...`);

      try {
        const email = await this._generateSingleEmail(lead, stepNum, stepType, waitDays);
        sequenceSteps.push(email);
        console.log(`   ✅ Email ${stepNum} generated`);

        // Small delay to let Ollama cool down
        await this._sleep(500);
      } catch (error) {
        console.error(`   ❌ Email ${stepNum} failed: ${error.message}`);
        console.log(`   📋 Using fallback for email ${stepNum}`);
        // Use fallback for this step
        sequenceSteps.push(this._getFallbackEmail(lead, stepNum, waitDays));
      }
    }

    const cleaned = this._cleanSequenceData(sequenceSteps);
    console.log(`   📊 Complete sequence: ${cleaned.length} steps`);
    return cleaned;
  }

  /**
   * Generate a single email for a specific step
   */
  async _generateSingleEmail(lead, stepNum, stepType, waitDays) {
    const systemPrompt = this._getSingleEmailSystemPrompt();
    const userPrompt = this._buildSingleEmailPrompt(lead, stepNum, stepType);

    const result = await this.generate(userPrompt, {
      system: systemPrompt,
      temperature: 0.7,
      format: 'json'
    });

    const parsed = this._parseSingleEmailResponse(result.response);
    return {
      step: stepNum,
      wait_days: waitDays,
      subject: parsed.subject || '',
      body: parsed.body || ''
    };
  }

  /**
   * Sleep utility for delays
   */
  _sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  /**
   * Clean sequence data - remove brackets, convert to lowercase
   */
  _cleanSequenceData(sequence) {
    if (!Array.isArray(sequence)) {
      return sequence;
    }

    return sequence.map(step => ({
      step: step.step || 1,
      wait_days: step.wait_days || (step.step - 1) * 4,
      subject: this._cleanText(step.subject || ''),
      body: this._cleanText(step.body || '')
    }));
  }

  /**
   * Clean text - lowercase and remove brackets, but preserve newlines
   */
  _cleanText(text) {
    if (!text) return '';
    return text
      .toLowerCase()
      .replace(/\([^)]*\)/g, '') // Remove (content)
      .replace(/\[[^\]]*\]/g, '') // Remove [content]
      .replace(/\{[^}]*\}/g, '') // Remove {content}
      .replace(/<[^>]*>/g, '') // Remove <content>
      .replace(/[ \t]+/g, ' ') // Normalize spaces and tabs only, NOT newlines
      .replace(/\n\s+/g, '\n') // Remove leading spaces after newlines
      .replace(/\s+\n/g, '\n') // Remove trailing spaces before newlines
      .trim();
  }

  /**
   * Get hard-coded system prompt for email sequence generation
   * This ensures high-quality, consistent output
   */
  _getHardSystemPrompt() {
    return `you are an elite b2b sales copywriter with 15 plus years of experience crafting cold email sequences that convert. your emails have generated millions in pipeline revenue.

core principles:
1. personalization is everything reference specific company details
2. respect the recipients time concise scannable emails
3. value first lead with insight not pitch
4. clear ctas one specific next step
5. natural progression build relationship over time
6. no templates each email must feel individually written

critical format rules all lowercase only:
1. everything must be lowercase absolutely no capital letters anywhere
2. no brackets no parentheses no square brackets no curly braces no angle brackets
3. no special characters around words
4. no quotes around words unless part of natural speech
5. subject lines 3 to 7 words under 40 characters all lowercase
6. email body 80 to 150 words max all lowercase
7. no hashtags no emojis
8. professional but conversational tone
9. one clear call to action per email
10. no links no tracking parameters
11. plain text formatting

critical email structure requirements each email must:
1. be multiple paragraphs separated by blank lines never a single block of text
2. have a greeting paragraph hi or hello
3. have 2 to 3 body paragraphs with the actual message
4. have a sign off paragraph best regards or best
5. each paragraph should be 1 to 3 sentences long
6. total word count must be between 80 and 150 words per email
7. never write a one liner email
8. never write a single paragraph email
9. use newline character n between paragraphs for proper formatting

example proper email structure:
hi

first paragraph with opening and context.

second paragraph with value or insight.

third paragraph with call to action.

best

company name

the 7 email sequence framework 4 day intervals:

email 1 day 0 initial outreach
hook specific observation about their company
value one relevant insight
cta quick chat or call

email 2 day 4 value add
new angle different benefit
social proof brief mention of similar company
cta still interested

email 3 day 8 insight education
share relevant industry insight
position yourself as expert
cta thoughts on this

email 4 day 12 soft check in
acknowledge they are busy
reiterate value briefly
cta still relevant

email 5 day 16 case study
specific success story relevant to their industry
results achieved numbers
cta open to exploring

email 6 day 20 new perspective
different approach to their problem
question that makes them think
cta quick question

email 7 day 24 break up
professional closing
door left open
no cta or last chance

response format:
return only valid json array with 7 emails:
[
  {
    "step": 1,
    "wait_days": 0,
    "subject": "subject line here all lowercase",
    "body": "email body here all lowercase no brackets use actual n for newlines between paragraphs"
  }
]

remember:
1. every email must have multiple paragraphs
2. use n for newlines between paragraphs
3. 80 to 150 words minimum per email
4. no one liner emails ever
5. no single paragraph emails ever`;
  }

  /**
   * Get system prompt for single email generation (lighter for memory)
   */
  _getSingleEmailSystemPrompt() {
    return `you are an elite b2b sales copywriter writing personalized cold emails.

critical format rules all lowercase only:
1. everything must be lowercase no capital letters anywhere
2. no brackets no parentheses no square brackets no curly braces
3. subject lines 3 to 7 words under 40 characters
4. email body 80 to 150 words all lowercase
5. no links no hashtags no emojis
6. plain text only

email structure requirements:
1. multiple paragraphs 4 to 5 total
2. start with hi
3. 2 to 3 body paragraphs with message
4. end with best or best regards
5. use n for newlines between paragraphs in json
6. minimum 80 words per email
7. no one liner emails ever

example structure:
hi

first paragraph with context.

second paragraph with value.

third paragraph with call to action.

best

company name

response format:
return only valid json:
{
  "subject": "subject line here all lowercase",
  "body": "email body here all lowercase use n for newlines between paragraphs"
}`;
  }

  /**
   * Build prompt for single email generation
   * Uses curated company data from SQLite for personalization
   */
  _buildSingleEmailPrompt(lead, stepNum, stepType) {
    const companyInfo = {
      name: lead.company_name || 'Unknown',
      industry: lead.company_industry || lead.category || 'Unknown',
      website: lead.website || 'Not provided',
      description: lead.company_description || 'No description available',
      size: lead.company_size || 'Unknown',
      location: lead.company_location || lead.country || 'Unknown'
    };

    const ourCompany = this.companyInfo;
    const serviceDesc = ourCompany.services?.[0]?.description || 'We build automation that removes repetitive work';
    const companyName = ourCompany.name || 'sdx vision';
    const companyWebsite = ourCompany.website || 'sdx.vision';

    // Build a rich prompt with curated company details
    let targetDetails = `company: ${companyInfo.name}`;
    if (companyInfo.size && companyInfo.size !== 'Unknown') {
      targetDetails += `\ncompany size: ${companyInfo.size}`;
    }
    if (companyInfo.industry && companyInfo.industry !== 'Unknown') {
      targetDetails += `\nindustry: ${companyInfo.industry}`;
    }
    if (companyInfo.website && companyInfo.website !== 'Not provided') {
      targetDetails += `\nwebsite: ${companyInfo.website}`;
    }
    // Include full curated description - this is the rich scraped data
    if (companyInfo.description && companyInfo.description !== 'No description available') {
      targetDetails += `\nabout them:\n${companyInfo.description}`;
    }
    if (companyInfo.location && companyInfo.location !== 'Unknown') {
      targetDetails += `\nlocation: ${companyInfo.location}`;
    }

    return `write email ${stepNum} of 7 for this company.

=== target company ===
${targetDetails}

=== your company ===
company: ${companyName}
website: ${companyWebsite}
what you do: ${serviceDesc}

=== this email goal ===
${stepType}

requirements:
1. all lowercase no capital letters
2. no brackets or parentheses
3. 4 to 5 paragraphs total
4. start with hi end with best
5. use n for newlines in json
6. 80 to 150 words minimum
7. reference specific details from their description above
8. sign off with ${companyName}

return only json with subject and body.`;
  }

  /**
   * Parse single email response from AI
   */
  _parseSingleEmailResponse(response) {
    try {
      // Try to extract JSON object
      const objMatch = response.match(/\{[\s\S]*?\}/);
      if (objMatch) {
        return JSON.parse(objMatch[0]);
      }
    } catch (e) {
      console.error('Failed to parse single email response:', e.message);
    }
    return { subject: 'following up', body: response || 'hi,\\n\\nchecking in.\\n\\nbest' };
  }

  /**
   * Get fallback email for a specific step
   */
  _getFallbackEmail(lead, stepNum, waitDays) {
    const company = this.companyInfo;
    const companyName = company?.name?.toLowerCase() || 'sdx vision';
    const leadName = lead.company_name?.toLowerCase() || 'your company';
    const industry = lead.company_industry || lead.category || 'your industry';

    const fallbacks = {
      1: {
        subject: `quick question about ${leadName.split(' ').slice(0, 2).join(' ')}`,
        body: `hi\n\ni came across ${leadName} and noticed you are in the ${industry.toLowerCase()} space.\n\nwe at ${companyName} specialize in automation that helps companies like yours reduce manual work and scale operations.\n\nwould you be open to a brief chat this week?\n\nbest,\n${companyName}`
      },
      2: {
        subject: 'following up',
        body: `hi\n\njust floating this to the top of your inbox.\n\nwe have helped similar companies in ${industry.toLowerCase()} improve their operations significantly and reduce manual work.\n\nwould 10 minutes work for a quick call?\n\nbest,\n${companyName}`
      },
      3: {
        subject: 'something that might help',
        body: `hi\n\ni wanted to share an insight about the ${industry.toLowerCase()} space that has been helping our clients.\n\nmany companies we work with struggle with operational challenges and we found that automating repetitive tasks is often the solution.\n\nwould this be relevant for ${leadName}?\n\nbest,\n${companyName}`
      },
      4: {
        subject: 'checking in',
        body: `hi\n\ni have not heard back so i assume the timing might not be right.\n\nno worries just wanted to check if you would still be interested in exploring this when the time is right?\n\nbest regards,\n${companyName}`
      },
      5: {
        subject: 'quick success story',
        body: `hi\n\nwe recently helped a company in ${industry.toLowerCase()} streamline their operations and the results were pretty dramatic.\n\nproductivity up and costs down significantly.\n\nopen to hearing how we did it?\n\nbest,\n${companyName}`
      },
      6: {
        subject: 'one question',
        body: `hi\n\ndifferent angle what is one process at ${leadName.split(' ').slice(0, 2).join(' ')} that you wish was more automated?\n\ncurious to hear your thoughts.\n\nbest,\n${companyName}`
      },
      7: {
        subject: 'permission to close your file',
        body: `hi\n\ni have not heard back so i will assume this is not a priority right now.\n\nthat is completely fine if things change feel free to reach out.\n\nwishing you all the best with ${leadName.split(' ').slice(0, 2).join(' ')},\n\nall the best,\n${companyName}`
      }
    };

    return {
      step: stepNum,
      wait_days: waitDays,
      subject: fallbacks[stepNum]?.subject || 'following up',
      body: fallbacks[stepNum]?.body || 'hi\n\nfollowing up.\n\nbest'
    };
  }

  /**
   * Get system prompt for sales email generation
   */
  _getSystemPrompt() {
    // Try to load from file first
    const promptPath = path.join(__dirname, '../../ollama/sales-prompt.txt');
    if (fs.existsSync(promptPath)) {
      return fs.readFileSync(promptPath, 'utf8');
    }

    // Default system prompt
    return `You are an expert sales email copywriter specializing in B2B outreach. Your emails are:
- Personalized and relevant to the recipient's business
- Concise and respectful of their time
- Value-driven, focusing on benefits not features
- Professional but conversational in tone
- Designed to start conversations, not just pitch products

Your emails follow best practices:
- Clear, compelling subject lines under 50 characters
- Personalized opening that shows research
- Value proposition in first 2 sentences
- Single, clear call-to-action
- Professional signature`;
  }

  /**
   * Build prompt for single email generation
   */
  _buildEmailPrompt(leadData, companyInfo, template) {
    return `Generate a personalized ${template} email with the following details:

RECIPIENT:
- Company: ${leadData.company_name || 'Unknown'}
- Industry: ${leadData.company_industry || leadData.category || 'Unknown'}
- Website: ${leadData.website || 'Unknown'}
- Email: ${leadData.email || 'Unknown'}

SENDER COMPANY:
- Name: ${companyInfo.name || 'My Company'}
- Website: ${companyInfo.website || ''}
- Services: ${(companyInfo.services || []).join(', ')}
- Tagline: ${companyInfo.tagline || ''}

Requirements:
- Subject line must be under 50 characters
- Email body must be under 150 words
- Include a specific, relevant call-to-action
- Make it feel personalized, not templated

Respond in this JSON format:
{
  "subject": "Email subject here",
  "body": "Email body here",
  "cta": "Call to action text"
}`;
  }

  /**
   * Build prompt for sequence generation with lead and company details
   */
  _buildSequencePrompt(lead, defaultSteps) {
    // Gather available information about the lead
    const companyInfo = {
      name: lead.company_name || 'Unknown',
      industry: lead.company_industry || lead.category || 'Unknown',
      website: lead.website || 'Not provided',
      description: lead.company_description || 'No description available',
      size: lead.company_size || 'Unknown',
      location: lead.company_location || lead.country || 'Unknown',
      founded: lead.company_founded || 'Unknown'
    };

    // Get our company info from config
    const ourCompany = this.companyInfo;
    const serviceName = ourCompany.services?.[0]?.name || 'AI automation systems';
    const serviceDesc = ourCompany.services?.[0]?.description || 'We build automation that removes repetitive work';

    return `generate a personalized 7 email cold outreach sequence for the following company.

=== target company ===
company: ${companyInfo.name}
industry: ${companyInfo.industry}
website: ${companyInfo.website}
description: ${companyInfo.description}
company size: ${companyInfo.size}
location: ${companyInfo.location}
founded: ${companyInfo.founded}

=== your company sender ===
company: ${ourCompany.name || 'sdx vision'}
website: ${ourCompany.website || 'sdx.vision'}
services: ${serviceName}
what we do: ${serviceDesc}
tagline: ${ourCompany.tagline || 'we automate your business'}

=== your task ===
create 7 personalized emails following the framework in the system prompt.

critical requirements all lowercase only
1. everything must be lowercase no capital letters
2. no brackets no parentheses no square brackets no curly braces
3. no special characters like quotes around words
4. use actual data from above no placeholders like your name or specific result
5. reference specific details about ${companyInfo.name} in email 1
6. each email must feel individually written not templated
7. subject lines must be compelling and under 40 characters
8. no links no hashtags no emojis
9. plain text only
10. professional but conversational
11. focus on value not features
12. sign off with ${ourCompany.name || 'sdx vision'} not your name

=== email structure is critical every email must ===
1. have multiple paragraphs 4 to 5 paragraphs total
2. start with hi
3. have 2 to 3 body paragraphs with the actual message
4. end with best or best regards
5. use actual newline n between paragraphs in json
6. each paragraph 1 to 3 sentences
7. minimum 80 words per email
8. no one liner emails ever
9. no single paragraph emails ever

=== sequence timing 4 day intervals ===
email 1 day 0 initial outreach
email 2 day 4 value add
email 3 day 8 insight education
email 4 day 12 soft check in
email 5 day 16 case study
email 6 day 20 new perspective
email 7 day 24 break up

return only the json array with 7 emails each with step wait days subject and body.
make sure everything is lowercase with no brackets.
each email body must have n characters for newlines between paragraphs.`;
  }

  /**
   * Parse email response from AI
   */
  _parseEmailResponse(response) {
    try {
      // Try to extract JSON from response
      const jsonMatch = response.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        return JSON.parse(jsonMatch[0]);
      }
    } catch (e) {
      // Ignore
    }

    // Fallback: parse subject and body from text
    const lines = response.split('\n').filter(l => l.trim());
    let subject = '';
    let body = '';

    let inBody = false;
    for (const line of lines) {
      if (line.toLowerCase().includes('subject:') || line.toLowerCase().includes('subject line:')) {
        subject = line.replace(/subject:\s*/i, '').trim();
      } else if (line.toLowerCase().includes('body:')) {
        inBody = true;
        body = line.replace(/body:\s*/i, '').trim();
      } else if (inBody) {
        body += '\n' + line;
      }
    }

    return { subject: subject || 'Following up', body: body || response };
  }

  /**
   * Parse sequence response from AI
   */
  _parseSequenceResponse(response) {
    try {
      // Try to extract JSON array from response (for sequences)
      const arrayMatch = response.match(/\[[\s\S]*\]/);
      if (arrayMatch) {
        const parsed = JSON.parse(arrayMatch[0]);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed;
        }
      }

      // Try to extract JSON object (fallback)
      const objMatch = response.match(/\{[\s\S]*\}/);
      if (objMatch) {
        const parsed = JSON.parse(objMatch[0]);
        return parsed.sequence || parsed;
      }
    } catch (e) {
      console.error('Failed to parse sequence response:', e.message);
      console.error('Response was:', response.substring(0, 500));
    }

    throw new Error('Could not parse sequence from AI response');
  }

  /**
   * Enrich lead data with AI insights
   */
  async enrichLead(leadData) {
    const prompt = `Analyze this company and provide insights:

Company: ${leadData.company_name || 'Unknown'}
Website: ${leadData.website || 'Unknown'}
Industry: ${leadData.category || 'Unknown'}

Provide:
1. Industry classification (specific category)
2. Estimated company size (small/medium/large/enterprise)
3. Key pain points or challenges
4. Potential value we could offer

Respond as JSON:
{
  "industry": "specific industry",
  "size": "small|medium|large|enterprise",
  "pain_points": ["point1", "point2"],
  "value_proposition": "how we can help"
}`;

    const result = await this.generate(prompt, { format: 'json' });

    try {
      const jsonMatch = result.response.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        return JSON.parse(jsonMatch[0]);
      }
    } catch (e) {
      // Ignore
    }

    return null;
  }

  /**
   * Check if Ollama is available
   */
  async isAvailable() {
    try {
      const response = await fetch(`${this.baseUrl}/api/tags`);
      return response.ok;
    } catch {
      return false;
    }
  }

  /**
   * Get list of available models
   */
  async getModels() {
    try {
      const response = await fetch(`${this.baseUrl}/api/tags`);
      if (!response.ok) return [];

      const data = await response.json();
      return data.models || [];
    } catch {
      return [];
    }
  }
}

// Singleton instance
let ollamaInstance = null;

/**
 * Get Ollama service instance
 */
function getOllamaService() {
  if (!ollamaInstance) {
    ollamaInstance = new OllamaService();
  }
  return ollamaInstance;
}

module.exports = {
  OllamaService,
  getOllamaService
};
