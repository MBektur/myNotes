import { errors, jwtVerify, type JWTVerifyGetKey } from "jose"

/** Sap token mentiqi: `node --test` bilen sinilidu, shunga "@/" ishlitilmeydu. */
export type McpClaims = { userId: string; clientId: string; scopes: string[]; expiresAt: number }

/** Imza achquchlirini alghili bolmidi (tor / Supabase). Token yaramsiz dégenlik emes. */
export class KeysUnavailableError extends Error {}

// Bulardin bashqa xatalar (timeout, 200 emes jawab, fetch xatasi …) achquch menbesining xatasi
const INVALID_TOKEN = new Set<string>([
  errors.JWTExpired.code,
  errors.JWTClaimValidationFailed.code,
  errors.JWTInvalid.code,
  errors.JWSInvalid.code,
  errors.JWSSignatureVerificationFailed.code,
  errors.JOSEAlgNotAllowed.code,
  errors.JOSENotSupported.code,
  errors.JWKSNoMatchingKey.code,
  errors.JWKSMultipleMatchingKeys.code,
])

const filled = (v: unknown): v is string => typeof v === "string" && v.trim() !== ""

/** Yaramsiz token -> undefined. `client_id` shert: brauzérning adettiki oturum token'i MCP'ge kirelmeydu. */
export async function verifyAccessToken(token: string, keys: JWTVerifyGetKey, issuer: string): Promise<McpClaims | undefined> {
  try {
    const { payload } = await jwtVerify(token, keys, {
      algorithms: ["ES256", "RS256"],
      issuer,
      audience: "authenticated",
      requiredClaims: ["exp", "sub"],
    })
    const { sub, exp, role, client_id, scope } = payload
    if (role !== "authenticated" || !filled(sub) || !filled(client_id) || exp === undefined) return undefined
    return { userId: sub, clientId: client_id, scopes: filled(scope) ? scope.trim().split(/\s+/) : [], expiresAt: exp }
  } catch (e) {
    if (e instanceof errors.JOSEError && INVALID_TOKEN.has(e.code)) {
      // Layihe téxiche HS256 (legacy secret) ishletse hemme token ret qilinidu: sewebi log'da körünsun
      if (e instanceof errors.JOSEAlgNotAllowed) console.warn("[mcp] token alg refused; enable asymmetric JWT signing keys in Supabase")
      return undefined
    }
    throw new KeysUnavailableError("JWKS unavailable", { cause: e })
  }
}
