/** OAuth ruxsitidin kéyin qaytidighan adréslar (Supabase qayturidu). Import'siz: `node --test` bilen sinilidu. */

const UNSAFE = new Set([
  "javascript:", "data:", "vbscript:", "blob:", "file:", "filesystem:", "about:", "view-source:", "intent:", "content:",
])
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"])

function parse(raw: unknown): URL | null {
  if (typeof raw !== "string") return null
  try {
    const url = new URL(raw)
    return UNSAFE.has(url.protocol) ? null : url
  } catch {
    return null
  }
}

/** http(s) yaki qurulmidiki ilova sxémisi (cursor://…) bolsa tüzitilgen adrés, bolmisa null */
export const safeRedirect = (raw: unknown): string | null => parse(raw)?.href ?? null

/** Kullanghuchigha körsitilidighan nishan. device: bu qurulmidiki bir programma (localhost yaki öz sxémisi) */
export function redirectTarget(raw: unknown): { label: string; device: boolean } | null {
  const url = parse(raw)
  if (!url) return null
  if (url.protocol === "https:" || url.protocol === "http:") return { label: url.host, device: LOOPBACK.has(url.hostname) }
  return { label: url.host ? `${url.protocol}//${url.host}` : url.protocol, device: true }
}

/** Supabase id'ni URL yoligha qachurmay qoshidu, shunga "../" qatarliqlar bu yerde tosulidu */
export const isAuthorizationId = (id: string | null): id is string => !!id && /^[A-Za-z0-9_-]{1,128}$/.test(id)
