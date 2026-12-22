import test from "node:test"
import assert from "node:assert/strict"
import type { Lesson, Person } from "../schedule-data.ts"
import type { Note } from "../types.ts"
import {
  addDays,
  alarmOn,
  buildOverview,
  clip,
  daysBetween,
  expandSchedule,
  isDate,
  localNow,
  resolveTz,
  weekStart,
  weekdayName,
} from "./today-logic.ts"

const note = (id: string, n: Partial<Note> = {}): Note => ({
  id, status: "todo", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
  title: id, tags: [], links: [], checklist: [], ...n,
})
const people: Person[] = [{ id: "p", name: "Ali", color: "blue", avail: {} }]
const lesson = (id: string, l: Partial<Lesson> = {}): Lesson => ({
  id, personId: "p", day: 2, start: "09:00", end: "10:00", subject: id, from: "2026-12-01", to: "2026-12-31", ...l,
})
const overview = (o: Partial<Parameters<typeof buildOverview>[0]>) =>
  buildOverview({ notes: [], people: [], lessons: [], date: "2026-12-22", today: "2026-12-22", ...o })
const ids = (l: { items: { id: string }[] }) => l.items.map((x) => x.id)

test("chisla hésabi", () => {
  assert.equal(isDate("2026-02-28"), true)
  for (const s of ["2026-02-30", "2026-13-01", "2026-1-1", "today", ""]) assert.equal(isDate(s), false, s)
  assert.equal(addDays("2026-12-31", 1), "2027-01-01")
  assert.equal(addDays("2026-03-29", 1), "2026-03-30") // DST künimu bir kün
  assert.equal(daysBetween("2026-12-22", "2027-01-01"), 10)
  assert.equal(weekdayName("2026-12-22"), "Tuesday")
  assert.equal(weekStart("2026-12-22"), "2026-12-21")
  assert.equal(weekStart("2026-12-27"), "2026-12-21") // yekshenbe aldinqi düshenbige tewe
})

test("localNow: saet dilimi kün chégrisi", () => {
  const now = new Date("2026-12-22T21:30:00Z")
  assert.deepEqual(localNow(now, "UTC"), { date: "2026-12-22", time: "21:30" })
  assert.deepEqual(localNow(now, "Europe/Istanbul"), { date: "2026-12-23", time: "00:30" })
  assert.deepEqual(localNow(now, "America/Los_Angeles"), { date: "2026-12-22", time: "13:30" })
})

test("resolveTz: saqlanghan > argument > UTC", () => {
  assert.deepEqual(resolveTz("Europe/Istanbul", "Asia/Tokyo"), { tz: "Europe/Istanbul" })
  assert.deepEqual(resolveTz(null, "Asia/Tokyo"), { tz: "Asia/Tokyo" })
  assert.deepEqual(resolveTz("UTC", "Asia/Tokyo"), { tz: "Asia/Tokyo" })
  for (const r of [resolveTz(null), resolveTz("UTC"), resolveTz(null, "Mars/Base")]) {
    assert.equal(r.tz, "UTC")
    assert.ok(r.warning)
  }
})

test("alarm: bir qétimliq, künlük, ayliq", () => {
  assert.deepEqual(alarmOn({ id: "r", at: "2026-12-22T09:30" }, "2026-12-22"), { time: "09:30" })
  assert.equal(alarmOn({ id: "r", at: "2026-12-22T09:30" }, "2026-12-23"), null)
  assert.equal(alarmOn({ id: "r", at: "2026-12-22T23:59" }, "2026-12-22")?.time, "23:59")
  assert.equal(alarmOn({ id: "r", at: "2026-12-23T00:00" }, "2026-12-22"), null)
  const every2 = { id: "r", at: "2026-12-20T08:00", repeat: { every: 2, unit: "day" as const } }
  assert.deepEqual(alarmOn(every2, "2026-12-22"), { time: "08:00", repeats: "every 2 days" })
  assert.equal(alarmOn(every2, "2026-12-21"), null)
  assert.equal(alarmOn(every2, "2026-12-18"), null) // bashlinishtin burun
  const month = { id: "r", at: "2026-10-31T08:00", repeat: { every: 1, unit: "month" as const } }
  assert.equal(alarmOn(month, "2026-11-30")?.time, "08:00")
})

test("alarm: minut/saet tekrar bir satirgha yighilidu", () => {
  const min15 = { id: "r", at: "2026-12-22T09:10", repeat: { every: 15, unit: "minute" as const } }
  assert.deepEqual(alarmOn(min15, "2026-12-22"), { time: "09:10", repeats: "every 15 minutes", until: "23:55", times: 60 })
  assert.deepEqual(alarmOn(min15, "2026-12-23"), { time: "00:10", repeats: "every 15 minutes", until: "23:55", times: 96 })
  const h30 = { id: "r", at: "2026-12-22T20:00", repeat: { every: 30, unit: "hour" as const } }
  assert.equal(alarmOn(h30, "2026-12-23"), null)
  assert.deepEqual(alarmOn(h30, "2026-12-24"), { time: "02:00", repeats: "every 30 hours" })
})

test("overview: due / overdue / in progress / muhim / 7 kün", () => {
  const notes = [
    note("today", { deadline: "2026-12-22" }),
    note("today-urgent", { deadline: "2026-12-22", priority: "urgent" }),
    note("today-done", { deadline: "2026-12-22", status: "done" }),
    note("today-archived", { deadline: "2026-12-22", archivedAt: "2026-12-01T00:00:00.000Z" }),
    note("late", { deadline: "2026-12-01" }),
    note("later", { deadline: "2026-12-21", status: "review" }),
    note("late-done", { deadline: "2026-12-21", status: "done" }),
    note("wip", { status: "in_progress" }),
    note("high", { priority: "high" }),
    note("low", { priority: "low" }),
    note("d7", { deadline: "2026-12-29" }),
    note("d8", { deadline: "2026-12-30" }),
  ]
  const o = overview({ notes })
  assert.deepEqual(ids(o.due), ["today-urgent", "today"])
  assert.deepEqual(ids(o.overdue), ["later", "late"])
  assert.deepEqual(ids(o.in_progress), ["wip"])
  assert.deepEqual(ids(o.important_without_deadline), ["high"])
  assert.deepEqual(ids(o.next_7_days), ["d7"])
  // Etini sorighanda bügünning ishi "ötüp ketken" emes
  const tomorrow = overview({ notes, date: "2026-12-23" })
  assert.deepEqual(ids(tomorrow.overdue), ["later", "late"])
  assert.deepEqual(ids(tomorrow.due), [])
})

test("overview: cheklime total'ni saqlaydu, alarm tertiplinidu, tamamlanghanning alarmi yoq", () => {
  const many = Array.from({ length: 40 }, (_, i) => note(`n${i}`, { deadline: "2026-12-22" }))
  const o = overview({ notes: many })
  assert.equal(o.due.total, 40)
  assert.equal(o.due.items.length, 25)
  const at = (t: string) => [{ id: "r", at: `2026-12-22T${t}` }]
  const a = overview({ notes: [note("b", { reminders: at("18:00") }), note("a", { reminders: at("07:00") }), note("x", { status: "done", reminders: at("08:00") })] })
  assert.deepEqual(a.alarms.items.map((x) => x.note_id), ["a", "b"])
})

test("ders: from/to/exclude, tertip, namelum kishi", () => {
  const lessons = [
    lesson("late", { start: "11:00", end: "12:00", flexible: true, note: "A-1" }),
    lesson("early", { exclude: ["2026-12-29"] }),
    lesson("ended", { to: "2026-12-21" }),
    lesson("other", { day: 3, personId: "gone" }),
  ]
  const o = overview({ people, lessons })
  assert.deepEqual(o.lessons.items.map((l) => l.subject), ["early", "late"])
  const { days, total, shown } = expandSchedule(people, lessons, "2026-12-21", "2026-12-31")
  assert.deepEqual(days.map((d) => [d.date, d.lessons.map((l) => l.subject)]), [
    ["2026-12-22", ["early", "late"]],
    ["2026-12-23", ["other"]],
    ["2026-12-29", ["late"]],
    ["2026-12-30", ["other"]],
  ])
  assert.deepEqual([total, shown], [5, 5])
  assert.equal(days[1].lessons[0].person, "(unknown)")
  const small = expandSchedule(people, lessons, "2026-12-21", "2026-12-31", 200)
  assert.equal(small.total, 5)
  assert.ok(small.shown < 5 && small.shown > 0)
})

test("clip", () => {
  assert.equal(clip("a\n  b", 10), "a b")
  assert.equal(clip("abcdef", 4), "abc…")
})
