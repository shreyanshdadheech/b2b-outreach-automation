/**
 * Services Index
 * Exports all services for easy importing
 */

const { OllamaService, getOllamaService } = require('./ollamaService');
const { InstantlyService, getInstantlyService } = require('./instantlyService');
const { NeverBounceService, getNeverBounceService } = require('./neverBounceService');
const { EnrichmentService, getEnrichmentService } = require('./enrichmentService');
const { SequenceService, generateSequences, generateSequenceForLead, getSequenceStats } = require('./sequenceService');
const { ReplyCheckerService, getReplyChecker } = require('./replyChecker');

module.exports = {
  // Ollama AI
  ollama: OllamaService,
  getOllamaService,

  // Instantly.ai (Email sending)
  instantly: InstantlyService,
  getInstantlyService,

  // NeverBounce (Email validation)
  neverBounce: NeverBounceService,
  getNeverBounceService,

  // Enrichment
  enrichment: EnrichmentService,
  getEnrichmentService,

  // Sequence generation
  sequence: SequenceService,
  generateSequences,
  generateSequenceForLead,
  getSequenceStats,

  // Reply checker (Supabase webhook)
  replyChecker: ReplyCheckerService,
  getReplyChecker
};
