import type { McpServer } from "@modelcontextprotocol/server"
import { z } from "zod"
import { noteToRow, rowToNote } from "@/lib/notes-map"
import { NOTE_COLORS, PRIORITIES, STATUSES, type Note } from "@/lib/types"
import { MAX_EVERY, MAX_REMINDERS, REMINDER_UNITS, localParts } from "@/supabase/functions/send-reminders/occurrence"
import { logError, runTool, type McpCtx } from "../context"
import { getNote, noteUrl, patchNote } from "../note-patch"
import {
  LIST_SORTS,
  MAX,
  buildNote,
  buildPatch,
  checkUpdate,
  filterNotes,
  listPage,
  noteDetail,
  noteSaved,
  reminderWarnings,
  resolveWorkspace,
  sortNotes,
  type DetailOpts,
  type ReminderInput,
  type WorkspaceRef,
} from "../notes-logic"
import { loadWorkspaces } from "./workspaces"

const PAGE = 1000 // Supabase bir sorashta eng köp 1000 qur qayturidu
const MAX_ROWS = 10_000 // xatire (memory) chéki: eng yéngiliri
const LIST_COLS = "id,status,title,content,category,workspace_id,archived_at,tags,priority,deadline,links,checklist,attachments,created_at,updated_at"

const read = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
const write = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false }

const MARKDOWN =
  "Content is plain text with a small Markdown subset: **bold**, *italic*, ~~strikethrough~~, ==highlight==, and lines starting with \"- \" or \"1. \". Headings, tables, code blocks and [links](url) are not rendered; put URLs in links and to-dos in the checklist."

// ---------------------------------------------------------------- schema

const id = z.string().min(1).max(200).describe("Note id from list_notes")
const status = z.enum(STATUSES)
const priority = z.enum(PRIORITIES)
const color = z.enum(NOTE_COLORS)
const workspace = z.string().min(1).max(200)
const tag = z.string().min(1).max(MAX.tag)
const item = z.string().min(1).max(MAX.item)
const ref = z.string().min(1).max(MAX.url)
const link = z.strictObject({
  url: z.string().min(1).max(MAX.url).describe("Full http(s) URL"),
  label: z.string().max(MAX.label).optional(),
})
const reminder = z.strictObject({
  at: z.string().max(40).describe("User's local time, yyyy-MM-ddTHH:mm"),
  repeat: z
    .strictObject({ every: z.number().int().min(1).max(MAX_EVERY).optional().describe("Default 1"), unit: z.enum(REMINDER_UNITS) })
    .optional()
    .describe("Leave out for a one-time alarm"),
})

// ---------------------------------------------------------------- DB

/** Peqet enum / DB'din kelgen qimmetler sorghugha kiridu; paydilanghuchi tékisti JS'ta süzülidu */
async function loadNotes(c: McpCtx, f: { archived: boolean; status?: string[]; priority?: string[]; workspaceId?: string }): Promise<Note[]> {
  const out: Note[] = []
  for (let from = 0; from < MAX_ROWS; from += PAGE) {
    let q = c.db.from("notes").select(LIST_COLS)
    q = f.archived ? q.not("archived_at", "is", null) : q.is("archived_at", null)
    if (f.status?.length) q = q.in("status", f.status)
    if (f.priority?.length) q = q.in("priority", f.priority)
    if (f.workspaceId) q = q.eq("workspace_id", f.workspaceId)
    const { data, error } = await q
      .order("updated_at", { ascending: false })
      .order("id", { ascending: true })
      .range(from, from + PAGE - 1)
    if (error) throw error
    out.push(...data.map(rowToNote))
    if (data.length < PAGE) break
  }
  return out
}

async function detailOpts(c: McpCtx, n: Note, workspaces?: WorkspaceRef[]): Promise<DetailOpts> {
  const [tz, list] = await Promise.all([c.tz(), workspaces ?? (n.workspaceId ? loadWorkspaces(c) : [])])
  return { url: noteUrl(c, n.id), tz, now: new Date(), workspace: list.find((w) => w.id === n.workspaceId) }
}

/**
 * Saqlanghan notning jawabi + hatirlatma agahlandurushliri. Not alliqachan yézildi: bu yerdiki oqush xatasi
 * tool xatasi bolmisun, bolmisa model qayta qurup / qoshup qoyidu (tz yézishtin burun oqulidu).
 */
async function saved(c: McpCtx, n: Note, added?: ReminderInput[], workspaces?: WorkspaceRef[]) {
  const o = await detailOpts(c, n, workspaces ?? (n.workspaceId ? await loadWorkspaces(c).catch(() => []) : []))
  let warnings: string[] = []
  if (added?.length) {
    const { data, error } = await c.db.from("reminder_settings").select("enabled").maybeSingle()
    if (error) logError(error)
    warnings = reminderWarnings(n, added, { ...o, alarmsOn: error ? true : !!data?.enabled })
  }
  return { ...noteSaved(n, o), ...(warnings.length ? { warnings } : null) }
}

// ---------------------------------------------------------------- tools

export function registerNoteTools(server: McpServer) {
  server.registerTool(
    "list_notes",
    {
      title: "List and search notes",
      description:
        "Find the user's notes. All filters are combined (AND); without filters it lists every active note, including done ones. " +
        "Returns the total count and short rows: content is only an excerpt, so call get_note for the full text. If next_offset is present there are more results.",
      inputSchema: z.strictObject({
        query: z
          .string()
          .max(200)
          .optional()
          .describe("Words that must all appear in the title, content, category, tags, checklist, links or workspace name. Case-insensitive, matches parts of words."),
        status: z.array(status).max(STATUSES.length).optional().describe("Any of these"),
        priority: z.array(priority).max(PRIORITIES.length).optional().describe("Any of these"),
        workspace: workspace.optional().describe("Workspace id or name"),
        category: z.string().max(200).optional().describe("Exact category name"),
        tags: z.array(z.string().max(200)).max(20).optional().describe("Notes that have all of these tags"),
        deadline_from: z.string().max(40).optional().describe("yyyy-MM-dd, inclusive. Leaves out notes without a deadline."),
        deadline_to: z.string().max(40).optional().describe("yyyy-MM-dd, inclusive. Leaves out notes without a deadline."),
        overdue: z.boolean().optional().describe("true: only unfinished notes whose deadline has passed"),
        archived: z.boolean().optional().describe("true: only archived notes. Default: only active notes."),
        sort: z
          .enum(LIST_SORTS)
          .optional()
          .describe("Default updated. updated/created: newest first; deadline: soonest first; priority: urgent first; title: A-Z."),
        limit: z.number().int().min(1).max(100).optional().describe("Default 30"),
        offset: z.number().int().min(0).optional().describe("next_offset of the previous call"),
      }),
      annotations: read,
    },
    async (a, ctx) =>
      runTool(ctx.http?.authInfo, async (c) => {
        const [workspaces, tz] = await Promise.all([loadWorkspaces(c), c.tz()])
        const names = new Map(workspaces.map((w) => [w.id, w.name]))
        const today = localParts(new Date(), tz ?? "UTC").date
        const f = { ...a, workspaceId: a.workspace === undefined ? undefined : resolveWorkspace(workspaces, a.workspace).id }
        const notes = await loadNotes(c, { archived: !!a.archived, status: a.status, priority: a.priority, workspaceId: f.workspaceId })
        const found = sortNotes(filterNotes(notes, f, today, names), a.sort ?? "updated")
        return listPage(found, a.offset ?? 0, a.limit ?? 30, today, names)
      })
  )

  server.registerTool(
    "get_note",
    {
      title: "Read a note",
      description:
        "One note in full: content, checklist and link ids, reminders (local time; next = next ring), attachment metadata, and a url that opens it in the app. Very long content comes in parts: repeat with content_offset.",
      inputSchema: z.strictObject({
        id,
        content_offset: z.number().int().min(0).optional().describe("next_content_offset of the previous call"),
      }),
      annotations: read,
    },
    async (a, ctx) =>
      runTool(ctx.http?.authInfo, async (c) => {
        const n = await getNote(c, a.id)
        return noteDetail(n, await detailOpts(c, n), a.content_offset)
      })
  )

  server.registerTool(
    "create_note",
    {
      title: "Create a note",
      description:
        `Create a note (also used for tasks and to-dos). Needs a title or content; everything else is optional, so only set what the user asked for. Not idempotent: calling twice makes two notes. ${MARKDOWN}`,
      inputSchema: z.strictObject({
        title: z.string().max(MAX.title).nullish(),
        content: z.string().max(MAX.content).nullish(),
        status: status.optional().describe("Default todo"),
        priority: priority.nullish(),
        deadline: z.string().max(40).nullish().describe("yyyy-MM-dd"),
        workspace: workspace.nullish().describe("Existing workspace id or name (see list_workspaces)"),
        category: z.string().max(MAX.category).nullish().describe("Free text; reuse an existing category when one fits"),
        tags: z.array(tag).max(MAX.tags).optional().describe("Without #"),
        color: color.nullish().describe("Default: chosen from the category"),
        checklist: z.array(item).max(MAX.checklist).optional().describe("Item texts, in order"),
        links: z.array(link).max(MAX.links).optional(),
        reminders: z.array(reminder).max(MAX_REMINDERS).optional().describe("Alarms sent as push notifications"),
      }),
      annotations: write,
    },
    async (a, ctx) =>
      runTool(ctx.http?.authInfo, async (c) => {
        const workspaces = a.workspace ? await loadWorkspaces(c) : []
        const note = buildNote(a, a.workspace ? resolveWorkspace(workspaces, a.workspace).id : undefined, new Date())
        await c.tz()
        const { data, error } = await c.db.from("notes").insert(noteToRow(note)).select("*").single()
        if (error) throw error
        return saved(c, rowToNote(data), a.reminders, workspaces)
      })
  )

  server.registerTool(
    "update_note",
    {
      title: "Update a note",
      description:
        "Change parts of a note. Fields you leave out stay unchanged; null clears a field. content replaces the whole text, so use append_content to add to it. " +
        "Lists (tags, checklist, links, reminders) are changed with the add_/remove_ fields only; existing entries are kept. " +
        "To move a reminder, remove the old one and add the new one in the same call. " +
        MARKDOWN,
      inputSchema: z.strictObject({
        id,
        title: z.string().max(MAX.title).nullable().optional(),
        content: z.string().max(MAX.content).nullable().optional().describe("Replaces the whole text"),
        append_content: z.string().max(MAX.content).optional().describe("Added on a new line at the end"),
        status: status.optional(),
        priority: priority.nullable().optional(),
        deadline: z.string().max(40).nullable().optional().describe("yyyy-MM-dd"),
        workspace: workspace.nullable().optional().describe("Existing workspace id or name"),
        category: z.string().max(MAX.category).nullable().optional(),
        color: color.nullable().optional(),
        add_tags: z.array(tag).max(MAX.tags).optional(),
        remove_tags: z.array(z.string().max(200)).max(100).optional(),
        add_checklist: z.array(item).max(MAX.checklist).optional().describe("Texts of new items, added at the end"),
        check_items: z.array(ref).max(MAX.checklist).optional().describe("Mark as done: item id or exact text"),
        uncheck_items: z.array(ref).max(MAX.checklist).optional().describe("Mark as not done: item id or exact text"),
        remove_checklist_items: z.array(ref).max(MAX.checklist).optional().describe("Item id or exact text"),
        add_links: z.array(link).max(MAX.links).optional().describe("A URL the note already has only gets the new label"),
        remove_links: z.array(ref).max(MAX.links).optional().describe("Link id or exact URL"),
        add_reminders: z.array(reminder).max(MAX_REMINDERS).optional(),
        remove_reminders: z.array(ref).max(MAX_REMINDERS).optional().describe("Reminder id or its at value"),
      }),
      annotations: { ...write, destructiveHint: true }, // content / title almashturulidu
    },
    async ({ id, ...u }, ctx) =>
      runTool(ctx.http?.authInfo, async (c) => {
        checkUpdate(u)
        const workspaces = u.workspace ? await loadWorkspaces(c) : undefined
        const workspaceId = u.workspace ? resolveWorkspace(workspaces ?? [], u.workspace).id : u.workspace
        await c.tz()
        const n = await patchNote(c, id, (cur) => buildPatch(cur, u, workspaceId))
        return saved(c, n, u.add_reminders, workspaces)
      })
  )

  server.registerTool(
    "archive_note",
    {
      title: "Archive a note",
      description:
        "Move a note to the archive: it leaves the lists, board and calendar and its alarms stop, but nothing is lost and restore_note brings it back. Use this when the user asks to delete a note, and say it was archived; permanent deletion is only possible in the app. For finished work set status done instead.",
      inputSchema: z.strictObject({ id }),
      annotations: { ...write, idempotentHint: true },
    },
    async (a, ctx) =>
      runTool(ctx.http?.authInfo, async (c) => {
        const n = await patchNote(c, a.id, (cur) => (cur.archivedAt ? {} : { archivedAt: new Date().toISOString() }))
        return { id: n.id, title: n.title, archived: true }
      })
  )

  server.registerTool(
    "restore_note",
    {
      title: "Restore a note from the archive",
      description: "Bring an archived note back to the active notes. Find it with list_notes archived=true.",
      inputSchema: z.strictObject({ id }),
      annotations: { ...write, idempotentHint: true },
    },
    async (a, ctx) =>
      runTool(ctx.http?.authInfo, async (c) => {
        const n = await patchNote(c, a.id, (cur) => (cur.archivedAt ? { archivedAt: undefined } : {}))
        return { id: n.id, title: n.title, archived: false, url: noteUrl(c, n.id) }
      })
  )
}
