import { createClient, type SupabaseClient } from "@supabase/supabase-js"
import type { AuthInfo, CallToolResult } from "@modelcontextprotocol/server"

/** Bir MCP istikining baghlami. `db` paydilanghuchining öz token'i bilen ishleydu: barliq sorgular RLS'tin ötidu. */
export type McpCtx = {
  db: SupabaseClient
  userId: string
  clientId: string
  /** Sitening tashqi adrési ("https://…", axirida / yoq) */
  origin: string
  /** Paydilanghuchining saet dilimi (reminder_settings.tz); tengshelmigen bolsa null */
  tz: () => Promise<string | null>
}

/** lib/mcp/auth.ts tekshürgen AuthInfo'din: extra = { userId, origin } */
export function mcpContext(auth: AuthInfo | undefined): McpCtx {
  const userId = auth?.extra?.userId
  const origin = auth?.extra?.origin
  if (!auth || typeof userId !== "string" || typeof origin !== "string") throw new Error("Unauthenticated")
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { Authorization: `Bearer ${auth.token}` } },
  })
  let tz: Promise<string | null> | undefined
  return {
    db,
    userId,
    clientId: auth.clientId,
    origin,
    tz: () =>
      (tz ??= (async () => {
        const { data, error } = await db.from("reminder_settings").select("tz").maybeSingle()
        if (error) throw error
        return data?.tz ?? null
      })()),
  }
}

/** Modelgha körsitishke bolidighan xata (yaramsiz id, tépilmidi …). Bashqa xatalarning tepsilati yoshurulidu. */
export class ToolError extends Error {}

const MAX_PARALLEL = 6
const running = new Map<string, number>()

/** Bir hésab bir waqitta serwerni toldurup qoymisun (bir process ichide hésablinidu) */
async function limited<T>(userId: string, fn: () => Promise<T>): Promise<T> {
  const n = running.get(userId) ?? 0
  if (n >= MAX_PARALLEL) throw new ToolError("Too many calls at the same time. Wait for the running ones, then try again.")
  running.set(userId, n + 1)
  try {
    return await fn()
  } finally {
    const left = (running.get(userId) ?? 1) - 1
    if (left > 0) running.set(userId, left)
    else running.delete(userId)
  }
}

/** Log'gha peqet kod we xewer: Postgres "details" not mezmunini öz ichige élishi mumkin */
export function logError(e: unknown) {
  const { name, code, message } = (e ?? {}) as { name?: string; code?: string; message?: string }
  console.error("[mcp]", name ?? "", code ?? "", message ?? "")
}

/** Tool jismi: netije JSON tékist bolup qaytidu, xatalar isError bilen. */
export async function runTool(auth: AuthInfo | undefined, fn: (c: McpCtx) => Promise<unknown>): Promise<CallToolResult> {
  try {
    const c = mcpContext(auth)
    const out = await limited(c.userId, () => fn(c))
    return { content: [{ type: "text", text: typeof out === "string" ? out : JSON.stringify(out) }] }
  } catch (e) {
    if (!(e instanceof ToolError)) logError(e)
    const text = e instanceof ToolError ? e.message : "Unexpected error. Nothing more is known; try again."
    return { isError: true, content: [{ type: "text", text }] }
  }
}
