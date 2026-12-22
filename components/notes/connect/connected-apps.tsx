"use client"

import * as React from "react"
import type { OAuthGrant } from "@supabase/supabase-js"
import { Loader2, Unplug } from "lucide-react"
import { toast } from "sonner"
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { t } from "@/lib/i18n"
import { supabase } from "@/lib/supabase/client"
import { Section } from "./shared"

type State = { kind: "loading" | "disabled" | "error" } | { kind: "ready"; grants: OAuthGrant[] }

async function fetchGrants(): Promise<State> {
  try {
    const { data, error } = await supabase().auth.oauth.listGrants()
    if (error) return { kind: error.code === "feature_disabled" || error.status === 404 ? "disabled" : "error" }
    return { kind: "ready", grants: data ?? [] }
  } catch {
    return { kind: "error" }
  }
}

const fmtDate = (iso: string) => {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? "" : t.dateFmt.dayMonthYear(d.getDate(), t.dashboard.months[d.getMonth()], d.getFullYear())
}
const nameOf = (g: OAuthGrant) => g.client.name?.trim() || t.ai.grants.unnamed

export function ConnectedApps() {
  const [state, setState] = React.useState<State>({ kind: "loading" })
  const [target, setTarget] = React.useState<OAuthGrant | null>(null)
  // Dialog yépiliwatqanda ismi yoqap ketmisun
  const [kept, setKept] = React.useState<OAuthGrant | null>(null)
  const [busy, setBusy] = React.useState(false)

  React.useEffect(() => {
    let alive = true
    const load = () =>
      fetchGrants().then((s) => {
        // Qayta yüklesh meghlup bolsa, bar tizimlikni saqlaymiz
        if (alive) setState((prev) => (s.kind === "error" && prev.kind === "ready" ? prev : s))
      })
    void load()
    // Bashqa bette ruxset bérip qaytqanda tizimlik yéngilansun
    const onVisible = () => {
      if (document.visibilityState === "visible") void load()
    }
    document.addEventListener("visibilitychange", onVisible)
    return () => {
      alive = false
      document.removeEventListener("visibilitychange", onVisible)
    }
  }, [])

  const retry = async () => {
    setState({ kind: "loading" })
    setState(await fetchGrants())
  }

  async function disconnect() {
    if (!target) return
    const clientId = target.client.id
    setBusy(true)
    try {
      const { error } = await supabase().auth.oauth.revokeGrant({ clientId })
      if (error) throw error
      setState((s) => (s.kind === "ready" ? { ...s, grants: s.grants.filter((g) => g.client.id !== clientId) } : s))
      toast.success(t.ai.grants.done)
      setTarget(null)
    } catch {
      toast.error(t.ai.grants.failed)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Section emoji="🔌" title={t.ai.grants.title}>
      <div aria-live="polite" aria-busy={state.kind === "loading"} className="flex min-w-0 flex-col gap-2">
        {state.kind === "loading" && (
          <>
            <span className="sr-only">{t.ai.grants.loading}</span>
            <Skeleton className="h-16 w-full rounded-2xl" />
          </>
        )}
        {state.kind === "disabled" && <p className="text-sm text-muted-foreground">{t.ai.grants.notEnabled}</p>}
        {state.kind === "error" && (
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-sm text-muted-foreground">{t.ai.grants.error}</p>
            <Button type="button" variant="outline" className="h-9 rounded-xl px-3" onClick={retry}>{t.ai.grants.retry}</Button>
          </div>
        )}
        {state.kind === "ready" && !state.grants.length && (
          <p className="text-sm text-muted-foreground">{t.ai.grants.empty}</p>
        )}
        {state.kind === "ready" && state.grants.length > 0 && (
          <ul className="flex flex-col gap-2">
            {state.grants.map((g) => (
              <li key={g.client.id} className="flex flex-wrap items-center gap-3 rounded-2xl border bg-muted/30 p-3">
                <div className="min-w-0 flex-1 basis-40">
                  <p className="text-sm font-medium break-words"><bdi>{nameOf(g)}</bdi></p>
                  <p className="text-xs text-muted-foreground">{t.ai.grants.connectedAt} {fmtDate(g.granted_at)}</p>
                </div>
                <Button
                  type="button"
                  variant="destructive"
                  className="h-9 rounded-xl px-3"
                  aria-label={t.ai.grants.disconnectApp(nameOf(g))}
                  onClick={() => {
                    setKept(g)
                    setTarget(g)
                  }}
                >
                  <Unplug aria-hidden />
                  {t.ai.grants.disconnect}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {state.kind === "ready" && state.grants.length > 0 && (
        <p className="text-xs leading-relaxed text-muted-foreground">{t.ai.grants.delay}</p>
      )}

      <AlertDialog open={!!target} onOpenChange={(o) => !o && !busy && setTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="max-w-full break-words">{kept && t.ai.grants.confirmTitle(nameOf(kept))}</AlertDialogTitle>
            <AlertDialogDescription>{t.ai.grants.confirmDesc} {t.ai.grants.delay}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <Button variant="outline" disabled={busy} onClick={() => setTarget(null)}>{t.ai.grants.cancel}</Button>
            <Button variant="destructive" disabled={busy} onClick={disconnect}>
              {busy && <Loader2 className="animate-spin" aria-hidden />}
              {t.ai.grants.disconnect}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Section>
  )
}
