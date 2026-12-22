import { noteToRow, rowToNote } from "@/lib/notes-map"
import { normalizeNote } from "@/lib/normalize"
import type { Note } from "@/lib/types"
import { ToolError, type McpCtx } from "./context"

export async function getNote(c: McpCtx, id: string): Promise<Note> {
  return rowToNote(await getRow(c, id))
}

async function getRow(c: McpCtx, id: string) {
  const { data, error } = await c.db.from("notes").select("*").eq("id", id).maybeSingle()
  if (error) throw error
  if (!data) throw new ToolError(`No note with id "${id}". Use list_notes to find the right id.`)
  return data
}

/** Brauzérning saiti aldida bolsimu waqit keynige qaytmisun: bolmisa ochuq sehipe bu özgirishni körmeydu */
const later = (prev: string) => new Date(Math.max(Date.now(), Date.parse(prev) + 1)).toISOString()

/**
 * Oqush-özgertish-yézish. Peqet `change` qayturghan sahelerla yézilidu (bashqa qurulma özgertken sahelerni basmaydu);
 * arida not özgergen bolsa (updated_at) qaytidin oqup sinaydu. Yalghuz renk özgirishi updated_at'ni yéngilimaydu (notes-store bilen oxshash).
 * `undefined` qimmet = saheni tazilash.
 */
export async function patchNote(c: McpCtx, id: string, change: (n: Note) => Partial<Note>): Promise<Note> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const row = await getRow(c, id)
    const cur = rowToNote(row)
    const patch = normalizeNote(change(cur))
    const keys = Object.keys(patch)
    if (!keys.length) return cur
    const next: Note = { ...cur, ...patch, updatedAt: keys.every((k) => k === "color") ? cur.updatedAt : later(cur.updatedAt) }
    const before = noteToRow(cur) as Record<string, unknown>
    const after = noteToRow(next) as Record<string, unknown>
    const cols = Object.fromEntries(Object.entries(after).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(before[k])))
    if (!Object.keys(cols).length) return cur
    const { data, error } = await c.db.from("notes").update(cols).eq("id", id).eq("updated_at", row.updated_at).select("*")
    if (error) throw error
    if (data.length) return rowToNote(data[0])
  }
  throw new ToolError("The note is being changed elsewhere right now. Try again.")
}

/** Notni ilovida achidighan link (app-shell.tsx: #note=<id>) */
export const noteUrl = (c: McpCtx, id: string) => `${c.origin}/notes#note=${encodeURIComponent(id)}`
