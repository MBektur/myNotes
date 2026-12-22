"use client"

import * as React from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { Check, CircleAlert, ExternalLink, Plug, RotateCw, ShieldAlert, ShieldCheck, X } from "lucide-react"
import type { AuthError, OAuthAuthorizationDetails } from "@supabase/supabase-js"
import { Button, buttonVariants } from "@/components/ui/button"
import { LanguageSwitcher } from "@/components/i18n-provider"
import { currentUserId, supabase } from "@/lib/supabase/client"
import { isAuthorizationId, redirectTarget, safeRedirect } from "@/lib/oauth-redirect"
import { t } from "@/lib/i18n"
import { Splash } from "./splash"

type Problem = "missing" | "expired" | "setup" | "unsafe" | "framed" | "failed"
type View =
  | { kind: "ask"; details: OAuthAuthorizationDetails }
  | { kind: "leaving"; url: string }
  | { kind: "problem"; problem: Problem }

const problem = (p: Problem): View => ({ kind: "problem", problem: p })

function fromError(e: AuthError): View {
  // Origin xatasi: sayt adrési Supabase'ning Site URL / Redirect URLs tizimida yoq
  if (e.code === "feature_disabled" || /origin/i.test(e.message)) return problem("setup")
  if (e.code === "oauth_authorization_not_found" || e.code === "validation_failed") return problem("expired")
  return problem(e.status === 404 ? "setup" : "failed")
}

/** Peqet Supabase qayturghan bixeter adréske kétidu */
function leave(raw: string): View {
  const url = safeRedirect(raw)
  if (!url) return problem("unsafe")
  window.location.assign(url)
  return { kind: "leaving", url }
}

async function load(id: string): Promise<View> {
  // Bashqa sayt ichidiki iframe'da "ruxset" bastüriwélishning (clickjacking) aldini alidu
  if (window.top !== window.self) return problem("framed")
  try {
    const { data, error } = await supabase().auth.oauth.getAuthorizationDetails(id)
    if (error) return fromError(error)
    // redirect_url: burun ruxset bérilgen, Supabase özi testiqlidi
    if (!("authorization_id" in data)) return leave(data.redirect_url)
    return redirectTarget(data.redirect_uri) ? { kind: "ask", details: data } : problem("unsafe")
  } catch {
    return problem("failed")
  }
}

// Details bir qétimla oqulidu: Supabase testiqlighan istek ikkinchi qétim oqulsa xata béridu, komponent bolsa
// til almashqanda (I18nProvider) we StrictMode'da qaytidin qurulidu. Achquch: hésab + istek.
const views = new Map<string, Promise<View>>()

async function openRequest(id: string): Promise<{ key: string; view: View }> {
  const key = `${await currentUserId()}:${id}`
  let view = views.get(key)
  if (!view) {
    view = load(id)
    views.set(key, view)
  }
  const result = await view
  if (result.kind === "problem") views.delete(key)
  return { key, view: result }
}

/** Istemci özi yazghan isim: yönilish/kontrol belgiliri élinip qisqartilidu */
const cleanName = (name: string | undefined) =>
  (name ?? "").replace(/[\p{Cc}\p{Cf}]/gu, "").trim().slice(0, 80) || t.oauth.unnamed

function Shell({ icon: Icon, title, subtitle, children }: {
  icon: typeof Plug
  title: string
  subtitle?: string
  children: React.ReactNode
}) {
  return (
    <main className="app-bg flex min-h-screen items-center justify-center p-4">
      <div className="w-full max-w-sm space-y-5 rounded-2xl bg-card p-6 shadow-lg ring-1 ring-foreground/10">
        <div className="flex flex-col items-center gap-2 text-center">
          <div className="flex size-12 items-center justify-center rounded-xl bg-primary text-primary-foreground">
            <Icon className="size-6" />
          </div>
          <p className="text-sm text-muted-foreground">{t.appName}</p>
          <h1 className="text-xl font-medium">{title}</h1>
          {subtitle && <p className="text-sm text-muted-foreground">{subtitle}</p>}
        </div>
        {children}
      </div>
    </main>
  )
}

function Abilities({ title, items, allowed }: { title: string; items: string[]; allowed: boolean }) {
  const Icon = allowed ? Check : X
  return (
    <div className="space-y-1.5">
      <h2 className="text-sm font-medium">{title}</h2>
      <ul className="space-y-1 text-sm text-muted-foreground">
        {items.map((item) => (
          <li key={item} className="flex items-start gap-2">
            <Icon className={`mt-0.5 size-4 shrink-0 ${allowed ? "text-primary" : "text-destructive"}`} />
            {item}
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Supabase OAuth serwéri /oauth/consent?authorization_id=… gha ewetidu. Kirish ékranini AuthGate körsitidu. */
export function ConsentScreen() {
  const raw = useSearchParams().get("authorization_id")
  const id = isAuthorizationId(raw) ? raw : null
  const [state, setState] = React.useState<{ key: string; view: View } | null>(null)
  const [attempt, setAttempt] = React.useState(0)
  const [busy, setBusy] = React.useState<"allow" | "deny" | null>(null)
  const [failed, setFailed] = React.useState(false)

  React.useEffect(() => {
    if (!id) return
    let live = true
    openRequest(id).then(
      (next) => live && setState(next),
      () => live && setState({ key: "", view: problem("failed") })
    )
    return () => {
      live = false
    }
  }, [id, attempt])

  async function decide(decision: "allow" | "deny") {
    if (!id || !state) return
    setBusy(decision)
    setFailed(false)
    let view: View
    try {
      const oauth = supabase().auth.oauth
      const options = { skipBrowserRedirect: true }
      const { data, error } =
        decision === "allow" ? await oauth.approveAuthorization(id, options) : await oauth.denyAuthorization(id, options)
      view = error ? fromError(error) : leave(data.redirect_url)
    } catch {
      view = problem("failed")
    }
    setBusy(null)
    // Tor xatasi: soal ékranida qalidu, qayta bésishqa bolidu
    if (view.kind === "problem" && view.problem === "failed") return setFailed(true)
    views.set(state.key, Promise.resolve(view))
    setState({ ...state, view })
  }

  const view = id ? state?.view : problem("missing")
  if (!view) return <Splash />

  if (view.kind === "problem")
    return (
      <Shell icon={CircleAlert} title={t.oauth.errorTitle} subtitle={t.oauth.errors[view.problem]}>
        <LanguageSwitcher />
        <div className="space-y-2">
          {view.problem === "failed" && (
            <Button
              className="w-full"
              onClick={() => {
                setState(null)
                setAttempt((n) => n + 1)
              }}
            >
              <RotateCw data-icon="inline-start" />
              {t.oauth.retry}
            </Button>
          )}
          <Link href="/" className={buttonVariants({ variant: "outline", className: "w-full" })}>
            {t.oauth.home}
          </Link>
        </div>
      </Shell>
    )

  if (view.kind === "leaving")
    return (
      <Shell icon={ShieldCheck} title={t.oauth.leavingTitle} subtitle={t.oauth.leavingHint}>
        <a href={view.url} rel="noreferrer" className={buttonVariants({ variant: "outline", className: "w-full" })}>
          <ExternalLink data-icon="inline-start" />
          {t.oauth.openApp}
        </a>
      </Shell>
    )

  const { client, user, redirect_uri } = view.details
  const target = redirectTarget(redirect_uri)
  return (
    <Shell icon={Plug} title={t.oauth.title} subtitle={t.oauth.subtitle}>
      {!busy && <LanguageSwitcher />}
      <div className="space-y-3 rounded-xl bg-muted/60 p-3 text-center">
        <p className="text-base font-medium break-words">
          <bdi>{cleanName(client.name)}</bdi>
        </p>
        <div>
          <p className="text-xs text-muted-foreground">{t.oauth.returnsTo}</p>
          <p dir="ltr" className="font-mono text-base font-semibold break-all">
            {target?.label}
          </p>
          {target?.device && <p className="text-xs text-muted-foreground">{t.oauth.device}</p>}
        </div>
        <p className="flex items-start gap-1.5 text-start text-xs text-muted-foreground">
          <ShieldAlert className="mt-0.5 size-3.5 shrink-0 text-destructive" />
          {t.oauth.unverified}
        </p>
      </div>
      <Abilities title={t.oauth.can} items={t.oauth.canList} allowed />
      <Abilities title={t.oauth.cannot} items={t.oauth.cannotList} allowed={false} />
      <p className="text-center text-sm text-muted-foreground">
        {t.oauth.signedInAs} <bdi className="font-medium break-all text-foreground">{user.email}</bdi>
      </p>
      {failed && <p className="text-center text-sm text-destructive">{t.oauth.errors.failed}</p>}
      <div className="flex gap-2">
        <Button variant="outline" className="flex-1" disabled={!!busy} onClick={() => decide("deny")}>
          <X data-icon="inline-start" />
          {t.oauth.deny}
        </Button>
        <Button className="flex-1" disabled={!!busy} onClick={() => decide("allow")}>
          <Check data-icon="inline-start" />
          {t.oauth.allow}
        </Button>
      </div>
    </Shell>
  )
}
