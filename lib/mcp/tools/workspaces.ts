import type { McpServer } from "@modelcontextprotocol/server"
import { z } from "zod"
import { runTool, type McpCtx } from "../context"
import { tally, type WorkspaceRef } from "../notes-logic"

const PAGE = 1000 // Supabase bir sorashta eng köp 1000 qur qayturidu

export async function loadWorkspaces(c: McpCtx): Promise<WorkspaceRef[]> {
  const { data, error } = await c.db
    .from("workspaces")
    .select("id,name,emoji")
    .order("sort_order", { ascending: true, nullsFirst: false })
    .order("created_at", { ascending: true })
  if (error) throw error
  return data.map((w) => ({ id: w.id, name: w.name, emoji: w.emoji ?? undefined }))
}

type Usage = { workspace_id: string | null; category: string | null; tags: string[] | null }

async function loadUsage(c: McpCtx): Promise<Usage[]> {
  const out: Usage[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await c.db
      .from("notes")
      .select("workspace_id,category,tags")
      .is("archived_at", null)
      .order("id", { ascending: true })
      .range(from, from + PAGE - 1)
    if (error) throw error
    out.push(...data)
    if (data.length < PAGE) return out
  }
}

export function registerWorkspaceTools(server: McpServer) {
  server.registerTool(
    "list_workspaces",
    {
      title: "List workspaces, categories and tags",
      description:
        "The user's workspaces (top-level groups such as Personal or School) with id, name, emoji and number of active notes, plus the categories and tags in use with counts. " +
        "Call it before creating or filing notes so you reuse existing names. Archived notes are not counted. Workspaces can only be created or renamed in the app.",
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (_args, ctx) =>
      runTool(ctx.http?.authInfo, async (c) => {
        const [workspaces, notes] = await Promise.all([loadWorkspaces(c), loadUsage(c)])
        const count = new Map<string, number>()
        for (const n of notes) if (n.workspace_id) count.set(n.workspace_id, (count.get(n.workspace_id) ?? 0) + 1)
        return {
          workspaces: workspaces.map((w) => ({ ...w, notes: count.get(w.id) ?? 0 })),
          notes_without_workspace: notes.filter((n) => !n.workspace_id).length,
          categories: tally(notes.map((n) => n.category)),
          tags: tally(notes.flatMap((n) => n.tags ?? [])),
        }
      })
  )
}
