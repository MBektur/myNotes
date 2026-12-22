import test, { after, before } from "node:test"
import assert from "node:assert/strict"
import http from "node:http"
import type { AddressInfo } from "node:net"
import { gzipSync } from "node:zlib"
import { createSafeFetch, isPublicIp, safeFetch, SafeFetchError, sniffType, type FetchPolicy } from "./safe-fetch.ts"

// Yerlik server: peqet test siyasiti 127.0.0.1'ge yol qoyidu
let base = ""
let port = 0
const hits: string[] = []
const server = http.createServer((req, res) => {
  hits.push(req.url!)
  if (req.url === "/ok") return res.writeHead(200, { "content-type": "text/html" }).end("hello")
  if (req.url === "/gzip") return res.writeHead(200, { "content-encoding": "gzip" }).end(gzipSync("a".repeat(5000)))
  if (req.url === "/to-ok") return res.writeHead(302, { location: "/ok" }).end()
  if (req.url === "/loop") return res.writeHead(302, { location: "/loop" }).end()
  if (req.url === "/to-private") return res.writeHead(302, { location: `http://10.0.0.1:${port}/` }).end()
  if (req.url === "/to-mapped") return res.writeHead(302, { location: `http://[::ffff:127.0.0.1]:${port}/ok` }).end()
  if (req.url === "/to-file") return res.writeHead(302, { location: "file:///etc/passwd" }).end()
  if (req.url === "/declared") return res.writeHead(200, { "content-length": "999999" }).end()
  if (req.url === "/slow") return void res.writeHead(200).write("x")
  if (req.url === "/endless") {
    // content-length yoq: cheklime oqush jeryanida ishlishi kérek
    res.writeHead(200)
    const t = setInterval(() => res.write(Buffer.alloc(4096, 97)), 1)
    return void res.on("close", () => clearInterval(t))
  }
  res.writeHead(404).end()
})
before(async () => {
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r))
  port = (server.address() as AddressInfo).port
  base = `http://127.0.0.1:${port}`
})
after(() => {
  server.closeAllConnections()
  server.close()
})

const policy: FetchPolicy = { address: (ip) => ip === "127.0.0.1", port: () => true }
const local = createSafeFetch(policy)
const opts = { maxBytes: 1000, timeoutMs: 2000 }
const code = (c: string) => (e: unknown) => e instanceof SafeFetchError && e.code === c

test("isPublicIp: IPv4", () => {
  for (const ip of ["0.0.0.0", "10.1.2.3", "100.64.0.1", "100.127.255.255", "127.0.0.1", "169.254.169.254", "172.16.0.1", "172.31.255.255",
    "192.0.0.1", "192.0.2.1", "192.168.1.1", "198.18.0.1", "198.19.255.255", "198.51.100.1", "203.0.113.1", "224.0.0.1", "240.0.0.1", "255.255.255.255"])
    assert.equal(isPublicIp(ip), false, ip)
  for (const ip of ["1.1.1.1", "8.8.8.8", "100.63.255.255", "100.128.0.1", "172.15.0.1", "172.32.0.1", "198.17.0.1", "223.255.255.255"])
    assert.equal(isPublicIp(ip), true, ip)
})

test("isPublicIp: IPv6", () => {
  for (const ip of ["::", "::1", "::7f00:1", "::ffff:127.0.0.1", "::ffff:7f00:1", "0:0:0:0:0:ffff:a00:1", "64:ff9b::a00:1", "64:ff9b:1::1",
    "2002:7f00:1::", "2001::1", "2001:db8::1", "3fff::1", "fc00::1", "fd00:ec2::254", "fe80::1", "fe80::1%en0", "fec0::1", "ff02::1", "100::1", "bad"])
    assert.equal(isPublicIp(ip), false, ip)
  for (const ip of ["2606:4700:4700::1111", "2a00:1450:4001::1", "2001:4860:4860::8888"]) assert.equal(isPublicIp(ip), true, ip)
})

test("safeFetch: ichki adrés, protokol, port, credentials ret qilinidu", async () => {
  const cases: [string, string][] = [
    [`${base}/ok`, "blocked"],
    ["http://127.0.0.1/", "blocked"],
    ["http://0x7f.1/", "blocked"],
    ["http://2130706433/", "blocked"],
    ["http://[::1]/", "blocked"],
    ["http://[::ffff:7f00:1]/", "blocked"],
    ["http://localhost/", "blocked"],
    ["http://localhost./", "blocked"],
    ["http://a.local/", "blocked"],
    ["http://169.254.169.254/latest/meta-data/", "blocked"],
    ["https://example.com:8443/", "blocked"],
    ["https://user:pw@example.com/", "url"],
    ["file:///etc/passwd", "url"],
    ["not a url", "url"],
  ]
  for (const [url, c] of cases) await assert.rejects(safeFetch(url, opts), code(c), url)
})

test("DNS: birla adrés ichki bolsa ret; tekshürülgen adréske ulinidu", async () => {
  const answers = [[{ address: "127.0.0.1", family: 4 }], [{ address: "10.0.0.1", family: 4 }]]
  let calls = 0
  const f = createSafeFetch({ ...policy, resolve: async () => answers[calls++] })
  // Rebinding: ikkinchi soal bolsa 10.0.0.1 chiqatti; bir ulinishta peqet bir soal bolushi kérek
  assert.equal((await f(`http://rebind.test:${port}/ok`, opts)).body.toString(), "hello")
  assert.equal(calls, 1)
  await assert.rejects(f(`http://rebind.test:${port}/ok`, opts), code("blocked"))

  const mixed = createSafeFetch({ ...policy, resolve: async () => answers.flat() })
  await assert.rejects(mixed(`http://mixed.test:${port}/ok`, opts), code("blocked"))
})

test("redirect: her hop qaytidin tekshürülidu", async () => {
  const r = await local(`${base}/to-ok`, opts)
  assert.equal(r.url.href, `${base}/ok`)
  assert.equal(r.body.toString(), "hello")
  await assert.rejects(local(`${base}/to-private`, opts), code("blocked"))
  await assert.rejects(local(`${base}/to-mapped`, opts), code("blocked"))
  await assert.rejects(local(`${base}/to-file`, opts), code("url"))
  hits.length = 0
  await assert.rejects(local(`${base}/loop`, { ...opts, maxRedirects: 2 }), code("redirect"))
  assert.equal(hits.length, 3)
})

test("bayt cheklimisi", async () => {
  await assert.rejects(local(`${base}/declared`, opts), code("too_large"))
  await assert.rejects(local(`${base}/endless`, opts), code("too_large"))
  await assert.rejects(local(`${base}/gzip`, opts), code("too_large")) // échilghan chongluq
  assert.equal((await local(`${base}/endless`, { ...opts, onLimit: "truncate" })).body.length, 1000)
  assert.equal((await local(`${base}/gzip`, { ...opts, maxBytes: 5000 })).body.toString(), "a".repeat(5000))
})

test("status, content-type, timeout", async () => {
  await assert.rejects(local(`${base}/none`, opts), (e) => code("status")(e) && (e as SafeFetchError).status === 404)
  await assert.rejects(local(`${base}/ok`, { ...opts, acceptType: (t) => t.includes("pdf") }), code("type"))
  await assert.rejects(local(`${base}/slow`, { ...opts, timeoutMs: 150 }), code("timeout"))
})

test("sniffType", () => {
  const b = (s: string) => Buffer.from(s, "latin1")
  assert.equal(sniffType(b("\xff\xd8\xff\xe0")), "image/jpeg")
  assert.equal(sniffType(b("\x89PNG\r\n\x1a\nxxxx")), "image/png")
  assert.equal(sniffType(b("GIF89a")), "image/gif")
  assert.equal(sniffType(b("RIFF\0\0\0\0WEBPVP8 ")), "image/webp")
  assert.equal(sniffType(b("%PDF-1.7")), "application/pdf")
  for (const s of ["", "\xff\xd8", "RIFF\0\0\0\0WAVE", "<svg xmlns='x'>", "<!doctype html>", " %PDF-1.7", "PK\x03\x04"])
    assert.equal(sniffType(b(s)), null, s)
})
