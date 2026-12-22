"use client"

import * as React from "react"
import { Check, Copy } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { t } from "@/lib/i18n"
import { cn } from "@/lib/utils"

const noop = () => () => {}

/** MCP adrési. Server HTML'de bosh (hydration perqi bolmisun), brauzérda hazirqi origin'din qurulidu. */
export const useMcpUrl = () => React.useSyncExternalStore(noop, () => `${window.location.origin}/mcp`, () => "")

export const isLocalUrl = (url: string) => /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/)/.test(url)

/** Tékisttiki `...` parchiliri: ltr we qénik; "https://" bilen bashlansa ulanma */
export function Rich({ text }: { text: string }) {
  return text.split("`").map((part, i) => {
    if (i % 2 === 0) return part
    if (part.startsWith("https://"))
      return (
        <a
          key={i}
          dir="ltr"
          href={part}
          target="_blank"
          rel="noopener noreferrer"
          className="font-medium break-all underline underline-offset-4 [unicode-bidi:isolate]"
        >
          {part.slice(8)}
        </a>
      )
    return <bdi key={i} dir="ltr" className="inline-block max-w-full font-medium break-words">{part}</bdi>
  })
}

export function Section({ emoji, title, hint, className, children }: {
  emoji: string
  title: string
  hint?: string
  className?: string
  children: React.ReactNode
}) {
  const id = React.useId()
  return (
    <section aria-labelledby={id} className={cn("clay flex min-w-0 flex-col gap-4 p-4 sm:p-6", className)}>
      <div>
        <h2 id={id} className="flex items-center gap-2">
          <span aria-hidden>{emoji}</span>
          {title}
        </h2>
        {hint && <p className="mt-1 text-sm text-muted-foreground">{hint}</p>}
      </div>
      {children}
    </section>
  )
}

export function Steps({ items, className }: { items: string[]; className?: string }) {
  return (
    <ol className={cn("flex flex-col gap-3", className)}>
      {items.map((s, i) => (
        <li key={i} className="flex min-w-0 gap-3 text-sm leading-relaxed">
          <span
            className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground"
            aria-hidden
          >
            {i + 1}
          </span>
          <span className="min-w-0 flex-1"><Rich text={s} /></span>
        </li>
      ))}
    </ol>
  )
}

export function CopyButton({ value, label, className }: { value: string; /** néme köchürülidu (ékran oqughuch üchün) */ label: string; className?: string }) {
  const [copied, setCopied] = React.useState(false)
  const timer = React.useRef<number | undefined>(undefined)
  React.useEffect(() => () => window.clearTimeout(timer.current), [])

  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => setCopied(false), 2000)
    } catch {
      toast.error(t.ai.copyFailed)
    }
  }

  return (
    <>
      <Button
        type="button"
        variant="outline"
        className={cn("h-9 rounded-xl px-3", className)}
        disabled={!value}
        aria-label={`${t.ai.copy}: ${label}`}
        onClick={copy}
      >
        {copied ? <Check className="text-emerald-600 dark:text-emerald-400" aria-hidden /> : <Copy aria-hidden />}
        {copied ? t.ai.copied : t.ai.copy}
      </Button>
      <span role="status" className="sr-only">{copied ? t.ai.copied : ""}</span>
    </>
  )
}

/** Köchürgili bolidighan adrés / buyruq / JSON */
export function Snippet({ label, file, value }: { label: string; file?: string; value: string }) {
  return (
    <div className="min-w-0 rounded-2xl border bg-muted/40 p-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 text-xs text-muted-foreground">
          {label}
          {file && <> <bdi dir="ltr" className="font-mono text-foreground">{file}</bdi></>}
        </p>
        <CopyButton value={value} label={file ?? label} />
      </div>
      <pre dir="ltr" className="min-h-5 text-left font-mono text-[13px] leading-relaxed [overflow-wrap:anywhere] whitespace-pre-wrap">
        {value}
      </pre>
    </div>
  )
}
