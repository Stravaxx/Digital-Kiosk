import type { FastifyInstance } from "fastify"
import { AppError } from "../../security/errors.js"

export async function registerCompatibilityRoutes(app: FastifyInstance) {
  const retired = async () => {
    throw new AppError(
      410,
      "LEGACY_ROUTE_RETIRED",
      "Cette route historique est désactivée. Utilisez le protocole Digital Kiosk V2.",
    )
  }

  app.get("/api/system/sync-stream", retired)
  app.post("/api/screens/pair/claim", retired)
  app.post("/api/player/pair/start", retired)
  app.post("/api/screens/register", retired)
  app.post("/api/screens/heartbeat", retired)
  app.get("/api/screens/bootstrap", retired)
  app.post("/api/player/enroll", retired)
}
