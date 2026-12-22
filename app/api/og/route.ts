import { metaContent, pageTitle } from "@/lib/server/og-html"
import { safeFetch } from "@/lib/server/safe-fetch"

/** Link üchün Open Graph metadata (title, description, image). Brauzerdin CORS tosidu, shunga serverda oqulidu. */

const TIMEOUT_MS = 5000
const MAX_BYTES = 512 * 1024
const MAX_REDIRECTS = 3

async function fetchHtml(start: URL): Promise<{ html: string; url: URL }> {
  const { body, url } = await safeFetch(start, {
    maxBytes: MAX_BYTES,
    onLimit: "truncate",
    timeoutMs: TIMEOUT_MS,
    maxRedirects: MAX_REDIRECTS,
    headers: { "user-agent": "Mozilla/5.0 (compatible; MyNotesLinkPreview/1.0)", accept: "text/html" },
    acceptType: (type) => type.includes("html"),
  })
  return { html: new TextDecoder().decode(body), url }
}

export async function GET(request: Request) {
  const raw = new URL(request.url).searchParams.get("url")
  if (!raw) return Response.json({ error: "url" }, { status: 400 })
  try {
    const { html, url } = await fetchHtml(new URL(/^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`))
    const head = html.slice(0, MAX_BYTES)
    const title = metaContent(head, ["og:title", "twitter:title"]) ?? pageTitle(head)
    const description = metaContent(head, ["og:description", "twitter:description", "description"])
    const imageRaw = metaContent(head, ["og:image", "og:image:url", "twitter:image"])
    let image: string | undefined
    try {
      const u = imageRaw ? new URL(imageRaw, url) : undefined
      if (u && (u.protocol === "https:" || u.protocol === "http:")) image = u.toString()
    } catch {}
    const siteName = metaContent(head, ["og:site_name"]) ?? url.hostname.replace(/^www\./, "")
    return Response.json(
      { url: url.toString(), title, description, image, siteName },
      { headers: { "cache-control": "public, max-age=3600" } }
    )
  } catch {
    return Response.json({ error: "unavailable" }, { status: 502 })
  }
}
