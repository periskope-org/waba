import type { Response } from "express";
import { and, eq, isNull } from "drizzle-orm";
import type { OAuthServerProvider, AuthorizationParams } from "@modelcontextprotocol/sdk/server/auth/provider.js";
import type { OAuthRegisteredClientsStore } from "@modelcontextprotocol/sdk/server/auth/clients.js";
import type { AuthInfo } from "@modelcontextprotocol/sdk/server/auth/types.js";
import type { OAuthClientInformationFull, OAuthTokens, OAuthTokenRevocationRequest } from "@modelcontextprotocol/sdk/shared/auth.js";
import { InvalidGrantError, InvalidTokenError, InvalidClientError } from "@modelcontextprotocol/sdk/server/auth/errors.js";
import type { Ctx } from "../context.js";
import { mcpUrl, requestApiOrigin } from "../config.js";
import { schema } from "../db/client.js";
import { newId, newSecret, sha256 } from "../lib/ids.js";
import { ALL_SCOPES, scopesForRole, verifyApiKey } from "../core/access.js";
import { assertPublicUrl, fetchPublic } from "../core/outbound.js";

const { oauthClients, oauthRequests, oauthCodes, oauthTokens } = schema;

export const ACCESS_TTL_S = 3600;
export const REFRESH_TTL_S = 60 * 86400;
const CODE_TTL_MS = 5 * 60_000;
const CIMD_TTL_MS = 24 * 3600_000;
export const SUPPORTED_SCOPES = [...ALL_SCOPES, "offline_access"];

/**
 * Client store supporting both:
 *  - CIMD (Client ID Metadata Documents): the client_id *is* an https URL serving the client's
 *    metadata. Claude and ChatGPT prefer this; no registration round-trip, no client sprawl.
 *  - DCR (RFC 7591) as a fallback for clients that register dynamically.
 */
export class ClientsStore implements OAuthRegisteredClientsStore {
  constructor(private ctx: Ctx) {}

  async getClient(clientId: string): Promise<OAuthClientInformationFull | undefined> {
    const row = await this.ctx.db.query.oauthClients.findFirst({ where: eq(oauthClients.clientId, clientId) });
    if (row && (row.source === "dcr" || (row.fetchedAt && this.ctx.now().getTime() - row.fetchedAt.getTime() < CIMD_TTL_MS))) {
      return row.info as unknown as OAuthClientInformationFull;
    }
    if (clientId.startsWith("https://")) return this.fetchCimd(clientId);
    return undefined;
  }

  private async fetchCimd(clientId: string): Promise<OAuthClientInformationFull | undefined> {
    try {
      await assertPublicUrl(this.ctx, clientId, "Client ids");
      const res = await fetchPublic(this.ctx, clientId, { headers: { accept: "application/json" }, redirect: "error", signal: AbortSignal.timeout(5000) });
      if (!res.ok) return undefined;
      const doc = (await res.json()) as Record<string, unknown>;
      if (doc.client_id !== clientId || !Array.isArray(doc.redirect_uris) || !doc.redirect_uris.length) return undefined;
      const info = {
        ...doc,
        client_id: clientId,
        token_endpoint_auth_method: "none",
        grant_types: (doc.grant_types as string[] | undefined) ?? ["authorization_code", "refresh_token"],
        response_types: ["code"],
      } as unknown as OAuthClientInformationFull;
      await this.ctx.db
        .insert(oauthClients)
        .values({ clientId, info: info as unknown as Record<string, unknown>, source: "cimd", fetchedAt: this.ctx.now() })
        .onConflictDoUpdate({ target: oauthClients.clientId, set: { info: info as unknown as Record<string, unknown>, fetchedAt: this.ctx.now() } });
      return info;
    } catch (e) {
      this.ctx.log.warn({ err: e, clientId }, "CIMD fetch failed");
      return undefined;
    }
  }

  async registerClient(client: Omit<OAuthClientInformationFull, "client_id" | "client_id_issued_at">): Promise<OAuthClientInformationFull> {
    const full = { ...client, client_id: newId("cli"), client_id_issued_at: Math.floor(this.ctx.now().getTime() / 1000) } as OAuthClientInformationFull;
    await this.ctx.db.insert(oauthClients).values({ clientId: full.client_id, info: full as unknown as Record<string, unknown>, source: "dcr" });
    return full;
  }
}

export class OAuthProvider implements OAuthServerProvider {
  readonly clientsStore: ClientsStore;
  constructor(private ctx: Ctx) {
    this.clientsStore = new ClientsStore(ctx);
  }

  /** Park the request and send the human to our sign-in page. */
  async authorize(client: OAuthClientInformationFull, params: AuthorizationParams, res: Response): Promise<void> {
    const id = newSecret("areq");
    await this.ctx.db.insert(oauthRequests).values({
      id,
      clientId: client.client_id,
      params: {
        redirectUri: params.redirectUri,
        codeChallenge: params.codeChallenge,
        state: params.state,
        scopes: params.scopes,
        resource: params.resource?.toString(),
        // The host the client discovered us on (waba.cloud or mcp.waba.cloud): the `iss` it expects back, and the default resource.
        issuer: requestApiOrigin(this.ctx.cfg, res.req.get("host")),
      },
      expiresAt: new Date(this.ctx.now().getTime() + 30 * 60_000),
    });
    res.redirect(302, `/oauth/login?req=${encodeURIComponent(id)}`);
  }

  /** Called by our consent page once the human has signed in and approved. Returns the redirect URL. */
  async approve(requestId: string): Promise<string> {
    const req = await this.ctx.db.query.oauthRequests.findFirst({ where: eq(oauthRequests.id, requestId) });
    if (!req || !req.workspaceId || req.expiresAt < this.ctx.now()) throw new InvalidGrantError("Authorization request expired");
    const code = newSecret("code");
    const scopes = grantScopes(req.params.scopes);
    await this.ctx.db.insert(oauthCodes).values({
      codeHash: sha256(code),
      clientId: req.clientId,
      workspaceId: req.workspaceId,
      userId: req.userId,
      codeChallenge: req.params.codeChallenge,
      redirectUri: req.params.redirectUri,
      scopes,
      resource: req.params.resource ?? mcpUrl(this.ctx.cfg, this.issuerOf(req.params)),
      expiresAt: new Date(this.ctx.now().getTime() + CODE_TTL_MS),
    });
    await this.ctx.db.delete(oauthRequests).where(eq(oauthRequests.id, requestId));
    const u = new URL(req.params.redirectUri);
    u.searchParams.set("code", code);
    if (req.params.state) u.searchParams.set("state", req.params.state);
    u.searchParams.set("iss", this.issuerOf(req.params)); // RFC 9207
    return u.toString();
  }

  /** Requests parked before the issuer was recorded started on PUBLIC_URL. */
  private issuerOf(params: { issuer?: string }) {
    return params.issuer ?? new URL(this.ctx.cfg.PUBLIC_URL).origin;
  }

  async deny(requestId: string): Promise<string | null> {
    const req = await this.ctx.db.query.oauthRequests.findFirst({ where: eq(oauthRequests.id, requestId) });
    if (!req) return null;
    await this.ctx.db.delete(oauthRequests).where(eq(oauthRequests.id, requestId));
    const u = new URL(req.params.redirectUri);
    u.searchParams.set("error", "access_denied");
    if (req.params.state) u.searchParams.set("state", req.params.state);
    u.searchParams.set("iss", this.issuerOf(req.params));
    return u.toString();
  }

  async challengeForAuthorizationCode(client: OAuthClientInformationFull, code: string): Promise<string> {
    const row = await this.ctx.db.query.oauthCodes.findFirst({ where: eq(oauthCodes.codeHash, sha256(code)) });
    if (!row || row.clientId !== client.client_id) throw new InvalidGrantError("Invalid authorization code");
    return row.codeChallenge;
  }

  async exchangeAuthorizationCode(client: OAuthClientInformationFull, code: string, _verifier?: string, redirectUri?: string, resource?: URL): Promise<OAuthTokens> {
    const row = await this.ctx.db.query.oauthCodes.findFirst({ where: eq(oauthCodes.codeHash, sha256(code)) });
    if (!row || row.clientId !== client.client_id) throw new InvalidGrantError("Invalid authorization code");
    if (row.usedAt) {
      // Code replay: revoke anything issued from it.
      await this.ctx.db.update(oauthTokens).set({ revokedAt: this.ctx.now() }).where(eq(oauthTokens.familyId, `code:${row.codeHash}`));
      throw new InvalidGrantError("Authorization code already used");
    }
    if (row.expiresAt < this.ctx.now()) throw new InvalidGrantError("Authorization code expired");
    if (redirectUri && redirectUri !== row.redirectUri) throw new InvalidGrantError("redirect_uri mismatch");
    if (resource && row.resource && resource.toString() !== row.resource) throw new InvalidGrantError("resource mismatch");
    await this.ctx.db.update(oauthCodes).set({ usedAt: this.ctx.now() }).where(eq(oauthCodes.codeHash, row.codeHash));
    return this.issue(client.client_id, row.workspaceId, row.userId, row.scopes, row.resource, `code:${row.codeHash}`);
  }

  async exchangeRefreshToken(client: OAuthClientInformationFull, refreshToken: string, scopes?: string[], resource?: URL): Promise<OAuthTokens> {
    const row = await this.ctx.db.query.oauthTokens.findFirst({ where: and(eq(oauthTokens.tokenHash, sha256(refreshToken)), eq(oauthTokens.kind, "refresh")) });
    if (!row || row.clientId !== client.client_id) throw new InvalidGrantError("Invalid refresh token");
    if (row.revokedAt) {
      // Reuse of a rotated refresh token = likely theft. Kill the whole family.
      await this.ctx.db.update(oauthTokens).set({ revokedAt: this.ctx.now() }).where(eq(oauthTokens.familyId, row.familyId));
      throw new InvalidGrantError("Refresh token was already used");
    }
    if (row.expiresAt < this.ctx.now()) throw new InvalidGrantError("Refresh token expired");
    if (resource && row.resource && resource.toString() !== row.resource) throw new InvalidGrantError("resource mismatch");
    const granted = scopes?.length ? scopes.filter((s) => row.scopes.includes(s)) : row.scopes;
    await this.ctx.db.update(oauthTokens).set({ revokedAt: this.ctx.now() }).where(eq(oauthTokens.tokenHash, row.tokenHash));
    return this.issue(client.client_id, row.workspaceId, row.userId, granted, row.resource, row.familyId);
  }

  private async issue(clientId: string, workspaceId: string, userId: string | null, scopes: string[], resource: string | null, familyId: string): Promise<OAuthTokens> {
    const access = newSecret("wat");
    const refresh = newSecret("wrt");
    const now = this.ctx.now().getTime();
    await this.ctx.db.insert(oauthTokens).values([
      { tokenHash: sha256(access), kind: "access", clientId, workspaceId, userId, scopes, resource, familyId, expiresAt: new Date(now + ACCESS_TTL_S * 1000) },
      { tokenHash: sha256(refresh), kind: "refresh", clientId, workspaceId, userId, scopes, resource, familyId, expiresAt: new Date(now + REFRESH_TTL_S * 1000) },
    ]);
    return { access_token: access, token_type: "Bearer", expires_in: ACCESS_TTL_S, refresh_token: refresh, scope: scopes.join(" ") };
  }

  /** Accepts OAuth access tokens and API keys (`wk_…`) for headless agents. */
  async verifyAccessToken(token: string): Promise<AuthInfo> {
    if (token.startsWith("wk_")) {
      const actor = await verifyApiKey(this.ctx, token);
      if (!actor) throw new InvalidTokenError("Invalid API key");
      // API keys don't expire; report a rolling expiry because the SDK's bearer middleware requires one.
      const expiresAt = Math.floor(this.ctx.now().getTime() / 1000) + ACCESS_TTL_S;
      return { token, clientId: `apikey:${actor.credentialId}`, scopes: actor.scopes, expiresAt, resource: new URL(mcpUrl(this.ctx.cfg)), extra: { actor } };
    }
    const row = await this.ctx.db.query.oauthTokens.findFirst({
      where: and(eq(oauthTokens.tokenHash, sha256(token)), eq(oauthTokens.kind, "access"), isNull(oauthTokens.revokedAt)),
    });
    if (!row || row.expiresAt < this.ctx.now()) throw new InvalidTokenError("Invalid or expired token");
    const acct = await this.ctx.db.query.workspaces.findFirst({ where: eq(schema.workspaces.id, row.workspaceId) });
    if (!acct || acct.status !== "active") throw new InvalidTokenError("Workspace is not active");
    // A grant made by a person stops working when they leave the workspace.
    let scopes = row.scopes;
    if (row.userId) {
      const m = await this.ctx.db.query.workspaceMembers.findFirst({ where: and(eq(schema.workspaceMembers.workspaceId, row.workspaceId), eq(schema.workspaceMembers.userId, row.userId)) });
      if (!m) throw new InvalidTokenError("The person who connected this app is no longer in the workspace");
      // The grant can't exceed the person's current role, so a role change applies at once.
      const allowed: string[] = scopesForRole(m.role);
      scopes = row.scopes.filter((sc) => allowed.includes(sc));
    }
    return {
      token,
      clientId: row.clientId,
      scopes,
      expiresAt: Math.floor(row.expiresAt.getTime() / 1000),
      resource: row.resource ? new URL(row.resource) : undefined,
      extra: { actor: { workspaceId: row.workspaceId, via: "oauth", credentialId: row.clientId, scopes, ...(row.userId ? { userId: row.userId } : {}) } },
    };
  }

  async revokeToken(client: OAuthClientInformationFull, request: OAuthTokenRevocationRequest): Promise<void> {
    const row = await this.ctx.db.query.oauthTokens.findFirst({ where: eq(oauthTokens.tokenHash, sha256(request.token)) });
    if (!row) return;
    if (row.clientId !== client.client_id) throw new InvalidClientError("Token belongs to another client");
    await this.ctx.db.update(oauthTokens).set({ revokedAt: this.ctx.now() }).where(eq(oauthTokens.familyId, row.familyId));
  }
}

/** No scopes requested = everything (the consent screen lists it). Unknown scopes are dropped. */
export function grantScopes(requested?: string[]): string[] {
  const known = requested?.filter((s) => (ALL_SCOPES as readonly string[]).includes(s)) ?? [];
  return known.length ? known : [...ALL_SCOPES];
}
