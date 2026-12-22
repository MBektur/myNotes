import assert from "node:assert/strict"
import { test } from "node:test"
import { createLocalJWKSet, createRemoteJWKSet, customFetch, exportJWK, generateKeyPair, SignJWT, type JWTPayload } from "jose"
import { KeysUnavailableError, verifyAccessToken } from "./auth-claims.ts"

const ISS = "https://ref.supabase.co/auth/v1"
const now = () => Math.floor(Date.now() / 1000)

const es = await generateKeyPair("ES256")
const rs = await generateKeyPair("RS256")
const ps = await generateKeyPair("PS256")
const stranger = await generateKeyPair("ES256")
const keys = createLocalJWKSet({
  keys: [
    { ...(await exportJWK(es.publicKey)), kid: "es", alg: "ES256" },
    { ...(await exportJWK(rs.publicKey)), kid: "rs", alg: "RS256" },
    { ...(await exportJWK(ps.publicKey)), kid: "ps", alg: "PS256" },
  ],
})

const base = (): JWTPayload => ({
  iss: ISS, aud: "authenticated", sub: "user-1", role: "authenticated", client_id: "client-1", scope: "email  profile", exp: now() + 60,
})
function sign(over: JWTPayload = {}, key: CryptoKey = es.privateKey, header = { alg: "ES256", kid: "es" }) {
  return new SignJWT({ ...base(), ...over }).setProtectedHeader(header).sign(key)
}
const check = async (token: string | Promise<string>) => verifyAccessToken(await token, keys, ISS)

test("yaramliq OAuth token (ES256, RS256)", async () => {
  const exp = now() + 100
  assert.deepEqual(await check(sign({ exp })), { userId: "user-1", clientId: "client-1", scopes: ["email", "profile"], expiresAt: exp })
  assert.equal((await check(sign({}, rs.privateKey, { alg: "RS256", kid: "rs" })))?.userId, "user-1")
  assert.deepEqual((await check(sign({ scope: undefined })))?.scopes, [])
})

test("client_id yoq / bosh: brauzér oturumi ret qilinidu", async () => {
  for (const client_id of [undefined, null, "", "  ", 5]) assert.equal(await check(sign({ client_id })), undefined)
})

test("xata claim'lar ret qilinidu", async () => {
  const bad: JWTPayload[] = [
    { iss: "https://evil.example/auth/v1" },
    { iss: undefined },
    { aud: "anon" },
    { aud: undefined },
    { exp: now() - 1 },
    { exp: undefined },
    { role: "service_role" },
    { role: undefined },
    { sub: undefined },
    { sub: "" },
  ]
  for (const over of bad) assert.equal(await check(sign(over)), undefined, JSON.stringify(over))
})

test("yat achquch, HS256, bashqa alg, alg=none we buzuq token", async (t) => {
  t.mock.method(console, "warn", () => {})
  assert.equal(await check(sign({}, stranger.privateKey)), undefined)
  assert.equal(await check(sign({}, stranger.privateKey, { alg: "ES256", kid: "unknown" })), undefined)
  assert.equal(await check(sign({}, ps.privateKey, { alg: "PS256", kid: "ps" })), undefined)
  const hs = new SignJWT(base()).setProtectedHeader({ alg: "HS256" }).sign(new TextEncoder().encode("x".repeat(32)))
  assert.equal(await check(hs), undefined)
  const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url")
  assert.equal(await check(`${enc({ alg: "none" })}.${enc(base())}.`), undefined)
  for (const s of ["", "abc", "a.b.c"]) assert.equal(await check(s), undefined)
})

test("JWKS'ni alghili bolmisa xata tashlinidu (yaramsiz token emes)", async () => {
  const token = await sign()
  for (const respond of [
    async () => { throw new TypeError("fetch failed") },
    async () => new Response("down", { status: 503 }),
    async () => new Response("<html>", { status: 200 }),
  ]) {
    const remote = createRemoteJWKSet(new URL(`${ISS}/.well-known/jwks.json`), { [customFetch]: respond })
    await assert.rejects(verifyAccessToken(token, remote, ISS), KeysUnavailableError)
  }
})
