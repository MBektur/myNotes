// notes tool'lirining saf mentiqi (DB yoq). Test: node --test lib/mcp/notes-logic.test.ts
// node biwasite ijra qilidu: runtime import'lar nisbiy we .ts bilen bolsun, "@/" bolmisun.
import {
  MAX_EVERY,
  MAX_REMINDERS,
  fromMin,
  localNowMin,
  nextOccurrence,
  toMin,
  type ReminderUnit,
} from "../../supabase/functions/send-reminders/occurrence.ts"
import { normalizeNote } from "../normalize.ts"
import { stripMarkdown } from "../richtext.ts"
import { PRIORITIES, isNoteEmpty, newId, type ChecklistItem, type Note, type NoteColor, type NoteLink, type Priority, type Reminder, type Status } from "../types.ts"
import { ug } from "../ug.ts"
import { ToolError } from "./context.ts"

export const MAX = {
  title: 300,
  content: 50_000,
  category: 60,
  tag: 50,
  tags: 30,
  item: 500,
  checklist: 200,
  url: 2000,
  label: 200,
  links: 50,
} as const

export const LIST_SORTS = ["updated", "created", "deadline", "priority", "title"] as const
export type ListSort = (typeof LIST_SORTS)[number]

/** list_notes jawabining texminiy token chéki (MCP istemchiliri ~25k'da késidu) */
const LIST_BUDGET = 15_000
/** get_note bir qétimda qayturidighan mezmun uzunluqi (herp) */
export const CONTENT_PAGE = 12_000

// ---------------------------------------------------------------- tékist

// Postgres text/jsonb NUL'ni qobul qilmaydu
const clean = (s: string) => ug(s.replace(/\u0000/g, "")).trim()
const text = (s: string | null | undefined) => (s ? clean(s) || undefined : undefined)
const line = (s: string | null | undefined) => text(s)?.replace(/\s*[\r\n]+\s*/g, " ")

/** Izdesh üchün: ی/ى, chong-kichik herp we Türkche İ/ı perqini yoqitidu */
export const fold = (s: string) => clean(s.normalize("NFC")).toLowerCase().replace(/\u0307/g, "").replace(/ı/g, "i")

const cleanTag = (s: string) => line(s.trim().replace(/^#+/, ""))

function cut(s: string, max: number) {
  const a = Array.from(s)
  return a.length > max ? a.slice(0, max).join("") + "…" : s
}

/** Bosh sahelerni tashlaydu (jawab qisqa bolsun) */
function compact<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== "" && v !== false && !(Array.isArray(v) && !v.length))
  ) as Partial<T>
}

// ---------------------------------------------------------------- tekshürüsh

export function checkDate(s: string, field: string): string {
  const v = s.trim()
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v)
  if (m) {
    const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
    if (d.toISOString().slice(0, 10) === v) return v
  }
  throw new ToolError(`${field}: "${cut(s, 40)}" is not a real date. Use yyyy-MM-dd, e.g. 2026-03-09.`)
}

export type ReminderInput = { at: string; repeat?: { every?: number; unit: ReminderUnit } }
export type LinkInput = { url: string; label?: string }

function toReminder(r: ReminderInput): Reminder {
  const at = r.at.trim()
  if (toMin(at) === null) {
    throw new ToolError(`Reminder time "${cut(r.at, 40)}" is not valid. Use the user's local time as yyyy-MM-ddTHH:mm (no seconds or time zone), e.g. 2026-03-09T09:00.`)
  }
  checkDate(at.slice(0, 10), "Reminder date")
  if (!r.repeat) return { id: newId(), at }
  const every = r.repeat.every ?? 1
  if (!Number.isInteger(every) || every < 1 || every > MAX_EVERY) throw new ToolError(`Reminder repeat.every must be a whole number from 1 to ${MAX_EVERY}.`)
  return { id: newId(), at, repeat: { every, unit: r.repeat.unit } }
}

function toLink(l: LinkInput): NoteLink {
  const url = clean(l.url)
  let ok = false
  try {
    ok = /^https?:\/\//i.test(url) && !/\s/.test(url) && !!new URL(url)
  } catch {
    // yaramsiz URL
  }
  if (!ok) throw new ToolError(`Link "${cut(l.url, 100)}" is not allowed. Give a full URL that starts with https:// or http://.`)
  const label = line(l.label)
  return label ? { id: newId(), url, label } : { id: newId(), url }
}

function toItem(s: string): ChecklistItem {
  const t = line(s)
  if (!t) throw new ToolError("Checklist items cannot be empty.")
  return { id: newId(), text: t, done: false }
}

function mergeTags(cur: string[], add: string[]): string[] {
  const out = [...cur]
  for (const raw of add) {
    const t = cleanTag(raw)
    if (!t) throw new ToolError("Tags cannot be empty.")
    if (!out.includes(t)) out.push(t)
  }
  return out
}

/** Oxshash url bar bolsa qayta qoshmaydu; peqet label'ni yéngilaydu */
function mergeLinks(cur: NoteLink[], add: LinkInput[]): NoteLink[] {
  const out = [...cur]
  for (const l of add.map(toLink)) {
    const i = out.findIndex((x) => x.url === l.url)
    if (i < 0) out.push(l)
    else if (l.label) out[i] = { ...out[i], label: l.label }
  }
  return out
}

function mergeReminders(cur: Reminder[], add: ReminderInput[]): Reminder[] {
  const key = (r: Reminder) => `${r.at}|${r.repeat?.every}|${r.repeat?.unit}`
  const out = [...cur]
  for (const r of add.map(toReminder)) if (!out.some((x) => key(x) === key(r))) out.push(r)
  return out
}

function limit(n: number, max: number, what: string) {
  if (n > max) throw new ToolError(`A note can have at most ${max} ${what}; this would make ${n}. Remove some or use another note.`)
}

function limitContent(s: string | undefined) {
  if (s && s.length > MAX.content) throw new ToolError(`Content is limited to ${MAX.content} characters; this would be ${s.length}. Split it into several notes.`)
}

// ---------------------------------------------------------------- workspace

export type WorkspaceRef = { id: string; name: string; emoji?: string }

/** id yaki ad boyiche tapidu; tépilmisa barlirini körsitidu */
export function resolveWorkspace(list: WorkspaceRef[], ref: string): WorkspaceRef {
  const byId = list.find((w) => w.id === ref.trim())
  if (byId) return byId
  const show = (ws: WorkspaceRef[]) => ws.slice(0, 30).map((w) => `"${cut(w.name, 60)}" (id ${w.id})`).join(", ")
  const exact = list.filter((w) => clean(w.name) === clean(ref))
  const hits = exact.length ? exact : list.filter((w) => fold(w.name) === fold(ref))
  if (hits.length === 1) return hits[0]
  if (hits.length) throw new ToolError(`Several workspaces are called "${cut(ref, 60)}". Use an id: ${show(hits)}.`)
  throw new ToolError(
    list.length
      ? `No workspace "${cut(ref, 60)}". Existing workspaces: ${show(list)}. New ones can only be made in the app.`
      : `No workspace "${cut(ref, 60)}": the user has none yet. Leave workspace out; they can be made in the app.`
  )
}

// ---------------------------------------------------------------- izdesh / tizish

export type NoteFilter = {
  query?: string
  status?: Status[]
  priority?: Priority[]
  workspaceId?: string
  category?: string
  tags?: string[]
  deadline_from?: string
  deadline_to?: string
  overdue?: boolean
}

export const isOverdue = (n: Note, today: string) => !!n.deadline && n.status !== "done" && n.deadline < today

/** filters.ts bilen oxshash, lékin: her söz ayrim izdilinidu we "bügün" paydilanghuchining saet dilimida */
export function filterNotes(notes: Note[], f: NoteFilter, today: string, wsNames: ReadonlyMap<string, string>): Note[] {
  const from = f.deadline_from === undefined ? undefined : checkDate(f.deadline_from, "deadline_from")
  const to = f.deadline_to === undefined ? undefined : checkDate(f.deadline_to, "deadline_to")
  if (from && to && from > to) throw new ToolError(`deadline_from (${from}) is after deadline_to (${to}).`)
  const words = fold(f.query ?? "").split(/\s+/).map((w) => w.replace(/^#+/, "")).filter(Boolean)
  const category = f.category === undefined ? undefined : fold(f.category)
  const tags = f.tags?.map((t) => fold(cleanTag(t) ?? "")).filter(Boolean) ?? []

  return notes.filter((n) => {
    if (f.status?.length && !f.status.includes(n.status)) return false
    if (f.priority?.length && !(n.priority && f.priority.includes(n.priority))) return false
    if (f.workspaceId && n.workspaceId !== f.workspaceId) return false
    if (category && fold(n.category ?? "") !== category) return false
    if (tags.length) {
      const own = n.tags.map(fold)
      if (!tags.every((t) => own.includes(t))) return false
    }
    if (from && !(n.deadline && n.deadline >= from)) return false
    if (to && !(n.deadline && n.deadline <= to)) return false
    if (f.overdue && !isOverdue(n, today)) return false
    if (!words.length) return true
    const hay = fold(
      [
        n.workspaceId && wsNames.get(n.workspaceId),
        n.title,
        n.content,
        n.category,
        ...n.tags,
        ...n.links.flatMap((l) => [l.url, l.label]),
        ...n.checklist.map((c) => c.text),
      ]
        .filter(Boolean)
        .join("\n")
    )
    return words.every((w) => hay.includes(w))
  })
}

export function sortNotes(notes: Note[], by: ListSort): Note[] {
  const rank = (n: Note) => (n.priority ? PRIORITIES.indexOf(n.priority) : -1)
  const title = (a: Note, b: Note) => (a.title ?? "").localeCompare(b.title ?? "")
  const cmp: Record<ListSort, (a: Note, b: Note) => number> = {
    updated: (a, b) => b.updatedAt.localeCompare(a.updatedAt),
    created: (a, b) => b.createdAt.localeCompare(a.createdAt),
    // Mudditi yoqlar hemishe axirida
    deadline: (a, b) => (a.deadline ?? "9999").localeCompare(b.deadline ?? "9999"),
    priority: (a, b) => rank(b) - rank(a) || title(a, b),
    title,
  }
  // id: sahifilar arisida tertip muqim bolsun
  return [...notes].sort((a, b) => cmp[by](a, b) || a.id.localeCompare(b.id))
}

const minute = (iso: string) => iso.slice(0, 16) + "Z"
const progress = (n: Note) => (n.checklist.length ? `${n.checklist.filter((c) => c.done).length}/${n.checklist.length}` : undefined)

export function noteRow(n: Note, today: string, wsNames: ReadonlyMap<string, string>) {
  return compact({
    id: n.id,
    title: n.title && cut(n.title, 120),
    status: n.status,
    priority: n.priority,
    deadline: n.deadline,
    overdue: isOverdue(n, today),
    workspace: n.workspaceId && cut(wsNames.get(n.workspaceId) ?? "", 60),
    category: n.category && cut(n.category, 60),
    tags: n.tags.slice(0, 10).map((t) => cut(t, 40)),
    checklist: progress(n),
    attachments: n.attachments?.length,
    excerpt: n.content && cut(stripMarkdown(n.content.slice(0, 1000)).replace(/\s+/g, " ").trim(), 120),
    updated: minute(n.updatedAt),
    archived: !!n.archivedAt,
  })
}

/** Texminiy token: Ereb herpi ~1, ASCII (uuid köp) ~0.5 */
function tokens(s: string) {
  let t = 0
  for (const ch of s) t += ch.charCodeAt(0) < 128 ? 0.5 : 1
  return t
}

/** Bir sahife. Chek toshsa limit'tin az qaytidu; next_offset dawamini körsitidu. */
export function listPage(notes: Note[], offset: number, max: number, today: string, wsNames: ReadonlyMap<string, string>) {
  const rows: ReturnType<typeof noteRow>[] = []
  let used = 0
  for (const n of notes.slice(offset, offset + max)) {
    const row = noteRow(n, today, wsNames)
    used += tokens(JSON.stringify(row))
    if (rows.length && used > LIST_BUDGET) break
    rows.push(row)
  }
  const next = offset + rows.length
  return {
    total: notes.length,
    offset,
    returned: rows.length,
    ...(rows.length && next < notes.length ? { next_offset: next } : null),
    notes: rows,
  }
}

// ---------------------------------------------------------------- tepsilat

export type DetailOpts = { url: string; tz: string | null; now: Date; workspace?: WorkspaceRef }

function detailBase(n: Note, o: DetailOpts) {
  const nowMin = localNowMin(o.now, o.tz ?? "UTC")
  const next = (r: Reminder) => {
    const v = o.tz ? nextOccurrence(r, nowMin) : null
    return v === null ? undefined : fromMin(v)
  }
  const today = fromMin(nowMin).slice(0, 10)
  return {
    id: n.id,
    url: o.url,
    title: n.title,
    status: n.status,
    priority: n.priority,
    deadline: n.deadline,
    overdue: isOverdue(n, today),
    workspace: n.workspaceId ? compact({ id: n.workspaceId, name: o.workspace?.name }) : undefined,
    category: n.category,
    tags: n.tags,
    color: n.color,
    checklist: n.checklist,
    links: n.links,
    reminders: n.reminders?.map((r) => compact({ ...r, next: next(r) })),
    attachments: n.attachments?.map(({ id, kind, name, size, type }) => ({ id, kind, name, size, type })),
    created: minute(n.createdAt),
    updated: minute(n.updatedAt),
    archived: n.archivedAt && minute(n.archivedAt),
  }
}

/** get_note: hemmisi. Bek uzun mezmun parche-parche qaytidu. */
export function noteDetail(n: Note, o: DetailOpts, contentOffset = 0) {
  const all = Array.from(n.content ?? "")
  const end = Math.min(all.length, contentOffset + CONTENT_PAGE)
  const partial = contentOffset > 0 || end < all.length
  return compact({
    ...detailBase(n, o),
    content: all.slice(contentOffset, end).join(""),
    ...(partial
      ? {
          content_part: `characters ${Math.min(contentOffset, all.length)}-${end} of ${all.length}; do not send this part back as content, it would drop the rest`,
          next_content_offset: end < all.length ? end : undefined,
        }
      : null),
  })
}

/** create/update jawabi: mezmunni qaytidin toluq yollimaymiz */
export function noteSaved(n: Note, o: DetailOpts) {
  const c = n.content ?? ""
  const base = detailBase(n, o)
  return c.length <= 300 ? compact({ ...base, content: c }) : compact({ ...base, content_excerpt: cut(c, 200), content_length: c.length })
}

/** alarmsOn: reminder_settings.enabled */
export function reminderWarnings(n: Note, added: ReminderInput[] | undefined, o: { tz: string | null; now: Date; alarmsOn: boolean }): string[] {
  if (!added?.length) return []
  const out: string[] = []
  if (o.tz === null || !o.alarmsOn) {
    out.push("Reminders are saved, but alarms will not ring until the user turns on notifications under Reminders in the myNotes app menu.")
  }
  if (o.tz !== null) {
    const nowMin = localNowMin(o.now, o.tz)
    const past = added.filter((r) => !r.repeat && (toMin(r.at.trim()) ?? 0) < nowMin).map((r) => r.at.trim())
    if (past.length) out.push(`Already in the past (user's local time is ${fromMin(nowMin)}): ${past.join(", ")}.`)
  }
  if (n.status === "done" || n.archivedAt) out.push("Alarms do not ring for notes that are done or archived.")
  return out
}

// ---------------------------------------------------------------- qurush / özgertish

export type NoteFields = {
  title?: string | null
  content?: string | null
  status?: Status
  priority?: Priority | null
  deadline?: string | null
  category?: string | null
  color?: NoteColor | null
}

export type CreateInput = NoteFields & { tags?: string[]; checklist?: string[]; links?: LinkInput[]; reminders?: ReminderInput[] }

export type UpdateInput = NoteFields & {
  /** tool ichide workspaceId'gha aylandurulidu */
  workspace?: string | null
  append_content?: string
  add_tags?: string[]
  remove_tags?: string[]
  add_checklist?: string[]
  check_items?: string[]
  uncheck_items?: string[]
  remove_checklist_items?: string[]
  add_links?: LinkInput[]
  remove_links?: string[]
  add_reminders?: ReminderInput[]
  remove_reminders?: string[]
}

function fields(f: NoteFields): Partial<Note> {
  const p: Partial<Note> = {}
  if (f.title !== undefined) p.title = line(f.title)
  if (f.content !== undefined) p.content = text(f.content)
  if (f.status !== undefined) p.status = f.status
  if (f.priority !== undefined) p.priority = f.priority ?? undefined
  if (f.deadline !== undefined) p.deadline = f.deadline?.trim() ? checkDate(f.deadline, "deadline") : undefined
  if (f.category !== undefined) p.category = line(f.category)
  if (f.color !== undefined) p.color = f.color ?? undefined
  return p
}

/** Standart qimmetler ilovadiki "add" bilen oxshash (notes-store.tsx) */
export function buildNote(f: CreateInput, workspaceId: string | undefined, now: Date): Note {
  const p = fields(f)
  if (!p.title && !p.content) throw new ToolError("Give the note a non-empty title or content.")
  limitContent(p.content)
  const tags = mergeTags([], f.tags ?? [])
  const checklist = (f.checklist ?? []).map(toItem)
  const links = mergeLinks([], f.links ?? [])
  const reminders = mergeReminders([], f.reminders ?? [])
  limit(tags.length, MAX.tags, "tags")
  limit(checklist.length, MAX.checklist, "checklist items")
  limit(links.length, MAX.links, "links")
  limit(reminders.length, MAX_REMINDERS, "reminders")
  const iso = now.toISOString()
  return normalizeNote({
    ...p,
    id: newId(),
    status: p.status ?? "todo",
    workspaceId,
    tags,
    checklist,
    links,
    reminders: reminders.length ? reminders : undefined,
    createdAt: iso,
    updatedAt: iso,
  })
}

/** Notqa baghliq bolmighan ziddiyetler (DB'ni oqushtin burun) */
export function checkUpdate(u: UpdateInput) {
  if (!Object.values(u).some((v) => v !== undefined && !(Array.isArray(v) && !v.length))) {
    throw new ToolError("Nothing to change: give at least one field besides id.")
  }
  if (u.content !== undefined && u.append_content !== undefined) {
    throw new ToolError("Use either content (replaces the whole text) or append_content (adds to the end), not both.")
  }
  if (u.append_content !== undefined && !text(u.append_content)) throw new ToolError("append_content is empty.")
  const both = (a: string[] | undefined, b: string[] | undefined, norm: (s: string) => string | undefined, one: string, two: string) => {
    const set = new Set(a?.map(norm))
    const hit = b?.find((x) => set.has(norm(x)))
    if (hit !== undefined) throw new ToolError(`"${cut(hit, 80)}" is in both ${one} and ${two}. Choose one.`)
  }
  both(u.add_tags, u.remove_tags, cleanTag, "add_tags", "remove_tags")
  both(u.add_links?.map((l) => l.url), u.remove_links, clean, "add_links", "remove_links")
}

/** id yaki del tékist boyiche bir element; tépilmisa yaki köp bolsa barlirini körsitidu */
function pick<T extends { id: string }>(items: T[], ref: string, value: (x: T) => string, what: string, loose = false): T {
  const r = clean(ref)
  const byId = items.find((x) => x.id === r)
  if (byId) return byId
  let hits = items.filter((x) => clean(value(x)) === r)
  if (!hits.length && loose) hits = items.filter((x) => fold(value(x)) === fold(r))
  if (hits.length === 1) return hits[0]
  const list = (hits.length ? hits : items).slice(0, 20).map((x) => `"${cut(value(x), 80)}" (id ${x.id})`).join(", ")
  if (hits.length) throw new ToolError(`Several ${what}s match "${cut(ref, 80)}". Use an id: ${list}.`)
  throw new ToolError(`No ${what} "${cut(ref, 80)}" on this note. ${items.length ? `It has: ${list}.` : `It has no ${what}s.`}`)
}

function patchChecklist(cur: ChecklistItem[], u: UpdateInput): ChecklistItem[] {
  const ids = (refs?: string[]) => new Set(refs?.map((r) => pick(cur, r, (c) => c.text, "checklist item", true).id))
  const on = ids(u.check_items)
  const off = ids(u.uncheck_items)
  const gone = ids(u.remove_checklist_items)
  for (const c of cur) {
    if (Number(on.has(c.id)) + Number(off.has(c.id)) + Number(gone.has(c.id)) > 1) {
      throw new ToolError(`Checklist item "${cut(c.text, 80)}" is in more than one of check_items, uncheck_items and remove_checklist_items. Choose one.`)
    }
  }
  return [
    ...cur.filter((c) => !gone.has(c.id)).map((c) => (on.has(c.id) ? { ...c, done: true } : off.has(c.id) ? { ...c, done: false } : c)),
    ...(u.add_checklist ?? []).map(toItem),
  ]
}

function patchTags(cur: string[], u: UpdateInput): string[] {
  const gone = new Set<string>()
  for (const raw of u.remove_tags ?? []) {
    const t = cleanTag(raw) ?? ""
    const hits = cur.includes(t) ? [t] : cur.filter((x) => fold(x) === fold(t))
    if (!hits.length) throw new ToolError(`This note has no tag "${cut(raw, 60)}". ${cur.length ? `Its tags: ${cur.join(", ")}.` : "It has no tags."}`)
    hits.forEach((h) => gone.add(h))
  }
  return mergeTags(cur.filter((t) => !gone.has(t)), u.add_tags ?? [])
}

/**
 * patchNote üchün: peqet heqiqeten özgergen saheler (undefined = tazilash). Boshqa özgirish bolmisa {} -> héchnerse yézilmaydu.
 * workspaceId: undefined = tegme, null = tazila.
 */
export function buildPatch(n: Note, u: UpdateInput, workspaceId?: string | null): Partial<Note> {
  const p = fields(u)
  if (workspaceId !== undefined) p.workspaceId = workspaceId ?? undefined
  const extra = text(u.append_content)
  if (extra) p.content = n.content ? `${n.content}\n${extra}` : extra
  if ("content" in p) limitContent(p.content)

  if (u.add_tags?.length || u.remove_tags?.length) {
    p.tags = patchTags(n.tags, u)
    if (u.add_tags?.length) limit(p.tags.length, MAX.tags, "tags")
  }
  if (u.add_checklist?.length || u.check_items?.length || u.uncheck_items?.length || u.remove_checklist_items?.length) {
    p.checklist = patchChecklist(n.checklist, u)
    if (u.add_checklist?.length) limit(p.checklist.length, MAX.checklist, "checklist items")
  }
  if (u.add_links?.length || u.remove_links?.length) {
    const gone = new Set(u.remove_links?.map((r) => pick(n.links, r, (l) => l.url, "link").id))
    p.links = mergeLinks(n.links.filter((l) => !gone.has(l.id)), u.add_links ?? [])
    if (u.add_links?.length) limit(p.links.length, MAX.links, "links")
  }
  if (u.add_reminders?.length || u.remove_reminders?.length) {
    const cur = n.reminders ?? []
    const gone = new Set(u.remove_reminders?.map((r) => pick(cur, r, (x) => x.at, "reminder").id))
    const next = mergeReminders(cur.filter((r) => !gone.has(r.id)), u.add_reminders ?? [])
    limit(next.length, MAX_REMINDERS, "reminders")
    p.reminders = next.length ? next : undefined
  }

  const norm = normalizeNote(p)
  const out = Object.fromEntries(
    Object.entries(norm).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(n[k as keyof Note]))
  ) as Partial<Note>
  if (Object.keys(out).length && isNoteEmpty({ ...n, ...out })) {
    throw new ToolError("This would leave the note completely empty. Use archive_note if the user wants it gone.")
  }
  return out
}

/** Eng köp ishlitilgenler aldida */
export function tally(values: (string | null | undefined)[], max = 100): { name: string; notes: number }[] {
  const m = new Map<string, number>()
  for (const v of values) if (v) m.set(v, (m.get(v) ?? 0) + 1)
  return [...m].map(([name, notes]) => ({ name, notes })).sort((a, b) => b.notes - a.notes || a.name.localeCompare(b.name)).slice(0, max)
}
