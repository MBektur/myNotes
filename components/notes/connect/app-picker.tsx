"use client"

import { DirectionProvider } from "@base-ui/react/direction-provider"
import { Tabs } from "@base-ui/react/tabs"
import { Info } from "lucide-react"
import { useLocale } from "@/components/i18n-provider"
import { t } from "@/lib/i18n"
import { Rich, Section, Snippet, Steps, useMcpUrl } from "./shared"

const APP_IDS = ["claude", "claudeCode", "gemini", "geminiCli", "chatgpt", "cursor", "vscode"] as const
type AppId = (typeof APP_IDS)[number]

const json = (v: unknown) => JSON.stringify(v, null, 2)

function AppSnippet({ id }: { id: AppId }) {
  const url = useMcpUrl()
  if (id === "claudeCode")
    return <Snippet label={t.ai.snippetCommand} value={url && `claude mcp add --transport http mynotes ${url}`} />
  if (id === "geminiCli")
    return (
      <Snippet
        label={t.ai.snippetFile}
        file="~/.gemini/settings.json"
        value={url && json({ mcpServers: { mynotes: { httpUrl: url } } })}
      />
    )
  if (id === "cursor")
    return (
      <Snippet
        label={t.ai.snippetFile}
        file="~/.cursor/mcp.json"
        value={url && json({ mcpServers: { mynotes: { url } } })}
      />
    )
  return <Snippet label={t.ai.snippetAddress} value={url} />
}

export function AppPicker() {
  const { dir } = useLocale()
  return (
    <Section emoji="🧩" title={t.ai.appsTitle} hint={t.ai.appsHint}>
      {/* RTL'de ong/sol yönilish kunupkiliri toghra ishlisun */}
      <DirectionProvider direction={dir}>
        <Tabs.Root defaultValue={APP_IDS[0]} className="flex min-w-0 flex-col gap-4">
          <Tabs.List aria-label={t.ai.appsTitle} activateOnFocus className="flex flex-wrap gap-2">
            {APP_IDS.map((id) => (
              <Tabs.Tab
                key={id}
                value={id}
                className="rounded-full border border-input px-3.5 py-2 text-sm text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 data-active:border-primary data-active:bg-primary data-active:font-medium data-active:text-primary-foreground"
              >
                <bdi>{t.ai.apps[id].name}</bdi>
              </Tabs.Tab>
            ))}
          </Tabs.List>
          {APP_IDS.map((id) => {
            const app = t.ai.apps[id]
            return (
              <Tabs.Panel
                key={id}
                value={id}
                className="flex min-w-0 flex-col gap-4 rounded-3xl border p-4 outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                <p className="text-xs text-muted-foreground">{app.where}</p>
                <Steps items={app.steps} />
                <AppSnippet id={id} />
                {app.notes.map((n) => (
                  <p key={n} className="flex gap-2 rounded-xl bg-muted/50 p-3 text-xs leading-relaxed text-muted-foreground">
                    <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
                    <span className="min-w-0"><Rich text={n} /></span>
                  </p>
                ))}
              </Tabs.Panel>
            )
          })}
        </Tabs.Root>
      </DirectionProvider>
    </Section>
  )
}
