import type { Note } from "./types.ts"
import { parseReminders } from "../supabase/functions/send-reminders/occurrence.ts"

// notes jedwili <-> Note. Saf (Supabase istemchisi yoq): brauzér (notes-repo.ts) we server (lib/mcp) ortaq ishlitidu.
/* eslint-disable @typescript-eslint/no-explicit-any */
export function rowToNote(r: any): Note {
  return {
    id: r.id,
    status: r.status,
    createdAt: new Date(r.created_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString(),
    title: r.title ?? undefined,
    content: r.content ?? undefined,
    category: r.category ?? undefined,
    workspaceId: r.workspace_id ?? undefined,
    archivedAt: r.archived_at ? new Date(r.archived_at).toISOString() : undefined,
    tags: r.tags ?? [],
    priority: r.priority ?? undefined,
    deadline: r.deadline ?? undefined,
    reminders: r.reminders?.length ? parseReminders(r.reminders) : undefined,
    links: r.links ?? [],
    checklist: r.checklist ?? [],
    attachments: r.attachments?.length ? r.attachments : undefined,
    color: r.color ?? undefined,
    order: r.sort_order ?? undefined,
  }
}

export function noteToRow(n: Note) {
  return {
    id: n.id,
    status: n.status,
    title: n.title ?? null,
    content: n.content ?? null,
    category: n.category ?? null,
    workspace_id: n.workspaceId ?? null,
    archived_at: n.archivedAt ?? null,
    tags: n.tags,
    priority: n.priority ?? null,
    deadline: n.deadline ?? null,
    reminders: n.reminders ?? [],
    color: n.color ?? null,
    sort_order: n.order ?? null,
    links: n.links,
    checklist: n.checklist,
    attachments: n.attachments ?? [],
    created_at: n.createdAt,
    updated_at: n.updatedAt,
  }
}
