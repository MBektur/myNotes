import { OAuthError, OAuthErrorCode, type AuthInfo } from "@modelcontextprotocol/server"
import { createRemoteJWKSet } from "jose"
import { getPublicOrigin } from "mcp-handler"
import { KeysUnavailableError, verifyAccessToken } from "./auth-claims"

const noSlash = (s: string) => s.trim().replace(/\/+$/, "")

/** Supabase Auth adrési: hem OAuth serwer (issuer), hem JWKS menbesi */
export const authIssuer = () => `${noSlash(process.env.NEXT_PUBLIC_SUPABASE_URL!)}/auth/v1`

/** Sitening tashqi adrési. APP_URL ijra waqtida oqulidu; bolmisa proxy bashliqliridin tépilidu. */
export const appOrigin = (req: Request) => noSlash(process.env.APP_URL ?? "") || noSlash(getPublicOrigin(req))

let jwks: ReturnType<typeof createRemoteJWKSet> | undefined
const keys = () => (jwks ??= createRemoteJWKSet(new URL(`${authIssuer()}/.well-known/jwks.json`)))

/** Yaramsiz token -> undefined (401). JWKS'ke érishelmisek server_error (500): istemchi token'ini tashliwetmisun. */
export async function verifyMcpToken(req: Request, token?: string): Promise<AuthInfo | undefined> {
  if (!token) return undefined
  try {
    const claims = await verifyAccessToken(token, keys(), authIssuer())
    if (!claims) return undefined
    const { userId, clientId, scopes, expiresAt } = claims
    return { token, clientId, scopes, expiresAt, extra: { userId, origin: appOrigin(req) } }
  } catch (e) {
    if (!(e instanceof KeysUnavailableError)) throw e
    console.error("[mcp] JWKS", e.cause)
    throw new OAuthError(OAuthErrorCode.ServerError, "Sign-in keys are temporarily unavailable. Try again.")
  }
}
