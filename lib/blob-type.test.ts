import assert from "node:assert/strict"
import { test } from "node:test"
import { displayType } from "./blob-type.ts"

test("displayType: HTML héchqachan HTML bolup échilmaydu", () => {
  for (const t of ["text/html", "TEXT/HTML; charset=utf-8", "application/xhtml+xml", "text/xml", "", "image/png,text/html"]) {
    assert.equal(displayType(t, "image"), "application/octet-stream")
    assert.equal(displayType(t, "pdf"), "application/pdf")
  }
  assert.equal(displayType("image/PNG", "image"), "image/png")
  assert.equal(displayType("image/svg+xml", "image"), "image/svg+xml")
})
