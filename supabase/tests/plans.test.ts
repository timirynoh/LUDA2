// v1.39.0: mobile and home-internet plans with real prices. Staff keep the list in Luda HQ; a person picks a plan and the
// server takes the price from the list (never from the app). Plans bought in a shop are promised by the next working day.
import assert from 'node:assert/strict'
import { before, test } from 'node:test'
import { handleApi, handleWebhook, storeEta, type Deps } from '../functions/_shared/handlers.ts'
import { ENV, fakeWorld, makeDb, sign } from './harness.ts'

let d: Deps, q: Awaited<ReturnType<typeof makeDb>>['q'], world: ReturnType<typeof fakeWorld>['world']
const env: any = { ...ENV, WALLET_ENABLED: undefined, ESCROW_ENABLED: undefined, ADMIN_EMAILS: 'boss@x.com' }
let ipN = 0
async function call(method: string, route: string, body?: unknown, token?: string) {
  const r = await handleApi(new Request(`https://proj.supabase.co/functions/v1/api/${route}`, {
    method, body: body ? JSON.stringify(body) : undefined,
    headers: { origin: 'https://luda.test', 'x-forwarded-for': `10.39.${Math.floor(++ipN / 250)}.${ipN % 250}`, ...(token ? { authorization: `Bearer ${token}` } : {}) },
  }), env, d)
  return { status: r.status, j: (await r.json()) as any }
}
const T: Record<string, string> = {}
const pay = async (ref: string) => { world.charges.set(ref, { status: 'success' }); const raw = JSON.stringify({ event: 'charge.success', data: { reference: ref } }); return handleWebhook(new Request('https://x/pay-webhook', { method: 'POST', body: raw, headers: { 'x-paystack-signature': sign.paystack(raw) } }), env, d) }

before(async () => {
  const m = await makeDb(); q = m.q
  const fw = fakeWorld(m.q); world = fw.world
  d = { db: m.db, fetch: fw.f, now: () => new Date() }
  for (const [u, name] of [['ada', 'Ada Okafor'], ['boss', 'Luda Boss'], ['kim', 'Kim Staff']]) {
    T[u] = (await call('POST', 'signup', { email: `${u}@x.com`, username: u, fullName: name, password: 'Lefkosa2026!' })).j.session.access_token
    await call('POST', 'pin', { pin: '4826' }, T[u])
  }
})

test('the seeded list shows only checked plans; Vodafone mobile and home internet are there', async () => {
  const plans = (await call('GET', 'plans')).j.plans
  assert.ok(plans.length > 20)
  assert.ok(plans.every((p: any) => p.priceMinor > 0 && ['online', 'store'].includes(p.buy)))
  const cool = plans.find((p: any) => p.name === 'Super Cool Uni - Midi')
  assert.equal(cool.priceMinor, 1559_00); assert.equal(cool.buy, 'store'); assert.equal(cool.operator, 'telsim')
  assert.ok(plans.some((p: any) => p.category === 'home' && p.operator === 'telsim'))
  assert.ok(!plans.some((p: any) => p.name === 'Super Cool Large'), 'plans waiting for a check stay hidden')
  assert.ok(!plans.some((p: any) => p.operator === 'turkcell'), 'Turkcell starts off until staff check it')
})

test('checkout takes the price from the plan, not from the app; shop plans get next-working-day timing', async () => {
  const plan = (await call('GET', 'plans')).j.plans.find((p: any) => p.name === 'Super Cool Uni - Midi')
  const body = { kind: 'bill', type: 'phone', biller: 'telsim', provider: 'Vodafone Telsim', account: '05421112233', amountMinor: 10_00, planId: plan.id, plan: { price_minor: 100, name: 'fake' }, confirmed: true, details: {} }
  const quote = (await call('POST', 'checkout', { ...body, quote: true }, T.ada)).j
  assert.equal(quote.totalTry, 1559_00 + 20_00, 'plan price + bill fee (₺20 above ₺1,000); the app amount is ignored')
  assert.match((await call('POST', 'checkout', { ...body, biller: 'turkcell', quote: true }, T.ada)).j.error, /not for this bill/)
  assert.match((await call('POST', 'checkout', { ...body, type: 'internet', quote: true }, T.ada)).j.error, /not for this bill/)
  const o = (await call('POST', 'checkout', { ...body, pin: '4826' }, T.ada)).j
  await pay(o.reference)
  const [bill] = await q(`select amount_minor, details, eta_at from bills order by created_at desc limit 1`)
  assert.equal(Number(bill.amount_minor), 1559_00)
  assert.equal(bill.details.plan, 'Super Cool Uni - Midi'); assert.equal(bill.details.buy, 'In a shop')
  assert.ok(Date.parse(bill.eta_at) - Date.now() > 3 * 3600_000, 'not the 2-hour promise')
})

test('home internet plan sets the company from the plan', async () => {
  const plan = (await call('GET', 'plans')).j.plans.find((p: any) => p.category === 'home' && p.buy === 'online')
  const quote = (await call('POST', 'checkout', { kind: 'bill', type: 'internet', biller: 'fiber', provider: 'Anything', account: 'CUST-1234', amountMinor: 50_00, planId: plan.id, confirmed: true, details: { isp: 'x' }, quote: true }, T.ada)).j
  assert.equal(quote.totalTry - quote.feeTry, plan.priceMinor)
  assert.match(quote.label, /Vodafone Telsim/)
})

test('staff edit plans in Luda HQ: content:edit saves, content:full deletes, users cannot', async () => {
  assert.equal((await call('GET', 'admin-plans', undefined, T.ada)).status, 404)
  await call('POST', 'admin-staff-set', { email: 'kim@x.com', roles: { content: 'edit' }, pin: '4826' }, T.boss)
  assert.match((await call('POST', 'admin-plan-save', { plan: { operator: 'extend', category: 'mobile', name: 'X', priceMinor: 100_00 } }, T.kim)).j.error, /only Turkcell or Vodafone/)
  const saved = (await call('POST', 'admin-plan-save', { plan: { operator: 'turkcell', category: 'mobile', kind: 'Prepaid package', name: 'Test 20 GB', data: '20 GB', priceMinor: 500_00, buy: 'online' } }, T.kim)).j.plan
  assert.ok((await call('GET', 'plans')).j.plans.some((p: any) => p.id === saved.id && p.priceMinor === 500_00))
  await call('POST', 'admin-plan-save', { plan: { ...saved, priceMinor: 550_00, active: false } }, T.kim)
  assert.ok(!(await call('GET', 'plans')).j.plans.some((p: any) => p.id === saved.id), 'switched off')
  assert.equal((await call('POST', 'admin-plan-delete', { id: saved.id }, T.kim)).status, 403, 'deleting needs full')
  assert.equal((await call('POST', 'admin-plan-delete', { id: saved.id }, T.boss)).status, 200)
})

test('shop plans: next working day by 19:00 Cyprus time, never a Sunday', () => {
  const sat = storeEta(new Date('2026-12-05T10:00:00Z')) // Saturday → Monday (Sunday skipped)
  assert.equal(sat.toISOString(), '2026-12-07T17:00:00.000Z')
  const mon = storeEta(new Date('2026-12-07T10:00:00Z'))
  assert.equal(mon.toISOString(), '2026-12-08T17:00:00.000Z')
})
