// Paystack, Flutterwave and Monnify (v1.40.0): start a checkout, verify a payment, refund, check webhook signatures.
// Runtime-agnostic (Web Crypto + fetch) so it runs on Supabase Edge (Deno) and in Node tests.

export type Provider = 'paystack' | 'flutterwave' | 'monnify'
export type Fetch = typeof fetch

export interface Keys {
  PAYSTACK_SECRET_KEY?: string
  FLW_SECRET_KEY?: string
  FLW_SECRET_HASH?: string // the "secret hash" you set in the Flutterwave dashboard (webhooks)
  MONNIFY_API_KEY?: string
  MONNIFY_SECRET_KEY?: string // also signs Monnify's webhooks (monnify-signature)
  MONNIFY_CONTRACT_CODE?: string
  MONNIFY_BASE_URL?: string // https://api.monnify.com (live, default) or https://sandbox.monnify.com
}

export interface InitArgs { reference: string; amountMinor: number; currency: string; email: string; name?: string; callbackUrl: string; title: string; meta: Record<string, unknown>; paymentOptions?: string }
export interface Verified { ok: boolean; status: string; amountMinor: number; currency: string; reference: string; providerTxId: string }

const PAYSTACK = 'https://api.paystack.co'
const FLW = 'https://api.flutterwave.com/v3'

const monnifyBase = (k: Keys) => (k.MONNIFY_BASE_URL || 'https://api.monnify.com').replace(/\/+$/, '')
let monnifyToken: { key: string; token: string; until: number } | null = null
/** Monnify uses a short-lived bearer token from POST /api/v1/auth/login (Basic apiKey:secretKey). Cached until shortly before it expires. */
async function monnifyAuth(k: Keys, f: Fetch) {
  const id = `${monnifyBase(k)}|${need(k.MONNIFY_API_KEY, 'MONNIFY_API_KEY')}`
  if (monnifyToken && monnifyToken.key === id && monnifyToken.until > Date.now()) return monnifyToken.token
  const res = await f(`${monnifyBase(k)}/api/v1/auth/login`, {
    method: 'POST', headers: { authorization: `Basic ${btoa(`${k.MONNIFY_API_KEY}:${need(k.MONNIFY_SECRET_KEY, 'MONNIFY_SECRET_KEY')}`)}` }, signal: AbortSignal.timeout(15000),
  })
  const j = await res.json().catch(() => ({})) as Record<string, any>
  const token = j.responseBody?.accessToken
  if (!res.ok || !token) throw new Error(`Monnify sign-in failed (${res.status}): ${j.responseMessage ?? 'unknown'}`)
  monnifyToken = { key: id, token, until: Date.now() + Math.max(60, Number(j.responseBody.expiresIn ?? 3000) - 120) * 1000 }
  return token as string
}
/** A Monnify API call: JSON in, `responseBody` out; `requestSuccessful: false` is an error with Monnify's message. */
async function monnify(f: Fetch, k: Keys, path: string, init?: { method?: string; body?: unknown }) {
  const res = await f(`${monnifyBase(k)}${path}`, {
    method: init?.method ?? 'GET',
    headers: { authorization: `Bearer ${await monnifyAuth(k, f)}`, 'content-type': 'application/json' },
    body: init?.body ? JSON.stringify(init.body) : undefined,
    signal: AbortSignal.timeout(15000),
  })
  const j = await res.json().catch(() => ({})) as Record<string, any>
  if (!res.ok || j.requestSuccessful === false) throw new Error(`Monnify error ${res.status}: ${j.responseMessage ?? 'unknown'}`)
  return (j.responseBody ?? {}) as Record<string, any>
}
const naira = (minor: number) => Math.round(minor) / 100

function need(v: string | undefined, name: string) {
  if (!v) throw new Error(`${name} is not set on the server`)
  return v
}

async function call(f: Fetch, url: string, key: string, init?: { method?: string; body?: unknown }) {
  const res = await f(url, {
    method: init?.method ?? 'GET',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: init?.body ? JSON.stringify(init.body) : undefined,
    signal: AbortSignal.timeout(15000),
  })
  const json = await res.json().catch(() => ({})) as Record<string, any>
  if (!res.ok) throw new Error(`Provider error ${res.status}: ${json.message ?? 'unknown'}`)
  return json
}

/** Creates a hosted checkout and returns the URL to send the user to. Card details are typed on the provider's page, never in Luda. */
export async function initCheckout(p: Provider, a: InitArgs, k: Keys, f: Fetch = fetch): Promise<string> {
  if (p === 'monnify') {
    if (a.currency !== 'NGN') throw new Error('Monnify takes Naira only')
    const b = await monnify(f, k, '/api/v1/merchant/transactions/init-transaction', {
      method: 'POST',
      body: {
        amount: naira(a.amountMinor), customerName: (a.name || a.email.split('@')[0]).slice(0, 60), customerEmail: a.email, paymentReference: a.reference,
        paymentDescription: a.title, currencyCode: 'NGN', contractCode: need(k.MONNIFY_CONTRACT_CODE, 'MONNIFY_CONTRACT_CODE'), redirectUrl: a.callbackUrl,
        paymentMethods: ['CARD', 'ACCOUNT_TRANSFER', 'USSD'], metaData: a.meta,
      },
    })
    if (!b.checkoutUrl) throw new Error('Monnify did not return a checkout link')
    return String(b.checkoutUrl)
  }
  if (p === 'paystack') {
    const j = await call(f, `${PAYSTACK}/transaction/initialize`, need(k.PAYSTACK_SECRET_KEY, 'PAYSTACK_SECRET_KEY'), {
      method: 'POST',
      body: { email: a.email, amount: a.amountMinor, currency: a.currency, reference: a.reference, callback_url: a.callbackUrl, metadata: a.meta },
    })
    if (!j.data?.authorization_url) throw new Error('Paystack did not return a checkout link')
    return j.data.authorization_url
  }
  const j = await call(f, `${FLW}/payments`, need(k.FLW_SECRET_KEY, 'FLW_SECRET_KEY'), {
    method: 'POST',
    body: {
      tx_ref: a.reference, amount: a.amountMinor / 100, currency: a.currency, redirect_url: a.callbackUrl,
      customer: { email: a.email }, customizations: { title: a.title }, meta: a.meta,
      ...(a.paymentOptions ? { payment_options: a.paymentOptions } : {}),
    },
  })
  if (!j.data?.link) throw new Error('Flutterwave did not return a checkout link')
  return j.data.link
}

/** Asks the provider directly whether a payment succeeded. Never trust a redirect or webhook body alone. */
export async function verifyPayment(p: Provider, reference: string, k: Keys, f: Fetch = fetch): Promise<Verified> {
  if (p === 'monnify') {
    const b = await monnify(f, k, `/api/v2/merchant/transactions/query?paymentReference=${encodeURIComponent(reference)}`)
    const status = String(b.paymentStatus ?? 'unknown')
    // Monnify reports the amount the customer was asked for (`amount`) and what arrived (`amountPaid`); OVERPAID still delivers.
    return { ok: status === 'PAID' || status === 'OVERPAID', status, amountMinor: Math.round(Number(b.amountPaid ?? b.amount ?? 0) * 100), currency: String(b.currencyCode ?? b.currency ?? 'NGN'), reference: String(b.paymentReference ?? reference), providerTxId: String(b.transactionReference ?? '') }
  }
  if (p === 'paystack') {
    const j = await call(f, `${PAYSTACK}/transaction/verify/${encodeURIComponent(reference)}`, need(k.PAYSTACK_SECRET_KEY, 'PAYSTACK_SECRET_KEY'))
    const d = j.data ?? {}
    // If the merchant passes Paystack's fee to the customer, `amount` includes that fee; `requested_amount` is what we asked for.
    return { ok: d.status === 'success', status: String(d.status ?? 'unknown'), amountMinor: Number(d.requested_amount ?? d.amount ?? 0), currency: String(d.currency ?? ''), reference: String(d.reference ?? ''), providerTxId: String(d.id ?? '') }
  }
  const j = await call(f, `${FLW}/transactions/verify_by_reference?tx_ref=${encodeURIComponent(reference)}`, need(k.FLW_SECRET_KEY, 'FLW_SECRET_KEY'))
  const d = j.data ?? {}
  return { ok: d.status === 'successful', status: String(d.status ?? 'unknown'), amountMinor: Math.round(Number(d.amount ?? 0) * 100), currency: String(d.currency ?? ''), reference: String(d.tx_ref ?? ''), providerTxId: String(d.id ?? '') }
}

/**
 * Sends a payment back to the customer's card/bank (v1.34.0: Luda keeps no balances, so an order that can't be
 * delivered is refunded at the provider). Paystack: POST /refund {transaction}. Flutterwave: POST /transactions/:id/refund.
 * Returns true when the provider accepted the refund; throws with the provider's message otherwise.
 */
export async function refundPayment(p: Provider, a: { reference: string; providerTxId?: string | null; amountMinor?: number }, k: Keys, f: Fetch = fetch): Promise<boolean> {
  if (p === 'monnify') {
    if (!a.providerTxId) throw new Error('No Monnify transaction reference for this payment')
    if (!a.amountMinor) throw new Error('Monnify needs the amount to refund')
    await monnify(f, k, '/api/v1/refunds/initiate-refund', {
      method: 'POST',
      body: { transactionReference: a.providerTxId, refundReference: `rf-${a.reference}`.slice(0, 60), refundAmount: naira(a.amountMinor), refundReason: 'Service could not be delivered', customerNote: 'Luda refund' },
    })
    return true
  }
  if (p === 'paystack') {
    const j = await call(f, `${PAYSTACK}/refund`, need(k.PAYSTACK_SECRET_KEY, 'PAYSTACK_SECRET_KEY'), { method: 'POST', body: { transaction: a.providerTxId || a.reference, ...(a.amountMinor ? { amount: a.amountMinor } : {}) } })
    if (j.status === false) throw new Error(String(j.message ?? 'Paystack refused the refund'))
    return true
  }
  if (!a.providerTxId) throw new Error('No Flutterwave transaction id for this payment')
  const j = await call(f, `${FLW}/transactions/${encodeURIComponent(a.providerTxId)}/refund`, need(k.FLW_SECRET_KEY, 'FLW_SECRET_KEY'), { method: 'POST', body: a.amountMinor ? { amount: a.amountMinor / 100 } : {} })
  if (j.status && j.status !== 'success') throw new Error(String(j.message ?? 'Flutterwave refused the refund'))
  return true
}

const enc = new TextEncoder()
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('')
const b64 = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b)))

async function hmac(alg: 'SHA-512' | 'SHA-256', key: string, body: string) {
  const k = await crypto.subtle.importKey('raw', enc.encode(key), { name: 'HMAC', hash: alg }, false, ['sign'])
  return crypto.subtle.sign('HMAC', k, enc.encode(body))
}

/** Constant-time string comparison. */
export function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false
  let r = 0
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return r === 0
}

/**
 * Identifies which provider sent a webhook and checks its signature.
 * Paystack: `x-paystack-signature` = HMAC-SHA512(raw body, secret key), hex.
 * Flutterwave: `flutterwave-signature` = HMAC-SHA256(raw body, secret hash), base64 (v4),
 *              or the older `verif-hash` header = the secret hash itself (v3).
 * Monnify: `monnify-signature` = HMAC-SHA512(raw body, client secret key), hex.
 */
export async function checkWebhook(headers: Headers, raw: string, k: Keys): Promise<Provider | null> {
  const ms = headers.get('monnify-signature')
  if (ms && k.MONNIFY_SECRET_KEY) return safeEqual(hex(await hmac('SHA-512', k.MONNIFY_SECRET_KEY, raw)), ms.toLowerCase()) ? 'monnify' : null
  const ps = headers.get('x-paystack-signature')
  if (ps && k.PAYSTACK_SECRET_KEY) return safeEqual(hex(await hmac('SHA-512', k.PAYSTACK_SECRET_KEY, raw)), ps.toLowerCase()) ? 'paystack' : null
  const fs = headers.get('flutterwave-signature')
  if (fs && k.FLW_SECRET_HASH) return safeEqual(b64(await hmac('SHA-256', k.FLW_SECRET_HASH, raw)), fs) ? 'flutterwave' : null
  const vh = headers.get('verif-hash')
  if (vh && k.FLW_SECRET_HASH) return safeEqual(vh, k.FLW_SECRET_HASH) ? 'flutterwave' : null
  return null
}

/** What a (signature-checked) webhook is about: a deposit charge or a payout transfer, and our reference. */
export function webhookEvent(p: Provider, body: Record<string, any>): { type: 'charge' | 'transfer' | 'other'; ref: string } {
  const ev = String(body?.event ?? body?.['event.type'] ?? '')
  if (p === 'monnify') {
    // Only successful payments matter here; the server re-checks the payment with Monnify before delivering anything.
    if (body?.eventType === 'SUCCESSFUL_TRANSACTION') return { type: 'charge', ref: String(body.eventData?.paymentReference ?? '') }
    return { type: 'other', ref: '' }
  }
  if (p === 'paystack') {
    if (ev === 'charge.success') return { type: 'charge', ref: String(body.data?.reference ?? '') }
    if (ev.startsWith('transfer.')) return { type: 'transfer', ref: String(body.data?.reference ?? '') }
    return { type: 'other', ref: '' }
  }
  if (ev.startsWith('transfer') || String(body?.['event.type'] ?? '').toLowerCase() === 'transfer') return { type: 'transfer', ref: String(body?.data?.reference ?? '') }
  const ref = String(body?.data?.tx_ref ?? body?.txRef ?? '')
  return { type: ref ? 'charge' : 'other', ref }
}
