-- v1.39.0 (owner, 2026-12-01): pick a real mobile or home-internet plan with its real price, instead of typing what you paid last time.
-- Staff keep the list up to date in Luda HQ → Plans & prices. The server takes the price from here at checkout (never from the app).
-- Seeded from Vodafone (KKTC Telsim)'s official pages on 1 Dec 2026. Turkcell's site can't be read from outside Cyprus, so Turkcell
-- and other internet companies start switched OFF (from a May 2026 guide) until staff check them.
create table if not exists public.plans (
  id uuid primary key default gen_random_uuid(),
  operator text not null check (operator ~ '^[a-z]{2,12}$'),
  category text not null check (category in ('mobile', 'home')),
  kind text not null default '' check (length(kind) <= 40),
  name text not null check (length(name) between 2 and 60),
  data text not null default '' check (length(data) <= 40),
  minutes text not null default '' check (length(minutes) <= 120),
  sms text not null default '' check (length(sms) <= 30),
  speed text not null default '' check (length(speed) <= 30),
  validity text not null default '' check (length(validity) <= 40),
  note text not null default '' check (length(note) <= 240),
  price_minor bigint not null check (price_minor between 1000 and 5000000 and price_minor % 100 = 0),
  buy text not null default 'online' check (buy in ('online', 'store')),
  source text not null default '' check (source = '' or source ~ '^https://'),
  active boolean not null default true,
  sort int not null default 0,
  checked_at timestamptz not null default now(),
  updated_by uuid,
  updated_at timestamptz not null default now()
);
alter table public.plans enable row level security;

create or replace function public.luda_plans_live() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'operator', operator, 'category', category, 'kind', kind, 'name', name, 'data', data, 'minutes', minutes,
    'sms', sms, 'speed', speed, 'validity', validity, 'note', note, 'priceMinor', price_minor, 'buy', buy, 'checkedAt', checked_at) order by operator, sort, price_minor), '[]'::jsonb)
  from plans where active
$$;
create or replace function public.luda_plans_all() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(to_jsonb(p) order by p.category, p.operator, p.sort, p.price_minor), '[]'::jsonb) from plans p
$$;
create or replace function public.luda_plan_get(p_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select to_jsonb(p) from plans p where p.id = p_id and p.active
$$;
create or replace function public.luda_plan_save(p_id uuid, p jsonb, p_by uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r plans%rowtype;
begin
  if p_id is null then
    insert into plans (operator, category, kind, name, data, minutes, sms, speed, validity, note, price_minor, buy, source, active, sort, updated_by)
    values (p->>'operator', p->>'category', coalesce(p->>'kind', ''), p->>'name', coalesce(p->>'data', ''), coalesce(p->>'minutes', ''), coalesce(p->>'sms', ''),
      coalesce(p->>'speed', ''), coalesce(p->>'validity', ''), coalesce(p->>'note', ''), (p->>'price_minor')::bigint, coalesce(p->>'buy', 'online'),
      coalesce(p->>'source', ''), coalesce((p->>'active')::boolean, true), coalesce((p->>'sort')::int, 0), p_by)
    returning * into r;
  else
    update plans set operator = p->>'operator', category = p->>'category', kind = coalesce(p->>'kind', ''), name = p->>'name', data = coalesce(p->>'data', ''),
      minutes = coalesce(p->>'minutes', ''), sms = coalesce(p->>'sms', ''), speed = coalesce(p->>'speed', ''), validity = coalesce(p->>'validity', ''),
      note = coalesce(p->>'note', ''), price_minor = (p->>'price_minor')::bigint, buy = coalesce(p->>'buy', 'online'), source = coalesce(p->>'source', ''),
      active = coalesce((p->>'active')::boolean, true), sort = coalesce((p->>'sort')::int, 0), checked_at = now(), updated_by = p_by, updated_at = now()
    where id = p_id returning * into r;
    if not found then raise exception 'not_found'; end if;
  end if;
  return to_jsonb(r);
end $$;
create or replace function public.luda_plan_delete(p_id uuid) returns boolean
language sql security definer set search_path = public as $$
  with d as (delete from plans where id = p_id returning 1) select exists (select 1 from d)
$$;
revoke execute on function public.luda_plans_live(), public.luda_plans_all(), public.luda_plan_get(uuid), public.luda_plan_save(uuid, jsonb, uuid), public.luda_plan_delete(uuid) from public, anon, authenticated;

insert into public.plans (operator, category, kind, name, price_minor, data, minutes, sms, speed, validity, note, buy, source, active, sort)
select * from (values
('telsim','mobile','Student plan (monthly)','Super Cool Uni - Midi',155900,'25 GB','Unlimited to Telsim + 500 min island & Turkey','500 SMS','','1 month','Ages 18–29. Monthly bill line; changing to this plan is done in a Vodafone shop.','store','https://www.kktctelsim.com/tr/tarifeler/tarifeler/faturali/super-cool',true,10),
('telsim','mobile','Student plan (monthly)','Super Cool Uni - Maxi',199900,'60 GB','Unlimited on the island + 700 min to Turkey','700 SMS','','1 month','Ages 18–29. Monthly bill line; changing to this plan is done in a Vodafone shop.','store','https://www.kktctelsim.com/tr/tarifeler/tarifeler/faturali/super-cool',true,11),
('telsim','mobile','Student plan (monthly)','Super Cool Uni',269900,'100 GB','Unlimited on the island + 1400 min to Turkey','1400 SMS','','1 month','Ages 18–29. Monthly bill line; changing to this plan is done in a Vodafone shop.','store','https://www.kktctelsim.com/tr/tarifeler/tarifeler/faturali/super-cool',true,12),
('telsim','mobile','Student plan (monthly)','Super Cool Small',146900,'18 GB','400 min island & Turkey','400 SMS','','1 month','Ages 18–29. Monthly bill line; changing to this plan is done in a Vodafone shop.','store','https://www.kktctelsim.com/tr/tarifeler/tarifeler/faturali/super-cool',true,13),
('telsim','mobile','Student plan (monthly)','Super Cool Medium',176900,'22 GB','500 min island & Turkey','500 SMS','','1 month','Ages 18–29. Monthly bill line; changing to this plan is done in a Vodafone shop.','store','https://www.kktctelsim.com/tr/tarifeler/tarifeler/faturali/super-cool',true,14),
('telsim','mobile','Student plan (monthly)','Super Cool Large',206900,'28 GB','600 min island & Turkey','600 SMS','','1 month','Vodafone''s page shows ₺2,069 and ₺2,099 for this plan: check before switching on. Ages 18–29. Monthly bill line; changing to this plan is done in a Vodafone shop.','store','https://www.kktctelsim.com/tr/tarifeler/tarifeler/faturali/super-cool',false,15),
('telsim','mobile','Student plan (monthly)','Super Cool Max',239900,'45 GB','Unlimited on the island + 700 min to Turkey','700 SMS','','1 month','Ages 18–29. Monthly bill line; changing to this plan is done in a Vodafone shop.','store','https://www.kktctelsim.com/tr/tarifeler/tarifeler/faturali/super-cool',true,16),
('telsim','mobile','Monthly plan','Super Red 60',335900,'30 GB','500 min island & Turkey + unlimited to Telsim + 500 min to 23 Vodafone countries','1000 SMS','','1 month','Monthly bill line; changing to this plan is done in a Vodafone shop.','store','https://www.kktctelsim.com/tr/tarifeler/tarifeler/faturali/super-red',true,20),
('telsim','mobile','Monthly plan','Super Red 100',395900,'50 GB','Unlimited on the island + 1000 min to Turkey + 1000 min to 23 Vodafone countries','10000 SMS','','1 month','Monthly bill line; changing to this plan is done in a Vodafone shop.','store','https://www.kktctelsim.com/tr/tarifeler/tarifeler/faturali/super-red',true,21),
('telsim','mobile','Monthly plan','Super Red 200',419900,'100 GB','Unlimited on the island + 2000 min to Turkey + 1000 min to 23 Vodafone countries','10000 SMS','','1 month','Monthly bill line; changing to this plan is done in a Vodafone shop.','store','https://www.kktctelsim.com/tr/tarifeler/tarifeler/faturali/super-red',true,22),
('telsim','mobile','Monthly plan','Super Red 300',443900,'150 GB','Unlimited on the island + 3000 min to Turkey + 1000 min to 23 Vodafone countries','10000 SMS','','1 month','Monthly bill line; changing to this plan is done in a Vodafone shop.','store','https://www.kktctelsim.com/tr/tarifeler/tarifeler/faturali/super-red',true,23),
('telsim','mobile','Prepaid package','Uni-Pack Global Small',69900,'25 GB','300 min island & Turkey + 100 min international','10000 SMS','','30 days','Can be bought again at the renewal price within 90 days.','online','https://www.kktctelsim.com/tr/tarifeler/tarifeler/faturasiz/diger-faturasiz-tarifeler',true,30),
('telsim','mobile','Prepaid package','Uni-Pack Global Large',119900,'65 GB','850 min island & Turkey + 150 min international','10000 SMS','','30 days','Can be bought again at the renewal price within 90 days.','online','https://www.kktctelsim.com/tr/tarifeler/tarifeler/faturasiz/diger-faturasiz-tarifeler',true,31),
('telsim','mobile','Prepaid package','Nigerian',119900,'15 GB','100 min island & Turkey + 75 min to Nigeria, Tanzania, Kenya and Sudan','500 SMS','','28 days','','online','https://www.kktctelsim.com/tr/tarifeler/tarifeler/faturasiz/diger-faturasiz-tarifeler',true,32),
('telsim','mobile','Prepaid package','Rahat 45 (renewal)',83900,'45 GB','500 min island & Turkey','100 SMS','','30 days','For a line that already has Rahat 45.','online','https://www.kktctelsim.com/tr/tarifeler/tarifeler/faturasiz/diger-faturasiz-tarifeler',true,33),
('telsim','mobile','Prepaid package','Rahat 27',129900,'27 GB','300 min island & Turkey','100 SMS','','30 days','','online','https://www.kktctelsim.com/tr/tarifeler/tarifeler/faturasiz/diger-faturasiz-tarifeler',true,34),
('telsim','mobile','Prepaid package','Rahat 45 (new line)',59900,'45 GB','500 min island & Turkey','100 SMS','','30 days','New prepaid line: bought in a Vodafone shop with your passport.','store','https://www.kktctelsim.com/tr/tarifeler/tarifeler/faturasiz/diger-faturasiz-tarifeler',true,35),
('telsim','home','Home internet (prepaid)','Home 5 · 1 month',90500,'Unlimited','','','5 Mbps','1 month','For an existing Vodafone Home Internet (prepaid) line. New connections need a device and set-up in a Vodafone shop.','online','https://www.kktctelsim.com/en/internet/home-internet-red-box/vodafone-home-internet/prepaid-en',true,40),
('telsim','home','Home internet (prepaid)','Home 10 · 1 month',114500,'Unlimited','','','10 Mbps','1 month','For an existing Vodafone Home Internet (prepaid) line. New connections need a device and set-up in a Vodafone shop.','online','https://www.kktctelsim.com/en/internet/home-internet-red-box/vodafone-home-internet/prepaid-en',true,41),
('telsim','home','Home internet (prepaid)','Home 20 · 1 month',152500,'Unlimited','','','20 Mbps','1 month','For an existing Vodafone Home Internet (prepaid) line. New connections need a device and set-up in a Vodafone shop.','online','https://www.kktctelsim.com/en/internet/home-internet-red-box/vodafone-home-internet/prepaid-en',true,42),
('telsim','home','Home internet (prepaid)','Home 5 · 3 months',246500,'Unlimited','','','5 Mbps','3 months','For an existing Vodafone Home Internet (prepaid) line. New connections need a device and set-up in a Vodafone shop.','online','https://www.kktctelsim.com/en/internet/home-internet-red-box/vodafone-home-internet/prepaid-en',true,43),
('telsim','home','Home internet (prepaid)','Home 10 · 3 months',321500,'Unlimited','','','10 Mbps','3 months','For an existing Vodafone Home Internet (prepaid) line. New connections need a device and set-up in a Vodafone shop.','online','https://www.kktctelsim.com/en/internet/home-internet-red-box/vodafone-home-internet/prepaid-en',true,44),
('telsim','home','Home internet (prepaid)','Home 20 · 3 months',423500,'Unlimited','','','20 Mbps','3 months','For an existing Vodafone Home Internet (prepaid) line. New connections need a device and set-up in a Vodafone shop.','online','https://www.kktctelsim.com/en/internet/home-internet-red-box/vodafone-home-internet/prepaid-en',true,45),
('telsim','home','Home internet (prepaid)','Home 5 · 6 months + 1 month free',436500,'Unlimited','','','5 Mbps','6 months + 1 month free','For an existing Vodafone Home Internet (prepaid) line. New connections need a device and set-up in a Vodafone shop.','online','https://www.kktctelsim.com/en/internet/home-internet-red-box/vodafone-home-internet/prepaid-en',true,46),
('telsim','home','Home internet (prepaid)','Home 10 · 6 months + 1 month free',574500,'Unlimited','','','10 Mbps','6 months + 1 month free','For an existing Vodafone Home Internet (prepaid) line. New connections need a device and set-up in a Vodafone shop.','online','https://www.kktctelsim.com/en/internet/home-internet-red-box/vodafone-home-internet/prepaid-en',true,47),
('telsim','home','Home internet (prepaid)','Home 20 · 6 months + 1 month free',777500,'Unlimited','','','20 Mbps','6 months + 1 month free','For an existing Vodafone Home Internet (prepaid) line. New connections need a device and set-up in a Vodafone shop.','online','https://www.kktctelsim.com/en/internet/home-internet-red-box/vodafone-home-internet/prepaid-en',true,48),
('telsim','home','Home internet (prepaid)','Home 5 · 12 months + 2 months free',769500,'Unlimited','','','5 Mbps','12 months + 2 months free','For an existing Vodafone Home Internet (prepaid) line. New connections need a device and set-up in a Vodafone shop.','online','https://www.kktctelsim.com/en/internet/home-internet-red-box/vodafone-home-internet/prepaid-en',true,49),
('telsim','home','Home internet (prepaid)','Home 10 · 12 months + 2 months free',999500,'Unlimited','','','10 Mbps','12 months + 2 months free','For an existing Vodafone Home Internet (prepaid) line. New connections need a device and set-up in a Vodafone shop.','online','https://www.kktctelsim.com/en/internet/home-internet-red-box/vodafone-home-internet/prepaid-en',true,50),
('telsim','home','Home internet (prepaid)','Home 20 · 12 months + 2 months free',1299500,'Unlimited','','','20 Mbps','12 months + 2 months free','For an existing Vodafone Home Internet (prepaid) line. New connections need a device and set-up in a Vodafone shop.','online','https://www.kktctelsim.com/en/internet/home-internet-red-box/vodafone-home-internet/prepaid-en',true,51),
('telsim','home','Home internet (prepaid)','Home 30 · 12 months',1699500,'Unlimited','','','30 Mbps','12 months','For an existing Vodafone Home Internet (prepaid) line. New connections need a device and set-up in a Vodafone shop.','online','https://www.kktctelsim.com/en/internet/home-internet-red-box/vodafone-home-internet/prepaid-en',true,52),
('turkcell','home','Home internet','Home Internet 10 Mbps',69900,'','','','10 Mbps','1 month (annual subscription)','From a May 2026 guide, not the official site: check the price before switching on.','online','https://cyprus-faq.com/en/north/internet-svyaz/internet-provaidery-na-severnom-kipre/',false,80),
('turkcell','home','Home internet','Home Internet 20 Mbps',79900,'','','','20 Mbps','1 month (annual subscription)','From a May 2026 guide, not the official site: check the price before switching on.','online','https://cyprus-faq.com/en/north/internet-svyaz/internet-provaidery-na-severnom-kipre/',false,80),
('turkcell','home','Home internet','Home Internet 30 Mbps',109900,'','','','30 Mbps','1 month (annual subscription)','From a May 2026 guide, not the official site: check the price before switching on.','online','https://cyprus-faq.com/en/north/internet-svyaz/internet-provaidery-na-severnom-kipre/',false,80),
('turkcell','home','Home internet','Superbox 100 GB',95900,'100 GB','','','4.5G modem','1 month','From a May 2026 guide, not the official site: check the price before switching on.','online','https://cyprus-faq.com/en/north/internet-svyaz/internet-provaidery-na-severnom-kipre/',false,80),
('turkcell','home','Home internet','Superbox Unlimited',159900,'Unlimited','','','4.5G modem','1 month (6-month subscription)','From a May 2026 guide, not the official site: check the price before switching on.','online','https://cyprus-faq.com/en/north/internet-svyaz/internet-provaidery-na-severnom-kipre/',false,80),
('extend','home','Home internet','ADSL 2 Mbps',44000,'Unlimited','','','2 Mbps','1 month','From a May 2026 guide, not the official site: check the price before switching on.','online','https://cyprus-faq.com/en/north/internet-svyaz/internet-provaidery-na-severnom-kipre/',false,90),
('extend','home','Home internet','ADSL 4 Mbps',52500,'Unlimited','','','4 Mbps','1 month','From a May 2026 guide, not the official site: check the price before switching on.','online','https://cyprus-faq.com/en/north/internet-svyaz/internet-provaidery-na-severnom-kipre/',false,90),
('extend','home','Home internet','WDSL 10 Mbps',82500,'Unlimited','','','10 Mbps','1 month','From a May 2026 guide, not the official site: check the price before switching on.','online','https://cyprus-faq.com/en/north/internet-svyaz/internet-provaidery-na-severnom-kipre/',false,90),
('extend','home','Home internet','WDSL 20 Mbps',109000,'Unlimited','','','20 Mbps','1 month','From a May 2026 guide, not the official site: check the price before switching on.','online','https://cyprus-faq.com/en/north/internet-svyaz/internet-provaidery-na-severnom-kipre/',false,90),
('extend','home','Home internet','FiberNET 50 Mbps',210000,'Unlimited','','','50 Mbps','1 month','From a May 2026 guide, not the official site: check the price before switching on.','online','https://cyprus-faq.com/en/north/internet-svyaz/internet-provaidery-na-severnom-kipre/',false,90),
('extend','home','Home internet','FiberNET 100 Mbps',343000,'Unlimited','','','100 Mbps','1 month','From a May 2026 guide, not the official site: check the price before switching on.','online','https://cyprus-faq.com/en/north/internet-svyaz/internet-provaidery-na-severnom-kipre/',false,90),
('fixnet','home','Home internet','elitGamer 15',154000,'Unlimited','','','15/8 Mbps','1 month','From a May 2026 guide, not the official site: check the price before switching on.','online','https://cyprus-faq.com/en/north/internet-svyaz/internet-provaidery-na-severnom-kipre/',false,90),
('fixnet','home','Home internet','Streamer 25',302500,'Unlimited','','','25/15 Mbps','1 month','From a May 2026 guide, not the official site: check the price before switching on.','online','https://cyprus-faq.com/en/north/internet-svyaz/internet-provaidery-na-severnom-kipre/',false,90)
) v(operator, category, kind, name, price_minor, data, minutes, sms, speed, validity, note, buy, source, active, sort)
where not exists (select 1 from public.plans);
