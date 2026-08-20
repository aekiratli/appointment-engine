const success = (schema: object) => ({
  description: "Successful response",
  content: { "application/json": { schema: { type: "object", properties: { data: schema }, required: ["data"] } } },
});

export const openapi = {
  openapi: "3.1.0",
  info: {
    title: "Appointment Engine API",
    version: "1.0.0",
    description: "Multi-tenant, multi-location scheduling and appointment API.",
  },
  servers: [{ url: "/" }],
  tags: [{ name: "Management" }, { name: "Public booking" }, { name: "System" }],
  components: {
    securitySchemes: {
      supabaseJwt: { type: "http", scheme: "bearer", bearerFormat: "JWT" },
      manageToken: { type: "http", scheme: "bearer" },
    },
    schemas: {
      Error: {
        type: "object",
        required: ["error"],
        properties: {
          error: {
            type: "object",
            required: ["code", "message"],
            properties: { code: { type: "string" }, message: { type: "string" }, details: {} },
          },
        },
      },
      BookingItem: {
        type: "object",
        required: ["serviceId"],
        properties: {
          serviceId: { type: "string", format: "uuid" },
          resourceId: { type: ["string", "null"], format: "uuid" },
        },
      },
      AvailabilityRequest: {
        type: "object",
        required: ["locationId", "date", "items"],
        properties: {
          locationId: { type: "string", format: "uuid" },
          date: { type: "string", format: "date" },
          items: { type: "array", minItems: 1, items: { $ref: "#/components/schemas/BookingItem" } },
        },
      },
      Availability: {
        type: "object",
        properties: {
          date: { type: "string", format: "date" },
          timezone: { type: "string" },
          durationMin: { type: "integer" },
          unbookableServiceIds: { type: "array", items: { type: "string", format: "uuid" } },
          slots: {
            type: "array",
            items: {
              type: "object",
              properties: {
                time: { type: "string" },
                startsAt: { type: "string", format: "date-time" },
                endsAt: { type: "string", format: "date-time" },
                freeResourceIdsByItem: {
                  type: "array",
                  items: { type: "array", items: { type: "string", format: "uuid" } },
                },
              },
            },
          },
        },
      },
    },
  },
  paths: {
    "/api/health/live": { get: { tags: ["System"], responses: { "200": success({ type: "object" }) } } },
    "/api/health/ready": { get: { tags: ["System"], responses: { "200": success({ type: "object" }), "503": { description: "Database unavailable" } } } },
    "/api/v1/tenants/{tenantId}": {
      get: { tags: ["Management"], security: [{ supabaseJwt: [] }], responses: { "200": success({ type: "object" }) } },
      patch: { tags: ["Management"], security: [{ supabaseJwt: [] }], responses: { "200": success({ type: "object" }) } },
    },
    "/api/v1/tenants/{tenantId}/availability": {
      post: {
        tags: ["Management"], security: [{ supabaseJwt: [] }],
        requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/AvailabilityRequest" } } } },
        responses: { "200": success({ $ref: "#/components/schemas/Availability" }) },
      },
    },
    "/api/v1/tenants/{tenantId}/appointments": {
      get: { tags: ["Management"], security: [{ supabaseJwt: [] }], responses: { "200": success({ type: "array", items: { type: "object" } }) } },
      post: { tags: ["Management"], security: [{ supabaseJwt: [] }], responses: { "201": success({ type: "object" }) } },
    },
    "/api/public/v1/{tenantSlug}/locations": {
      get: { tags: ["Public booking"], responses: { "200": success({ type: "array", items: { type: "object" } }) } },
    },
    "/api/public/v1/{tenantSlug}/{locationSlug}/catalog": {
      get: { tags: ["Public booking"], responses: { "200": success({ type: "object" }) } },
    },
    "/api/public/v1/{tenantSlug}/{locationSlug}/availability": {
      post: { tags: ["Public booking"], responses: { "200": success({ $ref: "#/components/schemas/Availability" }) } },
    },
    "/api/public/v1/{tenantSlug}/{locationSlug}/bookings": {
      post: { tags: ["Public booking"], responses: { "201": success({ type: "object" }), "409": { description: "Conflict" }, "429": { description: "Rate limited" } } },
    },
    "/api/public/v1/{tenantSlug}/bookings/{appointmentId}": {
      get: { tags: ["Public booking"], security: [{ manageToken: [] }], responses: { "200": success({ type: "object" }) } },
    },
  },
} as const;
