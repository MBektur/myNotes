import type { McpServer } from "@modelcontextprotocol/server"
import { z } from "zod"
import { FILE_TYPES, safeFetch, SafeFetchError, sniffType, type FileType } from "@/lib/server/safe-fetch"
import type { Attachment } from "@/lib/types"
import { runTool, ToolError, type McpCtx } from "../context"
import { getNote, noteUrl, patchNote } from "../note-patch"

const BUCKET = "attachments"
// Ilovidiki cheklime bilen oxshash (note-dialog.tsx MAX_FILE)
const MAX_FILE = 20 * 1024 * 1024
const TOO_BIG = "The file is larger than 20 MB, which is the app's limit."
const BAD_TYPE = "The file is not a JPEG, PNG, WebP, GIF or PDF (checked by its content, not its name)."

const EXT: Record<FileType, string[]> = {
  "image/jpeg": ["jpg", "jpeg"],
  "image/png": ["png"],
  "image/webp": ["webp"],
  "image/gif": ["gif"],
  "application/pdf": ["pdf"],
}

/** Yol her zaman paydilanghuchi id'sidin yasilidu (blobs.ts bilen oxshash) */
const objectPath = (c: McpCtx, id: string) => `${c.userId}/${id}`

/** Bashqurush / yönilish (bidi) herpliri we "/" chiqirilidu, kéngeytme heqiqiy tipqa maslishidu. */
function fileName(raw: string | undefined, type: FileType) {
  const clean = (raw ?? "")
    .replace(/[\p{Cc}\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, "")
    .replace(/[\\/]+/g, "-")
    .trim()
  const base = [...clean].slice(0, 100).join("") || (type === "application/pdf" ? "document" : "image")
  const ext = /\.([a-z0-9]+)$/i.exec(base)?.[1].toLowerCase()
  return ext && EXT[type].includes(ext) ? base : `${base}.${EXT[type][0]}`
}

function nameFromUrl(url: URL) {
  const last = url.pathname.split("/").pop() ?? ""
  try {
    return decodeURIComponent(last)
  } catch {
    return last
  }
}

const attachment = (id: string, name: string, size: number, type: FileType): Attachment => ({
  id,
  kind: type === "application/pdf" ? "pdf" : "image",
  name,
  size,
  type,
})

async function append(c: McpCtx, noteId: string, a: Attachment) {
  await patchNote(c, noteId, (n) => {
    const cur = n.attachments ?? []
    return cur.some((x) => x.id === a.id) ? {} : { attachments: [...cur, a] }
  })
  return { attached: { id: a.id, name: a.name, type: a.type, size: a.size }, note_id: noteId, open_note_url: noteUrl(c, noteId) }
}

function fetchProblem(e: SafeFetchError): string {
  switch (e.code) {
    case "url":
      return "That is not a usable link. Give a full http(s) URL without a user name or password in it."
    case "blocked":
      return "That address can't be fetched: only public websites on the standard http/https ports are allowed."
    case "redirect":
      return "The link redirects too often or to an invalid address. Use the direct link to the file."
    case "status":
      return `The website answered with HTTP ${e.status}. The file may need a login; use a direct public link or create_upload_link.`
    case "type":
      return BAD_TYPE
    case "too_large":
      return TOO_BIG
    case "timeout":
      return "The website took too long to send the file. Try again or use another link."
    case "network":
      return "The website could not be reached. Check the link."
  }
}

// Her chüshürüsh 20 MB'ghiche xatire (memory) élishi mumkin: pütün serwerde bir waqitta eng köp 3
let downloads = 0
async function download(url: string) {
  if (downloads >= 3) throw new ToolError("The server is busy downloading other files. Try again in a minute.")
  downloads++
  try {
    return await safeFetch(url, {
      maxBytes: MAX_FILE,
      timeoutMs: 30_000,
      headers: { "user-agent": "Mozilla/5.0 (compatible; MyNotesAttachment/1.0)", accept: "image/*,application/pdf" },
    })
  } catch (e) {
    throw e instanceof SafeFetchError ? new ToolError(fetchProblem(e)) : e
  } finally {
    downloads--
  }
}

const isMissing = (e: { status?: number; statusCode?: string; code?: string }) =>
  e.code === "NoSuchKey" || e.status === 404 || e.statusCode === "404"

/** Bashlinishidiki birnechche bayt yéterlik; qalghini chüshürülmeydu. */
async function readHead(c: McpCtx, path: string): Promise<Uint8Array> {
  const { data, error } = await c.db.storage.from(BUCKET).download(path).asStream()
  if (error) throw error
  const reader = data.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  while (size < 16) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    size += value.length
  }
  await reader.cancel().catch(() => {})
  return Buffer.concat(chunks)
}

/** Imzaliq token'ning axirlishish waqti (JWT exp): muddet Storage tengshikige baghliq, shunga perez qilmaymiz. */
function tokenExpiry(token: string): string | undefined {
  try {
    const { exp } = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString())
    return typeof exp === "number" ? new Date(exp * 1000).toISOString() : undefined
  } catch {
    return undefined
  }
}

const noteId = z.string().min(1).max(100).describe("Note id from list_notes or create_note")
const nameArg = z.string().max(200)

export function registerAttachmentTools(server: McpServer) {
  server.registerTool(
    "attach_from_url",
    {
      title: "Attach a file from a link",
      description:
        "Download an image (JPEG, PNG, WebP, GIF) or PDF from a public http(s) link and attach it to a note. Max 20 MB. " +
        "The link must point to the file itself, not to a web page. For a photo the user sent in the chat, use create_upload_link instead. " +
        "Calling it twice attaches the file twice.",
      inputSchema: z.object({
        note_id: noteId,
        url: z.string().max(4000).describe("Direct public link to the file"),
        name: nameArg.optional().describe("File name to show; taken from the link when omitted"),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async (args, ctx) =>
      runTool(ctx.http?.authInfo, async (c) => {
        await getNote(c, args.note_id) // not yoq bolsa héchnéme chüshürülmeydu
        const file = await download(args.url.trim())
        const type = sniffType(file.body)
        if (!type) throw new ToolError(`${BAD_TYPE} If the link opens a web page, find the direct link to the file.`)
        const a = attachment(crypto.randomUUID(), fileName(args.name || nameFromUrl(file.url), type), file.body.length, type)
        const { error } = await c.db.storage
          .from(BUCKET)
          .upload(objectPath(c, a.id), file.body, { upsert: false, contentType: type })
        if (error) throw error
        // Buningdin kéyin xata chiqsa fayl Storage'da igisiz qalidu: OAuth token öchürelmeydu (RLS), qobul qilinghan ehwal.
        return append(c, args.note_id, a)
      })
  )

  server.registerTool(
    "create_upload_link",
    {
      title: "Get a way to upload a file",
      description:
        "Use when the file is not at a public link, e.g. a photo the user sent in the chat or a file on their computer. Returns two ways: " +
        "(1) `open_note_url`: give it to the user, who opens the note and adds the file in the app; this always works. " +
        "(2) `upload`: only if you can run shell commands and the file is on that machine: run the curl command with the real path, then call confirm_upload. " +
        "Nothing is attached until one of these is done. The upload link is private to the user: don't show it to others.",
      inputSchema: z.object({
        note_id: noteId,
        name: nameArg.min(1).describe("File name to show in the note, e.g. receipt.jpg"),
        type: z.enum(FILE_TYPES).describe("MIME type of the file"),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args, ctx) =>
      runTool(ctx.http?.authInfo, async (c) => {
        await getNote(c, args.note_id)
        const id = crypto.randomUUID()
        const { data, error } = await c.db.storage.from(BUCKET).createSignedUploadUrl(objectPath(c, id), { upsert: false })
        if (error) throw error
        // Buyruqqa peqet server yasighan qimmetler kiridu; URL'mu shell üchün bixeter herplerdinla bolushi shert.
        if (!/^https?:\/\/[A-Za-z0-9._~:/?=&%-]+$/.test(data.signedUrl)) throw new Error("Unexpected signed upload URL")
        return {
          open_note_url: noteUrl(c, args.note_id),
          upload: {
            curl: `curl --fail-with-body -X PUT -H 'Content-Type: ${args.type}' --data-binary '@/path/to/file' '${data.signedUrl}'`,
            how: "Replace /path/to/file with the real path (keep the @ and the quotes) and keep the Content-Type header. Max 20 MB. The link works for one upload.",
            expires_at: tokenExpiry(data.token),
            then: { tool: "confirm_upload", arguments: { note_id: args.note_id, attachment_id: id, name: fileName(args.name, args.type) } },
          },
        }
      })
  )

  server.registerTool(
    "confirm_upload",
    {
      title: "Attach an uploaded file",
      description:
        "Attach a file to the note after it was uploaded with the curl command from create_upload_link. Checks the file first. " +
        "Not needed when the user adds the file in the app. Safe to repeat.",
      inputSchema: z.object({
        note_id: noteId,
        attachment_id: z.uuid().describe("attachment_id returned by create_upload_link"),
        name: nameArg.min(1).describe("File name to show in the note"),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args, ctx) =>
      runTool(ctx.http?.authInfo, async (c) => {
        const id = args.attachment_id.toLowerCase()
        const note = await getNote(c, args.note_id)
        const existing = note.attachments?.find((a) => a.id === id)
        if (existing) return { already_attached: true, note_id: note.id, name: existing.name, open_note_url: noteUrl(c, note.id) }
        // Bir fayl ikki notqa baghlansa, birini öchürüsh yene birining faylinimu öchüridu (deleteBlobs)
        const used = await c.db.from("notes").select("id").contains("attachments", JSON.stringify([{ id }])).limit(1)
        if (used.error) throw used.error
        if (used.data.length) throw new ToolError("This upload already belongs to another note. Call create_upload_link for this note.")

        const again = "Call create_upload_link again and upload a correct file."
        const path = objectPath(c, id)
        const { data: info, error } = await c.db.storage.from(BUCKET).info(path)
        if (error) {
          if (isMissing(error)) throw new ToolError("No uploaded file found for this attachment_id. Run the curl command from create_upload_link first.")
          throw error
        }
        const size = info.size
        if (typeof size !== "number") throw new Error("Storage returned no size")
        if (size > MAX_FILE) throw new ToolError(`${TOO_BIG} ${again}`)
        const type = sniffType(await readHead(c, path))
        if (!type) throw new ToolError(`${BAD_TYPE} ${again}`)
        // Ilowe blob: URL'ni saqlanghan tip bilen achidu; text/html dep saqlanghan "resim" sayt namidin script ijra qilalaydu.
        const stored = info.contentType?.split(";")[0].trim().toLowerCase()
        if (stored !== type) throw new ToolError(`The file is ${type} but was uploaded with another Content-Type. Call create_upload_link again with type "${type}".`)
        return append(c, note.id, attachment(id, fileName(args.name, type), size, type))
      })
  )
}
