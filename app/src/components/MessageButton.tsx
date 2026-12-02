// 'Message' button (v1.42.0, owner: it replaces WhatsApp on listings). Opens — or creates — the private chat with the
// person, with the listing pinned at the top. Starting a new conversation needs a verified ID; replying never does.
import { Loader2, Lock, MessageCircle } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { KYC_LINK } from '../config'
import { api, ApiError } from '../lib/live'
import { errMsg } from './LiveMoney'

export function MessageButton({ to, market, post, label = 'Message', className = 'btn-primary py-3.5' }: {
  /** Username to message (profiles). */
  to?: string
  /** Market item id: the server finds the seller. */
  market?: string
  /** Community post id: the server finds the author. */
  post?: string
  label?: string
  className?: string
}) {
  const nav = useNavigate()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [needKyc, setNeedKyc] = useState(false)
  const go = async () => {
    setBusy(true); setErr(''); setNeedKyc(false)
    try {
      const r = await api<{ id: string }>('POST', 'dm-start', market ? { market } : post ? { post } : { to })
      nav(`/messages/${r.id}`)
    } catch (e) {
      if (e instanceof ApiError && e.status === 403 && /verify/i.test(e.message)) setNeedKyc(true)
      else setErr(errMsg(e))
    } finally { setBusy(false) }
  }
  return (
    <div className="flex flex-col gap-2">
      <button className={className} disabled={busy} onClick={() => void go()}>{busy ? <Loader2 size={17} className="animate-spin" /> : <MessageCircle size={17} />} {label}</button>
      {needKyc && (
        <div className="rounded-2xl border border-mint-400/25 bg-mint-400/[0.07] p-3 text-sm">
          <p className="font-semibold">Verify your ID to message</p>
          <p className="mt-0.5 text-xs text-slate-400">Only people with a verified ID can start a conversation. It keeps scammers out of Luda. It takes about 2 minutes.</p>
          <Link to={KYC_LINK} className="btn-primary mt-2 py-2.5 text-sm"><Lock size={14} /> Verify my ID</Link>
        </div>
      )}
      {err && <p className="rounded-xl bg-rose-500/10 px-3 py-2 text-xs text-rose-200">{err}</p>}
    </div>
  )
}
