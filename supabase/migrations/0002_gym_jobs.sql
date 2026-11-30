-- Scheduled jobs for the gym (Supabase: enable the pg_cron extension first).
-- Times are UTC; Sri Lanka is UTC+5:30.

-- 09:00 Colombo = 03:30 UTC: queue today's renewal reminders. The
-- "send-messages" Edge Function then sends the queue through the WhatsApp
-- Cloud API (utility template) with SMS as the fallback.
select cron.schedule('renewal-reminders', '30 3 * * *', $$ select queue_renewal_reminders() $$);

-- 23:00 Colombo = 17:30 UTC: bookings nobody marked by the end of the day
-- count as no-shows, so the no-show block works even if a trainer forgets.
select cron.schedule('class-no-shows', '30 17 * * *', $$
  update class_bookings set status = 'noshow'
  where status = 'booked' and date <= (now() at time zone 'Asia/Colombo')::date
$$);
