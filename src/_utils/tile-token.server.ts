/** Short-lived tile tokens, minted by the web server for its own visitors.
 *
 * Compilations other than `carto` are guarded on the tileserver (`tiles:map`).
 * Rather than ship one long-lived delegated token in the bundle -- which anyone
 * can lift, and which has to be set in CI -- the server signs a JWT per page
 * that API v3 verifies without a database lookup: HS256, audience `tileserver`,
 * expiring in an hour. The client keeps it fresh (`./tile-token.ts`).
 *
 * The key is `SECRET_KEY`, shared by every part of the API; the audience keeps
 * tile tokens apart from sessions. `TILESERVER_SECRET_KEY` takes precedence
 * while it is set, for deployments whose tileserver predates the shared key.
 */

import * as jose from "jose";

import type { TileToken } from "./tile-token";

/** Seconds a token is good for. The client refreshes well before. */
export const TILE_TOKEN_LIFETIME = 60 * 60;

const SCOPE = "tiles:map";
const AUDIENCE = "tileserver";

let warnedMissingKey = false;

function signingKey(): Uint8Array | null {
  const key = process.env.TILESERVER_SECRET_KEY || process.env.SECRET_KEY;
  if (!key) {
    if (!warnedMissingKey) {
      warnedMissingKey = true;
      console.warn(
        "[tiles] Neither TILESERVER_SECRET_KEY nor SECRET_KEY is set, so no " +
          "tile tokens are minted; compilations access falls back to " +
          "MACROSTRAT_MAP_TILES_TOKEN, if that is set."
      );
    }
    return null;
  }
  return new TextEncoder().encode(key);
}

/** A fresh token, or null where the server has no key to sign with. */
export async function mintTileToken(): Promise<TileToken | null> {
  const key = signingKey();
  if (key == null) return null;
  const now = Math.floor(Date.now() / 1000);
  const expires = now + TILE_TOKEN_LIFETIME;
  const token = await new jose.SignJWT({ scope: SCOPE })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setAudience(AUDIENCE)
    .setIssuedAt(now)
    .setExpirationTime(expires)
    .sign(key);
  return { token, expiresAt: expires * 1000 };
}
