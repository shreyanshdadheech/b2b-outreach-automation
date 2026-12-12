// ============================================================================
// Instantly.ai Webhook Handler
// Supabase Edge Function
// ============================================================================
// Handles Instantly.ai webhook events
// Main focus: reply_received to stop sequences
//
// Deployment:
//   supabase functions deploy instantly-webhook
// ============================================================================

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.38.4";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

serve(async (req) => {
  // Handle CORS preflight
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return new Response('Method not allowed', { status: 405, headers: corsHeaders });
  }

  try {
    const event = await req.json();

    // Initialize Supabase
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const supabase = createClient(supabaseUrl, supabaseKey);

    console.log('Webhook received:', event.event_type, event.lead_email || 'no-email');

    // ONLY care about reply_received events (someone replied to our email)
    if (event.event_type === 'reply_received' && event.lead_email) {

      // Store reply event
      const { error } = await supabase
        .from('reply_events')
        .insert({
          lead_email: event.lead_email,
          company_name: event.company_name || null,
          replied_at: event.timestamp || new Date().toISOString(),
          campaign_id: event.campaign_id || null,
          campaign_name: event.campaign_name || null,
          // Store reply details
          reply_subject: event.reply_subject || null,
          reply_text_snippet: event.reply_text_snippet || null,
          // Store raw payload for debugging
          payload: event
        });

      if (error) {
        console.error('Failed to store reply:', error);
        return new Response(
          JSON.stringify({ success: false, error: error.message }),
          { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      console.log(`✅ Reply stored: ${event.lead_email} | Campaign: ${event.campaign_name}`);

    } else if (event.event_type === 'email_sent' && event.lead_email) {
      // Log email sent (for tracking)
      console.log(`📧 Email sent: ${event.lead_email} | Campaign: ${event.campaign_name}`);

    } else if (event.event_type === 'email_bounced' && event.lead_email) {
      // Log bounce
      console.log(`❌ Email bounced: ${event.lead_email} | Campaign: ${event.campaign_name}`);

    } else {
      // Log other events but don't store
      console.log(`ℹ️  Ignoring event: ${event.event_type}`);
    }

    return new Response(
      JSON.stringify({ success: true }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );

  } catch (error) {
    console.error('Webhook error:', error);
    return new Response(
      JSON.stringify({ success: false, error: error.message }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
