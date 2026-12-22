import type { McpServer } from "@modelcontextprotocol/server"
import { z } from "zod"
import { rowToNote } from "@/lib/notes-map"
import { runTool } from "../context"
import { buildOverview, localNow, resolveTz, weekdayName } from "../today-logic"
import { allRows, dateArg, fetchLessons, timezoneArg } from "./schedule"

export function registerTodayTools(server: McpServer) {
  server.registerTool(
    "today_overview",
    {
      title: "Today's overview",
      description:
        'What the user has on a day: the first call for "what do I have today?". Returns the user\'s current local date, weekday and time, ' +
        "notes due that day, overdue notes, notes in progress, urgent or high priority notes without a deadline, alarms set for that day, lessons, and deadlines in the following 7 days. " +
        "Finished and archived notes are left out (due_done counts the finished ones). A note can be in more than one list. " +
        "Every list has `total`; when it is larger than the number of items, use list_notes for the rest.",
      inputSchema: z.object({
        date: dateArg.optional().describe("Day to look at, yyyy-MM-dd. Defaults to the user's today."),
        timezone: timezoneArg.optional(),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async (args, ctx) =>
      runTool(ctx.http?.authInfo, async (c) => {
        const { tz, warning } = resolveTz(await c.tz(), args.timezone)
        const now = localNow(new Date(), tz)
        const date = args.date ?? now.date
        const [rows, done, workspaces, schedule] = await Promise.all([
          allRows((a, b) => c.db.from("notes").select("*").is("archived_at", null).neq("status", "done").order("id").range(a, b)),
          c.db
            .from("notes")
            .select("id", { count: "exact", head: true })
            .is("archived_at", null)
            .eq("status", "done")
            .eq("deadline", date),
          c.db.from("workspaces").select("id,name"),
          fetchLessons(c),
        ])
        if (done.error) throw done.error
        if (workspaces.error) throw workspaces.error
        const { due, ...rest } = buildOverview({
          ...schedule,
          notes: rows.map(rowToNote),
          workspaces: new Map(workspaces.data.map((w) => [w.id, w.name])),
          date,
          today: now.date,
        })
        return {
          now: { date: now.date, weekday: weekdayName(now.date), time: now.time, timezone: tz },
          warning,
          date,
          weekday: weekdayName(date),
          due,
          due_done: done.count ?? 0,
          ...rest,
        }
      })
  )
}
