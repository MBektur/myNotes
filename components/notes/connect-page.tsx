"use client"

import { Check, ChevronDown, TriangleAlert, X } from "lucide-react"
import { t } from "@/lib/i18n"
import { cn } from "@/lib/utils"
import { AppPicker } from "./connect/app-picker"
import { ConnectedApps } from "./connect/connected-apps"
import { CopyButton, Rich, Section, Snippet, isLocalUrl, useMcpUrl } from "./connect/shared"

export function ConnectPage() {
  return (
    <div className="mx-auto flex w-full max-w-4xl min-w-0 flex-col gap-4">
      <Hero />
      <div className="grid gap-4 md:grid-cols-2">
        <Abilities ok title={t.ai.canTitle} items={t.ai.can} />
        <Abilities title={t.ai.cannotTitle} items={t.ai.cannot} />
      </div>
      <AppPicker />
      <Prompts />
      <Help />
      <Section emoji="🛡️" title={t.ai.safetyTitle} className="clay-yellow">
        <ul className="flex list-disc flex-col gap-2 ps-5 text-sm leading-relaxed">
          {t.ai.safety.map((s) => <li key={s}>{s}</li>)}
        </ul>
      </Section>
      <ConnectedApps />
    </div>
  )
}

function Hero() {
  const url = useMcpUrl()
  return (
    <Section emoji="🤖" title={t.ai.hero.title} className="clay-lilac">
      <p className="text-sm leading-relaxed">{t.ai.hero.body}</p>
      <ol className="grid gap-3 sm:grid-cols-3">
        {t.ai.hero.steps.map((s, i) => (
          <li key={s} className="flex gap-3 rounded-2xl bg-card/70 p-3 text-sm leading-relaxed">
            <span
              className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-bold text-primary-foreground"
              aria-hidden
            >
              {i + 1}
            </span>
            <span className="min-w-0">{s}</span>
          </li>
        ))}
      </ol>
      <div className="rounded-2xl bg-card/70">
        <Snippet label={t.ai.hero.address} value={url} />
      </div>
      {isLocalUrl(url) && (
        <p className="flex gap-2 rounded-xl bg-amber-100/70 p-3 text-sm text-amber-900 dark:bg-amber-900/30 dark:text-amber-100">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          {t.ai.hero.local}
        </p>
      )}
    </Section>
  )
}

function Abilities({ ok, title, items }: { ok?: boolean; title: string; items: string[] }) {
  const Icon = ok ? Check : X
  return (
    <Section emoji={ok ? "✅" : "🚫"} title={title} className={ok ? "clay-green" : "clay-pink"}>
      <ul className="flex flex-col gap-2.5">
        {items.map((s) => (
          <li key={s} className="flex gap-2 text-sm leading-relaxed">
            <Icon
              className={cn("mt-1 size-4 shrink-0", ok ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-400")}
              aria-hidden
            />
            <span className="min-w-0">{s}</span>
          </li>
        ))}
      </ul>
    </Section>
  )
}

function Prompts() {
  return (
    <Section emoji="💬" title={t.ai.promptsTitle} hint={t.ai.promptsHint}>
      <ul className="flex flex-col gap-2">
        {t.ai.prompts.map((p) => (
          <li key={p} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border bg-muted/30 p-3">
            <span className="min-w-0 flex-1 basis-48 text-sm leading-relaxed">{p}</span>
            <CopyButton value={p} label={p} />
          </li>
        ))}
      </ul>
    </Section>
  )
}

function Help() {
  return (
    <Section emoji="🛟" title={t.ai.helpTitle}>
      <div className="flex flex-col gap-2">
        {t.ai.help.map((h) => (
          <details key={h.q} className="group rounded-2xl border bg-muted/30">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-2xl p-3 text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden">
              <span className="min-w-0"><Rich text={h.q} /></span>
              <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden />
            </summary>
            <p className="px-3 pb-3 text-sm leading-relaxed text-muted-foreground"><Rich text={h.a} /></p>
          </details>
        ))}
      </div>
    </Section>
  )
}
