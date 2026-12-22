import assert from "node:assert/strict"
import { test } from "node:test"
import { metaContent, pageTitle } from "./og-html.ts"

test("meta we title oqulidu", () => {
  const html = `<head><title data-x="1"> A &amp; B </title><meta name="description" content='d &#1609;'><meta content="T" property="og:title"></head>`
  assert.equal(metaContent(html, ["og:title"]), "T")
  assert.equal(metaContent(html, ["description"]), "d \u0649")
  assert.equal(pageTitle(html), "A & B")
  assert.equal(pageTitle("<title>yépilmighan"), undefined)
})

test("yasalma 512 KB sehipe serwerni qaturmaydu", () => {
  for (const unit of ["<meta ", "<title ", "<title>", "<meta name=" + " ".repeat(500), "<meta " + "name ".repeat(700) + ">"]) {
    const html = unit.repeat(Math.ceil((512 * 1024) / unit.length))
    const t0 = performance.now()
    metaContent(html, ["og:title"])
    pageTitle(html)
    assert.ok(performance.now() - t0 < 1000, unit.slice(0, 12))
  }
})
