import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { createHash, generateKeyPairSync, sign } from "node:crypto"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import type { FastifyInstance } from "fastify"
import { buildApp } from "../../server/app.js"
import { loadConfig } from "../../server/config.js"
import { Instance, InstanceMembership } from "../../server/db/entities.js"

function cookieFrom(response: { headers: Record<string, unknown> }) {
  const header = response.headers["set-cookie"]
  const value = Array.isArray(header) ? header[0] : String(header)
  return value.split(";")[0]
}

function createIdToken(
  issuer: string,
  nonce: string,
  privateKey: ReturnType<typeof generateKeyPairSync>["privateKey"],
  claimOverrides: Record<string, unknown> = {},
) {
  const encodedHeader = Buffer.from(
    JSON.stringify({ alg: "RS256", kid: "test-key", typ: "JWT" }),
  ).toString("base64url")
  const encodedClaims = Buffer.from(
    JSON.stringify({
      iss: issuer,
      aud: "digital-kiosk-test-client",
      sub: "oidc-subject-123",
      nonce,
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + 120,
      ...claimOverrides,
    }),
  ).toString("base64url")
  const content = `${encodedHeader}.${encodedClaims}`
  return `${content}.${sign("RSA-SHA256", Buffer.from(content), privateKey).toString("base64url")}`
}

describe("OIDC sign-in", () => {
  let app: FastifyInstance | undefined
  let dataDirectory: string | undefined
  let issuerServer: ReturnType<typeof createServer> | undefined

  afterEach(async () => {
    if (app) await app.close()
    if (issuerServer?.listening) {
      await new Promise<void>((resolve, reject) =>
        issuerServer!.close((error) => (error ? reject(error) : resolve())),
      )
    }
    if (dataDirectory) await rm(dataDirectory, { recursive: true, force: true })
    app = undefined
    dataDirectory = undefined
    issuerServer = undefined
  })

  it("uses state, nonce and PKCE and maps a trusted role claim", async () => {
    const { privateKey, publicKey } = generateKeyPairSync("rsa", {
      modulusLength: 2048,
    })
    const jwk = publicKey.export({ format: "jwk" })
    const publicJwk = {
      ...jwk,
      kid: "test-key",
      use: "sig",
      alg: "RS256",
    }
    let issuer = ""
    let expectedCodeChallenge = ""
    let expectedNonce = ""
    let tokenSigningKey = privateKey
    let idTokenClaimOverrides: Record<string, unknown> = {}

    issuerServer = createServer(async (request, response) => {
      const path = new URL(request.url || "/", issuer).pathname
      response.setHeader("Content-Type", "application/json")
      if (
        request.method === "GET" &&
        path === "/.well-known/openid-configuration"
      ) {
        response.end(
          JSON.stringify({
            issuer,
            authorization_endpoint: `${issuer}authorize`,
            token_endpoint: `${issuer}token`,
            userinfo_endpoint: `${issuer}userinfo`,
            jwks_uri: `${issuer}jwks`,
            end_session_endpoint: `${issuer}logout`,
            response_types_supported: ["code"],
            subject_types_supported: ["public"],
            id_token_signing_alg_values_supported: ["RS256"],
            token_endpoint_auth_methods_supported: ["client_secret_basic"],
            scopes_supported: ["openid", "profile"],
          }),
        )
      } else if (request.method === "GET" && path === "/jwks") {
        response.end(JSON.stringify({ keys: [publicJwk] }))
      } else if (request.method === "POST" && path === "/token") {
        let body = ""
        for await (const chunk of request) body += chunk.toString()
        const form = new URLSearchParams(body)
        const verifier = form.get("code_verifier") || ""
        const challenge = createHash("sha256")
          .update(verifier)
          .digest("base64url")
        if (challenge !== expectedCodeChallenge) {
          response.statusCode = 400
          response.end(JSON.stringify({ error: "invalid_grant" }))
          return
        }
        response.end(
          JSON.stringify({
            access_token: "test-access-token",
            token_type: "Bearer",
            expires_in: 120,
            id_token: createIdToken(
              issuer,
              expectedNonce,
              tokenSigningKey,
              idTokenClaimOverrides,
            ),
          }),
        )
      } else if (request.method === "GET" && path === "/userinfo") {
        response.end(
          JSON.stringify({
            sub: "oidc-subject-123",
            name: "Utilisateur fédéré",
            roles: ["admin-group"],
          }),
        )
      } else {
        response.statusCode = 404
        response.end(JSON.stringify({ error: "not_found" }))
      }
    })
    await new Promise<void>((resolve) =>
      issuerServer!.listen(0, "127.0.0.1", resolve),
    )
    const address = issuerServer.address() as AddressInfo
    issuer = `http://127.0.0.1:${address.port}/`

    dataDirectory = await mkdtemp(join(tmpdir(), "digital-kiosk-oidc-"))
    const config = loadConfig({
      NODE_ENV: "test",
      PORT: "8461",
      HOST: "127.0.0.1",
      DB_DRIVER: "sqlite",
      DK_DATA_DIR: dataDirectory,
      SESSION_SECRET: "test-session-secret-with-at-least-32-characters",
      TOKEN_PEPPER: "test-token-pepper-with-at-least-32-characters",
      CSRF_SECRET: "test-csrf-secret-with-at-least-32-characters",
      DB_SYNCHRONIZE: "true",
      OIDC_ISSUER: issuer,
      OIDC_CONFIGURATION_URL: `${issuer}.well-known/openid-configuration`,
      OIDC_CLIENT_ID: "digital-kiosk-test-client",
      OIDC_CLIENT_SECRET: "test-client-secret",
      OIDC_REDIRECT_URI: "http://127.0.0.1:8461/api/auth/oidc/callback",
      OIDC_ROLE_CLAIM: "roles",
      OIDC_ROLE_MAP: '{"admin-group":"admin"}',
    })
    app = await buildApp({ config })

    const start = await app.inject({ method: "GET", url: "/api/auth/oidc" })
    expect(start.statusCode).toBe(302)
    expect(start.headers.location).toMatch(/^http/)
    const authorizeUrl = new URL(start.headers.location as string)
    expectedCodeChallenge =
      authorizeUrl.searchParams.get("code_challenge") || ""
    expectedNonce = authorizeUrl.searchParams.get("nonce") || ""
    const state = authorizeUrl.searchParams.get("state")
    expect(expectedCodeChallenge).toBeTruthy()
    expect(expectedNonce).toBeTruthy()
    expect(state).toBeTruthy()
    const flowCookie = cookieFrom(start)

    const callback = await app.inject({
      method: "GET",
      url: `/api/auth/oidc/callback?code=test-code&state=${encodeURIComponent(state!)}`,
      headers: { cookie: flowCookie },
    })
    expect(callback.statusCode).toBe(302)
    expect(callback.headers.location).toBe("/")

    const sessionCookie = cookieFrom(callback)
    const session = await app.inject({
      method: "GET",
      url: "/api/auth/session",
      headers: { cookie: sessionCookie },
    })
    expect(session.statusCode).toBe(200)
    expect(session.json().user).toMatchObject({
      displayName: "Utilisateur fédéré",
      role: "admin",
    })

    const csrf = await app.inject({
      method: "GET",
      url: "/api/auth/csrf",
      headers: { cookie: sessionCookie },
    })
    expect(csrf.statusCode).toBe(200)
    const logout = await app.inject({
      method: "POST",
      url: "/api/auth/logout",
      headers: {
        cookie: sessionCookie,
        "x-csrf-token": csrf.json().csrfToken as string,
      },
    })
    expect(logout.statusCode).toBe(200)
    const federatedLogoutUrl = new URL(logout.json().federatedLogoutUrl)
    expect(federatedLogoutUrl.pathname).toBe("/logout")
    expect(federatedLogoutUrl.searchParams.get("post_logout_redirect_uri")).toBe(
      "http://127.0.0.1:8461/login",
    )

    const username = session.json().user.username as string
    const now = new Date()
    await app.db.getRepository(Instance).save({
      id: "oidc-secondary",
      name: "Instance secondaire",
      createdBy: username,
      createdAt: now,
      updatedAt: now,
    })
    await app.db.getRepository(InstanceMembership).save({
      instanceId: "oidc-secondary",
      username,
      role: "viewer",
      permissions: [],
      groupIds: [],
      disabled: false,
      createdAt: now,
      updatedAt: now,
    })
    await app.db.getRepository(InstanceMembership).delete({
      instanceId: "default",
      username,
    })

    const reloginStart = await app.inject({
      method: "GET",
      url: "/api/auth/oidc",
    })
    const reloginAuthorizeUrl = new URL(reloginStart.headers.location as string)
    expectedCodeChallenge =
      reloginAuthorizeUrl.searchParams.get("code_challenge") || ""
    expectedNonce = reloginAuthorizeUrl.searchParams.get("nonce") || ""
    const reloginState = reloginAuthorizeUrl.searchParams.get("state")
    const reloginCallback = await app.inject({
      method: "GET",
      url: `/api/auth/oidc/callback?code=relogin-code&state=${encodeURIComponent(reloginState!)}`,
      headers: { cookie: cookieFrom(reloginStart) },
    })
    expect(reloginCallback.headers.location).toBe("/")
    const reloginInstances = await app.inject({
      method: "GET",
      url: "/api/auth/instances",
      headers: { cookie: cookieFrom(reloginCallback) },
    })
    expect(reloginInstances.json().records).toEqual([
      expect.objectContaining({
        id: "oidc-secondary",
        role: "viewer",
        active: true,
      }),
    ])
    const reloginSession = await app.inject({
      method: "GET",
      url: "/api/auth/session",
      headers: { cookie: cookieFrom(reloginCallback) },
    })
    expect(reloginSession.json().user.role).toBe("viewer")
    expect(await app.db.getRepository(InstanceMembership).exist({
        where: { instanceId: "default", username },
      })).toBe(false)

    const { privateKey: untrustedSigningKey } = generateKeyPairSync("rsa", {
      modulusLength: 2048,
    })
    const invalidTokens: Array<{
      name: string
      overrides?: Record<string, unknown>
      signingKey?: typeof privateKey
    }> = [
      { name: "nonce", overrides: { nonce: "wrong-nonce" } },
      { name: "issuer", overrides: { iss: `${issuer}untrusted` } },
      { name: "audience", overrides: { aud: "another-client" } },
      { name: "expiration", overrides: { exp: 0 } },
      { name: "signature", signingKey: untrustedSigningKey },
    ]
    for (const invalidToken of invalidTokens) {
      idTokenClaimOverrides = invalidToken.overrides || {}
      tokenSigningKey = invalidToken.signingKey || privateKey
      const invalidTokenStart = await app.inject({
        method: "GET",
        url: "/api/auth/oidc",
      })
      const authorizeUrl = new URL(invalidTokenStart.headers.location as string)
      expectedCodeChallenge =
        authorizeUrl.searchParams.get("code_challenge") || ""
      expectedNonce = authorizeUrl.searchParams.get("nonce") || ""
      const invalidTokenState = authorizeUrl.searchParams.get("state")
      const invalidTokenCallback = await app.inject({
        method: "GET",
        url: `/api/auth/oidc/callback?code=invalid-${invalidToken.name}&state=${encodeURIComponent(invalidTokenState!)}`,
        headers: { cookie: cookieFrom(invalidTokenStart) },
      })
      expect(
        invalidTokenCallback.headers.location,
        `OIDC ${invalidToken.name} validation`,
      ).toBe("/login?federated=failed")
      const invalidTokenSession = await app.inject({
        method: "GET",
        url: "/api/auth/session",
        headers: { cookie: cookieFrom(invalidTokenCallback) },
      })
      expect(invalidTokenSession.statusCode).toBe(401)
    }
    idTokenClaimOverrides = {}
    tokenSigningKey = privateKey

    await app.db.getRepository(InstanceMembership).delete({
      instanceId: "oidc-secondary",
      username,
    })
    const noMembershipStart = await app.inject({
      method: "GET",
      url: "/api/auth/oidc",
    })
    const noMembershipAuthorizeUrl = new URL(
      noMembershipStart.headers.location as string,
    )
    expectedCodeChallenge =
      noMembershipAuthorizeUrl.searchParams.get("code_challenge") || ""
    expectedNonce = noMembershipAuthorizeUrl.searchParams.get("nonce") || ""
    const noMembershipState = noMembershipAuthorizeUrl.searchParams.get("state")
    const noMembershipCallback = await app.inject({
      method: "GET",
      url: `/api/auth/oidc/callback?code=no-membership-code&state=${encodeURIComponent(noMembershipState!)}`,
      headers: { cookie: cookieFrom(noMembershipStart) },
    })
    expect(noMembershipCallback.headers.location).toBe(
      "/login?federated=failed",
    )

    const invalidStateStart = await app.inject({
      method: "GET",
      url: "/api/auth/oidc",
    })
    const invalidStateCallback = await app.inject({
      method: "GET",
      url: "/api/auth/oidc/callback?code=replayed-code&state=wrong-state",
      headers: { cookie: cookieFrom(invalidStateStart) },
    })
    expect(invalidStateCallback.headers.location).toBe(
      "/login?federated=failed",
    )
    const unauthenticated = await app.inject({
      method: "GET",
      url: "/api/auth/session",
    })
    expect(unauthenticated.statusCode).toBe(401)

    const settings = await app.inject({ method: "GET", url: "/api/settings" })
    expect(settings.json().capabilities.oidc).toBe(true)
    expect(JSON.stringify(settings.json())).not.toContain("test-client-secret")

  })

  it("uses manually configured endpoints without metadata discovery", async () => {
    let discoveryRequests = 0
    issuerServer = createServer((request, response) => {
      if (request.url?.includes("openid-configuration")) {
        discoveryRequests += 1
      }
      response.statusCode = 404
      response.end()
    })
    await new Promise<void>((resolve) =>
      issuerServer!.listen(0, "127.0.0.1", resolve),
    )
    const address = issuerServer.address() as AddressInfo
    const origin = `http://127.0.0.1:${address.port}`
    dataDirectory = await mkdtemp(join(tmpdir(), "digital-kiosk-oidc-manual-"))
    app = await buildApp({
      config: loadConfig({
        NODE_ENV: "test",
        PORT: "8461",
        HOST: "127.0.0.1",
        DB_DRIVER: "sqlite",
        DK_DATA_DIR: dataDirectory,
        SESSION_SECRET: "test-session-secret-with-at-least-32-characters",
        TOKEN_PEPPER: "test-token-pepper-with-at-least-32-characters",
        CSRF_SECRET: "test-csrf-secret-with-at-least-32-characters",
        DB_SYNCHRONIZE: "true",
        OIDC_ISSUER: `${origin}/issuer`,
        OIDC_AUTHORIZATION_URL: `${origin}/authorize`,
        OIDC_TOKEN_URL: `${origin}/token`,
        OIDC_USERINFO_URL: `${origin}/userinfo`,
        OIDC_JWKS_URL: `${origin}/jwks`,
        OIDC_LOGOUT_URL: `${origin}/logout`,
        OIDC_CLIENT_ID: "digital-kiosk-test-client",
        OIDC_CLIENT_SECRET: "test-client-secret",
        OIDC_REDIRECT_URI: "http://127.0.0.1:8461/api/auth/oidc/callback",
        OIDC_ROLE_CLAIM: "roles",
        OIDC_ROLE_MAP: '{"admin-group":"admin"}',
      }),
    })

    const start = await app.inject({ method: "GET", url: "/api/auth/oidc" })
    expect(start.statusCode).toBe(302)
    expect(new URL(start.headers.location as string).origin).toBe(origin)
    expect(new URL(start.headers.location as string).pathname).toBe(
      "/authorize",
    )
    expect(discoveryRequests).toBe(0)
  })
})
