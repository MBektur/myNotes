import { lookup as dnsLookup, type LookupAddress } from "node:dns"
import http, { type IncomingMessage } from "node:http"
import https from "node:https"
import { BlockList, isIP, type LookupFunction } from "node:net"
import { pipeline, type Readable } from "node:stream"
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib"

// SSRF'tin qoghdalghan fetch: paydilanghuchi bergen URL'ni serverda oqush üchün.
// Adrés ulinish waqtida (lookup ichide) tekshürülidu we del shu adréske ulinidu: DNS rebinding'gha orun qalmaydu.

export type SafeFetchCode = "url" | "blocked" | "redirect" | "status" | "type" | "too_large" | "timeout" | "network"

export class SafeFetchError extends Error {
  code: SafeFetchCode
  status?: number
  constructor(code: SafeFetchCode, status?: number) {
    super(code)
    this.code = code
    this.status = status
  }
}

export type SafeFetchOptions = {
  maxBytes: number
  /** Her bir hop (redirect) üchün ayrim, body oqush bilen bille */
  timeoutMs: number
  /** maxBytes'tin ashsa: error (standart) yaki shu yergiche késip qayturush */
  onLimit?: "error" | "truncate"
  maxRedirects?: number
  headers?: Record<string, string>
  /** Body oqushtin burun content-type tekshürüsh */
  acceptType?: (contentType: string) => boolean
}

export type SafeFetchResult = { url: URL; contentType: string; body: Buffer }

/** Qaysi adrés/port'qa ulinishqa bolidu. Peqet test bashqa siyaset béridu; safeFetch hemishe PUBLIC_ONLY. */
export type FetchPolicy = {
  address: (ip: string) => boolean
  port: (url: URL) => boolean
  resolve?: (host: string) => Promise<LookupAddress[]>
}

const v4 = new BlockList()
for (const [net, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15],
  ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
  ["168.63.129.16", 32], // Azure ichki mulazimiti
] as const) v4.addSubnet(net, bits, "ipv4")

// IPv6: peqet global unicast (2000::/3) ruxset. ::ffff:0:0/96 (mapped), 64:ff9b::/96 (NAT64), fc00::/7, fe80::/10, ff00::/8 … hemmisi sirtta.
const v6Global = new BlockList()
v6Global.addSubnet("2000::", 3, "ipv6")
const v6Special = new BlockList()
v6Special.addSubnet("2001::", 23, "ipv6") // IETF: Teredo, ORCHID …
v6Special.addSubnet("2001:db8::", 32, "ipv6")
v6Special.addSubnet("2002::", 16, "ipv6") // 6to4
v6Special.addSubnet("3fff::", 20, "ipv6")

export function isPublicIp(ip: string): boolean {
  const fam = isIP(ip)
  if (fam === 4) return !v4.check(ip, "ipv4")
  return fam === 6 && v6Global.check(ip, "ipv6") && !v6Special.check(ip, "ipv6")
}

const PUBLIC_ONLY: FetchPolicy = { address: isPublicIp, port: (u) => u.port === "" }

function assertUrl(url: URL, policy: FetchPolicy) {
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new SafeFetchError("url")
  if (url.username || url.password) throw new SafeFetchError("url")
  if (!policy.port(url)) throw new SafeFetchError("blocked")
  const host = url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "")
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")) throw new SafeFetchError("blocked")
  // IP literal bolsa socket lookup'ni chaqirmaydu, shunga bu yerde tekshürülidu
  if (isIP(host) && !policy.address(host)) throw new SafeFetchError("blocked")
}

const systemResolve = (host: string) =>
  new Promise<LookupAddress[]>((ok, fail) => dnsLookup(host, { all: true }, (e, list) => (e ? fail(e) : ok(list))))

function pinnedLookup(policy: FetchPolicy): LookupFunction {
  return (host, options, cb) => {
    ;(policy.resolve ?? systemResolve)(host).then(
      (list) => {
        if (!list.length || list.some((a) => !policy.address(a.address))) return cb(new SafeFetchError("blocked"), "", 0)
        if (options.all) return cb(null, list)
        cb(null, list[0].address, list[0].family)
      },
      (e) => cb(e, "", 0)
    )
  }
}

function request(url: URL, opts: SafeFetchOptions, policy: FetchPolicy, signal: AbortSignal): Promise<IncomingMessage> {
  return new Promise((ok, fail) => {
    const mod = url.protocol === "https:" ? https : http
    const req = mod.request(
      url,
      {
        agent: false, // ortaq pool'diki (tekshürülmigen) socket ishlitilmisun
        lookup: pinnedLookup(policy),
        signal,
        headers: { "accept-encoding": "identity", ...opts.headers },
      },
      ok
    )
    req.on("error", fail)
    req.end()
  })
}

/** Bezi serverlar identity sorisaqmu qisip yollaydu; cheklime échilghan baytlargha qollinilidu. */
function decoded(res: IncomingMessage): Readable {
  const enc = (res.headers["content-encoding"] ?? "").trim().toLowerCase()
  if (!enc || enc === "identity") return res
  const d =
    enc === "gzip" || enc === "x-gzip" ? createGunzip() : enc === "br" ? createBrotliDecompress() : enc === "deflate" ? createInflate() : null
  if (!d) throw new SafeFetchError("type")
  return pipeline(res, d, () => {})
}

async function readBody(res: IncomingMessage, { maxBytes, onLimit }: SafeFetchOptions): Promise<Buffer> {
  const truncate = onLimit === "truncate"
  if (!truncate && Number(res.headers["content-length"]) > maxBytes) throw new SafeFetchError("too_large")
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of decoded(res) as AsyncIterable<Buffer>) {
    chunks.push(chunk)
    size += chunk.length
    if (size > maxBytes) {
      if (!truncate) throw new SafeFetchError("too_large")
      break
    }
  }
  return Buffer.concat(chunks).subarray(0, maxBytes)
}

export function createSafeFetch(policy: FetchPolicy) {
  return async function (start: string | URL, opts: SafeFetchOptions): Promise<SafeFetchResult> {
    if (!URL.canParse(String(start))) throw new SafeFetchError("url")
    let url = new URL(start)
    for (let hop = 0; hop <= (opts.maxRedirects ?? 3); hop++) {
      assertUrl(url, policy)
      const signal = AbortSignal.timeout(opts.timeoutMs)
      let res: IncomingMessage | undefined
      try {
        res = await request(url, opts, policy, signal)
        const status = res.statusCode ?? 0
        if (status >= 300 && status < 400) {
          const loc = res.headers.location
          if (!loc || !URL.canParse(loc, url)) throw new SafeFetchError("redirect")
          url = new URL(loc, url)
          continue
        }
        if (status < 200 || status >= 300) throw new SafeFetchError("status", status)
        const contentType = res.headers["content-type"] ?? ""
        if (opts.acceptType && !opts.acceptType(contentType)) throw new SafeFetchError("type")
        return { url, contentType, body: await readBody(res, opts) }
      } catch (e) {
        if (e instanceof SafeFetchError) throw e
        throw new SafeFetchError(signal.aborted ? "timeout" : "network")
      } finally {
        res?.destroy()
      }
    }
    throw new SafeFetchError("redirect")
  }
}

export const safeFetch = createSafeFetch(PUBLIC_ONLY)

export const FILE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif", "application/pdf"] as const
export type FileType = (typeof FILE_TYPES)[number]

/** Fayl tipini mezmundin (magic bytes) tonuydu; content-type'qa ishenmeymiz. SVG/HTML ataylap yoq. */
export function sniffType(b: Uint8Array): FileType | null {
  const ascii = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to))
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg"
  if (b[0] === 0x89 && ascii(1, 8) === "PNG\r\n\x1a\n") return "image/png"
  if (ascii(0, 6) === "GIF87a" || ascii(0, 6) === "GIF89a") return "image/gif"
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp"
  if (ascii(0, 5) === "%PDF-") return "application/pdf"
  return null
}
