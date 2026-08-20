import { Prisma } from "@prisma/client";
import { ZodError, type ZodType } from "zod";
import { ApiError, isExclusionViolation } from "./errors";
import { serverEnv } from "./env";

export function ok(data: unknown, init?: ResponseInit, meta?: unknown): Response {
  return Response.json(meta === undefined ? { data } : { data, meta }, init);
}

export function empty(status = 204): Response {
  return new Response(null, { status });
}

function allowedOrigin(request: Request): string | null {
  const origin = request.headers.get("origin");
  if (!origin) return null;
  const configured = serverEnv().CORS_ALLOWED_ORIGINS.split(",").map((value) => value.trim()).filter(Boolean);
  return configured.includes("*") || configured.includes(origin) ? origin : null;
}

export function withCors(request: Request, response: Response): Response {
  const origin = allowedOrigin(request);
  if (!origin) return response;
  response.headers.set("Access-Control-Allow-Origin", origin);
  response.headers.set("Access-Control-Allow-Credentials", "true");
  response.headers.append("Vary", "Origin");
  return response;
}

export function preflight(request: Request): Response {
  const response = new Response(null, { status: 204 });
  const origin = allowedOrigin(request);
  if (!origin) return response;
  response.headers.set("Access-Control-Allow-Origin", origin);
  response.headers.set("Access-Control-Allow-Credentials", "true");
  response.headers.set("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
  response.headers.set("Access-Control-Allow-Headers", "Authorization,Content-Type,Idempotency-Key");
  response.headers.set("Access-Control-Max-Age", "86400");
  response.headers.append("Vary", "Origin");
  return response;
}

export function errorResponse(error: unknown): Response {
  if (error instanceof ApiError) {
    return Response.json(
      { error: { code: error.code, message: error.message, ...(error.details === undefined ? {} : { details: error.details }) } },
      { status: error.status },
    );
  }
  if (error instanceof ZodError) {
    return Response.json(
      { error: { code: "bad_request", message: "Request validation failed.", details: error.issues } },
      { status: 400 },
    );
  }
  if (isExclusionViolation(error)) {
    return errorResponse(new ApiError(409, "slot_conflict", "The requested slot was just reserved."));
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002") return errorResponse(new ApiError(409, "conflict", "A record with these values already exists."));
    if (error.code === "P2025") return errorResponse(new ApiError(404, "not_found", "Record not found."));
  }
  console.error("request_failed", error);
  return Response.json({ error: { code: "internal_error", message: "Unexpected server error." } }, { status: 500 });
}

export async function jsonBody<T>(request: Request, schema: ZodType<T>): Promise<T> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new ApiError(400, "bad_request", "A JSON request body is required.");
  }
  return schema.parse(body);
}

export function cursorParams(request: Request): { cursor?: string; take: number } {
  const url = new URL(request.url);
  const cursor = url.searchParams.get("cursor") ?? undefined;
  const requested = Number(url.searchParams.get("limit") ?? 50);
  const take = Number.isInteger(requested) ? Math.max(1, Math.min(requested, 100)) : 50;
  return { cursor, take };
}
