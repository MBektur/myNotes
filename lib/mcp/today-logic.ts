import type { Lesson, Person } from "../schedule-data.ts"
import type { Note, Priority } from "../types.ts"
import { lessonsOn, toMin as clockMin } from "../schedule.ts"
import {
  fromMin,
  lastOccurrence,
  localParts,
  nextOccurrence,
  toMin,
  type ReminderRule,
} from "../../supabase/functions/send-reminders/occurrence.ts"

// today_overview / list_schedule'ning saf hésabliri (Supabase yoq). Test: node --test lib/mcp/today-logic.test.ts
// Chislalar yerlik "yyyy-MM-dd" tékist; sélishturush tékist boyiche.

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
const DAY_MS = 86_400_000

export const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00Z`) + n * DAY_MS).toISOString().slice(0, 10)

/** Rastinla bar bolghan chisla (2026-02-30 yaramsiz) */
export const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00Z`)) && addDays(s, 0) === s

export const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00Z`) - Date.parse(`${from}T00:00Z`)) / DAY_MS)

const weekday = (date: string) => new Date(`${date}T00:00Z`).getUTCDay()
export const weekdayName = (date: string) => WEEKDAYS[weekday(date)]

/** Hepte düshenbidin bashlinidu (jadwel sehipisi bilen oxshash) */
export const weekStart = (date: string) => addDays(date, -((weekday(date) + 6) % 7))

export function isTimeZone(tz: string) {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz })
    return true
  } catch {
    return false
  }
}

/**
 * Saqlanghan tz > argument > UTC. Saqlanghan "UTC" sütunning standart qimmiti bolushi mumkin,
 * shunga u peqet argument bolmisa ishlitilidu.
 */
export function resolveTz(saved: string | null, arg?: string): { tz: string; warning?: string } {
  if (saved && saved !== "UTC" && isTimeZone(saved)) return { tz: saved }
  if (arg && isTimeZone(arg)) return { tz: arg }
  const why = arg ? `Unknown timezone "${arg.slice(0, 60)}"` : "The user has no timezone saved"
  return { tz: "UTC", warning: `${why}; UTC is used, so "today" may be off. Pass timezone as an IANA name such as Europe/Istanbul.` }
}

export function localNow(now: Date, tz: string) {
  const { date, minutes } = localParts(now, tz)
  return { date, time: fromMin(minutes).slice(11) }
}

export const clip = (s: string, max: number) => {
  const flat = s.replace(/\s+/g, " ").trim()
  const chars = [...flat]
  return chars.length > max ? chars.slice(0, max - 1).join("") + "…" : flat
}

const noteTitle = (n: Note) => clip(n.title || n.content || n.checklist[0]?.text || "(untitled)", 100)

export type Alarm = { note_id: string; title: string; time: string; repeats?: string; until?: string; times?: number }

/** Shu kündiki alarm; kün ichide köp qétim chalsa (minut/saet tekrar) bir satirgha yighilidu. */
export function alarmOn(r: ReminderRule, date: string): Omit<Alarm, "note_id" | "title"> | null {
  const start = toMin(`${date}T00:00`)
  if (start === null) return null
  const end = start + 24 * 60 - 1
  const first = nextOccurrence(r, start)
  if (first === null || first > end) return null
  const hhmm = (m: number) => fromMin(m).slice(11)
  const out = { time: hhmm(first) }
  if (!r.repeat) return out
  const { every, unit } = r.repeat
  const repeats = `every ${every} ${unit}${every > 1 ? "s" : ""}`
  const last = lastOccurrence(r, end) ?? first
  if (last === first) return { ...out, repeats }
  return { ...out, repeats, until: hhmm(last), times: (last - first) / (every * (unit === "hour" ? 60 : 1)) + 1 }
}

export type LessonRow = { time: string; person: string; subject: string; flexible?: true; note?: string }

export function lessonRows(people: Person[], lessons: Lesson[], date: string): LessonRow[] {
  const names = new Map(people.map((p) => [p.id, p.name]))
  return lessonsOn(lessons, date, weekday(date))
    .sort((a, b) => clockMin(a.start) - clockMin(b.start) || clockMin(a.end) - clockMin(b.end))
    .map((l) => ({
      time: `${l.start}-${l.end}`,
      person: clip(names.get(l.personId) ?? "(unknown)", 60),
      subject: clip(l.subject, 80),
      flexible: l.flexible ? true : undefined,
      note: l.note ? clip(l.note, 100) : undefined,
    }))
}

export type ScheduleDay = { date: string; weekday: string; lessons: LessonRow[] }

/** [from, to] arilighidiki dersi bar künler; netije maxChars'tin ashsa toxtaydu (total hemishe toluq san). */
export function expandSchedule(people: Person[], lessons: Lesson[], from: string, to: string, maxChars = 28_000) {
  const days: ScheduleDay[] = []
  let total = 0
  let shown = 0
  let chars = 0
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const rows = lessonRows(people, lessons, d)
    total += rows.length
    if (!rows.length || chars > maxChars) continue
    const day: ScheduleDay = { date: d, weekday: weekdayName(d), lessons: [] }
    for (const r of rows) {
      chars += JSON.stringify(r).length
      if (chars > maxChars) break
      day.lessons.push(r)
    }
    shown += day.lessons.length
    if (day.lessons.length) days.push(day)
  }
  return { total, shown, days }
}

const RANK: Record<Priority, number> = { urgent: 0, high: 1, medium: 2, low: 3 }
const rank = (n: Note) => (n.priority ? RANK[n.priority] : 4)
const byPriority = (a: Note, b: Note) => rank(a) - rank(b) || b.updatedAt.localeCompare(a.updatedAt)

export type NoteRow = {
  id: string
  title: string
  status: string
  priority?: string
  deadline?: string
  category?: string
  workspace?: string
  checklist?: string
}

const capped = <T,>(items: T[], max: number) => ({ total: items.length, items: items.slice(0, max) })

/** notes: barliq xatiriler bolsimu bolidu; arshiv we tamamlanghanlar bu yerde süzülidu. */
export function buildOverview(input: {
  notes: Note[]
  workspaces?: Map<string, string>
  people: Person[]
  lessons: Lesson[]
  /** Soralghan kün */
  date: string
  /** Rastinla bügün (overdue shuninggha nisbeten) */
  today: string
}) {
  const { workspaces, people, lessons, date, today } = input
  const open = input.notes.filter((n) => !n.archivedAt && n.status !== "done")
  const row = (n: Note): NoteRow => ({
    id: n.id,
    title: noteTitle(n),
    status: n.status,
    priority: n.priority,
    deadline: n.deadline,
    category: n.category ? clip(n.category, 40) : undefined,
    workspace: n.workspaceId && workspaces?.has(n.workspaceId) ? clip(workspaces.get(n.workspaceId)!, 40) : undefined,
    checklist: n.checklist.length ? `${n.checklist.filter((c) => c.done).length}/${n.checklist.length} done` : undefined,
  })
  const list = (items: Note[], max: number) => capped(items.map(row), max)
  const alarms: Alarm[] = open
    .flatMap((n) =>
      (n.reminders ?? []).flatMap((r) => {
        const a = alarmOn(r, date)
        return a ? [{ note_id: n.id, title: noteTitle(n), ...a }] : []
      })
    )
    .sort((a, b) => a.time.localeCompare(b.time))
  const weekEnd = addDays(date, 7)
  return {
    due: list(open.filter((n) => n.deadline === date).sort(byPriority), 25),
    overdue: list(
      open
        .filter((n) => n.deadline && n.deadline < today && n.deadline !== date)
        .sort((a, b) => b.deadline!.localeCompare(a.deadline!) || byPriority(a, b)),
      15
    ),
    in_progress: list(open.filter((n) => n.status === "in_progress").sort(byPriority), 15),
    important_without_deadline: list(
      open.filter((n) => !n.deadline && (n.priority === "urgent" || n.priority === "high")).sort(byPriority),
      10
    ),
    alarms: capped(alarms, 25),
    lessons: capped(lessonRows(people, lessons, date), 30),
    next_7_days: capped(
      open
        .filter((n) => n.deadline && n.deadline > date && n.deadline <= weekEnd)
        .sort((a, b) => a.deadline!.localeCompare(b.deadline!) || byPriority(a, b))
        .map((n) => ({ id: n.id, title: noteTitle(n), deadline: n.deadline!, weekday: weekdayName(n.deadline!) })),
      15
    ),
  }
}
