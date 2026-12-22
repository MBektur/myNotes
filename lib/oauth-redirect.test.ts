import assert from "node:assert/strict"
import { test } from "node:test"
import { isAuthorizationId, redirectTarget, safeRedirect } from "./oauth-redirect.ts"

test("xeterlik sxémilar ret qilinidu", () => {
  for (const u of ["javascript:alert(1)", " JaVaScRiPt:alert(1)", "java\nscript:alert(1)", "data:text/html,x", "blob:https://a/b", "file:///etc/passwd", "intent://x#Intent;end", "/relative", "", undefined, null]) {
    assert.equal(safeRedirect(u), null, String(u))
    assert.equal(redirectTarget(u), null, String(u))
  }
})

test("web, localhost we ilova sxémisi", () => {
  assert.equal(safeRedirect("https://claude.ai/cb?code=1&state=2"), "https://claude.ai/cb?code=1&state=2")
  assert.deepEqual(redirectTarget("https://claude.ai/api/mcp/auth_callback"), { label: "claude.ai", device: false })
  assert.deepEqual(redirectTarget("https://claude.ai@evil.example/cb"), { label: "evil.example", device: false })
  assert.deepEqual(redirectTarget("http://localhost:3118/callback"), { label: "localhost:3118", device: true })
  assert.deepEqual(redirectTarget("http://localhost.evil.example/cb"), { label: "localhost.evil.example", device: false })
  assert.deepEqual(redirectTarget("cursor://anysphere.cursor-mcp/cb"), { label: "cursor://anysphere.cursor-mcp", device: true })
  assert.deepEqual(redirectTarget("com.example.app:/cb"), { label: "com.example.app:", device: true })
})

test("authorization_id", () => {
  assert.ok(isAuthorizationId("abcdefghijklmnopqrstuvwxyz234567"))
  for (const id of [null, "", "../../logout", "a/b", "a?b", "a%2fb", "x".repeat(129)]) assert.equal(isAuthorizationId(id), false)
})
