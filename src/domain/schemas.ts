import { z } from "zod";

export const uuid = z.string().uuid();
export const slug = z.string().trim().min(2).max(80).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
export const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const localDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10) === value;
}, { message: "A real calendar date is required." });
export const phone = z.string().trim().regex(/^\+[1-9]\d{6,14}$/);
export const timezone = z.string().trim().min(1).max(80).refine((value) => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: value }).format();
    return true;
  } catch {
    return false;
  }
}, { message: "A valid IANA timezone is required." });

export const tenantPatchSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  slug: slug.optional(),
  timezone: timezone.optional(),
  currency: z.string().regex(/^[A-Za-z]{3}$/).transform((value) => value.toUpperCase()).optional(),
  slotIntervalMin: z.number().int().min(5).max(240).optional(),
  bookingLeadMin: z.number().int().min(0).max(43_200).optional(),
  cancelLimitMin: z.number().int().min(0).max(43_200).optional(),
  reminderLeadMin: z.number().int().min(0).max(43_200).optional(),
  publicBooking: z.boolean().optional(),
}).strict();

export const locationCreateSchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug,
  timezone,
  address: z.string().trim().max(500).nullish(),
  isActive: z.boolean().default(true),
}).strict();
export const locationPatchSchema = locationCreateSchema.partial().strict();

export const serviceCreateSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(1000).nullish(),
  durationMin: z.number().int().min(1).max(1440),
  price: z.string().regex(/^\d{1,8}(?:\.\d{1,2})?$/).nullish(),
  isActive: z.boolean().default(true),
  publicBooking: z.boolean().default(true),
  sortOrder: z.number().int().min(0).default(0),
  locationIds: z.array(uuid).min(1),
}).strict();
export const servicePatchSchema = serviceCreateSchema.partial().strict();

export const resourceCreateSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(1000).nullish(),
  isActive: z.boolean().default(true),
  publicBooking: z.boolean().default(true),
  sortOrder: z.number().int().min(0).default(0),
  locationIds: z.array(uuid).min(1),
  serviceIds: z.array(uuid).default([]),
}).strict();
export const resourcePatchSchema = resourceCreateSchema.partial().strict();

const customerFieldsSchema = z.object({
  name: z.string().trim().min(1).max(120),
  phone: phone.nullish(),
  email: z.email().nullish(),
  metadata: z.record(z.string(), z.unknown()).default({}),
}).strict();
export const customerCreateSchema = customerFieldsSchema.refine((value) => value.phone || value.email, {
  message: "A phone or email is required.",
});
export const customerPatchSchema = customerFieldsSchema.partial().refine(
  (value) => value.phone !== null || value.email !== null,
  { message: "A customer cannot explicitly clear both phone and email." },
);

const breakSchema = z.object({ startTime: clock, endTime: clock }).refine(
  (value) => value.endTime > value.startTime,
  { message: "Break end must be after its start." },
);
export const scheduleReplaceSchema = z.object({
  resourceId: uuid.nullable().default(null),
  days: z.array(z.object({
    weekday: z.enum(["mon", "tue", "wed", "thu", "fri", "sat", "sun"]),
    startTime: clock,
    endTime: clock,
    isClosed: z.boolean().default(false),
    breaks: z.array(breakSchema).default([]),
  }).refine((value) => value.isClosed || value.endTime > value.startTime, {
    message: "Schedule end must be after its start.",
  })).max(7),
}).strict().refine((value) => new Set(value.days.map((day) => day.weekday)).size === value.days.length, {
  message: "A weekday may appear only once.",
});

export const timeOffCreateSchema = z.object({
  resourceId: uuid,
  locationId: uuid.nullish(),
  startsAt: z.iso.datetime({ offset: true }),
  endsAt: z.iso.datetime({ offset: true }),
  reason: z.string().trim().max(500).nullish(),
}).refine((value) => new Date(value.endsAt) > new Date(value.startsAt), { message: "Time off end must be after start." });

export const availabilitySchema = z.object({
  locationId: uuid,
  date: localDate,
  items: z.array(z.object({
    serviceId: uuid,
    resourceId: uuid.nullable().default(null),
  })).min(1).max(20),
}).strict();

export const appointmentCreateSchema = availabilitySchema.extend({
  time: clock,
  customerId: uuid.nullish(),
  customer: customerCreateSchema.nullish(),
  note: z.string().trim().max(1000).nullish(),
  source: z.enum(["management", "integration"]).default("management"),
  consentMetadata: z.record(z.string(), z.unknown()).nullish(),
}).refine((value) => !(value.customerId && value.customer), {
  message: "Use either customerId or customer, not both.",
});

export const publicAppointmentCreateSchema = availabilitySchema.omit({ locationId: true }).extend({
  time: clock,
  customer: customerCreateSchema,
  note: z.string().trim().max(1000).nullish(),
  consentMetadata: z.record(z.string(), z.unknown()).nullish(),
}).strict();

export const rescheduleSchema = z.object({ date: localDate, time: clock }).strict();
export const cancelSchema = z.object({ reason: z.string().trim().max(500).nullish() }).strict();
export const statusSchema = z.object({ status: z.enum(["confirmed", "completed", "no_show"]) }).strict();

export const membershipCreateSchema = z.object({
  authId: uuid,
  email: z.email().transform((value) => value.trim().toLowerCase()).nullish(),
  role: z.enum(["owner", "manager", "staff"]).default("staff"),
}).strict();

export const membershipPatchSchema = z.object({
  role: z.enum(["owner", "manager", "staff"]).optional(),
  isActive: z.boolean().optional(),
}).strict().refine((value) => value.role !== undefined || value.isActive !== undefined, {
  message: "At least one membership field is required.",
});

export const invitationCreateSchema = z.object({
  email: z.email().transform((value) => value.trim().toLowerCase()),
  role: z.enum(["owner", "manager", "staff"]).default("staff"),
}).strict();
