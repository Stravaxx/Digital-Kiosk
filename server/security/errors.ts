import type { FastifyInstance } from "fastify"
import { ZodError } from "zod"

export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly fieldErrors?: Record<string, string>,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message)
  }
}

export function installErrorHandler(app: FastifyInstance) {
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ZodError) {
      const fieldErrors: Record<string, string> = {}
      for (const issue of error.issues) {
        const key = issue.path.join(".") || "_"
        if (!fieldErrors[key]) fieldErrors[key] = issue.message
      }
      return reply.code(400).send({
        error: {
          code: "VALIDATION_ERROR",
          message: "Les données envoyées sont invalides.",
          requestId: request.id,
          fieldErrors,
        },
      })
    }
    if (error instanceof AppError) {
      return reply.code(error.statusCode).send({
        error: {
          code: error.code,
          message: error.message,
          requestId: request.id,
          ...(error.fieldErrors ? { fieldErrors: error.fieldErrors } : {}),
          ...(error.details ? { details: error.details } : {}),
        },
      })
    }
    if (
      error instanceof Error &&
      "statusCode" in error &&
      error.statusCode === 429
    ) {
      return reply.code(429).send({
        error: {
          code: "RATE_LIMITED",
          message: "Trop de requêtes. Réessayez ultérieurement.",
          requestId: request.id,
        },
      })
    }

    const unknownError =
      error instanceof Error ? error : new Error("Unknown error")
    request.log.error(
      {
        err: { name: unknownError.name, message: unknownError.message },
        requestId: request.id,
      },
      "Unhandled request error",
    )
    return reply.code(500).send({
      error: {
        code: "INTERNAL_ERROR",
        message: "Une erreur interne est survenue.",
        requestId: request.id,
      },
    })
  })
}
