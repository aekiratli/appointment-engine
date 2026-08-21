-- CreateEnum
CREATE TYPE "NotificationEvent" AS ENUM (
  'appointment_confirmed',
  'appointment_rescheduled',
  'appointment_canceled',
  'appointment_reminder',
  'manage_link',
  'membership_invited'
);

-- CreateEnum
CREATE TYPE "OutboxStatus" AS ENUM ('pending', 'processing', 'delivered', 'failed', 'canceled');

-- AlterTable
ALTER TABLE "tenants"
ADD COLUMN "reminder_lead_min" INTEGER NOT NULL DEFAULT 1440;

ALTER TABLE "memberships"
ADD COLUMN "email" TEXT,
ADD COLUMN "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP;

ALTER TABLE "appointments"
ADD COLUMN "manage_token_expires_at" TIMESTAMPTZ(6);

-- Existing public manage tokens remain valid until they are rotated.

-- CreateTable
CREATE TABLE "membership_invitations" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "email" TEXT NOT NULL,
  "role" "MemberRole" NOT NULL DEFAULT 'staff',
  "token_hash" VARCHAR(64) NOT NULL,
  "invited_by_auth_id" UUID NOT NULL,
  "expires_at" TIMESTAMPTZ(6) NOT NULL,
  "accepted_at" TIMESTAMPTZ(6),
  "revoked_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "membership_invitations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_outbox" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "appointment_id" UUID,
  "invitation_id" UUID,
  "event" "NotificationEvent" NOT NULL,
  "dedupe_key" VARCHAR(200) NOT NULL,
  "recipient" JSONB NOT NULL,
  "payload" JSONB NOT NULL,
  "status" "OutboxStatus" NOT NULL DEFAULT 'pending',
  "available_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "max_attempts" INTEGER NOT NULL DEFAULT 8,
  "locked_at" TIMESTAMPTZ(6),
  "locked_by" VARCHAR(120),
  "delivered_at" TIMESTAMPTZ(6),
  "last_error" VARCHAR(1000),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "notification_outbox_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "memberships_tenant_id_email_key" ON "memberships"("tenant_id", "email");
CREATE UNIQUE INDEX "membership_invitations_token_hash_key" ON "membership_invitations"("token_hash");
CREATE INDEX "membership_invitations_tenant_id_created_at_idx" ON "membership_invitations"("tenant_id", "created_at");
CREATE INDEX "membership_invitations_email_idx" ON "membership_invitations"("email");
CREATE INDEX "membership_invitations_expires_at_idx" ON "membership_invitations"("expires_at");
CREATE UNIQUE INDEX "notification_outbox_tenant_id_dedupe_key_key" ON "notification_outbox"("tenant_id", "dedupe_key");
CREATE INDEX "notification_outbox_status_available_at_idx" ON "notification_outbox"("status", "available_at");
CREATE INDEX "notification_outbox_tenant_id_created_at_idx" ON "notification_outbox"("tenant_id", "created_at");
CREATE INDEX "notification_outbox_appointment_id_idx" ON "notification_outbox"("appointment_id");

-- AddForeignKey
ALTER TABLE "membership_invitations"
ADD CONSTRAINT "membership_invitations_tenant_id_fkey"
FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "notification_outbox"
ADD CONSTRAINT "notification_outbox_tenant_id_fkey"
FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "notification_outbox"
ADD CONSTRAINT "notification_outbox_appointment_id_fkey"
FOREIGN KEY ("appointment_id") REFERENCES "appointments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "notification_outbox"
ADD CONSTRAINT "notification_outbox_invitation_id_fkey"
FOREIGN KEY ("invitation_id") REFERENCES "membership_invitations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Runtime role and tenant isolation
GRANT SELECT, INSERT, UPDATE, DELETE ON membership_invitations, notification_outbox TO appointment_engine_app;

ALTER TABLE membership_invitations ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON membership_invitations
USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE notification_outbox ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON notification_outbox
USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE notification_outbox
ADD CONSTRAINT notification_outbox_attempts_nonnegative CHECK (attempts >= 0 AND max_attempts > 0);
