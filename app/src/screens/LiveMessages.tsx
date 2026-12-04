// Private messages (v1.42.0). One conversation per pair of people; only ID-verified people can START one (anyone can
// reply). A conversation opened from a listing shows that listing pinned at the top. Block and report from the info sheet.
import { BadgeCheck, ChevronLeft, Flag, MoreVertical, ShieldBan, UserRound } from 'lucide-react'
import { useCallback, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ChatRoom, PersonAvatar, REPORT_REASONS, type ChatMsg } from '../components/ChatRoom'
import { errMsg } from '../components/LiveMoney'
import { Presence, presenceOf } from '../components/Presence'
import { Sheet } from '../components/ui'
import { api } from '../lib/live'

export interface DmAbout { kind?: string; id?: string; title?: string; price?: string; photo?: string }
interface DmView {
  id: string; about: DmAbout | null; messages: ChatMsg[]; otherRead: number; with: string; name: string | null; verified: boolean
  lastSeen: string | null; blockedByMe: boolean; blockedMe: boolean
}
const ABOUT_LINK: Record<string, string> = { market: '/market', housing: '/housing', job: '/jobs', service: '/services', event: '/community', promo: '/promos', flash: '/flash' }

export default function LiveMessages() {
  const { id = '' } = useParams()
  const nav = useNavigate()
  const [v, setV] = useState<Omit<DmView, 'messages'> | null>(null)
  const [info, setInfo] = useState(false)
  const [report, setReport] = useState<ChatMsg | 'user' | null>(null)
  const [err, setErr] = useState('')

  const load = useCallback(async (after: number) => {
    const r = await api<DmView>('GET', `dm?id=${id}&after=${after}`)
    const { messages, ...rest } = r
    setV(rest)
    return { messages: messages.map((m) => ({ ...m, by: m.mine ? undefined : r.with, reply: m.reply ? { ...m.reply, by: m.reply.mine ? undefined : r.with } : null })), readUpTo: r.otherRead ?? 0 }
  }, [id])
  const block = async (on: boolean) => {
    if (!v) return
    try { await api('POST', 'dm-block', { username: v.with, block: on }); setV({ ...v, blockedByMe: on }); setInfo(false) } catch (e) { setErr(errMsg(e)) }
  }

  const name = v ? v.name || `@${v.with}` : ''
  const online = presenceOf(v?.lastSeen).online
  const header = (
    <div className="flex items-center gap-2">
      <button onClick={() => (history.length > 1 ? nav(-1) : nav('/chats'))} className="grid size-10 place-items-center rounded-xl hover:bg-fg/5 rtl:rotate-180" aria-label="Back"><ChevronLeft size={22} /></button>
      {v ? <button className="flex min-w-0 flex-1 items-center gap-3 text-start" onClick={() => setInfo(true)}>
        <PersonAvatar id={v.with} name={name} size="size-10" text="text-sm" online={online} />
        <div className="min-w-0"><p className="flex items-center gap-1 truncate font-bold leading-tight">{name}{v.verified && <BadgeCheck size={15} className="shrink-0 text-mint-300" />}</p>
          {v.blockedByMe ? <p className="text-[11px] text-rose-300">Blocked</p> : <Presence at={v.lastSeen} />}</div>
      </button> : <div className="h-10 flex-1 animate-pulse rounded-xl bg-fg/[0.04]" />}
      <button onClick={() => setInfo(true)} className="grid size-10 place-items-center rounded-xl hover:bg-fg/5" aria-label="More"><MoreVertical size={20} /></button>
    </div>
  )
  const a = v?.about
  const pinned = a?.title ? (
    <Link to={ABOUT_LINK[a.kind ?? ''] ?? '/'} className="z-10 flex items-center gap-3 border-b border-fg/10 bg-ink-900/70 px-4 py-2 backdrop-blur-xl">
      {a.photo ? <img src={a.photo} alt="" className="size-10 shrink-0 rounded-xl object-cover" /> : <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-fg/[0.06] text-lg">🏷️</span>}
      <div className="min-w-0 flex-1"><p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">About this post</p><p className="truncate text-sm font-semibold">{a.title}</p></div>
      {a.price && <span className="shrink-0 rounded-full bg-mint-400/15 px-2.5 py-1 text-xs font-bold text-mint-200">{a.price}</span>}
    </Link>
  ) : null
  const footer = v?.blockedByMe ? (
    <div className="border-t border-fg/10 bg-ink-900/90 px-4 pt-3 pb-[max(0.9rem,env(safe-area-inset-bottom))] text-center text-sm text-slate-300">
      You blocked {name}. <button className="font-semibold text-mint-300" onClick={() => void block(false)}>Unblock</button>
    </div>
  ) : v?.blockedMe ? (
    <div className="border-t border-fg/10 bg-ink-900/90 px-4 pt-3 pb-[max(0.9rem,env(safe-area-inset-bottom))] text-center text-sm text-slate-400">You can’t reply to this conversation.</div>
  ) : undefined

  return (
    <>
      <ChatRoom load={load} header={header} pinned={pinned} footer={footer}
        send={async (m) => { await api('POST', 'dm-send', { id, ...m }) }}
        onDelete={async (m) => { await api('POST', 'dm-delete', { messageId: m.id }) }}
        canDelete={(m) => m.mine && !m.deleted}
        onReport={(m) => setReport(m)}
        empty={<div className="mx-auto mt-14 flex max-w-xs flex-col items-center gap-2 text-center">
          {v && <PersonAvatar id={v.with} name={name} size="size-16" text="text-xl" />}
          <p className="font-bold">{name}</p>
          <p className="text-sm text-slate-400">Say hi 👋 Keep the chat in Luda. Never pay before you see the item or the work.</p>
        </div>} />
      {info && v && (
        <Sheet open onClose={() => setInfo(false)} title={name}>
          <div className="flex flex-col gap-3 pb-4">
            <div className="flex items-center gap-3"><PersonAvatar id={v.with} name={name} size="size-16" text="text-xl" online={online} />
              <div><p className="flex items-center gap-1 font-bold">@{v.with}{v.verified && <BadgeCheck size={15} className="text-mint-300" />}</p>
                <p className="text-xs text-slate-400">{v.verified ? 'ID verified by Luda' : 'ID not verified yet'}</p><Presence at={v.lastSeen} /></div></div>
            <Link to={`/u/${v.with}`} className="btn-ghost py-3 text-sm"><UserRound size={16} /> View profile & reviews</Link>
            <div className="rounded-2xl bg-fg/[0.04] p-3 text-xs text-slate-300">
              <p className="mb-1 font-semibold text-slate-200">Stay safe</p>
              <p>✓ Meet in a public place and see the item before you pay.</p><p>✓ Never send money first to someone you don’t know.</p><p>✓ Luda will never ask for your PIN or code in a chat.</p>
            </div>
            {err && <p className="rounded-xl bg-rose-500/10 p-2 text-xs text-rose-200">{err}</p>}
            <button className="btn-ghost py-3 text-sm text-amber-200" onClick={() => { setInfo(false); setReport('user') }}><Flag size={15} /> Report {name}</button>
            <button className="btn-ghost py-3 text-sm text-rose-300" onClick={() => void block(!v.blockedByMe)}><ShieldBan size={15} /> {v.blockedByMe ? 'Unblock' : 'Block'} {name}</button>
          </div>
        </Sheet>
      )}
      {report && v && <ReportSheet kind="dm" msg={report === 'user' ? null : report} username={v.with} onClose={() => setReport(null)} onBlock={!v.blockedByMe ? () => void block(true) : undefined} />}
    </>
  )
}

/** Report a message (private or group) or a person. The Luda team sees it in Luda HQ → Content. */
export function ReportSheet({ kind, msg, username, onClose, onBlock }: { kind: 'dm' | 'group'; msg: ChatMsg | null; username?: string; onClose: () => void; onBlock?: () => void }) {
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [err, setErr] = useState('')
  const go = async () => {
    setBusy(true); setErr('')
    try {
      await api('POST', 'chat-report', msg ? { kind, messageId: msg.id, reason } : { kind: 'user', username, reason })
      setDone(true)
    } catch (e) { setErr(errMsg(e)) } finally { setBusy(false) }
  }
  return (
    <Sheet open onClose={onClose} title={msg ? 'Report this message' : `Report @${username}`}>
      {done ? (
        <div className="flex flex-col items-center gap-3 pb-6 text-center">
          <span className="text-4xl">🛡️</span><p className="font-bold">Thanks, the Luda team will look at it.</p>
          <p className="text-sm text-slate-400">We check every report. Scammers lose their account.</p>
          {onBlock && <button className="btn-ghost w-full py-3 text-sm text-rose-300" onClick={() => { onBlock(); onClose() }}><ShieldBan size={15} /> Also block this person</button>}
          <button className="btn-primary w-full py-3" onClick={onClose}>Done</button>
        </div>
      ) : (
        <div className="flex flex-col gap-2 pb-4">
          {msg?.body && <p className="rounded-2xl bg-fg/[0.04] p-3 text-sm text-slate-300">“{msg.body.slice(0, 160)}”</p>}
          <p className="text-xs text-slate-400">What’s wrong?</p>
          <div className="flex flex-wrap gap-2">{REPORT_REASONS.map((r) => <button key={r} onClick={() => setReason(r)} className={`chip py-2 ${reason === r ? 'bg-mint-400/20 text-mint-100 ring-1 ring-mint-400/50' : 'bg-fg/[0.05] text-slate-300'}`}>{r}</button>)}</div>
          {err && <p className="rounded-xl bg-rose-500/10 p-2 text-xs text-rose-200">{err}</p>}
          <button className="btn-primary mt-2 py-3.5" disabled={!reason || busy} onClick={() => void go()}><Flag size={16} /> {busy ? 'Sending…' : 'Send report'}</button>
        </div>
      )}
    </Sheet>
  )
}
