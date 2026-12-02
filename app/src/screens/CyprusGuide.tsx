// The Cyprus guide (v1.41.0, owner: 'guidance about Cyprus, how to avoid scams'). Articles live on the server (guides, kind
// 'cyprus', grouped by topic) and staff edit them in Luda HQ → Guides & terms. Each article opens in a sheet.
import { ChevronRight, ShieldAlert } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Empty } from '../components/LiveKit'
import { GuideSheet, type Guide } from '../components/LiveGuides'
import { Header } from '../components/ui'
import { LIVE, publicGet } from '../lib/live'

const TOPICS: [string, string, string][] = [
  ['safety', '🛡️', 'Stay safe'], ['start', '🧳', 'Getting started'], ['money', '💳', 'Money'], ['housing', '🏠', 'Housing'],
  ['work', '💼', 'Work'], ['health', '🩺', 'Health'], ['community', '🤝', 'Community'],
]

let cache: Guide[] | null = null
export function useCyprusGuides() {
  const [list, setList] = useState<Guide[] | null>(cache)
  const [err, setErr] = useState('')
  useEffect(() => {
    if (!LIVE) { setList([]); return }
    publicGet<{ guides: Guide[] }>('guides?kind=cyprus').then((r) => { cache = r.guides; setList(r.guides) }).catch(() => setErr("Couldn't load the guide. Check your connection and try again."))
  }, [])
  return { list, err }
}

export default function CyprusGuide() {
  const { list, err } = useCyprusGuides()
  const [open, setOpen] = useState<string | null>(null)
  const groups = useMemo(() => {
    // the scams article is shown as the big card at the top, so it isn't repeated in the list
    const by = (t: string) => (list ?? []).filter((g) => (g.topic ?? '') === t && g.slug !== 'cy-scams').sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0))
    const known = TOPICS.map(([t, e, l]) => [e, l, by(t)] as const)
    const other = (list ?? []).filter((g) => !TOPICS.some(([t]) => t === g.topic))
    return [...known, ['📘', 'More', other] as const].filter(([, , l]) => l.length)
  }, [list])
  const scams = list?.find((g) => g.slug === 'cy-scams')
  return (
    <div className="pb-10">
      <Header back title="Cyprus guide" sub="Living, studying and staying safe in North Cyprus" />
      <div className="flex flex-col gap-5 px-5">
        {scams && (
          <button onClick={() => setOpen(scams.slug)} className="card flex items-center gap-3 border-rose-400/30 bg-gradient-to-r from-rose-500/15 to-orange-500/10 text-start">
            <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-rose-400 to-orange-600 text-white"><ShieldAlert size={21} /></span>
            <span className="min-w-0 flex-1"><span className="block text-sm font-bold">{scams.title}</span><span className="line-clamp-2 text-xs text-slate-400">{scams.intro}</span></span>
            <ChevronRight size={18} className="shrink-0 text-slate-500 rtl:rotate-180" />
          </button>
        )}
        {err && <p className="rounded-2xl bg-rose-500/10 p-3 text-sm text-rose-200">{err}</p>}
        {!list && !err && <p className="text-sm text-slate-500">Loading…</p>}
        {list && list.length === 0 && !err && <Empty emoji="📘" title="The guide is coming soon" sub="The Luda team is writing it." />}
        {groups.map(([emoji, label, items]) => (
          <section key={label} className="flex flex-col gap-2">
            <p className="label">{emoji} {label}</p>
            <div className="card divide-y divide-fg/5 p-0">
              {items.map((g) => (
                <button key={g.slug} onClick={() => setOpen(g.slug)} className="flex w-full items-center gap-3 px-4 py-3 text-start">
                  <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{g.title}</span><span className="line-clamp-1 text-xs text-slate-400">{g.intro}</span></span>
                  <ChevronRight size={16} className="shrink-0 text-slate-500 rtl:rotate-180" />
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>
      {open && <GuideSheet slug={open} onClose={() => setOpen(null)} />}
    </div>
  )
}
