import { readRequestBody } from "@modelcontextprotocol/server"
import { withMcpAuth } from "mcp-handler"
import { connection } from "next/server"
import { appOrigin, verifyMcpToken } from "@/lib/mcp/auth"
import { mcpHandler } from "@/lib/mcp/server"

const MAX_BODY = 1024 * 1024

/** mcp-handler gewdini cheksiz oquydu (SDK'ning 4 MB chéki uningdin kéyin), shunga aldi bilen özimiz cheklep oquymiz. */
async function limited(req: Request): Promise<Response> {
  if (req.method !== "POST") return mcpHandler(req)
  const body = await readRequestBody(req, MAX_BODY)
  if (body.tooLarge) {
    const error = { code: -32000, message: `Payload Too Large: request body must not exceed ${MAX_BODY} bytes` }
    return Response.json({ jsonrpc: "2.0", id: null, error }, { status: 413 })
  }
  // Batch (JSON-RPC tizimi) yéngi spec'te yoq; bir istek bilen yüzligen tool chaqirishning aldini alidu
  if (body.text.trimStart().startsWith("[")) {
    return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Batch requests are not supported" } }, { status: 400 })
  }
  const headers = new Headers(req.headers)
  headers.delete("content-length")
  const next = new Request(req.url, { method: "POST", headers, body: body.text, signal: req.signal })
  next.auth = req.auth
  return mcpHandler(next)
}

// Cookie ishlitilmeydu (peqet Bearer token), shunga "*" bixeter. "*" Authorization'ni öz ichige almaydu: ayrim yézilidu.
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, *",
  "Access-Control-Expose-Headers": "WWW-Authenticate, Mcp-Session-Id, Mcp-Protocol-Version",
  "Access-Control-Max-Age": "86400",
}

async function handler(req: Request) {
  await connection()
  const authed = withMcpAuth(limited, verifyMcpToken, {
    required: true,
    resourceMetadataPath: "/.well-known/oauth-protected-resource/mcp",
    resourceUrl: appOrigin(req),
  })
  const res = await authed(req)
  const headers = new Headers(res.headers)
  for (const [k, v] of Object.entries(cors)) headers.set(k, v)
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers })
}

export { handler as GET, handler as POST, handler as DELETE }
export const OPTIONS = () => new Response(null, { status: 204, headers: cors })
