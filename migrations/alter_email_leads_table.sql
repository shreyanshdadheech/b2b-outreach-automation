-- Migration: Add missing columns to existing email_leads table
-- Run this if you already have the email_leads table and need to add the new columns

-- Add website column if not exists
ALTER TABLE public.email_leads
  ADD COLUMN IF NOT EXISTS website TEXT;

-- Add phone_number column if not exists
ALTER TABLE public.email_leads
  ADD COLUMN IF NOT EXISTS phone_number TEXT;

-- Add country column if not exists
ALTER TABLE public.email_leads
  ADD COLUMN IF NOT EXISTS country TEXT;

-- Add source column if not exists
ALTER TABLE public.email_leads
  ADD COLUMN IF NOT EXISTS source TEXT;

-- Add status column if not exists
ALTER TABLE public.email_leads
  ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'new' CHECK (status IN ('new', 'ready', 'rejected', 'contacted'));

-- Add validated column if not exists
ALTER TABLE public.email_leads
  ADD COLUMN IF NOT EXISTS validated BOOLEAN DEFAULT false;

-- Add rejected column if not exists
ALTER TABLE public.email_leads
  ADD COLUMN IF NOT EXISTS rejected BOOLEAN DEFAULT false;

-- Add rejection_reason column if not exists
ALTER TABLE public.email_leads
  ADD COLUMN IF NOT EXISTS rejection_reason TEXT;

-- Add updated_at column if not exists
ALTER TABLE public.email_leads
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW();

-- Create index on email for duplicate checking (if not exists)
CREATE INDEX IF NOT EXISTS idx_email_leads_email ON public.email_leads(email);

-- Create index on status for filtering
CREATE INDEX IF NOT EXISTS idx_email_leads_status ON public.email_leads(status);

-- Create index on validated for filtering
CREATE INDEX IF NOT EXISTS idx_email_leads_validated ON public.email_leads(validated);

-- Create index on created_at for daily stats
CREATE INDEX IF NOT EXISTS idx_email_leads_created_at ON public.email_leads(created_at);

-- Create index on source for filtering
CREATE INDEX IF NOT EXISTS idx_email_leads_source ON public.email_leads(source);

-- Create or replace updated_at trigger function
CREATE OR REPLACE FUNCTION update_email_leads_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ language 'plpgsql';

-- Drop trigger if exists and recreate
DROP TRIGGER IF EXISTS update_email_leads_updated_at_trigger ON public.email_leads;

CREATE TRIGGER update_email_leads_updated_at_trigger
  BEFORE UPDATE ON public.email_leads
  FOR EACH ROW
  EXECUTE FUNCTION update_email_leads_updated_at();
