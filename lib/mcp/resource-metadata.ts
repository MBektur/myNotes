import { generateProtectedResourceMetadata, metadataCorsOptionsRequestHandler } from "mcp-handler"
import { connection } from "next/server"
import { appOrigin, authIssuer } from "./auth"

/**
 * RFC 9728. `resource` MCP adrésining del özi bolushi shert, shunga protectedResourceHandler ishlitilmeydu
 * (u resource'ni istek yolidin chiqiridu: fallback yolda "/mcp" chüshüp qalidu).
 */
export async function GET(req: Request) {
  await connection() // APP_URL ijra waqtida oqulsun, build'ta qétip qalmisun
  const metadata = generateProtectedResourceMetadata({
    authServerUrls: [authIssuer()],
    resourceUrl: `${appOrigin(req)}/mcp`,
    additionalMetadata: { resource_name: "myNotes", bearer_methods_supported: ["header"], scopes_supported: ["email"] },
  })
  return Response.json(metadata, { headers: { "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store" } })
}

export const OPTIONS = metadataCorsOptionsRequestHandler()
