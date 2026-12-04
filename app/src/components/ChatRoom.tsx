// One modern chat room for private messages and group chats (v1.42.0, owner: 'the group chat looks like an old chat
// interface'). Bubbles grouped by sender, day separators, ✓ sent / ✓✓ read, photos (full-screen viewer), reply to a
// message (tap a message or swipe it right), delete/report menu, emoji picker, auto-growing composer, optimistic send
// and a '↓ New messages' button. Polls the server every 3 s while the app is open. The screens around it
// (LiveMessages = private, LiveChatRoom = group) supply the header, the data and the actions.
import { AnimatePresence, motion } from 'framer-motion'
import { BadgeCheck, Camera, ChevronDown, Clock3, CornerUpLeft, Flag, Loader2, RotateCcw, SendHorizontal, Smile, Trash2, X } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { errMsg } from './LiveMoney'
import { prepareFile, type Upload } from './LiveSupport'

export interface ChatReply { id: number; by?: string; body: string; photo: boolean; mine: boolean }
export interface ChatMsg {
  id: number; mine: boolean; by?: string; name?: string | null; verified?: boolean; body: string; photos: (string | null)[]
  deleted: boolean; at: string; reply?: ChatReply | null
  pending?: 'sending' | 'failed'; local?: Upload[]
}
export interface ChatPage { messages: ChatMsg[]; readUpTo: number }
export interface SendInput { body: string; files: { name: string; type: string; data: string }[]; replyTo: number | null }

const TINTS = ['from-emerald-400 to-teal-600', 'from-sky-400 to-indigo-600', 'from-fuchsia-400 to-rose-600', 'from-amber-400 to-orange-600', 'from-violet-400 to-purple-700', 'from-lime-400 to-green-600']
export const tintOf = (id: string) => TINTS[[...id].reduce((a, c) => a + c.charCodeAt(0), 0) % TINTS.length]
const initials = (name: string) => name.replace(/^@/, '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?'

/** A person's round avatar (initials on their colour) with an optional online dot. */
export function PersonAvatar({ id, name, size = 'size-12', text = 'text-base', online }: { id: string; name: string; size?: string; text?: string; online?: boolean }) {
  return (
    <span className={`relative grid ${size} shrink-0 place-items-center rounded-full bg-gradient-to-br ${tintOf(id)} ${text} font-bold text-white shadow-md shadow-black/20`}>
      {initials(name)}
      {online !== undefined && <span className={`absolute -end-0.5 -bottom-0.5 size-3.5 rounded-full border-2 border-ink-950 ${online ? 'bg-mint-400' : 'hidden'}`} />}
    </span>
  )
}

const EMOJIS = ['😀', '😂', '🤣', '😊', '😍', '🥰', '😎', '🤔', '😅', '😭', '😡', '🙄', '😴', '🤝🏾', '🙏🏾', '👍🏾', '👎🏾', '👏🏾', '💪🏾', '👋🏾', '✌🏾', '🔥', '💯', '🎉', '❤️', '💚', '✅', '❌', '⚠️', '📍', '🏠', '🚗', '📱', '💼', '🎓', '⛪', '🕌', '⚽', '🍲', '🇳🇬', '🇬🇭', '🇰🇪', '🇨🇲', '🇿🇼', '🇿🇲', '🇺🇬']
const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
const dayLabel = (iso: string) => {
  const d = new Date(iso), today = new Date(), y = new Date(Date.now() - 864e5)
  if (d.toDateString() === today.toDateString()) return 'Today'
  if (d.toDateString() === y.toDateString()) return 'Yesterday'
  return d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' })
}

export function ChatRoom({ load, send, onDelete, onReport, canDelete, header, pinned, footer, names = false, empty, pollMs = 3000 }: {
  /** Messages after this id (0 = the latest page). */
  load: (after: number) => Promise<ChatPage>
  send: (m: SendInput) => Promise<void>
  onDelete: (m: ChatMsg) => Promise<void>
  onReport: (m: ChatMsg) => void
  canDelete: (m: ChatMsg) => boolean
  header: ReactNode
  pinned?: ReactNode
  /** Replaces the composer (e.g. 'You blocked this person'). */
  footer?: ReactNode
  /** Group chats show the sender's name and avatar. */
  names?: boolean
  empty?: ReactNode
  pollMs?: number
}) {
  const [msgs, setMsgs] = useState<ChatMsg[] | null>(null)
  const [pending, setPending] = useState<ChatMsg[]>([])
  const [readUpTo, setReadUpTo] = useState(0)
  const [text, setText] = useState('')
  const [files, setFiles] = useState<Upload[]>([])
  const [reply, setReply] = useState<ChatMsg | null>(null)
  const [menu, setMenu] = useState<ChatMsg | null>(null)
  const [emoji, setEmoji] = useState(false)
  const [viewer, setViewer] = useState<string | null>(null)
  const [warn, setWarn] = useState('')
  const [fresh, setFresh] = useState(0)
  const [flash, setFlash] = useState<number | null>(null)
  const last = useRef(0)
  const list = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const atBottom = useRef(true)
  const loadRef = useRef(load)
  useEffect(() => { loadRef.current = load })

  const pull = useCallback(async (full = false) => {
    try {
      const r = await loadRef.current(full ? 0 : last.current)
      setReadUpTo(r.readUpTo ?? 0)
      setMsgs((old) => {
        if (!full && !r.messages.length && old) return old
        const m = new Map((full || !old ? [] : old).map((x) => [x.id, x]))
        for (const x of r.messages) m.set(x.id, x)
        const l = [...m.values()].sort((a, b) => a.id - b.id).slice(-400)
        const added = l.filter((x) => x.id > last.current && !x.mine).length
        if (last.current && added && !atBottom.current) setFresh((n) => n + added)
        last.current = l.at(-1)?.id ?? 0
        return l
      })
    } catch (e) { setMsgs((old) => old ?? []); setWarn(errMsg(e)) }
  }, [])
  useEffect(() => {
    void pull(true)
    const t = setInterval(() => { if (document.visibilityState === 'visible') void pull() }, pollMs)
    // a full refresh every 30 s picks up deleted messages and read ticks on older ones
    const full = setInterval(() => { if (document.visibilityState === 'visible') void pull(true) }, 30_000)
    const back = () => { if (document.visibilityState === 'visible') void pull() }
    document.addEventListener('visibilitychange', back)
    return () => { clearInterval(t); clearInterval(full); document.removeEventListener('visibilitychange', back) }
  }, [pull, pollMs])

  const all = [...(msgs ?? []), ...pending]
  const toBottom = (smooth = false) => { const el = list.current; if (el) el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' }); setFresh(0) }
  useLayoutEffect(() => { if (atBottom.current) toBottom() }, [all.length]) // eslint-disable-line react-hooks/exhaustive-deps
  const onScroll = () => {
    const el = list.current; if (!el) return
    atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
    if (atBottom.current && fresh) setFresh(0)
  }
  const grow = () => { const el = box.current; if (!el) return; el.style.height = 'auto'; el.style.height = `${Math.min(el.scrollHeight, 140)}px` }
  useEffect(grow, [text])

  const doSend = async (m: ChatMsg) => {
    setPending((p) => p.map((x) => (x.id === m.id ? { ...x, pending: 'sending' } : x)))
    try {
      await send({ body: m.body, files: (m.local ?? []).map(({ name, type, data }) => ({ name, type, data })), replyTo: m.reply?.id ?? null })
      atBottom.current = true
      await pull()
      setPending((p) => p.filter((x) => x.id !== m.id))
    } catch (e) {
      setWarn(errMsg(e))
      setPending((p) => p.map((x) => (x.id === m.id ? { ...x, pending: 'failed' } : x)))
    }
  }
  const submit = () => {
    const body = text.trim()
    if (!body && !files.length) return
    const m: ChatMsg = {
      id: Number.MAX_SAFE_INTEGER - Date.now() % 1e9, mine: true, body, photos: files.map((f) => f.preview ?? null), local: files, deleted: false,
      at: new Date().toISOString(), pending: 'sending',
      reply: reply ? { id: reply.id, by: reply.by, body: reply.body, photo: reply.photos.length > 0, mine: reply.mine } : null,
    }
    setPending((p) => [...p, m]); setText(''); setFiles([]); setReply(null); setEmoji(false); setWarn('')
    atBottom.current = true
    void doSend(m)
    box.current?.focus()
  }
  const addPhotos = async (fl: FileList | null) => {
    setWarn('')
    try {
      const next = [...files]
      for (const f of Array.from(fl ?? [])) { if (next.length >= 4) break; if (!f.type.startsWith('image/')) throw new Error('Only photos can be sent in chats'); next.push(await prepareFile(f)) }
      setFiles(next)
    } catch (e) { setWarn(errMsg(e)) }
  }
  const jump = (id: number) => {
    const el = list.current?.querySelector(`[data-msg="${id}"]`)
    if (!el) return
    el.scrollIntoView({ behavior: 'smooth', block: 'center' }); setFlash(id); setTimeout(() => setFlash(null), 1400)
  }
  const startReply = (m: ChatMsg) => { setMenu(null); setReply(m); box.current?.focus() }

  return (
    <div className="fixed inset-0 z-40 mx-auto flex max-w-app flex-col bg-ink-950 desk:inset-y-6 desk:overflow-hidden desk:rounded-[2.5rem] desk:border desk:border-fg/10">
      <div className="z-10 border-b border-fg/10 bg-ink-900/90 px-2 pt-[max(0.6rem,env(safe-area-inset-top))] pb-2.5 backdrop-blur-xl">{header}</div>
      {pinned}

      <div ref={list} onScroll={onScroll} className="chat-bg relative flex-1 overflow-y-auto overscroll-contain px-3 pt-3 pb-2" onClick={() => { setMenu(null); setEmoji(false) }}>
        {msgs === null ? <div className="grid h-full place-items-center"><Loader2 className="animate-spin text-slate-500" /></div>
          : all.length === 0 ? (empty ?? <p className="mt-16 text-center text-sm text-slate-400">No messages yet.<br />Say hi 👋</p>)
          : all.map((m, i) => {
            const prev = all[i - 1], next = all[i + 1]
            const sep = !prev || new Date(prev.at).toDateString() !== new Date(m.at).toDateString()
            const nextSep = !next || new Date(next.at).toDateString() !== new Date(m.at).toDateString()
            const who = (x?: ChatMsg) => (x ? (x.mine ? '__me' : x.by ?? '__them') : '')
            const first = sep || who(prev) !== who(m), lastRun = nextSep || who(next) !== who(m)
            const read = m.mine && !m.pending && m.id <= readUpTo
            const shownPhotos = m.photos.filter(Boolean) as string[]
            return (
              <div key={m.id} data-msg={m.id}>
                {sep && <div className="sticky top-0 z-[1] my-2 flex justify-center"><span className="rounded-full bg-ink-900/85 px-3 py-1 text-[11px] font-medium text-slate-300 shadow backdrop-blur">{dayLabel(m.at)}</span></div>}
                <div className={`flex items-end gap-1.5 ${m.mine ? 'justify-end' : ''} ${lastRun ? 'mb-2.5' : 'mb-0.5'}`}>
                  {names && !m.mine && <div className="w-8 shrink-0">{lastRun && <PersonAvatar id={m.by ?? '?'} name={m.name || m.by || '?'} size="size-8" text="text-[11px]" />}</div>}
                  <motion.div
                    initial={m.pending ? { opacity: 0, y: 10, scale: 0.97 } : false} animate={{ opacity: 1, y: 0, scale: 1 }}
                    drag={m.deleted || m.pending ? false : 'x'} dragConstraints={{ left: 0, right: 0 }} dragElastic={{ left: 0, right: 0.35 }} dragSnapToOrigin
                    onDragEnd={(_, info) => { if (info.offset.x > 55) startReply(m) }}
                    onClick={(e) => { e.stopPropagation(); if (!m.deleted && !m.pending) setMenu(menu?.id === m.id ? null : m) }}
                    className={`relative max-w-[80%] cursor-pointer px-3 py-1.5 text-start text-[15px] leading-snug shadow-sm transition-shadow
                      ${m.mine ? 'rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white' : 'rounded-2xl bg-ink-800 ring-1 ring-fg/[0.06]'}
                      ${lastRun ? (m.mine ? 'rounded-br-md' : 'rounded-bl-md') : ''} ${menu?.id === m.id || flash === m.id ? 'ring-2 ring-mint-300' : ''} ${m.pending === 'failed' ? 'opacity-70' : ''}`}>
                    {names && !m.mine && first && <span className={`mb-0.5 flex items-center gap-1 text-xs font-bold ${['text-mint-300', 'text-sky-300', 'text-amber-300', 'text-fuchsia-300', 'text-violet-300', 'text-lime-300'][[...(m.by ?? '')].reduce((a, c) => a + c.charCodeAt(0), 0) % 6]}`}>{m.name || m.by}{m.verified && <BadgeCheck size={12} />}</span>}
                    {m.reply && (
                      <button onClick={(e) => { e.stopPropagation(); jump(m.reply!.id) }} className={`mb-1 block w-full rounded-lg border-s-[3px] px-2 py-1 text-start text-xs ${m.mine ? 'border-white/70 bg-black/15 text-white/85' : 'border-mint-400 bg-fg/[0.06] text-slate-300'}`}>
                        <span className="block font-semibold">{m.reply.mine ? 'You' : m.reply.by ? `@${m.reply.by}` : 'Them'}</span>
                        <span className="line-clamp-2">{m.reply.body || (m.reply.photo ? '📷 Photo' : 'Message deleted')}</span>
                      </button>
                    )}
                    {m.deleted ? <span className={`italic ${m.mine ? 'text-white/70' : 'text-slate-400'}`}>🚫 Message deleted</span> : <>
                      {shownPhotos.length > 0 && (
                        <div className={`-mx-1.5 mb-1 mt-0.5 grid gap-0.5 overflow-hidden rounded-xl ${shownPhotos.length > 1 ? 'grid-cols-2' : ''}`}>
                          {shownPhotos.map((u, j) => <img key={j} src={u} alt="" loading="lazy" onClick={(e) => { e.stopPropagation(); if (!m.pending) setViewer(u) }} className={`w-full object-cover ${shownPhotos.length > 1 ? 'aspect-square' : 'max-h-72 min-h-24'}`} />)}
                        </div>
                      )}
                      {m.body && <span className="whitespace-pre-wrap break-words">{m.body}</span>}
                    </>}
                    <span className={`float-end ms-2 mt-1.5 inline-flex translate-y-0.5 items-center gap-0.5 text-[10px] ${m.mine ? 'text-white/75' : 'text-slate-500'}`}>
                      {time(m.at)}
                      {m.mine && (m.pending === 'sending' ? <Clock3 size={11} /> : m.pending === 'failed' ? null : <Ticks read={read} />)}
                    </span>
                  </motion.div>
                </div>
                {m.pending === 'failed' && <div className="-mt-1.5 mb-2 flex justify-end gap-2 text-[11px]"><span className="text-rose-300">Not sent.</span><button className="flex items-center gap-1 font-semibold text-mint-300" onClick={() => void doSend(m)}><RotateCcw size={11} /> Try again</button><button className="text-slate-400" onClick={() => setPending((p) => p.filter((x) => x.id !== m.id))}>Remove</button></div>}
                <AnimatePresence>
                  {menu?.id === m.id && (
                    <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className={`mb-2.5 flex gap-1.5 ${m.mine ? 'justify-end' : names ? 'ms-10' : ''}`} onClick={(e) => e.stopPropagation()}>
                      <button onClick={() => startReply(m)} className="chip bg-ink-800 py-1.5 ring-1 ring-fg/10"><CornerUpLeft size={13} /> Reply</button>
                      {canDelete(m) && <button onClick={() => { setMenu(null); void onDelete(m).then(() => pull(true)).catch((e) => setWarn(errMsg(e))) }} className="chip bg-rose-500/15 py-1.5 text-rose-200"><Trash2 size={13} /> Delete</button>}
                      {!m.mine && <button onClick={() => { setMenu(null); onReport(m) }} className="chip bg-ink-800 py-1.5 text-amber-200 ring-1 ring-fg/10"><Flag size={13} /> Report</button>}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            )
          })}
      </div>

      <AnimatePresence>
        {fresh > 0 && (
          <motion.button initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 10 }} onClick={() => toBottom(true)}
            className="absolute inset-x-0 bottom-28 z-20 mx-auto flex w-max items-center gap-1 rounded-full bg-mint-400 px-4 py-2 text-xs font-bold text-ink-950 shadow-lg">
            <ChevronDown size={14} /> {fresh === 1 ? '1 new message' : `${fresh} new messages`}
          </motion.button>
        )}
      </AnimatePresence>

      {footer ?? (
        <div className="z-10 border-t border-fg/10 bg-ink-900/90 px-2.5 pt-2 pb-[max(0.6rem,env(safe-area-inset-bottom))] backdrop-blur-xl">
          {warn && <p className="mb-2 flex items-start gap-2 rounded-xl bg-rose-500/10 px-3 py-2 text-xs text-rose-200"><span className="flex-1">{warn}</span><button onClick={() => setWarn('')} aria-label="Close"><X size={13} /></button></p>}
          {reply && (
            <div className="mb-2 flex items-center gap-2 rounded-xl border-s-[3px] border-mint-400 bg-fg/[0.05] px-3 py-1.5">
              <CornerUpLeft size={14} className="shrink-0 text-mint-300" />
              <div className="min-w-0 flex-1 text-xs"><p className="font-semibold text-mint-200">Replying to {reply.mine ? 'yourself' : reply.by ? `@${reply.by}` : 'them'}</p><p className="truncate text-slate-400">{reply.body || (reply.photos.length ? '📷 Photo' : '')}</p></div>
              <button onClick={() => setReply(null)} className="grid size-7 place-items-center rounded-full hover:bg-fg/10" aria-label="Cancel reply"><X size={14} /></button>
            </div>
          )}
          {files.length > 0 && (
            <div className="mb-2 flex gap-2 overflow-x-auto">
              {files.map((f, i) => (
                <div key={i} className="relative size-16 shrink-0 overflow-hidden rounded-xl bg-fg/5">
                  <img src={f.preview} alt="" className="size-full object-cover" />
                  <button className="absolute end-0.5 top-0.5 grid size-5 place-items-center rounded-full bg-black/60 text-white" aria-label="Remove" onClick={() => setFiles(files.filter((_, j) => j !== i))}><X size={12} /></button>
                </div>
              ))}
            </div>
          )}
          <AnimatePresence>
            {emoji && (
              <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
                <div className="mb-2 grid max-h-40 grid-cols-8 gap-0.5 overflow-y-auto rounded-2xl bg-fg/[0.04] p-1.5 tab:grid-cols-12">
                  {EMOJIS.map((e) => <button key={e} onClick={() => setText((t) => t + e)} className="grid aspect-square place-items-center rounded-lg text-xl active:bg-fg/10">{e}</button>)}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
          <div className="flex items-end gap-2">
            <div className="flex min-h-11 flex-1 items-end rounded-[1.4rem] bg-fg/[0.07] ring-1 ring-fg/10 focus-within:ring-mint-400/50">
              <button onClick={() => setEmoji((v) => !v)} className={`grid size-11 shrink-0 place-items-center ${emoji ? 'text-mint-300' : 'text-slate-400'}`} aria-label="Emoji"><Smile size={21} /></button>
              <textarea ref={box} rows={1} value={text} maxLength={1000} onChange={(e) => setText(e.target.value)} onFocus={() => setEmoji(false)}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && window.matchMedia('(pointer: fine)').matches) { e.preventDefault(); submit() } }}
                placeholder="Message" className="max-h-36 min-h-11 flex-1 resize-none bg-transparent py-2.5 text-[15px] outline-none placeholder:text-slate-500" />
              {files.length < 4 && <label className="grid size-11 shrink-0 cursor-pointer place-items-center text-slate-400" aria-label="Add a photo"><Camera size={20} />
                <input type="file" accept="image/*" multiple className="hidden" onChange={(e) => { void addPhotos(e.target.files); e.target.value = '' }} /></label>}
            </div>
            <motion.button whileTap={{ scale: 0.88 }} disabled={!text.trim() && !files.length} onClick={submit}
              className="grid size-11 shrink-0 place-items-center rounded-full bg-gradient-to-br from-mint-300 to-emerald-500 text-ink-950 shadow-lg shadow-emerald-500/20 transition disabled:opacity-35 rtl:-scale-x-100" aria-label="Send">
              <SendHorizontal size={19} />
            </motion.button>
          </div>
        </div>
      )}

      <AnimatePresence>
        {viewer && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[70] grid place-items-center bg-black/95 p-3" onClick={() => setViewer(null)}>
            <img src={viewer} alt="" className="max-h-full max-w-full rounded-lg object-contain" />
            <button className="absolute end-4 top-[max(1rem,env(safe-area-inset-top))] grid size-10 place-items-center rounded-full bg-white/10 text-white" aria-label="Close"><X size={20} /></button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

/** ✓ = delivered to Luda, ✓✓ (mint) = read. */
function Ticks({ read }: { read: boolean }) {
  return (
    <svg width="16" height="11" viewBox="0 0 16 11" className={read ? 'text-sky-200' : 'text-white/75'} aria-label={read ? 'Read' : 'Sent'}>
      <path d="M1 6l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      {read && <path d="M6.5 8.2L7.5 9l6-7" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />}
    </svg>
  )
}

/** A short 'why are you reporting this?' sheet body used by both chat screens. */
export const REPORT_REASONS = ['Scam or fraud', 'Asking to pay outside Luda', 'Insults or harassment', 'Spam', 'Fake item or fake post', 'Something else']
