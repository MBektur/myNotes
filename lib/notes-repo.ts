import { supabase } from "./supabase/client"
import type { Note } from "./types"
import { noteToRow, rowToNote } from "./notes-map"

export { noteToRow, rowToNote }

const CHUNK = 100
function chunks<T>(a: T[]): T[][] {
  const out: T[][] = []
  for (let i = 0; i < a.length; i += CHUNK) out.push(a.slice(i, i + CHUNK))
  return out
}

export async function listNotes(): Promise<Note[]> {
  const out: Note[] = []
  const PAGE = 1000
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase()
      .from("notes")
      .select("*")
      // notes_user_updated_idx (user_id, updated_at desc) bilen tizilidu: sortlash qedemi bolmaydu.
      // id tallighuchi: teng updated_at'lar sahifilar arisida qayta-qaytidin chiqmasliqi üchün.
      .order("updated_at", { ascending: false })
      .order("id", { ascending: true })
      .range(from, from + PAGE - 1)
    if (error) throw error
    out.push(...data.map(rowToNote))
    if (data.length < PAGE) break
  }
  return out
}

export async function upsertNotes(notes: Note[]) {
  for (const c of chunks(notes)) {
    const { error } = await supabase().from("notes").upsert(c.map(noteToRow))
    if (error) throw error
  }
}

export async function deleteNotes(ids: string[]) {
  for (const c of chunks(ids)) {
    const { error } = await supabase().from("notes").delete().in("id", c)
    if (error) throw error
  }
}
