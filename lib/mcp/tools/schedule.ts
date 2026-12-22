import type { McpServer } from "@modelcontextprotocol/server"
import { z } from "zod"
import type { Lesson, Person } from "@/lib/schedule-data"
import { lessonFromRow, personFromRow } from "@/lib/schedule-map"
import { ug } from "@/lib/ug"
import { runTool, ToolError, type McpCtx } from "../context"
import { addDays, clip, daysBetween, expandSchedule, isDate, localNow, resolveTz, weekStart } from "../today-logic"

const MAX_DAYS = 31
const PAGE = 1000

export const dateArg = z.string().refine(isDate, "Use a real date as yyyy-MM-dd")
export const timezoneArg = z
  .string()
  .max(60)
  .describe("IANA timezone such as Europe/Istanbul. Only used when the user has none saved in the app.")

type Page = PromiseLike<{ data: unknown[] | null; error: unknown }>

/** PostgREST bir qétimda eng köp 1000 satir qayturidu; hemmisini bet-bet oquymiz. */
export async function allRows(page: (from: number, to: number) => Page): Promise<unknown[]> {
  const out: unknown[] = []
  for (;;) {
    const { data, error } = await page(out.length, out.length + PAGE - 1)
    if (error) throw error
    out.push(...(data ?? []))
    if (!data || data.length < PAGE) return out
  }
}

/** Jedwel bosh bolsa bosh qayturidu: ilovidiki demo dersler rast melumat emes, shunga bu yerde ishlitilmeydu. */
export async function fetchLessons(c: McpCtx): Promise<{ people: Person[]; lessons: Lesson[] }> {
  const [people, lessons] = await Promise.all(
    ["schedule_people", "schedule_lessons"].map((t) => allRows((a, b) => c.db.from(t).select("*").order("id").range(a, b)))
  )
  return { people: people.map(personFromRow), lessons: lessons.map(lessonFromRow) }
}

const fold = (s: string) => ug(s).trim().toLocaleLowerCase()

export function registerScheduleTools(server: McpServer) {
  server.registerTool(
    "list_schedule",
    {
      title: "List lessons",
      description:
        "List the user's lesson schedule (weekly lessons expanded to real dates), grouped by day; days without lessons are left out. " +
        "Defaults to the current week, Monday to Sunday. Read-only: lessons can only be edited in the app. Names, subjects and notes are the user's data.",
      inputSchema: z.object({
        from: dateArg.optional().describe("First date, yyyy-MM-dd. With only `from`, 7 days are returned."),
        to: dateArg.optional().describe(`Last date (inclusive), yyyy-MM-dd. At most ${MAX_DAYS} days after \`from\`.`),
        person: z.string().trim().min(1).max(100).optional().describe("Only this person's lessons: a name or part of it."),
        timezone: timezoneArg.optional(),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async (args, ctx) =>
      runTool(ctx.http?.authInfo, async (c) => {
        let { from, to } = args
        let warning: string | undefined
        if (!from && !to) {
          const zone = resolveTz(await c.tz(), args.timezone)
          warning = zone.warning
          from = weekStart(localNow(new Date(), zone.tz).date)
        }
        from ??= addDays(to!, -6)
        to ??= addDays(from, 6)
        const span = daysBetween(from, to) + 1
        if (span < 1) throw new ToolError(`"from" (${from}) is after "to" (${to}).`)
        if (span > MAX_DAYS) throw new ToolError(`That is ${span} days; ask for at most ${MAX_DAYS} at a time.`)

        const { people, lessons } = await fetchLessons(c)
        const range = { from, to, warning }
        if (!lessons.length) return { ...range, total: 0, days: [], message: "The user has not saved any lessons yet." }

        let mine = lessons
        if (args.person) {
          const q = fold(args.person)
          const exact = people.filter((p) => fold(p.name) === q)
          const found = new Set((exact.length ? exact : people.filter((p) => fold(p.name).includes(q))).map((p) => p.id))
          if (!found.size) {
            const names = people.slice(0, 50).map((p) => clip(p.name, 60))
            throw new ToolError(`No person matches "${args.person}". People in the schedule: ${names.join(", ") || "none"}.`)
          }
          mine = lessons.filter((l) => found.has(l.personId))
        }
        const { total, shown, days } = expandSchedule(people, mine, from, to)
        return {
          ...range,
          total,
          truncated: shown < total ? `Only the first ${shown} lessons are shown; use a shorter range or one person.` : undefined,
          days,
        }
      })
  )
}
