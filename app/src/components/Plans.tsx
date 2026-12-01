// Mobile and home-internet plans with real prices (v1.39.0, owner: 'users should choose the plan they want, with the
// real price, rather than typing what they paid last time'). The list lives on the server and staff keep it up to date in
// Luda HQ → Plans & prices; the server takes the price from it at checkout. Plans only sold in a shop are bought there
// by the Luda team (next working day).
import { Check, PencilLine, Store, Wifi, Zap } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { lira } from './LiveKit'
import { publicGet } from '../lib/live'

export interface Plan {
  id: string; operator: string; category: 'mobile' | 'home'; kind: string; name: string; data: string; minutes: string; sms: string
  speed: string; validity: string; note: string; priceMinor: number; buy: 'online' | 'store'; checkedAt: string
}
export const PLAN_OPERATOR: Record<string, string> = { turkcell: 'Kuzey Kıbrıs Turkcell', telsim: 'Vodafone Telsim', extend: 'Extend', multimax: 'Multimax', freenet: 'FreeNet', nethouse: 'Nethouse', towernet: 'TowerNet', fixnet: 'FixNet' }

let cache: Plan[] | null = null
/** Live plans for one bill tile: Turkcell/Vodafone mobile plans, or every company's home internet for "Internet". */
export function usePlans(billerId: string) {
  const [all, setAll] = useState<Plan[] | null>(cache)
  useEffect(() => { publicGet<{ plans: Plan[] }>('plans').then((r) => { cache = r.plans; setAll(r.plans) }).catch(() => setAll((x) => x ?? [])) }, [])
  return useMemo(() => {
    if (!all) return null
    if (billerId === 'fiber') return all.filter((p) => p.category === 'home')
    if (billerId === 'turkcell' || billerId === 'telsim') return all.filter((p) => p.category === 'mobile' && p.operator === billerId)
    return []
  }, [all, billerId])
}

export function PlanCard({ p, picked, onPick }: { p: Plan; picked?: boolean; onPick?: () => void }) {
  const Tag = onPick ? 'button' : 'div'
  return (
    <Tag onClick={onPick} className={`flex w-full flex-col gap-1 rounded-2xl p-3 text-start ring-1 transition ${picked ? 'bg-mint-400/15 ring-mint-400/50' : 'bg-fg/[0.04] ring-fg/5'} ${onPick ? 'active:scale-[0.99]' : ''}`}>
      <span className="flex items-start justify-between gap-3">
        <span className="min-w-0">
          <span className="block text-sm font-bold">{p.name}</span>
          <span className="flex flex-wrap gap-x-1 text-[11px] text-slate-400">{p.category === 'home' && <span className="notranslate">{PLAN_OPERATOR[p.operator] ?? p.operator} ·</span>}<span>{p.validity}</span></span>
        </span>
        <span className="shrink-0 text-end"><span className="block text-base font-extrabold text-mint-300">{lira(p.priceMinor)}</span>
          {picked && <Check size={16} className="ms-auto text-mint-300" />}</span>
      </span>
      <span className="flex flex-wrap gap-1">
        {p.data && <span className="chip bg-sky-400/10 py-0.5 text-[11px] text-sky-200">{p.category === 'home' ? <Wifi size={11} /> : '📶'} {p.data}{p.speed ? ` · ${p.speed}` : ''}</span>}
        {p.buy === 'store' ? <span className="chip bg-gold-400/15 py-0.5 text-[11px] text-gold-200"><Store size={11} /> Bought in a shop · next working day</span>
          : <span className="chip bg-mint-400/10 py-0.5 text-[11px] text-mint-200"><Zap size={11} /> Paid online · usually within 2 hours</span>}
      </span>
      {(p.minutes || p.sms) && <span className="text-[11px] text-slate-400">{[p.minutes, p.sms].filter(Boolean).join(' · ')}</span>}
      {p.note && <span className="text-[11px] text-slate-500">{p.note}</span>}
    </Tag>
  )
}

/** First step of the Turkcell / Vodafone / Internet forms: pick a plan, or type the amount yourself. */
export function PlanPicker({ plans, title, onPick, onOwn }: { plans: Plan[]; title: string; onPick: (p: Plan) => void; onOwn: () => void }) {
  const groups = useMemo(() => {
    const m = new Map<string, Plan[]>()
    for (const p of plans) { const k = p.category === 'home' ? PLAN_OPERATOR[p.operator] ?? p.operator : p.kind || 'Plans'; m.set(k, [...(m.get(k) ?? []), p]) }
    return [...m.entries()]
  }, [plans])
  const [open, setOpen] = useState<string>(() => groups[0]?.[0] ?? '')
  const newest = plans.reduce((a, p) => (p.checkedAt > a ? p.checkedAt : a), '')
  return (
    <div className="flex flex-col gap-3 pb-4">
      <p className="text-sm text-slate-300">{title}</p>
      {groups.length > 1 && <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">{groups.map(([k, l]) => (
        <button key={k} onClick={() => setOpen(k)} className={`chip shrink-0 py-1.5 text-xs ${open === k ? 'bg-mint-400/20 text-mint-200 ring-1 ring-mint-400/40' : 'bg-fg/[0.06] text-slate-300'}`}>{k} · {l.length}</button>
      ))}</div>}
      <div className="flex flex-col gap-2">{(groups.find(([k]) => k === open)?.[1] ?? []).map((p) => <PlanCard key={p.id} p={p} onPick={() => onPick(p)} />)}</div>
      <button className="btn-ghost py-3 text-sm" onClick={onOwn}><PencilLine size={15} /> My plan isn't here · I'll type the amount</button>
      {newest && <p className="text-center text-[11px] text-slate-500">{`Prices checked by the Luda team on ${new Date(newest).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}. If the operator's price has changed, the team contacts you or refunds you in full.`}</p>}
    </div>
  )
}
