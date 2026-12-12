/**
 * Reply Checker Service (Supabase → SQLite)
 * Checks for replies from Supabase webhook and updates local SQLite
 */

require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');
const { getDB } = require('../db/sqlite');

/**
 * Reply Checker Service
 */
class ReplyCheckerService {
  constructor() {
    // Initialize Supabase client
    const supabaseUrl = process.env.SUPABASE_URL;
    const supabaseKey = process.env.SUPABASE_KEY;

    if (!supabaseUrl || !supabaseKey) {
      this.enabled = false;
      this.supabase = null;
      console.warn('⚠️  Supabase not configured. Reply checking disabled.');
    } else {
      this.enabled = true;
      this.supabase = createClient(supabaseUrl, supabaseKey);
    }

    this.db = getDB();
  }

  /**
   * Check for replies from Supabase and update local SQLite
   */
  async checkForReplies() {
    if (!this.enabled) {
      return { success: false, error: 'Supabase not configured', replies: [] };
    }

    try {
      console.log('\n🔍 Checking for replies in Supabase...');

      // Get unprocessed replies from Supabase
      const { data: replies, error } = await this.supabase
        .from('unprocessed_replies')
        .select('*');

      if (error) {
        throw new Error(error.message);
      }

      if (!replies || replies.length === 0) {
        console.log('✅ No new replies found\n');
        return { success: true, replies: [] };
      }

      console.log(`📬 Found ${replies.length} new reply(ies)\n`);

      const stoppedSequences = [];

      // For each reply, stop the sequence in local SQLite
      for (const reply of replies) {
        const lead_email = reply.lead_email;

        // Find the campaign by email and mark as replied
        const campaign = this.db.get(`
          SELECT c.*, el.company_name
          FROM email_campaigns c
          JOIN email_leads el ON c.lead_id = el.id
          WHERE el.email = ? AND c.status != 'replied'
        `, [lead_email]);

        if (campaign) {
          // Update campaign status
          this.db.run(
            'UPDATE email_campaigns SET status = ?, replied_at = ? WHERE id = ?',
            ['replied', reply.replied_at, campaign.id]
          );

          // Update lead status
          this.db.run(
            'UPDATE email_leads SET status = ? WHERE id = ?',
            ['replied', campaign.lead_id]
          );

          // Mark pending steps as cancelled
          this.db.run(
            "UPDATE email_sequence_steps SET status = 'cancelled' WHERE campaign_id = ? AND status = 'pending'",
            [campaign.id]
          );

          stoppedSequences.push({
            email: lead_email,
            company_name: campaign.company_name,
            campaign_id: campaign.id
          });

          console.log(`  ✅ Stopped sequence for: ${lead_email} (${campaign.company_name})`);
        }

        // Mark as processed in Supabase
        await this.supabase
          .from('reply_events')
          .update({ processed: true })
          .eq('lead_email', lead_email)
          .is('processed', false);
      }

      console.log(`\n✅ Stopped ${stoppedSequences.length} sequence(s)\n`);

      return { success: true, replies: stoppedSequences };

    } catch (error) {
      console.error('❌ Check replies error:', error);
      return { success: false, error: error.message, replies: [] };
    }
  }

  /**
   * Get reply statistics
   */
  async getReplyStats() {
    if (!this.enabled) {
      return null;
    }

    try {
      // Get total replies
      const { data: total } = await this.supabase
        .from('reply_events')
        .select('id', { count: 'exact', head: true });

      // Get unprocessed replies
      const { data: unprocessed } = await this.supabase
        .from('reply_events')
        .select('id', { count: 'exact', head: true })
        .eq('processed', false);

      // Get today's replies
      const { data: today } = await this.supabase
        .from('reply_events')
        .select('id', { count: 'exact', head: true })
        .gte('replied_at', new Date().toISOString().split('T')[0]);

      return {
        total: total || 0,
        unprocessed: unprocessed || 0,
        today: today || 0
      };
    } catch (error) {
      console.error('Get reply stats error:', error);
      return null;
    }
  }
}

// Singleton instance
let replyCheckerInstance = null;

/**
 * Get reply checker service instance
 */
function getReplyChecker() {
  if (!replyCheckerInstance) {
    replyCheckerInstance = new ReplyCheckerService();
  }
  return replyCheckerInstance;
}

module.exports = {
  ReplyCheckerService,
  getReplyChecker
};
