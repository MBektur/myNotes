import test from "node:test"
import assert from "node:assert/strict"
import type { Note } from "../types.ts"
import {
  CONTENT_PAGE,
  MAX,
  buildNote,
  buildPatch,
  checkDate,
  checkUpdate,
  filterNotes,
  listPage,
  noteDetail,
  noteSaved,
  reminderWarnings,
  resolveWorkspace,
  sortNotes,
  tally,
  type NoteFilter,
} from "./notes-logic.ts"

const NOW = new Date("2026-03-10T10:00:00Z")
const TODAY = "2026-03-10"
const note = (p: Partial<Note> = {}): Note => ({
  id: "n1",
  status: "todo",
  createdAt: "2026-03-01T00:00:00.000Z",
  updatedAt: "2026-03-01T00:00:00.000Z",
  title: "T",
  tags: [],
  links: [],
  checklist: [],
  ...p,
})
const ws = new Map([["w1", "مەكتەپ"]])
const ids = (notes: Note[], f: NoteFilter) => filterNotes(notes, f, TODAY, ws).map((n) => n.id)

test("izdesh: ی/ى, chong-kichik herp, Türkche i, barliq sahe", () => {
  const list = [
    note({ id: "a", title: "تىل دەرسى" }),
    note({ id: "b", title: "İSTANBUL Gezisi", content: "Işık al" }),
    note({ id: "c", workspaceId: "w1", tags: ["ئۆي"], links: [{ id: "l", url: "https://x.org/Doc", label: "Rapor" }], checklist: [{ id: "i", text: "Süt al", done: false }] }),
  ]
  assert.deepEqual(ids(list, { query: "ت\u06CCل" }), ["a"])
  assert.deepEqual(ids([note({ title: "ت\u06CCل" })], { query: "تىل" }), ["n1"])
  assert.deepEqual(ids(list, { query: "istanbul" }), ["b"])
  assert.deepEqual(ids(list, { query: "IŞIK gezisi" }), ["b"])
  for (const query of ["مەكتەپ", "#ئۆي", "x.org/doc", "rapor", "SÜT"]) assert.deepEqual(ids(list, { query }), ["c"], query)
  assert.deepEqual(ids(list, { query: "istanbul süt" }), [])
  assert.equal(ids(list, { query: "  " }).length, 3)
})

test("süzgüch: status, priority, tags, category, deadline, overdue", () => {
  const list = [
    note({ id: "a", deadline: "2026-03-09", priority: "high", tags: ["Ish", "x"], category: "Okul" }),
    note({ id: "b", deadline: "2026-03-09", status: "done" }),
    note({ id: "c", deadline: TODAY, tags: ["ish"] }),
    note({ id: "d" }),
  ]
  assert.deepEqual(ids(list, { overdue: true }), ["a"])
  assert.deepEqual(ids(list, { overdue: false }).length, 4)
  assert.deepEqual(ids(list, { deadline_from: TODAY }), ["c"])
  assert.deepEqual(ids(list, { deadline_to: "2026-03-09" }), ["a", "b"])
  assert.deepEqual(ids(list, { tags: ["#ish"] }), ["a", "c"])
  assert.deepEqual(ids(list, { tags: ["ish", "x"] }), ["a"])
  assert.deepEqual(ids(list, { category: "okul" }), ["a"])
  assert.deepEqual(ids(list, { status: ["done"] }), ["b"])
  assert.deepEqual(ids(list, { priority: ["high", "urgent"] }), ["a"])
  assert.throws(() => ids(list, { deadline_from: "2026-03-11", deadline_to: TODAY }), /after deadline_to/)
  assert.throws(() => ids(list, { deadline_from: "tomorrow" }), /yyyy-MM-dd/)
})

test("tertip: mudditi yoqlar axirida, teng bolsa id", () => {
  const list = [note({ id: "z" }), note({ id: "b", deadline: "2026-04-01" }), note({ id: "a", deadline: "2026-03-01", priority: "low" }), note({ id: "c", priority: "urgent" })]
  assert.deepEqual(sortNotes(list, "deadline").map((n) => n.id), ["a", "b", "c", "z"])
  assert.deepEqual(sortNotes(list, "priority").map((n) => n.id), ["c", "a", "b", "z"])
  assert.deepEqual(sortNotes(list, "updated").map((n) => n.id), ["a", "b", "c", "z"])
})

test("sahife: chek ichide, hemme not bir qétimdin chiqidu", () => {
  const list = Array.from({ length: 250 }, (_, i) =>
    note({ id: `${i}`.padStart(36, "0"), title: "ئۇيغۇرچە ماۋزۇ ".repeat(20), content: "**مەزمۇن** ".repeat(500), tags: Array(30).fill("خەتكۈچ".repeat(8)) })
  )
  const seen: string[] = []
  let offset = 0
  for (;;) {
    const p = listPage(list, offset, 100, TODAY, ws)
    assert.ok(JSON.stringify(p).length < 30_000)
    assert.equal(p.total, 250)
    seen.push(...p.notes.map((n) => n.id!))
    if (p.next_offset === undefined) break
    offset = p.next_offset
  }
  assert.deepEqual(seen, list.map((n) => n.id))
  assert.deepEqual(listPage(list, 999, 30, TODAY, ws).notes, [])
})

test("qur: bosh saheler yoq, markdown belgisi yoq", () => {
  const [row] = listPage(
    [note({ content: "- **bir**\n- ikki", workspaceId: "w1", checklist: [{ id: "1", text: "a", done: true }, { id: "2", text: "b", done: false }] })],
    0, 30, TODAY, ws
  ).notes
  assert.deepEqual(row, { id: "n1", title: "T", status: "todo", workspace: "مەكتەپ", checklist: "1/2", excerpt: "bir ikki", updated: "2026-03-01T00:00Z" })
})

test("checkDate: heqiqiy sene", () => {
  assert.equal(checkDate("2028-02-29", "deadline"), "2028-02-29")
  for (const bad of ["2026-02-29", "2026-02-30", "2026-13-01", "2026-3-9", "09.03.2026", "0000-00-00", ""]) assert.throws(() => checkDate(bad, "deadline"), /deadline/, bad)
})

test("resolveWorkspace", () => {
  const list = [{ id: "w1", name: "شەخسىي" }, { id: "w2", name: "Okul" }, { id: "w3", name: "okul" }]
  assert.equal(resolveWorkspace(list, "شەخس\u06CCي").id, "w1")
  assert.equal(resolveWorkspace(list, "w3").id, "w3")
  assert.equal(resolveWorkspace(list, "Okul").id, "w2")
  assert.throws(() => resolveWorkspace(list, "OKUL"), /Several.*w2.*w3/)
  assert.throws(() => resolveWorkspace(list, "Iş"), /No workspace.*w1/)
  assert.throws(() => resolveWorkspace([], "x"), /none yet/)
})

test("buildNote: ilovidiki standart qimmetler", () => {
  const n = buildNote({ title: "  ت\u06CCل\nدەرسى " }, undefined, NOW)
  assert.deepEqual({ ...n, id: "" }, {
    id: "", title: "تىل دەرسى", status: "todo", workspaceId: undefined, tags: [], checklist: [], links: [], reminders: undefined,
    createdAt: NOW.toISOString(), updatedAt: NOW.toISOString(),
  })
  const full = buildNote(
    { title: "a\u0000b", priority: null, deadline: "2026-03-12", tags: ["#x", "x", "y"], checklist: ["1", "2"], links: [{ url: "https://a.b" }], reminders: [{ at: "2026-03-12T09:00", repeat: { unit: "week" } }] },
    "w1", NOW
  )
  assert.equal(full.title, "ab")
  assert.equal(full.priority, undefined)
  assert.deepEqual(full.tags, ["x", "y"])
  assert.deepEqual(full.checklist.map((c) => [c.text, c.done]), [["1", false], ["2", false]])
  assert.equal(new Set(full.checklist.map((c) => c.id)).size, 2)
  assert.deepEqual(full.reminders![0].repeat, { every: 1, unit: "week" })
})

test("buildNote: yaramsiz kirgüzüsh", () => {
  assert.throws(() => buildNote({ title: " ", tags: ["x"] }, undefined, NOW), /title or content/)
  assert.throws(() => buildNote({ title: "a", deadline: "2026-02-30" }, undefined, NOW), /real date/)
  for (const url of ["javascript:alert(1)", "example.com", "ftp://a.b", "https://", "https://a b"]) {
    assert.throws(() => buildNote({ title: "a", links: [{ url }] }, undefined, NOW), /https:\/\//, url)
  }
  for (const at of ["2026-02-30T09:00", "2026-03-10 09:00", "2026-03-10T24:00", "2026-03-10T09:00Z"]) {
    assert.throws(() => buildNote({ title: "a", reminders: [{ at }] }, undefined, NOW), ToolErrorLike, at)
  }
  const many = Array.from({ length: 11 }, (_, i) => ({ at: `2026-03-10T09:${10 + i}` }))
  assert.throws(() => buildNote({ title: "a", reminders: many }, undefined, NOW), /at most 10 reminders/)
})
const ToolErrorLike = /Use/

test("buildPatch: peqet özgergen saheler", () => {
  const n = note({ title: "T", content: "eski", priority: "low", deadline: TODAY, workspaceId: "w1", reminders: [{ id: "r", at: "2026-03-12T09:00" }] })
  assert.deepEqual(buildPatch(n, { title: "T", priority: "low" }), {})
  assert.deepEqual(buildPatch(n, { status: "done" }), { status: "done" })
  const cleared = buildPatch(n, { priority: null, deadline: null, remove_reminders: ["2026-03-12T09:00"] }, null)
  assert.deepEqual(Object.keys(cleared).sort(), ["deadline", "priority", "reminders", "workspaceId"])
  assert.ok(Object.values(cleared).every((v) => v === undefined))
  assert.deepEqual(buildPatch(n, { append_content: "- yéngi" }), { content: "eski\n- yéngi" })
  assert.deepEqual(buildPatch(note(), { append_content: "a" }), { content: "a" })
  assert.throws(() => buildPatch(note(), { title: null }), /completely empty/)
  assert.throws(() => buildPatch(note({ content: "x".repeat(MAX.content) }), { append_content: "a" }), /limited/)
})

test("buildPatch: tags we links", () => {
  const n = note({ tags: ["Ish", "öy"], links: [{ id: "l1", url: "https://a.b" }] })
  assert.deepEqual(buildPatch(n, { add_tags: ["#yéngi", "öy"], remove_tags: ["ish"] }), { tags: ["öy", "yéngi"] })
  assert.throws(() => buildPatch(n, { remove_tags: ["yoq"] }), /Its tags: Ish, öy/)
  assert.deepEqual(buildPatch(n, { add_links: [{ url: "https://a.b", label: "A" }] }), { links: [{ id: "l1", url: "https://a.b", label: "A" }] })
  assert.deepEqual(buildPatch(n, { add_links: [{ url: "https://a.b" }] }), {})
  assert.deepEqual(buildPatch(n, { remove_links: ["https://a.b"] }), { links: [] })
  assert.throws(() => buildPatch(n, { remove_links: ["https://A.b"] }), /No link/)
})

test("checklist: id / tékist, köp mas kélish, ziddiyet", () => {
  const n = note({
    checklist: [
      { id: "1", text: "سۈت ئېلىش", done: false },
      { id: "2", text: "Nan", done: true },
      { id: "3", text: "Tuz", done: false },
      { id: "4", text: "Tuz", done: false },
    ],
  })
  const p = buildPatch(n, { check_items: ["سۈت ئېل\u06CCش"], uncheck_items: ["nan"], remove_checklist_items: ["3"], add_checklist: ["Yéngi"] })
  assert.deepEqual(p.checklist!.map((c) => [c.text, c.done]), [["سۈت ئېلىش", true], ["Nan", false], ["Tuz", false], ["Yéngi", false]])
  assert.deepEqual(buildPatch(n, { check_items: ["2"] }), {})
  assert.throws(() => buildPatch(n, { check_items: ["Tuz"] }), /Several.*id 3.*id 4/)
  assert.throws(() => buildPatch(n, { check_items: ["Su"] }), /No checklist item.*It has/)
  assert.throws(() => buildPatch(note(), { check_items: ["Su"] }), /has no checklist items/)
  assert.throws(() => buildPatch(n, { check_items: ["1"], remove_checklist_items: ["سۈت ئېلىش"] }), /more than one/)
})

test("reminders: köchürüsh, qayta qoshulmasliq, chek", () => {
  const n = note({ reminders: Array.from({ length: 10 }, (_, i) => ({ id: `r${i}`, at: `2026-03-1${i}T09:00` })) })
  const p = buildPatch(n, { remove_reminders: ["r0"], add_reminders: [{ at: "2026-03-20T10:00" }] })
  assert.equal(p.reminders!.length, 10)
  assert.equal(p.reminders!.at(-1)!.at, "2026-03-20T10:00")
  assert.deepEqual(buildPatch(n, { add_reminders: [{ at: "2026-03-11T09:00" }] }), {})
  assert.throws(() => buildPatch(n, { add_reminders: [{ at: "2026-03-20T10:00" }] }), /at most 10/)
})

test("checkUpdate: zit kirgüzüsh", () => {
  assert.throws(() => checkUpdate({}), /Nothing to change/)
  assert.throws(() => checkUpdate({ add_tags: [] }), /Nothing to change/)
  assert.throws(() => checkUpdate({ content: null, append_content: "a" }), /not both/)
  assert.throws(() => checkUpdate({ append_content: " " }), /empty/)
  assert.throws(() => checkUpdate({ add_tags: ["#a"], remove_tags: ["a"] }), /add_tags and remove_tags/)
  assert.throws(() => checkUpdate({ add_links: [{ url: "https://a.b" }], remove_links: ["https://a.b"] }), /add_links and remove_links/)
  checkUpdate({ title: null })
})

test("reminderWarnings", () => {
  const added = [{ at: "2026-03-10T12:30" }]
  const on = { tz: "Europe/Istanbul", now: NOW, alarmsOn: true } // yerlik 13:00
  assert.match(reminderWarnings(note(), added, on)[0], /past.*2026-03-10T13:00/)
  assert.deepEqual(reminderWarnings(note(), [{ at: "2026-03-10T13:30" }], on), [])
  assert.deepEqual(reminderWarnings(note(), undefined, { ...on, tz: null }), [])
  assert.match(reminderWarnings(note(), added, { ...on, tz: null })[0], /notifications/)
  assert.equal(reminderWarnings(note({ status: "done" }), [{ at: "2026-03-10T13:30" }], { ...on, alarmsOn: false }).length, 2)
})

test("tepsilat: uzun mezmun parchilinidu, kéyinki hatirlatma", () => {
  const o = { url: "u", tz: "UTC", now: NOW, workspace: { id: "w1", name: "W" } }
  const n = note({ content: "😀".repeat(CONTENT_PAGE + 5), workspaceId: "w1", reminders: [{ id: "r", at: "2026-03-09T09:00", repeat: { every: 1, unit: "day" } }] })
  const a = noteDetail(n, o)
  assert.equal(a.next_content_offset, CONTENT_PAGE)
  const b = noteDetail(n, o, a.next_content_offset)
  assert.equal(b.next_content_offset, undefined)
  assert.equal(a.content! + b.content!, n.content)
  assert.equal(a.reminders![0].next, "2026-03-11T09:00")
  assert.deepEqual(a.workspace, { id: "w1", name: "W" })
  const short = noteDetail(note({ content: "x" }), o)
  assert.equal(short.content, "x")
  assert.ok(!("content_part" in short) && !("priority" in short))
  assert.deepEqual(noteSaved(note({ content: "x" }), o), short)
  assert.ok(!("content" in noteSaved(n, o)) && JSON.stringify(noteSaved(n, o)).length < 1000)
})

test("tally", () => {
  assert.deepEqual(tally(["b", "a", "b", null, undefined]), [{ name: "b", notes: 2 }, { name: "a", notes: 1 }])
})
