-- v1.42.0 (owner, 2026-12-02): private messages inside Luda (replacing WhatsApp on listings) and a modern group chat:
-- photos, replies, read ticks, report & block. Only ID-verified people can START a private conversation (checked in handlers.ts).

/* ------------------------------ private messages ------------------------------ */
create table if not exists public.dm_threads (
  id uuid primary key default gen_random_uuid(),
  user_a uuid not null,
  user_b uuid not null,
  about jsonb,                      -- the listing it started from: {kind, id, title, price, photo}
  started_by uuid not null,
  last_at timestamptz not null default now(),
  a_read bigint not null default 0, -- last message id each side has read
  b_read bigint not null default 0,
  created_at timestamptz not null default now(),
  check (user_a < user_b),
  unique (user_a, user_b)
);
create table if not exists public.dm_messages (
  id bigint generated always as identity primary key,
  thread_id uuid not null references public.dm_threads (id) on delete cascade,
  sender uuid not null,
  body text not null default '' check (length(body) <= 1000),
  photos text[] not null default '{}',
  reply_to bigint,
  deleted boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists dm_messages_thread on public.dm_messages (thread_id, id);
create table if not exists public.dm_blocks (
  blocker uuid not null,
  blocked uuid not null,
  created_at timestamptz not null default now(),
  primary key (blocker, blocked)
);
create table if not exists public.chat_reports (
  id bigint generated always as identity primary key,
  reporter uuid not null,
  kind text not null check (kind in ('dm', 'group', 'user')),
  message_id bigint,
  target uuid,
  reason text not null default '' check (length(reason) <= 300),
  status text not null default 'open' check (status in ('open', 'removed', 'dismissed')),
  handled_by text,
  created_at timestamptz not null default now()
);
alter table public.dm_threads enable row level security;
alter table public.dm_messages enable row level security;
alter table public.dm_blocks enable row level security;
alter table public.chat_reports enable row level security;

/* group messages get photos and replies too */
alter table public.chat_messages add column if not exists photos text[] not null default '{}';
alter table public.chat_messages add column if not exists reply_to bigint;
alter table public.chat_messages drop constraint if exists chat_messages_body_check;
alter table public.chat_messages add constraint chat_messages_body_check check (length(body) <= 1000);

create or replace function public.luda_blocked(p_x uuid, p_y uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from dm_blocks where (blocker = p_x and blocked = p_y) or (blocker = p_y and blocked = p_x))
$$;

-- One conversation per pair of people; the listing it was opened from is kept (the latest one).
create or replace function public.luda_dm_open(p_me uuid, p_other uuid, p_about jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare a uuid := least(p_me, p_other); b uuid := greatest(p_me, p_other); tid uuid;
begin
  if p_me = p_other then raise exception 'dm_self'; end if;
  if not exists (select 1 from profiles where user_id = p_other) then raise exception 'not_found'; end if;
  if luda_blocked(p_me, p_other) then raise exception 'blocked'; end if;
  insert into dm_threads (user_a, user_b, about, started_by) values (a, b, p_about, p_me)
    on conflict (user_a, user_b) do update set about = coalesce(excluded.about, dm_threads.about)
    returning id into tid;
  return tid;
end $$;

create or replace function public.luda_dm_find(p_a uuid, p_b uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select id from dm_threads where user_a = least(p_a, p_b) and user_b = greatest(p_a, p_b)
$$;

create or replace function public.luda_dm_side(p_thread uuid, p_me uuid) returns text
language sql stable security definer set search_path = public as $$
  select case when user_a = p_me then 'a' when user_b = p_me then 'b' end from dm_threads where id = p_thread
$$;

-- My conversations: the other person, last message, unread count. Empty conversations I didn't start stay hidden.
create or replace function public.luda_dm_list(p_me uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x order by x->>'lastAt' desc), '[]'::jsonb) from (
    select jsonb_build_object(
      'id', t.id, 'about', t.about, 'lastAt', t.last_at,
      'with', luda_uname(o.user_id), 'name', o.full_name, 'verified', o.kyc_status = 'verified', 'lastSeen', o.last_seen,
      'blocked', exists (select 1 from dm_blocks where blocker = p_me and blocked = o.user_id),
      'unread', (select count(*) from dm_messages m where m.thread_id = t.id and m.sender <> p_me and not m.deleted
                   and m.id > case when t.user_a = p_me then t.a_read else t.b_read end),
      'last', (select jsonb_build_object('body', case when m.deleted then '' else left(m.body, 80) end, 'photo', cardinality(m.photos) > 0,
                 'mine', m.sender = p_me, 'deleted', m.deleted, 'at', m.created_at) from dm_messages m where m.thread_id = t.id order by m.id desc limit 1)) x
    from dm_threads t join profiles o on o.user_id = case when t.user_a = p_me then t.user_b else t.user_a end
    where (t.user_a = p_me or t.user_b = p_me)
      and (t.started_by = p_me or exists (select 1 from dm_messages m where m.thread_id = t.id))) s
$$;

-- One conversation with its messages after p_after (or the latest 80); marks them read.
create or replace function public.luda_dm_view(p_thread uuid, p_me uuid, p_after bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t dm_threads%rowtype; side text; o profiles%rowtype; msgs jsonb; top bigint;
begin
  select * into t from dm_threads where id = p_thread;
  if not found then raise exception 'not_found'; end if;
  side := case when t.user_a = p_me then 'a' when t.user_b = p_me then 'b' end;
  if side is null then raise exception 'not_member'; end if;
  select * into o from profiles where user_id = case when side = 'a' then t.user_b else t.user_a end;
  select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'mine', m.sender = p_me, 'body', case when m.deleted then '' else m.body end,
      'photos', case when m.deleted then '{}'::text[] else m.photos end, 'deleted', m.deleted, 'at', m.created_at,
      'reply', (select jsonb_build_object('id', r.id, 'body', case when r.deleted then '' else left(r.body, 120) end, 'photo', cardinality(r.photos) > 0, 'mine', r.sender = p_me)
                from dm_messages r where r.id = m.reply_to and r.thread_id = m.thread_id)) order by m.id), '[]'::jsonb), max(m.id)
    into msgs, top
    from (select * from dm_messages where thread_id = p_thread and id > coalesce(p_after, 0) order by id desc limit 80) m;
  if top is not null then
    if side = 'a' then update dm_threads set a_read = greatest(a_read, top) where id = p_thread;
    else update dm_threads set b_read = greatest(b_read, top) where id = p_thread; end if;
  end if;
  return jsonb_build_object('id', t.id, 'about', t.about, 'messages', msgs,
    'otherRead', case when side = 'a' then t.b_read else t.a_read end,
    'with', luda_uname(o.user_id), 'name', o.full_name, 'verified', o.kyc_status = 'verified', 'lastSeen', o.last_seen,
    'blockedByMe', exists (select 1 from dm_blocks where blocker = p_me and blocked = o.user_id),
    'blockedMe', exists (select 1 from dm_blocks where blocker = o.user_id and blocked = p_me));
end $$;

create or replace function public.luda_dm_send(p_thread uuid, p_me uuid, p_body text, p_photos text[], p_reply bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t dm_threads%rowtype; other uuid; m dm_messages%rowtype;
begin
  select * into t from dm_threads where id = p_thread for update;
  if not found then raise exception 'not_found'; end if;
  if p_me not in (t.user_a, t.user_b) then raise exception 'not_member'; end if;
  other := case when t.user_a = p_me then t.user_b else t.user_a end;
  if luda_blocked(p_me, other) then raise exception 'blocked'; end if;
  if p_reply is not null and not exists (select 1 from dm_messages where id = p_reply and thread_id = p_thread) then p_reply := null; end if;
  insert into dm_messages (thread_id, sender, body, photos, reply_to) values (p_thread, p_me, coalesce(p_body, ''), coalesce(p_photos, '{}'), p_reply) returning * into m;
  update dm_threads set last_at = now(),
    a_read = case when user_a = p_me then m.id else a_read end, b_read = case when user_b = p_me then m.id else b_read end
    where id = p_thread;
  return jsonb_build_object('id', m.id, 'at', m.created_at, 'to', other);
end $$;

create or replace function public.luda_dm_delete(p_msg bigint, p_me uuid) returns boolean
language sql security definer set search_path = public as $$
  with u as (update dm_messages set deleted = true where id = p_msg and sender = p_me and not deleted returning 1) select exists (select 1 from u)
$$;

create or replace function public.luda_dm_block(p_me uuid, p_other uuid, p_block boolean) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if p_block then insert into dm_blocks (blocker, blocked) values (p_me, p_other) on conflict do nothing;
  else delete from dm_blocks where blocker = p_me and blocked = p_other; end if;
  return true;
end $$;

create or replace function public.luda_dm_unread(p_me uuid) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from dm_messages m join dm_threads t on t.id = m.thread_id
  where (t.user_a = p_me or t.user_b = p_me) and m.sender <> p_me and not m.deleted
    and m.id > case when t.user_a = p_me then t.a_read else t.b_read end
$$;

-- 'Message' on a Market item or a community post: the other person and the listing come from here, never from the app.
create or replace function public.luda_dm_target(p_kind text, p_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when p_kind = 'market' then
      (select jsonb_build_object('user', seller, 'title', title, 'price', price_minor, 'photo', photos[1]) from listings where id = p_id and status in ('active', 'reserved'))
    else
      (select jsonb_build_object('user', user_id, 'title', title, 'kind', kind, 'price', coalesce(data->>'price', ''), 'photo', photos[1]) from board_posts where id = p_id and status = 'live')
  end
$$;

-- Everything unread in Chats (private + groups), for the bottom-nav badge.
create or replace function public.luda_chats_unread(p_me uuid) returns int
language sql stable security definer set search_path = public as $$
  select luda_dm_unread(p_me) + (select count(*)::int from chat_messages c join chat_members m on m.group_id = c.group_id and m.user_id = p_me
    join chat_groups g on g.id = c.group_id and g.status = 'live'
    where c.id > m.last_read and c.user_id <> p_me and not c.deleted)
$$;

/* ------------------------------ group chat, upgraded ------------------------------ */
create or replace function public.luda_group_messages(p_group uuid, p_user uuid, p_after bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
declare top bigint; res jsonb;
begin
  if not exists (select 1 from chat_members where group_id = p_group and user_id = p_user) then raise exception 'not_member'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'by', luda_uname(c.user_id), 'name', (select p.full_name from profiles p where p.user_id = c.user_id),
      'verified', (select p.kyc_status = 'verified' from profiles p where p.user_id = c.user_id), 'mine', c.user_id = p_user,
      'body', case when c.deleted then '' else c.body end, 'photos', case when c.deleted then '{}'::text[] else c.photos end, 'deleted', c.deleted, 'at', c.created_at,
      'reply', (select jsonb_build_object('id', r.id, 'by', luda_uname(r.user_id), 'body', case when r.deleted then '' else left(r.body, 120) end, 'photo', cardinality(r.photos) > 0, 'mine', r.user_id = p_user)
                from chat_messages r where r.id = c.reply_to and r.group_id = c.group_id)) order by c.id), '[]'::jsonb), max(c.id)
    into res, top
    from (select * from chat_messages where group_id = p_group and id > coalesce(p_after, 0) order by id desc limit 80) c;
  if top is not null then update chat_members set last_read = greatest(last_read, top) where group_id = p_group and user_id = p_user; end if;
  return jsonb_build_object('messages', res,
    'readUpTo', (select coalesce(max(last_read), 0) from chat_members where group_id = p_group and user_id <> p_user),
    'online', (select count(*) from chat_members m join profiles p on p.user_id = m.user_id where m.group_id = p_group and p.last_seen > now() - interval '5 minutes'));
end $$;

create or replace function public.luda_group_send2(p_group uuid, p_user uuid, p_body text, p_photos text[], p_reply bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m chat_messages%rowtype;
begin
  if not exists (select 1 from chat_members cm join chat_groups g on g.id = cm.group_id where cm.group_id = p_group and cm.user_id = p_user and g.status = 'live') then raise exception 'not_member'; end if;
  if p_reply is not null and not exists (select 1 from chat_messages where id = p_reply and group_id = p_group) then p_reply := null; end if;
  insert into chat_messages (group_id, user_id, body, photos, reply_to) values (p_group, p_user, coalesce(p_body, ''), coalesce(p_photos, '{}'), p_reply) returning * into m;
  update chat_members set last_read = m.id where group_id = p_group and user_id = p_user;
  return jsonb_build_object('id', m.id, 'at', m.created_at);
end $$;

create or replace function public.luda_group_members(p_group uuid, p_user uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from chat_members where group_id = p_group and user_id = p_user) then raise exception 'not_member'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('username', luda_uname(m.user_id), 'name', p.full_name, 'verified', p.kyc_status = 'verified',
      'lastSeen', p.last_seen, 'role', m.role) order by m.role = 'owner' desc, p.last_seen desc nulls last), '[]'::jsonb)
    from chat_members m join profiles p on p.user_id = m.user_id where m.group_id = p_group);
end $$;

/* ------------------------------ reports ------------------------------ */
create or replace function public.luda_chat_report(p_me uuid, p_kind text, p_msg bigint, p_target uuid, p_reason text) returns boolean
language plpgsql security definer set search_path = public as $$
declare tgt uuid := p_target;
begin
  if p_kind = 'dm' then
    select m.sender into tgt from dm_messages m join dm_threads t on t.id = m.thread_id where m.id = p_msg and p_me in (t.user_a, t.user_b);
    if tgt is null then raise exception 'not_found'; end if;
  elsif p_kind = 'group' then
    select c.user_id into tgt from chat_messages c join chat_members cm on cm.group_id = c.group_id and cm.user_id = p_me where c.id = p_msg;
    if tgt is null then raise exception 'not_found'; end if;
  end if;
  if tgt = p_me then raise exception 'own_post'; end if;
  insert into chat_reports (reporter, kind, message_id, target, reason) values (p_me, p_kind, p_msg, tgt, coalesce(p_reason, ''));
  return true;
end $$;

create or replace function public.luda_chat_reports_admin() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'reason', r.reason, 'at', r.created_at,
      'reporter', luda_uname(r.reporter), 'target', luda_uname(r.target), 'messageId', r.message_id,
      'body', case r.kind when 'dm' then (select body from dm_messages where id = r.message_id) when 'group' then (select body from chat_messages where id = r.message_id) end,
      'reports', (select count(*) from chat_reports x where x.target = r.target and x.status = 'open')) order by r.created_at desc), '[]'::jsonb)
  from chat_reports r where r.status = 'open'
$$;

create or replace function public.luda_chat_report_close(p_id bigint, p_remove boolean, p_by text) returns boolean
language plpgsql security definer set search_path = public as $$
declare r chat_reports%rowtype;
begin
  select * into r from chat_reports where id = p_id and status = 'open';
  if not found then return false; end if;
  if p_remove then
    if r.kind = 'dm' then update dm_messages set deleted = true where id = r.message_id;
    elsif r.kind = 'group' then update chat_messages set deleted = true where id = r.message_id; end if;
  end if;
  update chat_reports set status = case when p_remove then 'removed' else 'dismissed' end, handled_by = p_by
    where (id = p_id) or (r.message_id is not null and message_id = r.message_id and status = 'open');
  return true;
end $$;

do $$ declare f text; begin
  foreach f in array array['luda_blocked(uuid,uuid)', 'luda_dm_open(uuid,uuid,jsonb)', 'luda_dm_find(uuid,uuid)', 'luda_dm_side(uuid,uuid)', 'luda_dm_list(uuid)', 'luda_dm_view(uuid,uuid,bigint)',
    'luda_dm_send(uuid,uuid,text,text[],bigint)', 'luda_dm_delete(bigint,uuid)', 'luda_dm_block(uuid,uuid,boolean)', 'luda_dm_unread(uuid)', 'luda_chats_unread(uuid)', 'luda_dm_target(text,uuid)',
    'luda_group_messages(uuid,uuid,bigint)', 'luda_group_send2(uuid,uuid,text,text[],bigint)', 'luda_group_members(uuid,uuid)',
    'luda_chat_report(uuid,text,bigint,uuid,text)', 'luda_chat_reports_admin()', 'luda_chat_report_close(bigint,boolean,text)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
end $$;
