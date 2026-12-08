import { createHash, randomUUID } from "node:crypto"
import type { FastifyInstance } from "fastify"
import * as oidc from "openid-client"
import { In, IsNull, MoreThan, MoreThanOrEqual } from "typeorm"
import { z } from "zod"
import {
  bootstrapSchema,
  loginSchema,
  passwordResetCompleteSchema,
  permissionSchema,
  userProfileUpdateSchema,
  userCreateSchema,
  userUpdateSchema,
} from "../../../packages/contracts/src/index.js"
import {
  ApiCredential,
  Instance,
  InstanceMembership,
  type InstanceMembershipEntity,
  PasswordResetToken,
  ResourceRecord,
  Session,
  User,
} from "../../db/entities.js"
import { audit } from "../../security/audit.js"
import {
  clearSessionCookie,
  permissionsFor,
  requireActiveInstance,
  requirePermission,
  requireSession,
  rolePermissions,
  setSessionCookie,
} from "../../security/auth.js"
import {
  hashOpaque,
  hashPassword,
  passwordNeedsRehash,
  randomToken,
  verifyPassword,
} from "../../security/crypto.js"
import {
  decryptStoredSecret,
  type EncryptedSecret,
} from "../../security/secret-storage.js"
import type { OidcConfig } from "../../config.js"
import { isBootstrapAuthorized } from "../../security/bootstrap.js"
import { AppError } from "../../security/errors.js"
import { DEFAULT_INSTANCE_ID, instanceResourceId } from "../../db/instances.js"

const customRoleIdSchema = z
  .string()
  .regex(/^[a-z][a-z0-9-]{2,35}$/)
  .refine((role) => !Object.hasOwn(rolePermissions, role))
const customRoleInputSchema = z.object({
  id: customRoleIdSchema,
  name: z.string().trim().min(1).max(120),
  permissions: z.array(permissionSchema).max(200),
})
const oidcFlowCookie = "dk_oidc_flow"
const oidcFlowSchema = z.object({
  state: z.string().min(32),
  nonce: z.string().min(32),
  codeVerifier: z.string().min(43),
})

function claimStrings(value: unknown) {
  if (typeof value === "string" && value.length > 0) return [value]
  if (Array.isArray(value)) {
    return value.filter(
      (claim): claim is string => typeof claim === "string" && claim.length > 0,
    )
  }
  return []
}

function oidcEndpointUrl(
  value: unknown,
  label: string,
  nodeEnv: string,
) {
  if (typeof value !== "string") {
    throw new Error(`OIDC ${label} is missing.`)
  }
  const url = new URL(value)
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    (url.protocol !== "https:" &&
      !(nodeEnv !== "production" && loopback && url.protocol === "http:"))
  ) {
    throw new Error(`OIDC ${label} must be a valid HTTPS URL.`)
  }
  return url.href
}

function oidcMetadataFromEndpoints(
  values: Record<string, unknown>,
  config: OidcConfig,
  nodeEnv: string,
): oidc.ServerMetadata {
  const issuer = oidcEndpointUrl(config.issuer, "issuer", nodeEnv)
  if (config.connectionMode === "discovery" && typeof values.issuer !== "string") {
    throw new Error("OIDC configuration document does not declare its issuer.")
  }
  const metadataIssuer =
    typeof values.issuer === "string" ? values.issuer : config.issuer
  if (oidcEndpointUrl(metadataIssuer, "metadata issuer", nodeEnv) !== issuer) {
    throw new Error("OIDC metadata issuer does not match the configured issuer.")
  }
  const authorizationEndpoint = config.authorizationUrl
    ? config.authorizationUrl
    : values.authorization_endpoint
  const tokenEndpoint = config.tokenUrl
    ? config.tokenUrl
    : values.token_endpoint
  const userinfoEndpoint = config.userinfoUrl
    ? config.userinfoUrl
    : values.userinfo_endpoint
  const jwksUri = config.jwksUrl ? config.jwksUrl : values.jwks_uri
  const endSessionEndpoint = config.logoutUrl
    ? config.logoutUrl
    : values.end_session_endpoint

  return {
    issuer,
    authorization_endpoint: oidcEndpointUrl(
      authorizationEndpoint,
      "authorization endpoint",
      nodeEnv,
    ),
    token_endpoint: oidcEndpointUrl(tokenEndpoint, "token endpoint", nodeEnv),
    userinfo_endpoint: oidcEndpointUrl(
      userinfoEndpoint,
      "userinfo endpoint",
      nodeEnv,
    ),
    jwks_uri: oidcEndpointUrl(jwksUri, "JWKS URI", nodeEnv),
    ...(endSessionEndpoint
      ? {
          end_session_endpoint: oidcEndpointUrl(
            endSessionEndpoint,
            "end-session endpoint",
            nodeEnv,
          ),
        }
      : {}),
    response_types_supported: ["code"],
    subject_types_supported: ["public"],
    id_token_signing_alg_values_supported: [
      "RS256",
      "RS384",
      "RS512",
      "ES256",
      "ES384",
      "ES512",
      "PS256",
      "PS384",
      "PS512",
    ],
  }
}

async function createSession(
  app: FastifyInstance,
  username: string,
  activeInstanceId: string,
  userAgent?: string,
) {
  const rawSession = randomToken()
  const csrfToken = randomToken()
  const now = new Date()
  const expiresAt = new Date(now.getTime() + app.config.sessionTtlMs)
  await app.db.getRepository(Session).save({
    idHash: hashOpaque(rawSession, app.config.sessionSecret),
    username,
    activeInstanceId,
    publicId: randomUUID(),
    userAgent: userAgent?.slice(0, 512) || null,
    csrfHash: hashOpaque(csrfToken, app.config.csrfSecret),
    expiresAt,
    lastSeenAt: now,
    createdAt: now,
  })
  return { rawSession, csrfToken, expiresAt }
}

function browserSessionPlatform(userAgent: string) {
  const agent = userAgent.toLowerCase()
  if (agent.includes("windows")) return "Windows"
  if (agent.includes("macintosh") || agent.includes("mac os")) return "macOS"
  if (agent.includes("android")) return "Android"
  if (agent.includes("iphone") || agent.includes("ipad")) return "iOS"
  const distributions = [
    ["ubuntu", "Ubuntu"],
    ["fedora", "Fedora"],
    ["debian", "Debian"],
    ["arch", "Arch Linux"],
    ["manjaro", "Manjaro"],
    ["linux mint", "Linux Mint"],
    ["opensuse", "openSUSE"],
    ["red hat", "Red Hat Linux"],
    ["chrome os", "ChromeOS"],
  ] as const
  const distribution = distributions.find(([marker]) => agent.includes(marker))
  if (distribution) return distribution[1]
  return agent.includes("linux") ? "Linux" : "Other"
}

function browserSessionName(userAgent: string, platform: string) {
  const browser = userAgent.includes("Edg/")
    ? "Edge"
    : userAgent.includes("OPR/") || userAgent.includes("Opera")
      ? "Opera"
      : userAgent.includes("Firefox/")
        ? "Firefox"
        : userAgent.includes("Chrome/") || userAgent.includes("Chromium/")
          ? "Chrome"
          : userAgent.includes("Safari/")
            ? "Safari"
            : "Web browser"
  return platform === "Other" ? browser : `${browser} · ${platform}`
}

function publicUser(
  user: {
    username: string
    displayName: string
    role: string
    locale: string
    permissions: string[]
    groupIds?: string[]
    disabled: boolean
  },
  membership?: {
    role: string
    permissions: string[]
    groupIds: string[]
    disabled: boolean
  },
) {
  return {
    username: user.username,
    displayName: user.displayName,
    role: membership?.role || user.role,
    locale: user.locale || "fr",
    permissions: [
      ...permissionsFor({
        role: membership?.role || user.role,
        permissions: membership?.permissions || user.permissions,
      }),
    ],
    groupIds: membership?.groupIds || user.groupIds || [],
    disabled: user.disabled || Boolean(membership?.disabled),
  }
}

export async function registerAuthRoutes(app: FastifyInstance) {
  const users = app.db.getRepository(User)
  const sessions = app.db.getRepository(Session)
  const passwordResetTokens = app.db.getRepository(PasswordResetToken)
  const resources = app.db.getRepository(ResourceRecord)
  const memberships = app.db.getRepository(InstanceMembership)
  let oidcClient: Promise<oidc.Configuration> | undefined
  let oidcClientKey = ""

  async function getOidcConfig(): Promise<OidcConfig | null> {
    if (app.config.oidc) return app.config.oidc
    const record = await resources.findOneBy({
      id: instanceResourceId(DEFAULT_INSTANCE_ID, "instance.security"),
      kind: "setting",
      instanceId: DEFAULT_INSTANCE_ID,
    })
    const stored = record?.data.oidc
    if (!stored || typeof stored !== "object" || Array.isArray(stored)) {
      return null
    }
    const config = stored as Record<string, unknown>
    if (config.enabled !== true) return null
    const encryptedValue = config.clientSecretEncrypted
    if (
      !encryptedValue ||
      typeof encryptedValue !== "object" ||
      Array.isArray(encryptedValue)
    ) {
      throw new AppError(
        500,
        "OIDC_CLIENT_SECRET_INVALID",
        "Le secret client OIDC chiffré est absent ou invalide.",
      )
    }
    const encrypted = encryptedValue as Partial<EncryptedSecret>
    if (
      encrypted.version !== 1 ||
      typeof encrypted.ciphertext !== "string" ||
      typeof encrypted.iv !== "string" ||
      typeof encrypted.tag !== "string"
    ) {
      throw new AppError(
        500,
        "OIDC_CLIENT_SECRET_INVALID",
        "Le secret client OIDC chiffré est absent ou invalide.",
      )
    }
    if (
      typeof config.issuer !== "string" ||
      typeof config.clientId !== "string" ||
      typeof config.redirectUri !== "string" ||
      typeof config.roleClaim !== "string" ||
      typeof config.defaultRole !== "string" ||
      typeof config.roleMap !== "object" ||
      config.roleMap === null ||
      Array.isArray(config.roleMap) ||
      typeof config.groupMap !== "object" ||
      config.groupMap === null ||
      Array.isArray(config.groupMap)
    ) {
      throw new AppError(
        500,
        "OIDC_CONFIG_INVALID",
        "La configuration OIDC active est incomplète.",
      )
    }
    const groupClaim =
      typeof config.groupClaim === "string" ? config.groupClaim : undefined
    return {
      issuer: config.issuer,
      connectionMode:
        config.connectionMode === "manual" ? "manual" : "discovery",
      ...(typeof config.configurationUrl === "string"
        ? { configurationUrl: config.configurationUrl }
        : {}),
      ...(typeof config.authorizationUrl === "string"
        ? { authorizationUrl: config.authorizationUrl }
        : {}),
      ...(typeof config.tokenUrl === "string"
        ? { tokenUrl: config.tokenUrl }
        : {}),
      ...(typeof config.userinfoUrl === "string"
        ? { userinfoUrl: config.userinfoUrl }
        : {}),
      ...(typeof config.jwksUrl === "string" ? { jwksUrl: config.jwksUrl } : {}),
      ...(typeof config.logoutUrl === "string"
        ? { logoutUrl: config.logoutUrl }
        : {}),
      clientId: config.clientId,
      clientSecret: decryptStoredSecret(
        encrypted as EncryptedSecret,
        app.config.sessionSecret,
        "oidc-client-secret",
      ),
      redirectUri: config.redirectUri,
      roleClaim: config.roleClaim,
      roleMap: config.roleMap as Record<string, string>,
      ...(groupClaim ? { groupClaim } : {}),
      groupMap: config.groupMap as Record<string, string>,
      defaultRole: config.defaultRole,
    }
  }

  async function getOidcClient(config: OidcConfig) {
    const key = createHash("sha256")
      .update(JSON.stringify(config))
      .digest("hex")
    if (!oidcClient || oidcClientKey !== key) {
      oidcClientKey = key
      oidcClient = undefined
    }
    if (config.connectionMode === "manual") {
      const metadata = oidcMetadataFromEndpoints(
        {
          issuer: config.issuer,
          authorization_endpoint: config.authorizationUrl,
          token_endpoint: config.tokenUrl,
          userinfo_endpoint: config.userinfoUrl,
          jwks_uri: config.jwksUrl,
          end_session_endpoint: config.logoutUrl,
        },
        config,
        app.config.nodeEnv,
      )
      oidcClient = Promise.resolve(
        new oidc.Configuration(metadata, config.clientId, config.clientSecret),
      )
    } else if (config.configurationUrl) {
      try {
        const configurationUrl = oidcEndpointUrl(
          config.configurationUrl,
          "configuration URL",
          app.config.nodeEnv,
        )
        const response = await fetch(configurationUrl, {
          headers: { accept: "application/json" },
          signal: AbortSignal.timeout(10_000),
        })
        if (!response.ok) {
          throw new Error(
            `OIDC configuration endpoint returned HTTP ${response.status}.`,
          )
        }
        const metadataValue: unknown = await response.json()
        if (
          !metadataValue ||
          typeof metadataValue !== "object" ||
          Array.isArray(metadataValue)
        ) {
          throw new Error("OIDC configuration document is invalid.")
        }
        const metadata = oidcMetadataFromEndpoints(
          metadataValue as Record<string, unknown>,
          config,
          app.config.nodeEnv,
        )
        oidcClient = Promise.resolve(
          new oidc.Configuration(
            metadata,
            config.clientId,
            config.clientSecret,
          ),
        )
      } catch (error) {
        oidcClient = undefined
        oidcClientKey = ""
        throw error
      }
    } else {
      const discoveryOptions =
        new URL(config.issuer).protocol === "http:"
          ? { execute: [oidc.allowInsecureRequests] }
          : undefined
      oidcClient ??= oidc.discovery(
        new URL(config.issuer),
        config.clientId,
        config.clientSecret,
        undefined,
        discoveryOptions,
      )
    }
    try {
      const provider = await oidcClient
      const providerEndpoints = [
        provider.serverMetadata().authorization_endpoint,
        provider.serverMetadata().token_endpoint,
        provider.serverMetadata().userinfo_endpoint,
        provider.serverMetadata().jwks_uri,
        provider.serverMetadata().end_session_endpoint,
      ].filter((value): value is string => Boolean(value))
      if (
        app.config.nodeEnv !== "production" &&
        providerEndpoints.some((value) => new URL(value).protocol === "http:")
      ) {
        oidc.allowInsecureRequests(provider)
      }
      oidc.enableNonRepudiationChecks(provider)
      return provider
    } catch (error) {
      oidcClient = undefined
      oidcClientKey = ""
      throw error
    }
  }

  function clearOidcFlowCookie(
    reply: Parameters<typeof clearSessionCookie>[0],
  ) {
    reply.clearCookie(oidcFlowCookie, {
      httpOnly: true,
      sameSite: "lax",
      secure: app.config.cookieSecure,
      path: "/api/auth/oidc/callback",
    })
  }

  async function requireKnownRole(role: string, instanceId: string) {
    if (
      !Object.hasOwn(rolePermissions, role) &&
      !(await resources.exist({
        where: {
          id: instanceResourceId(instanceId, role),
          kind: "custom-role",
          instanceId,
        },
      }))
    ) {
      throw new AppError(
        400,
        "ROLE_NOT_FOUND",
        "Le rôle sélectionné n’existe pas.",
      )
    }
  }

  async function upsertMembership(
    username: string,
    instanceId: string,
    values: Pick<InstanceMembershipEntity, "role" | "permissions" | "groupIds" | "disabled">,
  ) {
    const current = await memberships.findOneBy({ instanceId, username })
    const now = new Date()
    return memberships.save({
      instanceId,
      username,
      ...values,
      createdAt: current?.createdAt || now,
      updatedAt: now,
    })
  }

  async function requireKnownGroups(instanceId: string, groupIds: string[]) {
    const uniqueGroupIds = [...new Set(groupIds)]
    if (!uniqueGroupIds.length) return
    const knownGroups = await resources.findBy({
      id: In(uniqueGroupIds),
      kind: "group",
      instanceId,
    })
    if (knownGroups.length !== uniqueGroupIds.length) {
      throw new AppError(
        400,
        "GROUP_NOT_FOUND",
        "Un ou plusieurs groupes n’existent pas dans cette instance.",
      )
    }
  }

  app.get("/api/auth/status", async () => {
    const [userCount, generalSettings, instance] = await Promise.all([
      users.count(),
      resources.findOneBy({
        id: instanceResourceId(DEFAULT_INSTANCE_ID, "instance.general"),
        kind: "setting",
        instanceId: DEFAULT_INSTANCE_ID,
      }),
      app.db.getRepository(Instance).findOneBy({ id: DEFAULT_INSTANCE_ID }),
    ])
    const data =
      generalSettings?.data && typeof generalSettings.data === "object"
        ? generalSettings.data
        : {}
    const configuredInstanceName =
      typeof data.instanceName === "string" ? data.instanceName.trim() : ""
    const instanceName =
      configuredInstanceName ||
      (userCount > 0 ? instance?.name.trim() || "" : "")

    return {
      initialized: userCount > 0,
      instanceName: instanceName || null,
    }
  })

  app.get(
    "/api/auth/oidc",
    { config: { rateLimit: { max: 20, timeWindow: "15 minutes" } } },
    async (_request, reply) => {
      const config = await getOidcConfig()
      if (!config) {
        throw new AppError(404, "OIDC_DISABLED", "OIDC est désactivé.")
      }
      try {
        const provider = await getOidcClient(config)
        const codeVerifier = oidc.randomPKCECodeVerifier()
        const codeChallenge =
          await oidc.calculatePKCECodeChallenge(codeVerifier)
        const state = oidc.randomState()
        const nonce = oidc.randomNonce()
        const url = oidc.buildAuthorizationUrl(provider, {
          redirect_uri: config.redirectUri,
          scope: "openid profile email",
          code_challenge: codeChallenge,
          code_challenge_method: "S256",
          state,
          nonce,
        })
        reply.setCookie(
          oidcFlowCookie,
          JSON.stringify({ state, nonce, codeVerifier }),
          {
            httpOnly: true,
            sameSite: "lax",
            secure: app.config.cookieSecure,
            signed: true,
            path: "/api/auth/oidc/callback",
            maxAge: 600,
          },
        )
        return reply.redirect(url.href)
      } catch (error) {
        app.log.error(
          {
            requestId: _request.id,
            errorName: error instanceof Error ? error.name : "UnknownError",
          },
          "OIDC provider discovery or authorization request failed",
        )
        return reply.redirect("/login?federated=unavailable")
      }
    },
  )

  app.get("/api/auth/oidc/callback", async (request, reply) => {
    const config = await getOidcConfig()
    if (!config) {
      throw new AppError(404, "OIDC_DISABLED", "OIDC est désactivé.")
    }
    const signedCookie = request.cookies[oidcFlowCookie]
    const unsignedCookie = signedCookie
      ? request.unsignCookie(signedCookie)
      : null
    if (!unsignedCookie?.valid || !unsignedCookie.value) {
      clearOidcFlowCookie(reply)
      await audit(request, "oidc-login", "session", null, "failure")
      return reply.redirect("/login?federated=failed")
    }

    try {
      const flow = oidcFlowSchema.parse(JSON.parse(unsignedCookie.value))
      const currentRequestUrl = new URL(request.url, app.config.publicOrigin)
      const callbackUrl = new URL(config.redirectUri)
      callbackUrl.search = currentRequestUrl.search
      const provider = await getOidcClient(config)
      const tokens = await oidc.authorizationCodeGrant(provider, callbackUrl, {
        pkceCodeVerifier: flow.codeVerifier,
        expectedState: flow.state,
        expectedNonce: flow.nonce,
        idTokenExpected: true,
      })
      const idTokenClaims = tokens.claims()
      if (!idTokenClaims?.sub || !tokens.access_token) {
        throw new AppError(
          401,
          "OIDC_CLAIMS_MISSING",
          "Les claims OIDC requis sont absents.",
        )
      }
      const userInfo = await oidc.fetchUserInfo(
        provider,
        tokens.access_token,
        idTokenClaims.sub,
      )
      const claims: Record<string, unknown> = {
        ...idTokenClaims,
        ...userInfo,
      }
      const roleValues = claimStrings(claims[config.roleClaim])
      const mappedRoles = [
        ...new Set(
          roleValues
            .map((value) =>
              Object.hasOwn(config.roleMap, value)
                ? config.roleMap[value]
                : undefined,
            )
            .filter((role): role is string => Boolean(role)),
        ),
      ]
      const role = mappedRoles[0] ?? config.defaultRole
      if (mappedRoles.length > 1 || !role) {
        throw new AppError(
          403,
          "OIDC_ROLE_UNMAPPED",
          "Aucun rôle OIDC unique n’est associé à ce compte.",
        )
      }
      await requireKnownRole(role, DEFAULT_INSTANCE_ID)

      if (
        config.groupClaim &&
        !claimStrings(claims[config.groupClaim]).length
      ) {
        throw new AppError(
          403,
          "OIDC_GROUPS_MISSING",
          "Le claim de groupes OIDC configuré est absent ou invalide.",
        )
      }
      const externalGroups = config.groupClaim
        ? claimStrings(claims[config.groupClaim])
        : []
      const mappedGroupIds = [
        ...new Set(
          externalGroups
            .map((group) =>
              Object.hasOwn(config.groupMap, group)
                ? config.groupMap[group]
                : undefined,
            )
            .filter((id): id is string => Boolean(id)),
        ),
      ]
      if (mappedGroupIds.length) {
        const existingGroups = await resources.findBy({
          id: In(mappedGroupIds),
          kind: "group",
          instanceId: DEFAULT_INSTANCE_ID,
        })
        if (existingGroups.length !== mappedGroupIds.length) {
          throw new AppError(
            403,
            "OIDC_GROUP_MAPPING_INVALID",
            "Un groupe configuré pour OIDC n’existe pas.",
          )
        }
      }

      const identityId = createHash("sha256")
        .update(`${config.issuer}\u0000${idTokenClaims.sub}`)
        .digest("hex")
        .slice(0, 36)
      const identity = await resources.findOneBy({
        id: identityId,
        kind: "oidc-identity",
      })
      let user
      if (identity) {
        const username = identity.data.username
        if (typeof username !== "string") {
          throw new AppError(
            500,
            "OIDC_IDENTITY_INVALID",
            "L’association du compte OIDC est invalide.",
          )
        }
        user = await users.findOneBy({ username })
        if (!user) {
          throw new AppError(
            500,
            "OIDC_USER_MISSING",
            "Le compte associé à cette identité OIDC est introuvable.",
          )
        }
        if (user.disabled) {
          throw new AppError(
            403,
            "ACCOUNT_DISABLED",
            "Ce compte est désactivé.",
          )
        }
        const displayName =
          typeof claims.name === "string" ? claims.name.trim() : ""
        if (displayName) user.displayName = displayName.slice(0, 120)
        user.updatedAt = new Date()
        await users.save(user)
      } else {
        const displayName =
          typeof claims.name === "string" && claims.name.trim()
            ? claims.name.trim().slice(0, 120)
            : idTokenClaims.sub.slice(0, 120)
        const username = `oidc-${createHash("sha256")
          .update(`${config.issuer}\u0000${idTokenClaims.sub}`)
          .digest("hex")}`
        const now = new Date()
        user = await users.save({
          username,
          displayName,
          passwordHash: await hashPassword(randomToken()),
          role,
          permissions: [],
          groupIds: mappedGroupIds,
          disabled: false,
          createdAt: now,
          updatedAt: now,
        })
        await resources.save({
          id: identityId,
          kind: "oidc-identity",
          name: username,
          data: {
            issuer: config.issuer,
            subjectHash: identityId,
            username,
            groupIds: mappedGroupIds,
          },
          version: 1,
          createdAt: now,
          updatedAt: now,
        })
      }

      const currentMembership = await memberships.findOneBy({
        instanceId: DEFAULT_INSTANCE_ID,
        username: user.username,
        disabled: false,
      })
      let activeInstanceId = DEFAULT_INSTANCE_ID
      if (identity && !currentMembership) {
        const availableMemberships = await memberships.find({
          where: { username: user.username, disabled: false },
          order: { createdAt: "ASC" },
        })
        const membership = availableMemberships[0]
        if (!membership) {
          throw new AppError(
            403,
            "INSTANCE_MEMBERSHIP_REQUIRED",
            "Ce compte n’est membre d’aucune instance accessible.",
          )
        }
        activeInstanceId = membership.instanceId
      } else {
        await upsertMembership(user.username, DEFAULT_INSTANCE_ID, {
          role,
          permissions: currentMembership?.permissions || [],
          groupIds: mappedGroupIds,
          disabled: false,
        })
      }
      const session = await createSession(
        app,
        user.username,
        activeInstanceId,
        request.headers["user-agent"],
      )
      setSessionCookie(
        reply,
        session.rawSession,
        app.config.cookieSecure,
        session.expiresAt,
      )
      clearOidcFlowCookie(reply)
      await audit(request, "oidc-login", "session", null, "success")
      return reply.redirect("/")
    } catch (error) {
      app.log.warn(
        {
          requestId: request.id,
          errorName: error instanceof Error ? error.name : "UnknownError",
        },
        "OIDC callback rejected",
      )
      clearOidcFlowCookie(reply)
      await audit(request, "oidc-login", "session", null, "failure")
      return reply.redirect("/login?federated=failed")
    }
  })

  app.post(
    "/api/auth/bootstrap",
    { config: { rateLimit: { max: 5, timeWindow: "15 minutes" } } },
    async (request, reply) => {
      const bootstrapSecret = request.headers["x-dk-bootstrap-secret"]
      if (
        !isBootstrapAuthorized({
          remoteAddress: request.raw.socket.remoteAddress,
          configuredSecret: app.config.bootstrapSecret,
          allowLoopback: app.config.nodeEnv !== "production",
          providedSecret: Array.isArray(bootstrapSecret)
            ? bootstrapSecret[0]
            : bootstrapSecret,
        })
      ) {
        throw new AppError(
          403,
          "BOOTSTRAP_NOT_AUTHORIZED",
          "Initialisation refusée. Vérifiez le secret d’amorçage serveur.",
        )
      }
      const input = bootstrapSchema
        .extend({ password: loginSchema.shape.password.min(12) })
        .parse(request.body)

      const result = await app.db.transaction(async (manager) => {
        if ((await manager.getRepository(User).count()) > 0) {
          throw new AppError(
            409,
            "ALREADY_INITIALIZED",
            "L’instance est déjà initialisée.",
          )
        }
        const existingInstances = await manager.getRepository(Instance).find()
        if (
          existingInstances.some(
            (candidate) =>
              candidate.id !== DEFAULT_INSTANCE_ID &&
              candidate.name.trim().toLocaleLowerCase("en-US") ===
                input.instanceName.trim().toLocaleLowerCase("en-US"),
          )
        ) {
          throw new AppError(
            409,
            "INSTANCE_NAME_CONFLICT",
            "Une instance porte déjà ce nom.",
          )
        }
        const now = new Date()
        const instances = manager.getRepository(Instance)
        const instance = await instances.findOneBy({
          id: DEFAULT_INSTANCE_ID,
        })
        if (instance) {
          instance.name = input.instanceName
          instance.updatedAt = now
          await instances.save(instance)
        } else {
          await instances.save({
            id: DEFAULT_INSTANCE_ID,
            name: input.instanceName,
            createdBy: "system",
            createdAt: now,
            updatedAt: now,
          })
        }
        const settings = manager.getRepository(ResourceRecord)
        const generalSettingsId = instanceResourceId(
          DEFAULT_INSTANCE_ID,
          "instance.general",
        )
        const generalSettings = await settings.findOneBy({
          id: generalSettingsId,
          kind: "setting",
          instanceId: DEFAULT_INSTANCE_ID,
        })
        await settings.save({
          id: generalSettingsId,
          instanceId: DEFAULT_INSTANCE_ID,
          kind: "setting",
          name: "Réglages généraux",
          data: {
            ...generalSettings?.data,
            instanceName: input.instanceName,
            locale: input.locale,
            timeZone: input.timeZone,
          },
          version: generalSettings ? generalSettings.version + 1 : 1,
          createdAt: generalSettings?.createdAt ?? now,
          updatedAt: now,
        })
        const user = await manager.getRepository(User).save({
          username: input.username,
          displayName: input.displayName,
          passwordHash: await hashPassword(input.password),
          role: "admin",
          permissions: [],
          groupIds: [],
          disabled: false,
          createdAt: now,
          updatedAt: now,
        })
        await manager.getRepository(InstanceMembership).save({
          instanceId: DEFAULT_INSTANCE_ID,
          username: input.username,
          role: "admin",
          permissions: [],
          groupIds: [],
          disabled: false,
          createdAt: now,
          updatedAt: now,
        })
        return user
      })
      await audit(request, "bootstrap", "instance", null, "success")
      return reply.code(201).send({ user: publicUser(result) })
    },
  )

  app.post(
    "/api/auth/login",
    { config: { rateLimit: { max: 10, timeWindow: "15 minutes" } } },
    async (request, reply) => {
      const input = loginSchema.parse(request.body)
      const user = await users.findOneBy({ username: input.username })
      const valid =
        user &&
        !user.disabled &&
        (await verifyPassword(user.passwordHash, input.password))
      if (!valid) {
        await audit(request, "login", "session", null, "failure")
        throw new AppError(
          401,
          "INVALID_CREDENTIALS",
          "Compte ou mot de passe incorrect.",
        )
      }
      if (passwordNeedsRehash(user.passwordHash)) {
        user.passwordHash = await hashPassword(input.password)
        await users.save(user)
      }
      const availableMemberships = await memberships.find({
        where: { username: user.username, disabled: false },
        order: { createdAt: "ASC" },
      })
      if (!availableMemberships.length) {
        throw new AppError(
          403,
          "INSTANCE_MEMBERSHIP_REQUIRED",
          "Ce compte n’est membre d’aucune instance accessible.",
        )
      }
      const membership =
        availableMemberships.find(
          (candidate) => candidate.instanceId === DEFAULT_INSTANCE_ID,
        ) || availableMemberships[0]
      const session = await createSession(
        app,
        user.username,
        membership.instanceId,
        request.headers["user-agent"],
      )
      setSessionCookie(
        reply,
        session.rawSession,
        app.config.cookieSecure,
        session.expiresAt,
      )
      await audit(request, "login", "session", null, "success")
      return {
        user: publicUser(user, membership),
        csrfToken: session.csrfToken,
        expiresAt: session.expiresAt,
      }
    },
  )

  app.get("/api/auth/session", async (request) => {
    if (request.apiKeyAuth?.ownerType === "mobile-manager") {
      return {
        user: {
          username: `mobile-${request.apiKeyAuth.ownerId}`,
          displayName: "Digital Kiosk Mobile",
          role: "mobile-manager",
          locale: "fr",
          permissions: [...request.apiKeyAuth.scopes],
          groupIds: [],
          disabled: false,
        },
        federated: false,
      }
    }
    const { user } = requireSession(request)
    const federated = await resources.exist({
      where: { kind: "oidc-identity", name: user.username },
    })
    return { user: { ...publicUser(user), federated } }
  })

  app.get("/api/auth/instances", async (request) => {
    const { user, activeInstanceId } = requireSession(request)
    const membershipsForUser = await memberships.find({
      where: { username: user.username, disabled: false },
      order: { createdAt: "ASC" },
    })
    if (!membershipsForUser.length) {
      throw new AppError(
        401,
        "INSTANCE_ACCESS_REQUIRED",
        "Aucune instance accessible n’est associée à ce compte.",
      )
    }
    const instances = await Promise.all(
      membershipsForUser.map(async (membership) => {
        const instance = await app.db.getRepository(Instance).findOneBy({
          id: membership.instanceId,
        })
        if (!instance) return null
        return {
          id: instance.id,
          name: instance.name,
          role: membership.role,
          active: instance.id === activeInstanceId,
        }
      }),
    )
    return { records: instances.filter((instance) => instance !== null) }
  })

  app.post("/api/auth/instances/:instanceId/activate", async (request) => {
    const { user, sessionIdHash } = requireSession(request)
    const { instanceId } = request.params as { instanceId: string }
    const membership = await memberships.findOneBy({
      instanceId,
      username: user.username,
      disabled: false,
    })
    if (!membership) {
      throw new AppError(
        401,
        "INSTANCE_ACCESS_REQUIRED",
        "Vous n’êtes pas membre de cette instance.",
      )
    }
    const session = await sessions.findOneBy({ idHash: sessionIdHash })
    if (!session || session.expiresAt.getTime() <= Date.now()) {
      throw new AppError(401, "AUTH_REQUIRED", "Authentification requise.")
    }
    const csrfToken = randomToken()
    session.activeInstanceId = instanceId
    session.csrfHash = hashOpaque(csrfToken, app.config.csrfSecret)
    session.lastSeenAt = new Date()
    await sessions.save(session)
    await audit(request, "activate", "instance", instanceId, "success")
    return { activeInstanceId: instanceId, csrfToken }
  })

  app.post(
    "/api/auth/instances",
    { preHandler: requirePermission("security:write") },
    async (request, reply) => {
      const { user } = requireSession(request)
      if (user.role !== "admin") {
        throw new AppError(
          403,
          "ADMIN_ROLE_REQUIRED",
          "Seul un administrateur peut créer une instance.",
        )
      }
      const input = z
        .object({ name: z.string().trim().min(1).max(120) })
        .parse(request.body)
      const now = new Date()
      const instance = await app.db.transaction(async (manager) => {
        const existingInstances = await manager.getRepository(Instance).find()
        if (
          existingInstances.some(
            (candidate) =>
              candidate.name.trim().toLocaleLowerCase("en-US") ===
              input.name.toLocaleLowerCase("en-US"),
          )
        ) {
          throw new AppError(
            409,
            "INSTANCE_NAME_CONFLICT",
            "Une instance porte déjà ce nom.",
          )
        }
        const created = await manager.getRepository(Instance).save({
          id: randomUUID(),
          name: input.name,
          createdBy: user.username,
          createdAt: now,
          updatedAt: now,
        })
        await manager.getRepository(InstanceMembership).save({
          instanceId: created.id,
          username: user.username,
          role: "admin",
          permissions: [],
          groupIds: [],
          disabled: false,
          createdAt: now,
          updatedAt: now,
        })
        return created
      })
      await audit(request, "create", "instance", instance.id, "success")
      return reply.code(201).send({
        instance,
        membership: {
          username: user.username,
          role: "admin",
        },
      })
    },
  )

  app.post(
    "/api/auth/instances/:instanceId/members",
    async (request, reply) => {
      const { user: actor } = requireSession(request)
      const { instanceId } = request.params as { instanceId: string }
      const input = z
        .object({
          username: z.string().trim().min(1).max(80),
          role: z.string().trim().min(1).max(40),
          permissions: z.array(permissionSchema).max(200).default([]),
          groupIds: z.array(z.string().min(1).max(36)).max(100).default([]),
        })
        .parse(request.body)
      const managerMembership = await memberships.findOneBy({
        instanceId,
        username: actor.username,
        disabled: false,
      })
      if (managerMembership?.role !== "admin") {
        throw new AppError(
          403,
          "INSTANCE_ADMIN_REQUIRED",
          "Un administrateur de l’instance cible doit gérer ses membres.",
        )
      }
      if (
        !(await app.db
          .getRepository(Instance)
          .exist({ where: { id: instanceId } }))
      ) {
        throw new AppError(404, "INSTANCE_NOT_FOUND", "Instance introuvable.")
      }
      const member = await users.findOneBy({ username: input.username })
      if (!member || member.disabled) {
        throw new AppError(404, "USER_NOT_FOUND", "Compte introuvable.")
      }
      await requireKnownRole(input.role, instanceId)
      await requireKnownGroups(instanceId, input.groupIds)
      if (input.role === "admin" && managerMembership.role !== "admin") {
        throw new AppError(
          403,
          "ADMIN_ROLE_REQUIRED",
          "Seul un administrateur peut attribuer ce rôle.",
        )
      }
      if (
        await memberships.exist({
          where: { instanceId, username: input.username },
        })
      ) {
        throw new AppError(
          409,
          "INSTANCE_MEMBERSHIP_EXISTS",
          "Ce compte est déjà membre de cette instance.",
        )
      }
      const membership = await memberships.save({
        instanceId,
        username: member.username,
        role: input.role,
        permissions: input.permissions,
        groupIds: input.groupIds,
        disabled: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      })
      await audit(request, "add-member", "instance", instanceId, "success", {
        username: member.username,
        role: membership.role,
      })
      return reply.code(201).send({
        user: publicUser(member, membership),
      })
    },
  )

  app.delete(
    "/api/auth/instances/:instanceId/members/:username",
    async (request) => {
      const { user: actor } = requireSession(request)
      const { instanceId, username } = request.params as {
        instanceId: string
        username: string
      }
      const managerMembership = await memberships.findOneBy({
        instanceId,
        username: actor.username,
        disabled: false,
      })
      if (managerMembership?.role !== "admin") {
        throw new AppError(
          403,
          "INSTANCE_ADMIN_REQUIRED",
          "Un administrateur de l’instance cible doit gérer ses membres.",
        )
      }
      if (username === actor.username) {
        throw new AppError(
          409,
          "SELF_MEMBERSHIP_DELETE",
          "Vous ne pouvez pas retirer votre propre accès à cette instance.",
        )
      }
      const membership = await memberships.findOneBy({ instanceId, username })
      if (!membership)
        throw new AppError(404, "USER_NOT_FOUND", "Membre introuvable.")
      if (
        membership.role === "admin" &&
        !membership.disabled &&
        (await memberships.countBy({
          instanceId,
          role: "admin",
          disabled: false,
        })) <= 1
      ) {
        throw new AppError(
          409,
          "LAST_INSTANCE_ADMIN",
          "Le dernier administrateur de l’instance doit être conservé.",
        )
      }
      await app.db.transaction(async (manager) => {
        await manager.getRepository(InstanceMembership).remove(membership)
        await manager.getRepository(Session).delete({
          username,
          activeInstanceId: instanceId,
        })
      })
      await audit(request, "remove-member", "instance", instanceId, "success", {
        username,
      })
      return { removed: true }
    },
  )

  app.put("/api/auth/profile", async (request) => {
    const { user: currentUser } = requireSession(request)
    const input = userProfileUpdateSchema.parse(request.body)
    const user = await users.findOneBy({ username: currentUser.username })
    if (!user)
      throw new AppError(401, "SESSION_USER_MISSING", "Session invalide.")

    const isFederated = await resources.exist({
      where: { kind: "oidc-identity", name: user.username },
    })
    if (isFederated && input.displayName !== undefined) {
      throw new AppError(
        409,
        "FEDERATED_PROFILE_LOCKED",
        "Le nom d’affichage de ce compte est géré par son fournisseur d’identité.",
      )
    }
    if (input.password) {
      if (isFederated) {
        throw new AppError(
          409,
          "FEDERATED_PASSWORD_LOCKED",
          "Le mot de passe de ce compte est géré par son fournisseur d’identité.",
        )
      }
      if (
        !(await verifyPassword(user.passwordHash, input.currentPassword ?? ""))
      ) {
        throw new AppError(
          401,
          "CURRENT_PASSWORD_INVALID",
          "Le mot de passe actuel est incorrect.",
        )
      }
      user.passwordHash = await hashPassword(input.password)
    }

    if (input.displayName !== undefined) user.displayName = input.displayName
    if (input.locale !== undefined) user.locale = input.locale
    user.updatedAt = new Date()
    if (input.password) {
      await app.db.transaction(async (manager) => {
        await manager.getRepository(User).save(user)
        await manager.getRepository(Session).delete({ username: user.username })
        await manager
          .getRepository(PasswordResetToken)
          .delete({ username: user.username })
      })
      await audit(request, "change-password", "user", user.username, "success")
    } else {
      await users.save(user)
      await audit(request, "update-profile", "user", user.username, "success")
    }
    return {
      user: { ...publicUser(user), federated: isFederated },
      sessionInvalidated: Boolean(input.password),
    }
  })

  app.post(
    "/api/auth/users/:username/password-reset",
    { preHandler: requirePermission("security:write") },
    async (request) => {
      const { username } = request.params as { username: string }
      const instanceId = requireActiveInstance(request)
      const user = await users.findOneBy({ username })
      if (!user)
        throw new AppError(404, "USER_NOT_FOUND", "Compte introuvable.")
      if (!(await memberships.exist({ where: { instanceId, username } }))) {
        throw new AppError(404, "USER_NOT_FOUND", "Membre introuvable.")
      }
      if ((await memberships.countBy({ username })) > 1) {
        throw new AppError(
          409,
          "SHARED_ACCOUNT_RESET_FORBIDDEN",
          "Un administrateur d’instance ne peut pas réinitialiser le mot de passe d’un compte partagé entre plusieurs instances.",
        )
      }
      if (
        await resources.exist({
          where: { kind: "oidc-identity", name: username },
        })
      ) {
        throw new AppError(
          409,
          "FEDERATED_PASSWORD_LOCKED",
          "Ce compte utilise un fournisseur d’identité externe.",
        )
      }

      const token = randomToken(32)
      const now = new Date()
      const expiresAt = new Date(now.getTime() + 60 * 60 * 1000)
      await app.db.transaction(async (manager) => {
        const tokenRepository = manager.getRepository(PasswordResetToken)
        await tokenRepository.delete({ username })
        await tokenRepository.save({
          idHash: hashOpaque(token, app.config.tokenPepper),
          username,
          expiresAt,
          usedAt: null,
          createdAt: now,
        })
      })
      const resetUrl = new URL("/reset-password", app.config.publicOrigin)
      resetUrl.hash = new URLSearchParams({ token }).toString()
      await audit(request, "issue-password-reset", "user", username, "success")
      return { resetUrl: resetUrl.href, expiresAt }
    },
  )

  app.post(
    "/api/auth/password-reset/complete",
    { config: { rateLimit: { max: 5, timeWindow: "15 minutes" } } },
    async (request) => {
      const input = passwordResetCompleteSchema.parse(request.body)
      const now = new Date()
      const idHash = hashOpaque(input.token, app.config.tokenPepper)
      await app.db.transaction(async (manager) => {
        const tokenRepository = manager.getRepository(PasswordResetToken)
        const claimed = await tokenRepository.update(
          { idHash, usedAt: IsNull(), expiresAt: MoreThan(now) },
          { usedAt: now },
        )
        if (claimed.affected !== 1) {
          throw new AppError(
            400,
            "PASSWORD_RESET_INVALID",
            "Le lien de récupération est invalide, expiré ou déjà utilisé.",
          )
        }
        const resetToken = await tokenRepository.findOneBy({ idHash })
        const user = resetToken
          ? await manager
              .getRepository(User)
              .findOneBy({ username: resetToken.username })
          : null
        if (!user) {
          throw new AppError(
            400,
            "PASSWORD_RESET_INVALID",
            "Le lien de récupération est invalide, expiré ou déjà utilisé.",
          )
        }
        user.passwordHash = await hashPassword(input.password)
        user.updatedAt = now
        await manager.getRepository(User).save(user)
        await manager.getRepository(Session).delete({ username: user.username })
        await tokenRepository.delete({ username: user.username })
      })
      await audit(request, "complete-password-reset", "user", null, "success")
      return { reset: true }
    },
  )

  app.get("/api/auth/csrf", async (request) => {
    if (request.apiKeyAuth?.ownerType === "mobile-manager") {
      return { csrfToken: "" }
    }
    const auth = requireSession(request)
    const token = randomToken()
    await sessions.update({ idHash: auth.sessionIdHash }, {
      csrfHash: hashOpaque(token, app.config.csrfSecret),
    })
    request.auth!.csrfHash = hashOpaque(token, app.config.csrfSecret)
    return { csrfToken: token }
  })

  app.get("/api/auth/sessions", async (request) => {
    const { user, sessionIdHash } = requireSession(request)
    const now = new Date()
    const browserSessions = await sessions.find({
      where: {
        username: user.username,
        expiresAt: MoreThanOrEqual(now),
      },
      order: { lastSeenAt: "DESC" },
    })
    return {
      records: await Promise.all(browserSessions.map(async (session) => {
        if (!session.publicId) {
          session.publicId = randomUUID()
          await sessions.save(session)
        }
        const platform = browserSessionPlatform(session.userAgent || "")
        return {
          id: session.publicId,
          kind: "browser",
          name: browserSessionName(session.userAgent || "", platform),
          platform,
          lastUsedAt: session.lastSeenAt,
          expiresAt: session.expiresAt,
          current: session.idHash === sessionIdHash,
        }
      })),
    }
  })

  app.delete("/api/auth/sessions/:id", async (request) => {
    const { user, sessionIdHash } = requireSession(request)
    const { id } = z
      .object({ id: z.string().uuid() })
      .parse(request.params)
    const target = await sessions.findOneBy({
      publicId: id,
      username: user.username,
    })
    if (!target) {
      throw new AppError(404, "SESSION_NOT_FOUND", "Session introuvable.")
    }
    const result = await sessions.delete({
      publicId: id,
      username: user.username,
    })
    if (result.affected !== 1) {
      throw new AppError(404, "SESSION_NOT_FOUND", "Session introuvable.")
    }
    await audit(request, "revoke-session", "session", null, "success")
    return { ok: true, current: target.idHash === sessionIdHash }
  })

  app.post("/api/auth/logout", async (request, reply) => {
    let federatedLogoutUrl: string | undefined
    if (request.auth) {
      const federated = await resources.exist({
        where: { kind: "oidc-identity", name: request.auth.user.username },
      })
      const config = federated ? await getOidcConfig() : null
      if (config) {
        try {
          const provider = await getOidcClient(config)
          if (provider.serverMetadata().end_session_endpoint) {
            federatedLogoutUrl = oidc
              .buildEndSessionUrl(provider, {
                client_id: config.clientId,
                post_logout_redirect_uri: new URL(
                  "/login",
                  app.config.publicOrigin,
                ).href,
              })
              .href
          }
        } catch (error) {
          app.log.warn(
            {
              requestId: request.id,
              errorName: error instanceof Error ? error.name : "UnknownError",
            },
            "OIDC provider logout URL could not be built",
          )
        }
      }
    }
    if (request.auth)
      await sessions.delete({ idHash: request.auth.sessionIdHash })
    clearSessionCookie(reply, app.config.cookieSecure)
    reply.clearCookie("dk_mobile_session", { path: "/api" })
    await audit(request, "logout", "session", null, "success")
    return { ok: true, ...(federatedLogoutUrl ? { federatedLogoutUrl } : {}) }
  })

  app.get(
    "/api/auth/permissions",
    { preHandler: requirePermission("security:read") },
    async (request) => {
      const instanceId = requireSession(request).activeInstanceId
      const customRoles = await resources.find({
        where: { kind: "custom-role", instanceId },
        order: { name: "ASC" },
      })
      return {
        roles: [
          ...Object.entries(rolePermissions).map(([role, permissions]) => ({
            role,
            name: role,
            permissions,
            custom: false,
          })),
          ...customRoles.map((record) => ({
            role:
              typeof record.data.roleId === "string"
                ? record.data.roleId
                : record.id,
            name: record.name,
            permissions: Array.isArray(record.data.permissions)
              ? record.data.permissions
              : [],
            custom: true,
          })),
        ],
      }
    },
  )

  app.post(
    "/api/auth/roles",
    { preHandler: requirePermission("security:write") },
    async (request, reply) => {
      const input = customRoleInputSchema.parse(request.body)
      const instanceId = requireSession(request).activeInstanceId
      const id = instanceResourceId(instanceId, input.id)
      if (
        await resources.exist({
          where: { id, kind: "custom-role", instanceId },
        })
      ) {
        throw new AppError(409, "ROLE_EXISTS", "Ce rôle existe déjà.")
      }
      const now = new Date()
      const role = await resources.save({
        id,
        instanceId,
        kind: "custom-role",
        name: input.name,
        data: {
          roleId: input.id,
          permissions: [...new Set(input.permissions)],
        },
        version: 1,
        createdAt: now,
        updatedAt: now,
      })
      await audit(request, "create", "custom-role", role.id, "success")
      return reply.code(201).send({ role })
    },
  )

  app.put(
    "/api/auth/roles/:id",
    { preHandler: requirePermission("security:write") },
    async (request) => {
      const { id } = request.params as { id: string }
      const instanceId = requireSession(request).activeInstanceId
      const input = customRoleInputSchema.parse({
        ...request.body as object,
        id,
      })
      const role = await resources.findOneBy({
        id: instanceResourceId(instanceId, id),
        kind: "custom-role",
        instanceId,
      })
      if (!role) throw new AppError(404, "ROLE_NOT_FOUND", "Rôle introuvable.")
      role.name = input.name
      role.data = {
        roleId: id,
        permissions: [...new Set(input.permissions)],
      }
      role.version += 1
      role.updatedAt = new Date()
      await resources.save(role)
      await audit(request, "update", "custom-role", id, "success")
      return { role }
    },
  )

  app.delete(
    "/api/auth/roles/:id",
    { preHandler: requirePermission("security:write") },
    async (request) => {
      const { id } = request.params as { id: string }
      const instanceId = requireSession(request).activeInstanceId
      const role = await resources.findOneBy({
        id: instanceResourceId(instanceId, id),
        kind: "custom-role",
        instanceId,
      })
      if (!role) throw new AppError(404, "ROLE_NOT_FOUND", "Rôle introuvable.")
      if (await memberships.exist({ where: { instanceId, role: id } })) {
        throw new AppError(
          409,
          "ROLE_IN_USE",
          "Réaffectez d’abord les comptes utilisant ce rôle.",
        )
      }
      await resources.remove(role)
      await audit(request, "delete", "custom-role", id, "success")
      return { removed: true }
    },
  )

  app.get(
    "/api/auth/users",
    { preHandler: requirePermission("security:read") },
    async (request) => {
      const { activeInstanceId } = requireSession(request)
      const instanceMembers = await memberships.find({
        where: { instanceId: activeInstanceId },
        order: { username: "ASC" },
      })
      const records = await Promise.all(
        instanceMembers.map(async (membership) => {
          const user = await users.findOneBy({ username: membership.username })
          return user ? publicUser(user, membership) : null
        }),
      )
      return { records: records.filter((user) => user !== null) }
    },
  )

  app.post(
    "/api/auth/users",
    { preHandler: requirePermission("security:write") },
    async (request, reply) => {
      const input = userCreateSchema
        .extend({ password: userCreateSchema.shape.password.min(12) })
        .parse(request.body)
      const { activeInstanceId } = requireSession(request)
      await requireKnownRole(input.role, activeInstanceId)
      if (
        input.role === "admin" &&
        requireSession(request).user.role !== "admin"
      ) {
        throw new AppError(
          403,
          "ADMIN_ROLE_REQUIRED",
          "Seul un administrateur peut attribuer le rôle administrateur.",
        )
      }
      if (await users.exist({ where: { username: input.username } })) {
        throw new AppError(409, "USER_EXISTS", "Ce compte existe déjà.")
      }
      const now = new Date()
      await requireKnownGroups(activeInstanceId, input.groupIds)
      const user = await app.db.transaction(async (manager) => {
        const created = await manager.getRepository(User).save({
          username: input.username,
          displayName: input.displayName,
          passwordHash: await hashPassword(input.password),
          role: input.role,
          permissions: input.permissions,
          groupIds: input.groupIds,
          disabled: false,
          createdAt: now,
          updatedAt: now,
        })
        await manager.getRepository(InstanceMembership).save({
          instanceId: activeInstanceId,
          username: created.username,
          role: input.role,
          permissions: input.permissions,
          groupIds: input.groupIds,
          disabled: false,
          createdAt: now,
          updatedAt: now,
        })
        return created
      })
      await audit(request, "create", "user", user.username, "success", {
        role: user.role,
      })
      return reply.code(201).send({
        user: publicUser(
          user,
          await memberships.findOneByOrFail({
            instanceId: activeInstanceId,
            username: user.username,
          }),
        ),
      })
    },
  )

  app.put(
    "/api/auth/users/:username",
    { preHandler: requirePermission("security:write") },
    async (request) => {
      const { username } = request.params as { username: string }
      const input = userUpdateSchema.parse(request.body)
      const { activeInstanceId } = requireSession(request)
      if (input.role !== undefined)
        await requireKnownRole(input.role, activeInstanceId)
      if (input.groupIds !== undefined)
        await requireKnownGroups(activeInstanceId, input.groupIds)
      const user = await users.findOneBy({ username })
      if (!user)
        throw new AppError(404, "USER_NOT_FOUND", "Compte introuvable.")
      const membership = await memberships.findOneBy({
        instanceId: activeInstanceId,
        username,
      })
      if (!membership)
        throw new AppError(404, "USER_NOT_FOUND", "Membre introuvable.")
      if (
        (input.displayName !== undefined || input.password !== undefined) &&
        (await memberships.countBy({ username })) > 1
      ) {
        throw new AppError(
          409,
          "SHARED_ACCOUNT_PROFILE_LOCKED",
          "Le profil et le mot de passe d’un compte partagé entre plusieurs instances ne peuvent être modifiés que par son titulaire.",
        )
      }
      if (
        input.role === "admin" &&
        membership.role !== "admin" &&
        requireSession(request).user.role !== "admin"
      ) {
        throw new AppError(
          403,
          "ADMIN_ROLE_REQUIRED",
          "Seul un administrateur peut attribuer le rôle administrateur.",
        )
      }
      const removesActiveAdmin =
        membership.role === "admin" &&
        !membership.disabled &&
        ((input.role !== undefined && input.role !== "admin") ||
          input.disabled === true)
      if (
        removesActiveAdmin &&
        (await memberships.countBy({
          instanceId: activeInstanceId,
          role: "admin",
          disabled: false,
        })) <= 1
      ) {
        throw new AppError(
          409,
          "LAST_ADMIN",
          "Le dernier administrateur actif doit être conservé.",
        )
      }
      if (input.displayName !== undefined) user.displayName = input.displayName
      if (input.password !== undefined)
        user.passwordHash = await hashPassword(input.password)
      if (input.role !== undefined) membership.role = input.role
      if (input.permissions !== undefined) {
        membership.permissions = input.permissions
      }
      if (input.groupIds !== undefined) membership.groupIds = input.groupIds
      if (input.disabled !== undefined) membership.disabled = input.disabled
      user.updatedAt = new Date()
      membership.updatedAt = new Date()
      await app.db.transaction(async (manager) => {
        await manager.getRepository(User).save(user)
        await manager.getRepository(InstanceMembership).save(membership)
        if (input.password) {
          await manager.getRepository(Session).delete({ username })
        } else if (input.disabled) {
          await manager.getRepository(Session).delete({
            username,
            activeInstanceId,
          })
        }
      })
      await audit(request, "update", "user", username, "success", {
        role: membership.role,
        disabled: membership.disabled,
      })
      return { user: publicUser(user, membership) }
    },
  )

  app.delete(
    "/api/auth/users/:username",
    { preHandler: requirePermission("security:write") },
    async (request) => {
      const { username } = request.params as { username: string }
      const { user: current, activeInstanceId } = requireSession(request)
      if (username === current.username)
        throw new AppError(
          409,
          "SELF_DELETE",
          "Vous ne pouvez pas supprimer votre propre compte.",
        )
      const user = await users.findOneBy({ username })
      if (!user)
        throw new AppError(404, "USER_NOT_FOUND", "Compte introuvable.")
      const membership = await memberships.findOneBy({
        instanceId: activeInstanceId,
        username,
      })
      if (!membership)
        throw new AppError(404, "USER_NOT_FOUND", "Membre introuvable.")
      if (
        membership.role === "admin" &&
        !membership.disabled &&
        (await memberships.countBy({
          instanceId: activeInstanceId,
          role: "admin",
          disabled: false,
        })) <= 1
      ) {
        throw new AppError(
          409,
          "LAST_ADMIN",
          "Le dernier administrateur de l’instance doit être conservé.",
        )
      }
      await app.db.transaction(async (manager) => {
        await manager.getRepository(Session).delete({
          username,
          activeInstanceId,
        })
        await manager.getRepository(InstanceMembership).remove(membership)
      })
      await audit(request, "delete", "user", username, "success")
      return { removed: true }
    },
  )

  app.get(
    "/api/auth/api-keys",
    { preHandler: requirePermission("security:read") },
    async (request) => ({
      records: (await app.db.getRepository(ApiCredential).findBy({
          instanceId: requireActiveInstance(request),
        })).map((credential) => ({
        id: credential.id,
        ownerType: credential.ownerType,
        ownerId: credential.ownerId,
        scopes: credential.scopes,
        expiresAt: credential.expiresAt,
        revokedAt: credential.revokedAt,
        createdAt: credential.createdAt,
        lastUsedAt: credential.lastUsedAt,
      })),
    }),
  )

  app.post(
    "/api/auth/api-keys",
    { preHandler: requirePermission("security:write") },
    async (request, reply) => {
      const input = z
        .object({
          ownerId: z.string().trim().min(1).max(180),
          scopes: z
            .array(
              z.string().regex(/^[a-z*][a-z0-9*-]*:[a-z*][a-z0-9*-]*$|^\*$/),
            )
            .min(1),
          expiresAt: z.string().datetime().optional(),
        })
        .parse(request.body)
      const instanceId = requireActiveInstance(request)
      const rawToken = randomToken(48)
      const credential = await app.db.getRepository(ApiCredential).save({
        id: randomUUID(),
        instanceId,
        ownerType: "api-key",
        ownerId: input.ownerId,
        tokenHash: hashOpaque(rawToken, app.config.tokenPepper),
        scopes: input.scopes,
        expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
        revokedAt: null,
        createdAt: new Date(),
        lastUsedAt: null,
      })
      await audit(request, "create", "api-key", credential.id, "success", {
        ownerId: input.ownerId,
        scopes: input.scopes,
      })
      return reply.code(201).send({
        credential: {
          id: credential.id,
          ownerId: credential.ownerId,
          scopes: credential.scopes,
          expiresAt: credential.expiresAt,
        },
        token: rawToken,
      })
    },
  )

  app.delete(
    "/api/auth/api-keys/:id",
    { preHandler: requirePermission("security:write") },
    async (request) => {
      const { id } = request.params as { id: string }
      const instanceId = requireActiveInstance(request)
      const credential = await app.db
        .getRepository(ApiCredential)
        .findOneBy({ id, instanceId })
      if (!credential)
        throw new AppError(404, "API_KEY_NOT_FOUND", "Clé API introuvable.")
      credential.revokedAt = new Date()
      await app.db.getRepository(ApiCredential).save(credential)
      await audit(request, "revoke", "api-key", id, "success")
      return { revoked: true }
    },
  )
}
