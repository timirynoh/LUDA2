// Luda HQ → Plans & prices (v1.39.0): the mobile and home-internet plans students pick in Bills. Staff with content:edit keep
// names and prices in line with the operators' official sites and apps; content:full can delete. Switched-off plans stay hidden.
import { Eye, EyeOff, ExternalLink, Pencil, Plus, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { api, staffCan, type StaffPerms } from '../lib/live'
import { Empty, lira, toMinor } from './LiveKit'
import { errMsg } from './LiveMoney'
import { PLAN_OPERATOR, PlanCard, type Plan } from './Plans'
import { Sheet } from './ui'

interface Row { id: string; operator: string; category: 'mobile' | 'home'; kind: string; name: string; data: string; minutes: string; sms: string; speed: string; validity: string; note: string; price_minor: number; buy: 'online' | 'store'; source: string; active: boolean; sort: number; checked_at: string }
const blank: Row = { id: '', operator: 'telsim', category: 'mobile', kind: 'Prepaid package', name: '', data: '', minutes: '', sms: '', speed: '', validity: '30 days', note: '', price_minor: 0, buy: 'online', source: '', active: true, sort: 0, checked_at: '' }
const OFFICIAL: Record<string, string> = { turkcell: 'https://www.kktcell.com', telsim: 'https://www.kktctelsim.com/tr', extend: 'https://extendbroadband.com', multimax: 'https://mmcyp.com', freenet: 'https://freenetcyp.com', nethouse: 'https://nethouse.net', towernet: 'https://towernet.net', fixnet: 'https://fixnetbroadband.com' }
const toPlan = (r: Row): Plan => ({ ...r, priceMinor: Number(r.price_minor), checkedAt: r.checked_at })

export function PlansTab({ staff }: { staff: StaffPerms | null }) {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [err, setErr] = useState('')
  const [cat, setCat] = useState<'mobile' | 'home'>('mobile')
  const [edit, setEdit] = useState<Row | null>(null)
  const load = useCallback(() => { api<{ plans: Row[] }>('GET', 'admin-plans').then((r) => { setRows(r.plans); setErr('') }).catch((e) => setErr(errMsg(e))) }, [])
  useEffect(() => { load() }, [load])
  const canEdit = staffCan(staff, 'content', 'edit')
  const groups = useMemo(() => {
    const m = new Map<string, Row[]>()
    for (const r of (rows ?? []).filter((x) => x.category === cat)) m.set(r.operator, [...(m.get(r.operator) ?? []), r])
    return [...m.entries()]
  }, [rows, cat])
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-slate-400">Students pick these plans in Bills and pay the price shown here. Keep them the same as the operator's official site or app. Plans that are switched off are hidden from students.</p>
      <div className="flex items-center gap-2">
        {(['mobile', 'home'] as const).map((c) => <button key={c} onClick={() => setCat(c)} className={`chip py-2 ${cat === c ? 'bg-mint-400/20 text-mint-200 ring-1 ring-mint-400/40' : 'bg-fg/[0.06] text-slate-300'}`}>{c === 'mobile' ? '📱 Mobile' : '🏠 Home internet'}</button>)}
        {canEdit && <button className="btn-primary ms-auto px-4 py-2.5 text-sm" onClick={() => setEdit({ ...blank, category: cat, operator: cat === 'mobile' ? 'telsim' : 'extend', kind: cat === 'mobile' ? 'Prepaid package' : 'Home internet', validity: cat === 'mobile' ? '30 days' : '1 month' })}><Plus size={16} /> New</button>}
      </div>
      {err && <p className="text-sm text-rose-300">{err}</p>}
      {rows && groups.length === 0 && <Empty emoji="📶" title="No plans yet" sub="Add the first one with New." />}
      {groups.map(([op, list]) => (
        <section key={op} className="flex flex-col gap-2">
          <div className="flex items-center justify-between"><p className="label">{PLAN_OPERATOR[op] ?? op} · {list.filter((x) => x.active).length} on / {list.length}</p>
            <a href={OFFICIAL[op]} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-xs text-sky-300">Official site <ExternalLink size={12} /></a></div>
          {list.map((r) => (
            <div key={r.id} className={`flex flex-col gap-1.5 ${r.active ? '' : 'opacity-60'}`}>
              <PlanCard p={toPlan(r)} />
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <span className={`flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold ${r.active ? 'bg-mint-400/15 text-mint-300' : 'bg-fg/10'}`}>{r.active ? <Eye size={12} /> : <EyeOff size={12} />} {r.active ? 'On' : 'Off'}</span>
                <span className="truncate">Checked {new Date(r.checked_at).toLocaleDateString()}{r.source ? ' · ' : ''}{r.source && <a className="text-sky-300" href={r.source} target="_blank" rel="noreferrer">source</a>}</span>
                {canEdit && <button className="ms-auto flex items-center gap-1 font-semibold text-mint-300" onClick={() => setEdit(r)}><Pencil size={13} /> Edit</button>}
              </div>
            </div>
          ))}
        </section>
      ))}
      {edit && <PlanEditor r={edit} canDelete={staffCan(staff, 'content', 'full')} onClose={() => setEdit(null)} onDone={load} />}
    </div>
  )
}

function PlanEditor({ r, canDelete, onClose, onDone }: { r: Row; canDelete: boolean; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState(r)
  const [price, setPrice] = useState(r.price_minor ? String(Number(r.price_minor) / 100) : '')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const set = <K extends keyof Row>(k: K, v: Row[K]) => setF((x) => ({ ...x, [k]: v }))
  const ops = f.category === 'mobile' ? ['turkcell', 'telsim'] : Object.keys(PLAN_OPERATOR)
  const save = async () => {
    setBusy(true); setErr('')
    try { await api('POST', 'admin-plan-save', { plan: { ...f, id: f.id || undefined, priceMinor: toMinor(price) } }); onDone(); onClose() } catch (e) { setErr(errMsg(e)) } finally { setBusy(false) }
  }
  const del = async () => { setBusy(true); try { await api('POST', 'admin-plan-delete', { id: f.id }); onDone(); onClose() } catch (e) { setErr(errMsg(e)); setBusy(false) } }
  const text = (k: keyof Row, label: string, ph = '', max = 60) => (
    <label className="text-xs text-slate-400">{label}<input className="input mt-1" maxLength={max} value={String(f[k] ?? '')} placeholder={ph} onChange={(e) => set(k, e.target.value as never)} /></label>)
  return (
    <Sheet open onClose={onClose} title={f.id ? 'Edit plan' : 'New plan'}>
      <div className="flex flex-col gap-3 pb-4">
        <p className="label">Preview</p>
        <PlanCard p={toPlan({ ...f, name: f.name || 'Plan name', price_minor: toMinor(price), checked_at: new Date().toISOString() })} />
        <div className="flex flex-wrap gap-2">{ops.map((o) => <button key={o} onClick={() => set('operator', o)} className={`chip py-2 ${f.operator === o ? 'bg-mint-400/20 text-mint-200 ring-1 ring-mint-400/40' : 'bg-fg/[0.06] text-slate-300'}`}>{PLAN_OPERATOR[o]}</button>)}</div>
        {text('name', 'Plan name (as the operator writes it)', 'e.g. Super Cool Uni - Midi')}
        {text('kind', 'Group', f.category === 'mobile' ? 'e.g. Student plan (monthly), Prepaid package' : 'e.g. Home internet', 40)}
        <div className="grid grid-cols-2 gap-2">
          <label className="text-xs text-slate-400">Price (₺)<input className="input mt-1 font-bold" inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="e.g. 1559" /></label>
          {text('validity', 'Lasts', 'e.g. 30 days', 40)}
          {text('data', 'Data', 'e.g. 25 GB', 40)}
          {f.category === 'home' ? text('speed', 'Speed', 'e.g. 20 Mbps', 30) : text('sms', 'SMS', 'e.g. 500 SMS', 30)}
        </div>
        {f.category === 'mobile' && text('minutes', 'Minutes', 'e.g. 500 min island & Turkey', 120)}
        {text('note', 'Conditions (shown to students)', 'e.g. Ages 18–29. Changing plan is done in a shop.', 240)}
        {text('source', 'Official page link', 'https://…', 300)}
        <p className="text-xs text-slate-400">How the team buys it</p>
        <div className="grid grid-cols-2 gap-2">
          {(['online', 'store'] as const).map((b) => <button key={b} onClick={() => set('buy', b)} className={`chip justify-center py-2.5 ${f.buy === b ? 'bg-mint-400/20 text-mint-200 ring-1 ring-mint-400/40' : 'bg-fg/[0.06] text-slate-300'}`}>{b === 'online' ? '⚡ Online · ~2 hours' : '🏬 In a shop · next working day'}</button>)}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="flex items-center gap-3 rounded-2xl bg-fg/[0.04] p-3 text-sm"><input type="checkbox" className="size-5 accent-emerald-400" checked={f.active} onChange={(e) => set('active', e.target.checked)} /> Show it</label>
          <label className="text-xs text-slate-400">Order (lower first)<input className="input mt-1" inputMode="numeric" value={f.sort} onChange={(e) => set('sort', Number(e.target.value.replace(/[^\d-]/g, '')) || 0)} /></label>
        </div>
        <p className="text-[11px] text-slate-500">Saving marks the price as checked today{toMinor(price) ? ` (${lira(toMinor(price))})` : ''}.</p>
        {err && <p className="rounded-2xl bg-rose-500/10 p-3 text-sm text-rose-200">{err}</p>}
        <button className="btn-primary py-4" disabled={busy || f.name.trim().length < 2 || toMinor(price) < 10_00} onClick={() => void save()}>{f.id ? 'Save plan' : 'Add plan'}</button>
        {f.id && canDelete && <button className="btn-ghost py-3 text-sm text-rose-300" disabled={busy} onClick={() => void del()}><Trash2 size={15} /> Delete plan</button>}
      </div>
    </Sheet>
  )
}
