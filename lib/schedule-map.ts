import type { Lesson, Person } from "./schedule-data.ts"

// schedule_* jedwelliri <-> Person / Lesson. Saf: brauzér we server (lib/mcp) ortaq ishlitidu.
/* eslint-disable @typescript-eslint/no-explicit-any */
export const personFromRow = (r: any): Person => ({
  id: r.id,
  name: r.name,
  color: r.color,
  avail: r.avail ?? {},
  travelMin: r.travel_min ?? undefined,
})
export const personToRow = (p: Person) => ({
  id: p.id,
  name: p.name,
  color: p.color,
  avail: p.avail ?? {},
  travel_min: p.travelMin ?? null,
})
export const lessonFromRow = (r: any): Lesson => ({
  id: r.id,
  personId: r.person_id,
  day: r.day,
  start: r.start_t,
  end: r.end_t,
  subject: r.subject,
  from: r.from_d,
  to: r.to_d,
  exclude: r.exclude?.length ? r.exclude : undefined,
  flexible: r.flexible || undefined,
  note: r.note ?? undefined,
})
export const lessonToRow = (l: Lesson) => ({
  id: l.id,
  person_id: l.personId,
  day: l.day,
  start_t: l.start,
  end_t: l.end,
  subject: l.subject,
  from_d: l.from,
  to_d: l.to,
  exclude: l.exclude ?? [],
  flexible: l.flexible ?? false,
  note: l.note ?? null,
})
