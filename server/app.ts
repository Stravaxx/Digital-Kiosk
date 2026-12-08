import { existsSync } from "node:fs"
import { join } from "node:path"
import Fastify, { type FastifyInstance } from "fastify"
import cookie from "@fastify/cookie"
import helmet from "@fastify/helmet"
import multipart from "@fastify/multipart"
import rateLimit from "@fastify/rate-limit"
import fastifyStatic from "@fastify/static"
import websocket from "@fastify/websocket"
import type { DataSource } from "typeorm"
import { isTrustedOrigin, loadConfig, type AppConfig } from "./config.js"
import { createDataSource } from "./db/data-source.js"
import { ensureDefaultInstance } from "./db/instances.js"
import { registerAssetRoutes } from "./modules/assets/routes.js"
import { registerAuthRoutes } from "./modules/auth/routes.js"
import { registerContentRoutes } from "./modules/content/routes.js"
import { registerOperationsRoutes } from "./modules/operations/routes.js"
import { registerMobileRoutes } from "./modules/mobile/routes.js"
import { registerPlayerRoutes } from "./modules/player/routes.js"
import { registerRelayRoutes } from "./modules/relay/routes.js"
import { registerSchedulingRoutes } from "./modules/scheduling/routes.js"
import { registerCompatibilityRoutes } from "./modules/compat/routes.js"
import { readProjectVersion } from "./version.js"
import { installAuthentication, requireSession } from "./security/auth.js"
import { AppError, installErrorHandler } from "./security/errors.js"
import { PlayerRealtimeHub } from "./realtime.js"

export type BuildAppOptions = {
  config?: AppConfig
  dataSource?: DataSource
  serveFrontend?: boolean
}

export async function buildApp(options: BuildAppOptions = {}) {
  const config = options.config || loadConfig()
  const db = options.dataSource || createDataSource(config)
  if (!db.isInitialized) await db.initialize()
  await ensureDefaultInstance(db)

  const app = Fastify({
    logger: {
      level: config.nodeEnv === "test" ? "silent" : config.logLevel,
      redact: {
        paths: [
          "req.headers.authorization",
          "req.headers.cookie",
          "res.headers.set-cookie",
          "body.password",
          "body.pin",
          "body.nonce",
          "body.proof",
          "body.deviceToken",
        ],
        censor: "[REDACTED]",
      },
    },
    trustProxy: config.trustProxy,
    requestIdHeader: "x-request-id",
    genReqId: () => crypto.randomUUID(),
    bodyLimit: Math.min(config.maxUploadBytes, 10 * 1024 * 1024),
  })

  app.decorate("config", config)
  app.decorate("db", db)
  app.decorate("realtime", new PlayerRealtimeHub())

  await app.register(cookie, { secret: config.sessionSecret })
  app.addHook("onRequest", async (request, reply) => {
    if (!request.url.startsWith("/api")) return
    const origin = request.headers.origin
    if (origin && !isTrustedOrigin(origin, config)) {
      throw new AppError(
        403,
        "ORIGIN_DENIED",
        "Origine de requête non autorisée.",
      )
    }
    if (origin) {
      reply.header("Access-Control-Allow-Origin", origin)
      reply.header("Access-Control-Allow-Credentials", "true")
      reply.header("Vary", "Origin")
    }
    if (request.method === "OPTIONS") {
      reply.header(
        "Access-Control-Allow-Methods",
        "GET,HEAD,POST,PUT,PATCH,DELETE,OPTIONS",
      )
      reply.header(
        "Access-Control-Allow-Headers",
        "Content-Type, Authorization, X-CSRF-Token, X-Request-ID, X-Mobile-Poll-Token, X-DK-Mobile-Id, X-DK-Mobile-Timestamp, X-DK-Mobile-Nonce, X-DK-Mobile-Signature, X-DK-Player-Version, X-DK-Player-Protocol, X-DK-Bootstrap-Secret",
      )
      return reply.code(204).send()
    }
  })
  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: [
          "'self'",
          ...(config.nodeEnv === "development"
            ? ["'unsafe-eval'", "'unsafe-inline'"]
            : []),
        ],
        fontSrc: ["'self'", "data:"],
        workerSrc: [
          "'self'",
          ...(config.nodeEnv === "development" ? ["blob:"] : []),
        ],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: [
          "'self'",
          "data:",
          "blob:",
          "https://images.unsplash.com",
          "https://images.pexels.com",
        ],
        mediaSrc: ["'self'", "blob:", "https://videos.pexels.com"],
        connectSrc: [
          "'self'",
          "ws:",
          "wss:",
          "https://geocoding-api.open-meteo.com",
          "https://api.open-meteo.com",
        ],
        frameSrc: [
          "'self'",
          "https://www.youtube-nocookie.com",
          "https://player.vimeo.com",
        ],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        frameAncestors: ["'none'"],
        upgradeInsecureRequests: null,
      },
    },
    crossOriginResourcePolicy: { policy: "same-site" },
    strictTransportSecurity: false,
  })
  await app.register(rateLimit, {
    global: true,
    max: 600,
    timeWindow: "1 minute",
    keyGenerator: (request) => request.ip,
  })
  await app.register(multipart, {
    limits: {
      fileSize: config.maxUploadBytes,
      files: 20,
      fields: 40,
      parts: 60,
    },
  })
  await app.register(websocket, {
    options: { maxPayload: 64 * 1024 },
  })

  installErrorHandler(app)
  await installAuthentication(app)

  app.get("/api/health", async () => ({
    ok: true,
    service: "digital-kiosk-api",
    version: await readProjectVersion(),
    time: new Date().toISOString(),
  }))

  app.get("/api/readiness", async (_request, reply) => {
    const databaseReady = db.isInitialized
    const storageReady = existsSync(config.importsDir)
    return reply.code(databaseReady && storageReady ? 200 : 503).send({
      ready: databaseReady && storageReady,
      database: databaseReady,
      storage: storageReady,
    })
  })

  await registerAuthRoutes(app)
  await registerContentRoutes(app)
  await registerSchedulingRoutes(app)
  await registerAssetRoutes(app)
  await registerPlayerRoutes(app)
  await registerOperationsRoutes(app)
  await registerMobileRoutes(app)
  await registerRelayRoutes(app)
  await registerCompatibilityRoutes(app)

  app.get("/api/openapi.json", async () => ({
    openapi: "3.1.0",
    info: {
      title: "Digital Kiosk API",
      version: await readProjectVersion(),
      description:
        "Contrat runtime. Les schémas exécutables sont partagés dans packages/contracts.",
    },
    servers: [{ url: "/api" }],
    paths: Object.fromEntries(
      app
        .printRoutes({ commonPrefix: false })
        .split("\n")
        .filter((line) => line.includes("/api/"))
        .map((line) => [line.trim(), {}]),
    ),
  }))

  app.get(
    "/ws/system-sync",
    {
      websocket: true,
      preValidation: async (request) => {
        requireSession(request)
      },
    },
    (socket, request) => {
      let alive = true
      socket.on("pong", () => {
        alive = true
      })
      socket.send(
        JSON.stringify({
          type: "connected",
          version: 1,
          serverTime: new Date().toISOString(),
          requestId: request.id,
        }),
      )
      const timer = setInterval(() => {
        if (!alive) return socket.terminate()
        alive = false
        socket.ping()
      }, 30_000)
      socket.on("close", () => clearInterval(timer))
      socket.on("error", () => clearInterval(timer))
    },
  )

  app.get(
    "/ws/player-sync",
    { websocket: true },
    (socket, request) => {
      const ticketId = new URL(
        request.url,
        "http://localhost",
      ).searchParams.get("ticket")
      const ticket = app.realtime.consumeTicket(ticketId)
      if (!ticket) {
        socket.close(4401, "Player sync ticket invalid.")
        return
      }
      socket.send(
        JSON.stringify({
          type: "connected",
          revision: "0",
        }),
      )
      const disconnect = app.realtime.connect(
        ticket.instanceId,
        ticket.screenId,
        socket,
      )
      let alive = true
      socket.on("pong", () => {
        alive = true
      })
      const timer = setInterval(() => {
        if (!alive) {
          disconnect()
          return socket.terminate()
        }
        alive = false
        socket.ping()
      }, 30_000)
      socket.on("close", () => {
        disconnect()
        clearInterval(timer)
      })
      socket.on("error", () => {
        disconnect()
        clearInterval(timer)
      })
    },
  )

  if (options.serveFrontend) {
    const root = join(process.cwd(), "dist")
    await app.register(fastifyStatic, {
      root,
      prefix: "/",
      wildcard: false,
      immutable: true,
      maxAge: "1y",
    })
    app.setNotFoundHandler((request, reply) => {
      if (request.url.startsWith("/api") || request.url.startsWith("/ws")) {
        throw new AppError(404, "ROUTE_NOT_FOUND", "Route API introuvable.")
      }
      return reply.sendFile("index.html", { maxAge: 0, immutable: false })
    })
  } else {
    app.setNotFoundHandler((request) => {
      if (request.url.startsWith("/api") || request.url.startsWith("/ws")) {
        throw new AppError(404, "ROUTE_NOT_FOUND", "Route API introuvable.")
      }
      throw new AppError(404, "FRONTEND_NOT_MOUNTED", "Frontend non monté.")
    })
  }

  app.addHook("onClose", async () => {
    if (db.isInitialized) await db.destroy()
  })

  return app
}
