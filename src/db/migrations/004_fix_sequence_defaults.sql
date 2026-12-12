-- Migration: Fix sequence wait_days and update model name
-- Fixes incorrect wait_days values (4, 8, 15, 25, 40, 60) to correct (0, 4, 8, 12, 16, 20, 24)
-- Updates default model name from 'llama3.2' to 'sales-expert'

-- Fix existing wait_days values
UPDATE email_leads SET sequence_step1_wait_days = 0 WHERE sequence_step1_wait_days IS NULL OR sequence_step1_wait_days != 0;
UPDATE email_leads SET sequence_step2_wait_days = 4 WHERE sequence_step2_wait_days IS NULL OR sequence_step2_wait_days != 4;
UPDATE email_leads SET sequence_step3_wait_days = 8 WHERE sequence_step3_wait_days IS NULL OR sequence_step3_wait_days != 8;
UPDATE email_leads SET sequence_step4_wait_days = 12 WHERE sequence_step4_wait_days IS NULL OR sequence_step4_wait_days NOT IN (12, 15);
UPDATE email_leads SET sequence_step5_wait_days = 16 WHERE sequence_step5_wait_days IS NULL OR sequence_step5_wait_days NOT IN (16, 25);
UPDATE email_leads SET sequence_step6_wait_days = 20 WHERE sequence_step6_wait_days IS NULL OR sequence_step6_wait_days NOT IN (20, 40);
UPDATE email_leads SET sequence_step7_wait_days = 24 WHERE sequence_step7_wait_days IS NULL OR sequence_step7_wait_days NOT IN (24, 60);

-- Update default model name
UPDATE email_leads SET sequence_model = 'sales-expert' WHERE sequence_model IS NULL OR sequence_model = 'llama3.2';
