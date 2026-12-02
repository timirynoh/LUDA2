// Live group chat room (v1.42.0: the same modern chat as private messages — photos, replies, read ticks, report).
// Only members can read and write; non-members see a 'Join' page.
import { BadgeCheck, ChevronLeft, Info, LogOut, ShieldCheck, Users } from 'lucide-react'
import { useCallback, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ChatRoom, PersonAvatar, type ChatMsg } from '../components/ChatRoom'
import { useApi } from '../components/LiveKit'
import { errMsg } from '../components/LiveMoney'
import { Presence } from '../components/Presence'
import { Sheet } from '../components/ui'
import { api } from '../lib/live'
import { GroupAvatar, type LiveGroup } from './LiveChats'
import { ReportSheet } from './LiveMessages'

interface Member { username: string; name: string | null; verified: boolean; lastSeen: string | null; role: string }

export default function LiveChatRoom() {
  const { id = '' } = useParams()
  const nav = useNavigate()
  const { data, reload } = useApi<{ groups: LiveGroup[]; official: boolean }>('groups')
  const g = data?.groups.find((x) => x.id === id)
  const [online, setOnline] = useState(0)
  const [info, setInfo] = useState(false)
  const [members, setMembers] = useState<Member[] | null>(null)
  const [report, setReport] = useState<ChatMsg | null>(null)
  const [warn, setWarn] = useState('')

  const load = useCallback(async (after: number) => {
    const r = await api<{ messages: ChatMsg[]; readUpTo: number; online: number }>('GET', `group-messages?id=${id}&after=${after}`)
    setOnline(r.online ?? 0)
    return r
  }, [id])
  const openInfo = () => { setInfo(true); api<{ members: Member[] }>('GET', `group-members?id=${id}`).then((r) => setMembers(r.members)).catch(() => setMembers([])) }

  if (!data) return <div className="fixed inset-0 z-40 grid place-items-center bg-ink-950 text-sm text-slate-400">Loading…</div>
  if (!g) return <div className="p-10 text-center text-slate-400">This group isn’t available. <button className="underline" onClick={() => nav('/chats?tab=groups')}>Back to chats</button></div>

  const join = async () => { try { await api('POST', 'group-join', { id }); reload() } catch (e) { setWarn(errMsg(e)) } }
  const leave = async () => { try { await api('POST', 'group-join', { id, join: false }); nav('/chats?tab=groups') } catch (e) { setWarn(errMsg(e)) } }
  const back = () => (history.length > 1 ? nav(-1) : nav('/chats?tab=groups'))

  const header = (
    <div className="flex items-center gap-2">
      <button onClick={back} className="grid size-10 place-items-center rounded-xl hover:bg-fg/5 rtl:rotate-180" aria-label="Back"><ChevronLeft size={22} /></button>
      <button className="flex min-w-0 flex-1 items-center gap-3 text-start" onClick={openInfo}>
        <GroupAvatar g={g} size="size-10" />
        <div className="min-w-0"><p className="flex items-center gap-1 truncate font-bold leading-tight">{g.name}{g.official && <ShieldCheck size={14} className="shrink-0 text-mint-300" />}</p>
          <p className="truncate text-[11px] text-slate-400">{g.members === 1 ? '1 member' : `${g.members} members`}{online > 0 && <span className="text-mint-300"> · {online} online</span>}</p></div>
      </button>
      <button onClick={openInfo} className="grid size-10 place-items-center rounded-xl hover:bg-fg/5" aria-label="Group info"><Info size={20} /></button>
    </div>
  )

  if (!g.joined) return (
    <div className="fixed inset-0 z-40 mx-auto flex max-w-app flex-col bg-ink-950">
      <div className="border-b border-fg/10 bg-ink-900/90 px-2 pt-[max(0.6rem,env(safe-area-inset-top))] pb-2.5">{header}</div>
      <div className="chat-bg flex flex-1 flex-col items-center gap-3 px-6 pt-14 text-center">
        <GroupAvatar g={g} size="size-20" />
        <p className="text-xl font-extrabold">{g.name}</p>
        {g.about && <p className="text-sm text-slate-300">{g.about}</p>}
        <p className="flex items-center gap-1 text-xs text-slate-400"><Users size={13} /> {g.members} members · started by {g.official ? 'Luda' : `@${g.owner}`}</p>
        {warn && <p className="rounded-xl bg-rose-500/10 px-3 py-2 text-xs text-rose-200">{warn}</p>}
        <button className="btn-primary mt-2 w-full max-w-xs py-3.5" onClick={() => void join()}>Join to read and chat</button>
      </div>
    </div>
  )

  return (
    <>
      <ChatRoom load={load} header={header} names
        send={async (m) => { await api('POST', 'group-send', { id, ...m }) }}
        onDelete={async (m) => { await api('POST', 'group-delete-msg', { messageId: m.id }) }}
        canDelete={(m) => !m.deleted && (m.mine || g.mineOwner || data.official)}
        onReport={(m) => setReport(m)}
        empty={<div className="mx-auto mt-14 flex max-w-xs flex-col items-center gap-2 text-center"><GroupAvatar g={g} size="size-16" /><p className="font-bold">{g.name}</p><p className="text-sm text-slate-400">No messages yet. Be the first to say hi 👋</p></div>} />
      {info && <Sheet open onClose={() => setInfo(false)} title={g.name}>
        <div className="flex flex-col gap-3 pb-4">
          <div className="flex items-center gap-3"><GroupAvatar g={g} size="size-16" /><div><p className="text-sm text-slate-300">{g.about || 'No description'}</p><p className="mt-1 text-xs text-slate-400">{g.members} members · started by {g.official ? 'Luda' : `@${g.owner}`} · {new Date(g.created_at).toLocaleDateString()}</p></div></div>
          <div className="rounded-2xl bg-fg/[0.04] p-3 text-xs text-slate-300">
            <p className="mb-1 font-semibold text-slate-200">Group rules</p>
            <p>✓ Be respectful. Insults and hate are blocked.</p><p>✓ No scams, no “pay outside Luda”, no asking for PINs or codes.</p><p>✓ 5 messages per 10 seconds. The group creator can remove messages.</p>
          </div>
          <p className="label mt-1">Members</p>
          <div className="flex flex-col divide-y divide-fg/5 overflow-hidden rounded-2xl bg-fg/[0.03]">
            {members === null ? <p className="p-3 text-xs text-slate-500">Loading…</p> : members.map((m) => (
              <button key={m.username} onClick={() => nav(`/u/${m.username}`)} className="flex items-center gap-3 px-3 py-2.5 text-start">
                <PersonAvatar id={m.username} name={m.name || m.username} size="size-9" text="text-xs" />
                <div className="min-w-0 flex-1"><p className="flex items-center gap-1 truncate text-sm font-semibold">{m.name || `@${m.username}`}{m.verified && <BadgeCheck size={13} className="shrink-0 text-mint-300" />}</p><Presence at={m.lastSeen} /></div>
                {m.role === 'owner' && <span className="chip bg-gold-400/15 text-gold-200">Creator</span>}
              </button>
            ))}
          </div>
          {g.joined && !g.mineOwner && <button className="btn-ghost py-3 text-sm text-rose-300" onClick={() => void leave()}><LogOut size={15} /> Leave group</button>}
        </div>
      </Sheet>}
      {report && <ReportSheet kind="group" msg={report} onClose={() => setReport(null)} />}
    </>
  )
}
