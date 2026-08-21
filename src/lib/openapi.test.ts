import { describe, expect, it } from "vitest";
import { openapi } from "./openapi";

describe("OpenAPI contract", () => {
  it("declares every templated path parameter and unique operation ids", () => {
    const operationIds = new Set<string>();
    for (const [path, pathItem] of Object.entries(openapi.paths)) {
      const item = pathItem as unknown as Record<string, unknown>;
      const parameters = (item.parameters ?? []) as { in: string; name: string }[];
      for (const name of [...path.matchAll(/\{([^}]+)\}/g)].map((match) => match[1])) {
        expect(parameters.some((parameter) => parameter.in === "path" && parameter.name === name), path).toBe(true);
      }
      for (const method of ["get", "post", "put", "patch", "delete"] as const) {
        if (!(method in item)) continue;
        const operation = item[method] as { operationId: string };
        expect(operation.operationId, `${method.toUpperCase()} ${path}`).toBeTruthy();
        expect(operationIds.has(operation.operationId), operation.operationId).toBe(false);
        operationIds.add(operation.operationId);
      }
    }
    expect(operationIds.size).toBe(54);
  });

  it("documents the UI-critical public and identity flows", () => {
    expect(openapi.paths).toHaveProperty("/api/public/v1/{tenantSlug}/{locationSlug}/bookings");
    expect(openapi.paths).toHaveProperty("/api/public/v1/{tenantSlug}/bookings/{appointmentId}/manage-link");
    expect(openapi.paths).toHaveProperty("/api/v1/me/tenants");
    expect(openapi.paths).toHaveProperty("/api/v1/invitations/{token}/accept");
    expect(openapi.paths).toHaveProperty("/api/v1/tenants/{tenantId}/notifications");
  });
});
