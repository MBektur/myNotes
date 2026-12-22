// Yat saytning HTML'i: regex'ler cheklik bolushi shert, bolmisa yasalma bir sehipe serwerni qaturup qoyidu (quadratic).

const decode = (s: string) =>
  s
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'")
    .replace(/&#(\d{1,7});/g, (m, n) => (Number(n) <= 0x10ffff ? String.fromCodePoint(Number(n)) : m))
    .trim()

export function metaContent(html: string, keys: string[]): string | undefined {
  for (const tag of html.match(/<meta\b[^<>]{0,4000}>/gi) ?? []) {
    const key = /(?:property|name)\s{0,20}=\s{0,20}["']([^"']+)["']/i.exec(tag)?.[1]?.toLowerCase()
    if (!key || !keys.includes(key)) continue
    const content = /content\s{0,20}=\s{0,20}(?:"([^"]*)"|'([^']*)')/i.exec(tag)
    const v = content?.[1] ?? content?.[2]
    if (v) return decode(v)
  }
}

export function pageTitle(html: string): string | undefined {
  const open = /<title\b[^<>]{0,1000}>/i.exec(html)
  if (!open) return undefined
  const start = open.index + open[0].length
  const text = html.slice(start, start + 2000)
  const end = text.search(/<\/title>/i)
  return (end > 0 && decode(text.slice(0, end))) || undefined
}
