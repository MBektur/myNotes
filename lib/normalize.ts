import type { Note } from "./types.ts"
import { ug } from "./ug.ts"

const u = (s?: string) => (s === undefined ? s : ug(s))
export function normalizeNote<T extends Partial<Note>>(n: T): T {
  const out: Partial<Note> = { ...n }
  if ("title" in n) out.title = u(n.title)
  if ("content" in n) out.content = u(n.content)
  if ("category" in n) out.category = u(n.category)
  if (n.tags) out.tags = n.tags.map((x) => ug(x))
  if (n.links) out.links = n.links.map((l) => ({ ...l, label: u(l.label) }))
  if (n.checklist) out.checklist = n.checklist.map((c) => ({ ...c, text: ug(c.text) }))
  return out as T
}
