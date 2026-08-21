import "server-only";
import { type MemberRole, Prisma } from "@prisma/client";
import type { AuthIdentity } from "@/lib/auth";
import { randomToken, sha256 } from "@/lib/crypto";
import { db, type TenantTx } from "@/lib/db";
import { serverEnv } from "@/lib/env";
import { ApiError } from "@/lib/errors";
import { enqueueInvitationNotification } from "./notifications";

async function ensureNotLastOwner(
  tx: TenantTx,
  tenantId: string,
  membershipId: string,
  nextRole?: MemberRole,
  nextActive?: boolean,
): Promise<void> {
  const current = await tx.membership.findFirst({ where: { id: membershipId, tenantId } });
  if (!current) throw new ApiError(404, "not_found", "Membership not found.");
  const removesOwner = current.isActive && current.role === "owner"
    && (nextActive === false || (nextRole !== undefined && nextRole !== "owner"));
  if (!removesOwner) return;
  const activeOwners = await tx.membership.count({ where: { tenantId, role: "owner", isActive: true } });
  if (activeOwners <= 1) throw new ApiError(409, "conflict", "The last active owner cannot be removed or demoted.");
}

export async function createMembership(
  tx: TenantTx,
  tenantId: string,
  input: { authId: string; email?: string | null; role: MemberRole },
) {
  return tx.membership.create({
    data: { tenantId, authId: input.authId, email: input.email ?? null, role: input.role },
  });
}

export async function updateMembership(
  tx: TenantTx,
  tenantId: string,
  membershipId: string,
  input: { role?: MemberRole; isActive?: boolean },
) {
  await ensureNotLastOwner(tx, tenantId, membershipId, input.role, input.isActive);
  const result = await tx.membership.updateMany({
    where: { id: membershipId, tenantId },
    data: input,
  });
  if (!result.count) throw new ApiError(404, "not_found", "Membership not found.");
  return tx.membership.findUniqueOrThrow({ where: { id: membershipId } });
}

export async function deactivateMembership(tx: TenantTx, tenantId: string, membershipId: string): Promise<void> {
  await ensureNotLastOwner(tx, tenantId, membershipId, undefined, false);
  const result = await tx.membership.updateMany({
    where: { id: membershipId, tenantId },
    data: { isActive: false },
  });
  if (!result.count) throw new ApiError(404, "not_found", "Membership not found.");
}

export async function createInvitation(
  tx: TenantTx,
  tenantId: string,
  invitedByAuthId: string,
  input: { email: string; role: MemberRole },
) {
  const member = await tx.membership.findFirst({ where: { tenantId, email: input.email, isActive: true } });
  if (member) throw new ApiError(409, "conflict", "This email already has an active membership.");
  await tx.membershipInvitation.updateMany({
    where: { tenantId, email: input.email, acceptedAt: null, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  const token = randomToken();
  const invitation = await tx.membershipInvitation.create({
    data: {
      tenantId,
      email: input.email,
      role: input.role,
      invitedByAuthId,
      tokenHash: sha256(token),
      expiresAt: new Date(Date.now() + serverEnv().INVITATION_TTL_HOURS * 60 * 60_000),
    },
    omit: { tokenHash: true },
  });
  await enqueueInvitationNotification(tx, {
    tenantId,
    invitationId: invitation.id,
    email: invitation.email,
    role: invitation.role,
    token,
  });
  return { invitation, inviteToken: token };
}

export async function revokeInvitation(tx: TenantTx, tenantId: string, invitationId: string): Promise<void> {
  const result = await tx.membershipInvitation.updateMany({
    where: { id: invitationId, tenantId, acceptedAt: null, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  if (!result.count) throw new ApiError(404, "not_found", "Active invitation not found.");
  await tx.notificationOutbox.updateMany({
    where: { tenantId, invitationId, status: { in: ["pending", "processing"] } },
    data: { status: "canceled", lockedAt: null, lockedBy: null },
  });
}

export async function acceptInvitation(token: string, identity: AuthIdentity) {
  if (!identity.email) throw new ApiError(403, "forbidden", "The authenticated account must have an email address.");
  const tokenHash = sha256(token);
  return db().$transaction(async (tx) => {
    const invitation = await tx.membershipInvitation.findUnique({
      where: { tokenHash },
      include: { tenant: { select: { id: true, name: true, slug: true, timezone: true } } },
    });
    if (
      !invitation
      || invitation.acceptedAt
      || invitation.revokedAt
      || invitation.expiresAt <= new Date()
    ) {
      throw new ApiError(404, "not_found", "Invitation not found or no longer active.");
    }
    if (invitation.email !== identity.email) {
      throw new ApiError(403, "forbidden", "This invitation belongs to a different email address.");
    }
    const emailOwner = await tx.membership.findUnique({
      where: { tenantId_email: { tenantId: invitation.tenantId, email: identity.email } },
    });
    if (emailOwner && emailOwner.authId !== identity.authId) {
      throw new ApiError(409, "conflict", "This email is already attached to another account.");
    }
    const membership = await tx.membership.upsert({
      where: { tenantId_authId: { tenantId: invitation.tenantId, authId: identity.authId } },
      create: {
        tenantId: invitation.tenantId,
        authId: identity.authId,
        email: identity.email,
        role: invitation.role,
      },
      update: { email: identity.email, role: invitation.role, isActive: true },
    });
    await tx.membershipInvitation.update({
      where: { id: invitation.id },
      data: { acceptedAt: new Date() },
    });
    return { membership, tenant: invitation.tenant };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}
