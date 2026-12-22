"use client"

import * as React from "react"
import { displayType } from "./blob-type"
import { currentUserId, supabase } from "./supabase/client"
import type { Attachment, Note } from "./types"

/** Resim/PDF fayllar Supabase Storage'da saqlinidu; IndexedDB peqet kesh. Xatire peqet metadata'ni saqlaydu. */
const DB = "mynotes-files"
const STORE = "blobs"

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open()
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode)
      const req = fn(tx.objectStore(STORE))
      tx.oncomplete = () => resolve(req.result)
      tx.onerror = () => reject(tx.error)
      tx.onabort = () => reject(tx.error)
    })
  } finally {
    db.close()
  }
}

const BUCKET = "attachments"
const path = async (id: string) => `${await currentUserId()}/${id}`

const cachePut = (id: string, blob: Blob) => run("readwrite", (s) => s.put(blob, id)).then(() => {})
export const getBlob = (id: string) => run<Blob | undefined>("readonly", (s) => s.get(id))

/** Faylni Supabase Storage'gha yüklep, IndexedDB keshigimu saqlaydu. */
export async function putBlob(id: string, blob: Blob) {
  const { error } = await supabase()
    .storage.from(BUCKET)
    .upload(await path(id), blob, { upsert: true, contentType: blob.type || undefined })
  if (error) throw error
  await cachePut(id, blob).catch(() => {})
}

/** Storage'dan (yaki keshtin) fayl oquydu. */
export async function fetchBlob(id: string): Promise<Blob | undefined> {
  const cached = await getBlob(id).catch(() => undefined)
  if (cached) return cached
  const { data, error } = await supabase().storage.from(BUCKET).download(await path(id))
  if (error || !data) return undefined
  await cachePut(id, data).catch(() => {})
  return data
}

/** Bashqa not ishlitiwatqan fayllar qalidu: yat bir not bizning faylimizni körsitip, uni öchürgüzüwetmisun. */
export async function deleteUnusedBlobs(removed: Attachment[], noteId: string, all: Note[]) {
  const used = new Set(all.filter((n) => n.id !== noteId).flatMap((n) => n.attachments?.map((a) => a.id) ?? []))
  await deleteBlobs(removed.map((a) => a.id).filter((id) => !used.has(id)))
}

async function deleteBlobs(ids: string[]) {
  if (!ids.length) return
  try {
    const paths = await Promise.all(ids.map(path))
    await supabase().storage.from(BUCKET).remove(paths)
  } catch {
    /* tor yoq yaki allaqachan öchürülgen */
  }
  try {
    const db = await open()
    const tx = db.transaction(STORE, "readwrite")
    ids.forEach((id) => tx.objectStore(STORE).delete(id))
    tx.oncomplete = () => db.close()
  } catch {
    /* IndexedDB yoq (private mode) */
  }
}

const toDataUrl = (b: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(r.result as string)
    r.onerror = () => reject(r.error)
    r.readAsDataURL(b)
  })

/**
 * Körsitish adrési. blob: URL sayt namidin ijra bolidu, saqlanghan tipqa bolsa ishen'gili bolmaydu (AI istemchi
 * Storage'gha biwasite yazalaydu): HTML héchqachan ijra bolmisun. SVG data: bilen (ayrim origin) körsitilidu.
 */
async function displayUrl(b: Blob, kind: Attachment["kind"]): Promise<string> {
  const type = displayType(b.type, kind)
  const safe = new Blob([b], { type })
  return type === "image/svg+xml" ? toDataUrl(safe) : URL.createObjectURL(safe)
}

/** Fayl üchün object URL. `pending` bolsa (téxi saqlanmighan) shuni, bolmisa IndexedDB'dan oquydu. */
export function useBlobUrl({ id, kind }: Pick<Attachment, "id" | "kind">, pending?: Blob): string | null {
  const [url, setUrl] = React.useState<string | null>(null)
  React.useEffect(() => {
    let revoked = false
    let created: string | null = null
    const set = async (b?: Blob) => {
      if (!b || revoked) return
      const next = await displayUrl(b, kind)
      if (revoked) return URL.revokeObjectURL(next)
      created = next
      setUrl(next)
    }
    Promise.resolve(pending ?? fetchBlob(id)).then(set).catch(() => {})
    return () => {
      revoked = true
      if (created) URL.revokeObjectURL(created)
    }
  }, [id, kind, pending])
  return url
}
