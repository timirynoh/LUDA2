-- v1.40.0 (owner, 2026-12-01): Monnify takes Naira payments at checkout (Paystack refused to register Luda).
alter table public.payments drop constraint if exists payments_provider_check;
alter table public.payments add constraint payments_provider_check check (provider in ('paystack', 'flutterwave', 'monnify'));

-- The health check's webhook watchdog also counts Monnify.
create or replace function public.luda_health_checks() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'ledger_mismatch', (select count(*) from wallets w left join (select user_id, currency, sum(amount_minor) s from ledger group by 1, 2) l using (user_id, currency) where w.balance_minor <> coalesce(l.s, 0)),
    'escrow_missing', (select count(*) from escrows e where not exists (select 1 from ledger g where g.ref = e.id::text and g.kind = e.kind || '_pay')
                         or (e.status = 'refunded' and not exists (select 1 from ledger g where g.ref = e.id::text and g.kind = e.kind || '_refund'))),
    'withdrawals_stuck', (select count(*) from withdrawals where status = 'processing' and coalesce(provider, '') <> 'manual' and created_at < now() - interval '30 minutes'),
    'payouts_manual_late', (select count(*) from withdrawals where status = 'processing' and provider = 'manual' and created_at < now() - interval '15 minutes'),
    'deposits_mismatch', (select count(*) from payments where status = 'mismatch'),
    'deposits_pending_1h', (select count(*) from payments where status = 'pending' and created_at < now() - interval '1 hour'),
    'bad_webhooks_24h', (select count(*) from payment_events where kind = 'webhook_bad_signature' and at > now() - interval '24 hours' and coalesce(payload->>'from', 'unknown') <> 'unknown'),
    'webhooks', (select jsonb_object_agg(pr, jsonb_build_object(
        'paid', (select count(*) from payments where provider = pr and status = 'paid' and paid_at > now() - interval '14 days'),
        'received', (select count(*) from payment_events where kind = 'webhook' and payload->>'provider' = pr and at > now() - interval '14 days'),
        'last', (select max(at) from payment_events where kind = 'webhook' and payload->>'provider' = pr)))
      from unnest(array['monnify', 'paystack', 'flutterwave']) pr)
  )
$$;

revoke execute on function public.luda_health_checks() from public, anon, authenticated;

-- Policies and help name Monnify as the Naira payment partner (wording only: nobody has to accept the Terms again).
update public.guides set intro = replace(replace(replace(replace(replace(intro, 'through Paystack, or through Flutterwave for other currencies', 'through Monnify, or through Flutterwave for other currencies'), 'Pay in Naira with Paystack (card, bank transfer or USSD)', 'Pay in Naira with Monnify (card, bank transfer or USSD)'), 'payment providers (Paystack, Flutterwave)', 'payment providers (Monnify, Paystack, Flutterwave)'), 'our payment partner (Paystack or Flutterwave)', 'our payment partner (Monnify, Paystack or Flutterwave)'), 'through our payment partners (Paystack, or Flutterwave for other currencies)', 'through our payment partners (Monnify, or Flutterwave for other currencies)'), steps = (replace(replace(replace(replace(replace(steps::text, 'through Paystack, or through Flutterwave for other currencies', 'through Monnify, or through Flutterwave for other currencies'), 'Pay in Naira with Paystack (card, bank transfer or USSD)', 'Pay in Naira with Monnify (card, bank transfer or USSD)'), 'payment providers (Paystack, Flutterwave)', 'payment providers (Monnify, Paystack, Flutterwave)'), 'our payment partner (Paystack or Flutterwave)', 'our payment partner (Monnify, Paystack or Flutterwave)'), 'through our payment partners (Paystack, or Flutterwave for other currencies)', 'through our payment partners (Monnify, or Flutterwave for other currencies)'))::jsonb, updated_at = now(), updated_by = 'luda'
  where (coalesce(intro, '') || steps::text) ~ 'Paystack';
