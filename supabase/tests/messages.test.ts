// v1.42.0: private messages (replacing WhatsApp on listings) and the upgraded group chat: photos, replies, read ticks,
// report & block. Only ID-verified people can start a new private conversation; anyone can reply.
import assert from 'node:assert/strict'
import { before, test } from 'node:test'
import { handleApi, type Deps } from '../functions/_shared/handlers.ts'
import { ENV, fakeWorld, makeDb } from './harness.ts'

let d: Deps, q: Awaited<ReturnType<typeof makeDb>>['q'], world: ReturnType<typeof fakeWorld>['world']
const env: any = { ...ENV, WALLET_ENABLED: undefined, ESCROW_ENABLED: undefined, ADMIN_EMAILS: 'boss@x.com', PUSH_ALLOW_TEST: 'true' }
let ipN = 0
async function call(method: string, route: string, body?: unknown, token?: string) {
  const r = await handleApi(new Request(`https://proj.supabase.co/functions/v1/api/${route}`, {
    method, body: body ? JSON.stringify(body) : undefined,
    headers: { origin: 'https://luda.test', 'x-forwarded-for': `10.42.${Math.floor(++ipN / 250)}.${ipN % 250}`, ...(token ? { authorization: `Bearer ${token}` } : {}) },
  }), env, d)
  return { status: r.status, j: (await r.json()) as any }
}
const T: Record<string, string> = {}
const PHOTO = { name: 'a.png', type: 'image/png', data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==' }

before(async () => {
  const m = await makeDb(); q = m.q
  const fw = fakeWorld(m.q); world = fw.world
  d = { db: m.db, fetch: fw.f, now: () => new Date() }
  for (const [u, name] of [['ada', 'Ada Okafor'], ['kwame', 'Kwame Mensah'], ['tolu', 'Tolu Ade'], ['boss', 'Luda Boss'], ['femi', 'Femi Obi']]) {
    T[u] = (await call('POST', 'signup', { email: `${u}@x.com`, username: u, fullName: name, password: 'Lefkosa2026!' })).j.session.access_token
  }
  await q(`update profiles set kyc_status='verified' where username in ('kwame','boss')`)
})

test('only verified people start conversations; anyone can reply; one conversation per pair', async () => {
  assert.match((await call('POST', 'dm-start', { to: 'kwame' }, T.ada)).j.error, /Verify your ID/)
  assert.match((await call('POST', 'dm-start', { to: 'kwame' }, T.kwame)).j.error, /yourself/)
  // 'Message the seller' on Ada's item: the seller, title and price come from the server, not from the app
  const item = crypto.randomUUID()
  await q(`insert into listings (id, seller, title, description, category, city, price_minor) select '${item}', user_id, 'iPhone 13', 'Good as new', 'phones', 'Lefkoşa', 1800000 from profiles where username = 'ada'`)
  assert.match((await call('POST', 'dm-start', { market: crypto.randomUUID() }, T.kwame)).j.error, /no longer available/)
  const s = await call('POST', 'dm-start', { market: item, to: 'boss', about: { title: 'Fake title', photo: 'javascript:alert(1)' } }, T.kwame)
  assert.equal(s.status, 200); const id = s.j.id
  assert.equal((await call('POST', 'dm-start', { to: 'kwame' }, T.ada)).j.id, id, 'the unverified person can open the same conversation to reply')
  assert.equal((await call('GET', 'dms', undefined, T.ada)).j.threads.length, 0, 'an empty conversation started by someone else stays hidden')
  assert.equal((await call('POST', 'dm-send', { id, body: 'Hi, is the iPhone still available?' }, T.kwame)).status, 200)
  const list = (await call('GET', 'dms', undefined, T.ada)).j.threads
  assert.equal(list.length, 1); assert.equal(list[0].with, 'kwame'); assert.equal(list[0].unread, 1); assert.equal(list[0].about.title, 'iPhone 13')
  const view = (await call('GET', `dm?id=${id}`, undefined, T.kwame)).j
  assert.equal(view.about.price, '₺18,000'); assert.equal(view.about.photo, ''); assert.equal(view.about.photoKey, undefined)
  assert.equal((await call('GET', 'me', undefined, T.ada)).j.profile.messagesUnread, 1)
  const inbox = (await call('GET', 'inbox', undefined, T.ada)).j.items
  assert.ok(inbox.some((n: any) => /New message from Kwame/.test(n.title)), 'the other person is told')
})

test('replies, photos, read ticks and deleting', async () => {
  const id = (await call('POST', 'dm-start', { to: 'ada' }, T.kwame)).j.id
  let v = (await call('GET', `dm?id=${id}`, undefined, T.ada)).j
  const first = v.messages[0]
  assert.equal(v.with, 'kwame'); assert.equal(v.verified, true)
  assert.equal((await call('GET', 'me', undefined, T.ada)).j.profile.messagesUnread, 0, 'opening marks it read')
  const r = await call('POST', 'dm-send', { id, body: 'Yes it is', replyTo: first.id, files: [PHOTO] }, T.ada)
  assert.equal(r.status, 200, JSON.stringify(r.j))
  v = (await call('GET', `dm?id=${id}`, undefined, T.kwame)).j
  const mine = v.messages.at(-1)
  assert.equal(mine.reply.id, first.id); assert.equal(mine.photos.length, 1); assert.match(mine.photos[0], /^https?:/)
  assert.ok(v.otherRead >= first.id, 'Kwame sees Ada read his message (✓✓)')
  assert.match((await call('POST', 'dm-send', { id, files: [{ name: 'x.pdf', type: 'application/pdf', data: 'JVBERi0=' }] }, T.ada)).j.error, /Only photos/)
  assert.match((await call('POST', 'dm-send', { id, body: 'Send deposit first and pay outside Luda' }, T.ada)).j.error, /./)
  assert.match((await call('POST', 'dm-send', { id }, T.ada)).j.error, /Type a message/)
  assert.equal((await call('POST', 'dm-delete', { messageId: first.id }, T.ada)).status, 403, "can't delete someone else's message")
  assert.equal((await call('POST', 'dm-delete', { messageId: mine.id }, T.ada)).status, 200)
  assert.equal((await call('GET', `dm?id=${id}`, undefined, T.kwame)).j.messages.at(-1).deleted, true)
  assert.equal((await call('GET', `dm?id=${id}`, undefined, T.tolu)).status, 403, 'strangers cannot read it')
})

test('block stops messages both ways; report reaches Luda HQ', async () => {
  const id = (await call('POST', 'dm-start', { to: 'ada' }, T.kwame)).j.id
  const msg = (await call('GET', `dm?id=${id}`, undefined, T.ada)).j.messages[0]
  assert.equal((await call('POST', 'chat-report', { kind: 'dm', messageId: msg.id, reason: 'Asked for money first' }, T.ada)).status, 200)
  assert.equal((await call('GET', 'admin-chat-reports', undefined, T.ada)).status, 404)
  const reps = (await call('GET', 'admin-chat-reports', undefined, T.boss)).j.reports
  assert.equal(reps[0].target, 'kwame'); assert.equal(reps[0].reason, 'Asked for money first')
  assert.equal((await call('POST', 'admin-chat-report', { id: reps[0].id, remove: true }, T.boss)).status, 200)
  assert.equal((await call('GET', `dm?id=${id}`, undefined, T.ada)).j.messages[0].deleted, true)
  assert.equal((await call('POST', 'dm-block', { username: 'kwame' }, T.ada)).status, 200)
  assert.match((await call('POST', 'dm-send', { id, body: 'hello?' }, T.kwame)).j.error, /can't message/)
  assert.match((await call('POST', 'dm-send', { id, body: 'hello?' }, T.ada)).j.error, /can't message/)
  assert.equal((await call('GET', `dm?id=${id}`, undefined, T.kwame)).j.blockedMe, true)
  await call('POST', 'dm-block', { username: 'kwame', block: false }, T.ada)
  assert.equal((await call('POST', 'dm-send', { id, body: 'sorry, all good' }, T.kwame)).status, 200)
})

test('group chat: photos, replies, read ticks, members and online count', async () => {
  await q(`update profiles set kyc_status='verified' where username='femi'`)
  const g = (await call('POST', 'group-create', { name: 'Naija in Lefkoşa', about: 'Hi all' }, T.femi)).j.group
  await call('POST', 'group-join', { id: g.id }, T.tolu)
  const a = (await call('POST', 'group-send', { id: g.id, body: 'Welcome!' }, T.femi)).j.message
  assert.equal((await call('POST', 'group-send', { id: g.id, body: 'Thanks', replyTo: a.id, files: [PHOTO] }, T.tolu)).status, 200)
  const r = (await call('GET', `group-messages?id=${g.id}`, undefined, T.femi)).j
  assert.equal(r.messages.length, 2); assert.equal(r.messages[1].reply.id, a.id); assert.equal(r.messages[1].photos.length, 1)
  assert.ok(r.readUpTo >= a.id, 'someone read the group message')
  assert.ok(r.online >= 1)
  const mem = (await call('GET', `group-members?id=${g.id}`, undefined, T.tolu)).j.members
  assert.equal(mem.length, 2); assert.equal(mem[0].role, 'owner')
  assert.equal((await call('POST', 'chat-report', { kind: 'group', messageId: a.id, reason: 'spam' }, T.tolu)).status, 200)
  assert.equal((await call('GET', `group-members?id=${g.id}`, undefined, T.ada)).status, 403)
})
