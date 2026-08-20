export type ErrorCode =
  | "bad_request"
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "conflict"
  | "slot_conflict"
  | "idempotency_conflict"
  | "rate_limited"
  | "internal_error";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: ErrorCode,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

export function isExclusionViolation(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const text = `${"code" in error ? String(error.code) : ""} ${"message" in error ? String(error.message) : ""}`;
  return text.includes("23P01") || text.includes("reservation_segments_no_overlap");
}
