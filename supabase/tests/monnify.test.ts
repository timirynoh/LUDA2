// v1.40.0: Monnify takes Naira payments at checkout (Paystack refused to register Luda). Same order flow as Paystack:
// price on the server → Monnify's hosted page → signed webhook → re-check with Monnify → deliver once → refund at Monnify.
import assert from 'node:assert/strict'
import { before, test } from 'node:test'
import { handleApi, handleWebhook, type Deps } from '../functions/_shared/handlers.ts'
import { ENV, fakeWorld, makeDb, sign } from './harness.ts'

let d: Deps, q: Awaited<ReturnType<typeof makeDb>>['q'], world: ReturnType<typeof fakeWorld>['world']
const env: any = { ...ENV, WALLET_ENABLED: undefined, ESCROW_ENABLED: undefined, ADMIN_EMAILS: 'boss@x.com', MONNIFY_API_KEY: 'MK_TEST', MONNIFY_SECRET_KEY: 'mnfy_secret', MONNIFY_CONTRACT_CODE: '1234567890' }
let ipN = 0
async function call(method: string, route: string, body?: unknown, token?: string) {
  const r = await handleApi(new Request(`https://proj.supabase.co/functions/v1/api/${route}`, {
    method, body: body ? JSON.stringify(body) : undefined,
    headers: { origin: 'https://luda.test', 'x-forwarded-for': `10.40.${Math.floor(++ipN / 250)}.${ipN % 250}`, ...(token ? { authorization: `Bearer ${token}` } : {}) },
  }), env, d)
  return { status: r.status, j: (await r.json()) as any }
}
const hook = (raw: string, sig: string) => handleWebhook(new Request('https://x/pay-webhook', { method: 'POST', body: raw, headers: { 'monnify-signature': sig } }), env, d)
const T: Record<string, string> = {}
const BILL = { kind: 'bill', type: 'electricity', provider: 'KIB-TEK', account: '2041187733', amountMinor: 480_00, confirmed: true, details: { name: 'Ada Okafor', district: 'Girne' } }

before(async () => {
  const m = await makeDb(); q = m.q
  const fw = fakeWorld(m.q); world = fw.world
  d = { db: m.db, fetch: fw.f, now: () => new Date() }
  for (const [u, name] of [['ada', 'Ada Okafor'], ['boss', 'Luda Boss']]) {
    T[u] = (await call('POST', 'signup', { email: `${u}@x.com`, username: u, fullName: name, password: 'Lefkosa2026!' })).j.session.access_token
    await call('POST', 'pin', { pin: '4826' }, T[u])
  }
})

test('Monnify is offered first for Naira once its three keys are set', async () => {
  assert.deepEqual((await call('GET', 'config')).j.providers.slice(0, 1), ['monnify'])
  assert.ok(!(await handleApi(new Request('https://proj.supabase.co/functions/v1/api/config', { headers: { origin: 'https://luda.test' } }), { ...env, MONNIFY_CONTRACT_CODE: undefined }, d).then((r) => r.json()) as any).providers.includes('monnify'))
})

test('bill paid with Monnify: hosted page, signed webhook, delivered once, refunded at Monnify', async () => {
  const quote = (await call('POST', 'checkout', { ...BILL, payWith: 'monnify', currency: 'NGN', quote: true }, T.ada)).j
  assert.equal(quote.totalTry, 490_00); assert.equal(quote.provider, 'monnify')
  assert.match((await call('POST', 'checkout', { ...BILL, payWith: 'monnify', currency: 'GHS', pin: '4826' }, T.ada)).j.error, /Flutterwave/, 'Monnify is Naira only')
  const o = (await call('POST', 'checkout', { ...BILL, payWith: 'monnify', currency: 'NGN', pin: '4826' }, T.ada)).j
  assert.match(o.checkoutUrl, /monnify\.com\/checkout\//)
  assert.equal(world.monnifyInit!.customerName, 'Ada Okafor'); assert.equal(world.monnifyInit!.contractCode, '1234567890')
  assert.equal(Math.round(world.monnifyInit!.amount * 100), o.chargeMinor, 'Monnify gets naira, not kobo')

  const raw = JSON.stringify({ eventType: 'SUCCESSFUL_TRANSACTION', eventData: { paymentReference: o.reference, transactionReference: 'MNFY|' + o.reference, paymentStatus: 'PAID', amountPaid: o.chargeMinor / 100 } })
  assert.equal((await hook(raw, 'deadbeef')).status, 401, 'a wrong signature is refused')
  assert.equal((await call('GET', `order?ref=${o.reference}`, undefined, T.ada)).j.status, 'pending')
  assert.equal((await hook(raw, sign.monnify(raw))).status, 200, 'not paid at Monnify yet: nothing delivered')
  assert.equal((await call('GET', `order?ref=${o.reference}`, undefined, T.ada)).j.status, 'pending', 'the webhook alone is never trusted')
  world.charges.set(o.reference, { status: 'success' })
  await hook(raw, sign.monnify(raw)); await hook(raw, sign.monnify(raw))
  const r = (await call('GET', `order?ref=${o.reference}`, undefined, T.ada)).j
  assert.equal(r.status, 'paid'); assert.ok(r.result.billId)
  assert.equal((await q(`select count(*)::int n from bills`))[0].n, 1, 'delivered exactly once')
  assert.equal((await q(`select provider_tx_id from payments where reference=$1`, [o.reference]))[0].provider_tx_id, 'MNFY|' + o.reference)

  assert.equal((await call('POST', 'admin-bill', { billId: r.result.billId, paid: false, note: 'KIB-TEK site is down for this meter', pin: '4826' }, T.boss)).status, 200)
  assert.equal(world.refunds.at(-1)!.provider, 'monnify'); assert.equal(world.refunds.at(-1)!.tx, 'MNFY|' + o.reference)
  assert.equal(Math.round(world.monnifyRefund!.refundAmount * 100), o.chargeMinor, 'the full amount goes back')
  assert.equal((await call('GET', 'orders', undefined, T.ada)).j.orders.find((x: any) => x.reference === o.reference).refund, 'refunded')
  assert.ok(world.monnifyLogins <= 2, 'the sign-in token is reused')
})
