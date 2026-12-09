-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "PolicyVisibility" AS ENUM ('PUBLIC_INTERNAL', 'RESTRICTED_DEPARTMENT');

-- CreateEnum
CREATE TYPE "PolicyVersionStatus" AS ENUM ('DRAFT', 'IN_REVIEW', 'REVISION_REQUIRED', 'PENDING_APPROVAL', 'APPROVED', 'SCHEDULED_PUBLICATION', 'PUBLISHED', 'SUPERSEDED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "ReviewAssignmentStatus" AS ENUM ('ACTIVE', 'REASSIGNED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ReviewDecision" AS ENUM ('PENDING', 'APPROVED', 'CHANGES_REQUESTED');

-- CreateEnum
CREATE TYPE "ApprovalAssignmentStatus" AS ENUM ('QUEUED', 'ACTIVE', 'REASSIGNED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ApprovalDecision" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "AudienceTargetType" AS ENUM ('ALL_EMPLOYEES', 'DEPARTMENT');

-- CreateEnum
CREATE TYPE "AudienceMemberSourceType" AS ENUM ('PUBLICATION_SNAPSHOT', 'NEW_HIRE_ONBOARDING', 'DEPARTMENT_TRANSFER');

-- CreateEnum
CREATE TYPE "ReminderType" AS ENUM ('DUE_30_DAYS', 'DUE_7_DAYS', 'OVERDUE_PERIODIC');

-- CreateEnum
CREATE TYPE "AuditActorType" AS ENUM ('USER', 'SYSTEM_JOB');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "employee_code" VARCHAR(64) NOT NULL,
    "email" VARCHAR(255) NOT NULL,
    "password_hash" VARCHAR(255) NOT NULL,
    "full_name" VARCHAR(255) NOT NULL,
    "department_id" UUID,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "must_change_password" BOOLEAN NOT NULL DEFAULT false,
    "deactivated_at" TIMESTAMPTZ(6),
    "last_login_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roles" (
    "id" UUID NOT NULL,
    "name" VARCHAR(64) NOT NULL,
    "description" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "permissions" (
    "id" UUID NOT NULL,
    "code" VARCHAR(128) NOT NULL,
    "description" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "permissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "role_permissions" (
    "role_id" UUID NOT NULL,
    "permission_id" UUID NOT NULL,

    CONSTRAINT "role_permissions_pkey" PRIMARY KEY ("role_id","permission_id")
);

-- CreateTable
CREATE TABLE "user_roles" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role_id" UUID NOT NULL,
    "assigned_by" UUID,
    "assigned_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refresh_tokens" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "token_family_id" UUID NOT NULL,
    "token_hash" VARCHAR(128) NOT NULL,
    "replaced_by_token_id" UUID,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "revoked_at" TIMESTAMPTZ(6),
    "revocation_reason" VARCHAR(128),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "refresh_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "departments" (
    "id" UUID NOT NULL,
    "name" VARCHAR(128) NOT NULL,
    "code" VARCHAR(64) NOT NULL,
    "description" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "departments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "policy_categories" (
    "id" UUID NOT NULL,
    "name" VARCHAR(128) NOT NULL,
    "code" VARCHAR(64) NOT NULL,
    "description" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "policy_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "policies" (
    "id" UUID NOT NULL,
    "policy_code" VARCHAR(64) NOT NULL,
    "title" VARCHAR(255) NOT NULL,
    "category_id" UUID NOT NULL,
    "owning_department_id" UUID NOT NULL,
    "owner_id" UUID NOT NULL,
    "visibility" "PolicyVisibility" NOT NULL DEFAULT 'PUBLIC_INTERNAL',
    "review_frequency_months" INTEGER NOT NULL DEFAULT 12,
    "next_review_date" DATE,
    "is_archived" BOOLEAN NOT NULL DEFAULT false,
    "archived_at" TIMESTAMPTZ(6),
    "archived_by" UUID,
    "archive_reason" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "policies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "policy_versions" (
    "id" UUID NOT NULL,
    "policy_id" UUID NOT NULL,
    "version_number" INTEGER NOT NULL,
    "version_label" VARCHAR(32) NOT NULL,
    "title" VARCHAR(255) NOT NULL,
    "summary" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "status" "PolicyVersionStatus" NOT NULL DEFAULT 'DRAFT',
    "review_round" INTEGER NOT NULL DEFAULT 0,
    "requires_acknowledgment" BOOLEAN NOT NULL DEFAULT true,
    "acknowledgment_waiver_reason" TEXT,
    "acknowledgment_waived_by" UUID,
    "acknowledgment_waived_at" TIMESTAMPTZ(6),
    "acknowledgment_due_days" INTEGER NOT NULL DEFAULT 30,
    "effective_date" DATE,
    "expiry_date" DATE,
    "change_notes" TEXT,
    "created_by" UUID NOT NULL,
    "scheduled_by" UUID,
    "scheduled_at" TIMESTAMPTZ(6),
    "published_by" UUID,
    "published_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "policy_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "documents" (
    "id" UUID NOT NULL,
    "original_filename" VARCHAR(255) NOT NULL,
    "storage_key" VARCHAR(255) NOT NULL,
    "mime_type" VARCHAR(128) NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "checksum_sha256" VARCHAR(64) NOT NULL,
    "uploaded_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "policy_version_documents" (
    "id" UUID NOT NULL,
    "policy_version_id" UUID NOT NULL,
    "document_id" UUID NOT NULL,
    "display_order" INTEGER NOT NULL DEFAULT 0,
    "attached_by" UUID NOT NULL,
    "attached_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "policy_version_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "policy_reviews" (
    "id" UUID NOT NULL,
    "policy_version_id" UUID NOT NULL,
    "round_number" INTEGER NOT NULL,
    "reviewer_id" UUID NOT NULL,
    "assignment_status" "ReviewAssignmentStatus" NOT NULL DEFAULT 'ACTIVE',
    "decision" "ReviewDecision" NOT NULL DEFAULT 'PENDING',
    "comments" TEXT,
    "reassigned_from_id" UUID,
    "reassigned_by" UUID,
    "reassigned_at" TIMESTAMPTZ(6),
    "reassignment_reason" TEXT,
    "reviewed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "policy_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "policy_approvals" (
    "id" UUID NOT NULL,
    "policy_version_id" UUID NOT NULL,
    "round_number" INTEGER NOT NULL,
    "approver_id" UUID NOT NULL,
    "assignment_status" "ApprovalAssignmentStatus" NOT NULL DEFAULT 'QUEUED',
    "decision" "ApprovalDecision" NOT NULL DEFAULT 'PENDING',
    "comments" TEXT,
    "reassigned_from_id" UUID,
    "reassigned_by" UUID,
    "reassigned_at" TIMESTAMPTZ(6),
    "reassignment_reason" TEXT,
    "activated_at" TIMESTAMPTZ(6),
    "decided_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "policy_approvals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "policy_audience_targets" (
    "id" UUID NOT NULL,
    "policy_version_id" UUID NOT NULL,
    "target_type" "AudienceTargetType" NOT NULL,
    "department_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "policy_audience_targets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "policy_audience_members" (
    "id" UUID NOT NULL,
    "policy_version_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "department_id_snapshot" UUID,
    "source_type" "AudienceMemberSourceType" NOT NULL,
    "due_date" DATE,
    "added_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "policy_audience_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "policy_acknowledgments" (
    "id" UUID NOT NULL,
    "policy_version_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "acknowledged_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ip_address" VARCHAR(64) NOT NULL,
    "user_agent" VARCHAR(512),

    CONSTRAINT "policy_acknowledgments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "policy_review_reminders" (
    "id" UUID NOT NULL,
    "policy_id" UUID NOT NULL,
    "review_cycle_date" DATE NOT NULL,
    "reminder_type" "ReminderType" NOT NULL,
    "period_key" VARCHAR(128) NOT NULL,
    "sent_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "policy_review_reminders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "type" VARCHAR(64) NOT NULL,
    "title" VARCHAR(255) NOT NULL,
    "message" TEXT NOT NULL,
    "entity_type" VARCHAR(64) NOT NULL,
    "entity_id" UUID NOT NULL,
    "is_read" BOOLEAN NOT NULL DEFAULT false,
    "read_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL,
    "actor_type" "AuditActorType" NOT NULL,
    "actor_id" UUID,
    "actor_email_snapshot" VARCHAR(255),
    "action" VARCHAR(128) NOT NULL,
    "entity_type" VARCHAR(64) NOT NULL,
    "entity_id" UUID NOT NULL,
    "before_state" JSONB,
    "after_state" JSONB,
    "ip_address" VARCHAR(64),
    "request_id" VARCHAR(128),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_employee_code_key" ON "users"("employee_code");

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "users_department_id_idx" ON "users"("department_id");

-- CreateIndex
CREATE INDEX "users_is_active_idx" ON "users"("is_active");

-- CreateIndex
CREATE UNIQUE INDEX "roles_name_key" ON "roles"("name");

-- CreateIndex
CREATE UNIQUE INDEX "permissions_code_key" ON "permissions"("code");

-- CreateIndex
CREATE INDEX "user_roles_user_id_idx" ON "user_roles"("user_id");

-- CreateIndex
CREATE INDEX "user_roles_role_id_idx" ON "user_roles"("role_id");

-- CreateIndex
CREATE UNIQUE INDEX "user_roles_user_id_role_id_key" ON "user_roles"("user_id", "role_id");

-- CreateIndex
CREATE UNIQUE INDEX "refresh_tokens_token_hash_key" ON "refresh_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "refresh_tokens_user_id_idx" ON "refresh_tokens"("user_id");

-- CreateIndex
CREATE INDEX "refresh_tokens_token_family_id_idx" ON "refresh_tokens"("token_family_id");

-- CreateIndex
CREATE INDEX "refresh_tokens_expires_at_idx" ON "refresh_tokens"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "departments_name_key" ON "departments"("name");

-- CreateIndex
CREATE UNIQUE INDEX "departments_code_key" ON "departments"("code");

-- CreateIndex
CREATE UNIQUE INDEX "policy_categories_name_key" ON "policy_categories"("name");

-- CreateIndex
CREATE UNIQUE INDEX "policy_categories_code_key" ON "policy_categories"("code");

-- CreateIndex
CREATE UNIQUE INDEX "policies_policy_code_key" ON "policies"("policy_code");

-- CreateIndex
CREATE INDEX "policies_category_id_idx" ON "policies"("category_id");

-- CreateIndex
CREATE INDEX "policies_owning_department_id_idx" ON "policies"("owning_department_id");

-- CreateIndex
CREATE INDEX "policies_owner_id_idx" ON "policies"("owner_id");

-- CreateIndex
CREATE INDEX "policies_next_review_date_idx" ON "policies"("next_review_date");

-- CreateIndex
CREATE INDEX "policies_is_archived_idx" ON "policies"("is_archived");

-- CreateIndex
CREATE INDEX "policy_versions_policy_id_idx" ON "policy_versions"("policy_id");

-- CreateIndex
CREATE INDEX "policy_versions_status_idx" ON "policy_versions"("status");

-- CreateIndex
CREATE INDEX "policy_versions_effective_date_idx" ON "policy_versions"("effective_date");

-- CreateIndex
CREATE UNIQUE INDEX "policy_versions_policy_id_version_number_key" ON "policy_versions"("policy_id", "version_number");

-- CreateIndex
CREATE UNIQUE INDEX "documents_storage_key_key" ON "documents"("storage_key");

-- CreateIndex
CREATE INDEX "documents_uploaded_by_idx" ON "documents"("uploaded_by");

-- CreateIndex
CREATE INDEX "policy_version_documents_policy_version_id_idx" ON "policy_version_documents"("policy_version_id");

-- CreateIndex
CREATE INDEX "policy_version_documents_document_id_idx" ON "policy_version_documents"("document_id");

-- CreateIndex
CREATE UNIQUE INDEX "policy_version_documents_policy_version_id_document_id_key" ON "policy_version_documents"("policy_version_id", "document_id");

-- CreateIndex
CREATE INDEX "policy_reviews_policy_version_id_round_number_assignment_st_idx" ON "policy_reviews"("policy_version_id", "round_number", "assignment_status");

-- CreateIndex
CREATE INDEX "policy_reviews_reviewer_id_idx" ON "policy_reviews"("reviewer_id");

-- CreateIndex
CREATE INDEX "policy_reviews_decision_idx" ON "policy_reviews"("decision");

-- CreateIndex
CREATE INDEX "policy_approvals_policy_version_id_round_number_assignment__idx" ON "policy_approvals"("policy_version_id", "round_number", "assignment_status");

-- CreateIndex
CREATE INDEX "policy_approvals_approver_id_idx" ON "policy_approvals"("approver_id");

-- CreateIndex
CREATE INDEX "policy_approvals_decision_idx" ON "policy_approvals"("decision");

-- CreateIndex
CREATE INDEX "policy_audience_targets_policy_version_id_idx" ON "policy_audience_targets"("policy_version_id");

-- CreateIndex
CREATE INDEX "policy_audience_targets_department_id_idx" ON "policy_audience_targets"("department_id");

-- CreateIndex
CREATE INDEX "policy_audience_members_policy_version_id_idx" ON "policy_audience_members"("policy_version_id");

-- CreateIndex
CREATE INDEX "policy_audience_members_user_id_idx" ON "policy_audience_members"("user_id");

-- CreateIndex
CREATE INDEX "policy_audience_members_department_id_snapshot_idx" ON "policy_audience_members"("department_id_snapshot");

-- CreateIndex
CREATE UNIQUE INDEX "policy_audience_members_policy_version_id_user_id_key" ON "policy_audience_members"("policy_version_id", "user_id");

-- CreateIndex
CREATE INDEX "policy_acknowledgments_user_id_idx" ON "policy_acknowledgments"("user_id");

-- CreateIndex
CREATE INDEX "policy_acknowledgments_acknowledged_at_idx" ON "policy_acknowledgments"("acknowledged_at");

-- CreateIndex
CREATE UNIQUE INDEX "policy_acknowledgments_policy_version_id_user_id_key" ON "policy_acknowledgments"("policy_version_id", "user_id");

-- CreateIndex
CREATE INDEX "policy_review_reminders_policy_id_idx" ON "policy_review_reminders"("policy_id");

-- CreateIndex
CREATE INDEX "policy_review_reminders_sent_at_idx" ON "policy_review_reminders"("sent_at");

-- CreateIndex
CREATE UNIQUE INDEX "policy_review_reminders_policy_id_review_cycle_date_period__key" ON "policy_review_reminders"("policy_id", "review_cycle_date", "period_key");

-- CreateIndex
CREATE INDEX "notifications_user_id_is_read_created_at_idx" ON "notifications"("user_id", "is_read", "created_at");

-- CreateIndex
CREATE INDEX "audit_logs_entity_type_entity_id_idx" ON "audit_logs"("entity_type", "entity_id");

-- CreateIndex
CREATE INDEX "audit_logs_actor_id_idx" ON "audit_logs"("actor_id");

-- CreateIndex
CREATE INDEX "audit_logs_action_idx" ON "audit_logs"("action");

-- CreateIndex
CREATE INDEX "audit_logs_created_at_idx" ON "audit_logs"("created_at");

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_permission_id_fkey" FOREIGN KEY ("permission_id") REFERENCES "permissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_assigned_by_fkey" FOREIGN KEY ("assigned_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_replaced_by_token_id_fkey" FOREIGN KEY ("replaced_by_token_id") REFERENCES "refresh_tokens"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "policies" ADD CONSTRAINT "policies_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "policy_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "policies" ADD CONSTRAINT "policies_owning_department_id_fkey" FOREIGN KEY ("owning_department_id") REFERENCES "departments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "policies" ADD CONSTRAINT "policies_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "policies" ADD CONSTRAINT "policies_archived_by_fkey" FOREIGN KEY ("archived_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "policy_versions" ADD CONSTRAINT "policy_versions_policy_id_fkey" FOREIGN KEY ("policy_id") REFERENCES "policies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "policy_versions" ADD CONSTRAINT "policy_versions_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "policy_versions" ADD CONSTRAINT "policy_versions_acknowledgment_waived_by_fkey" FOREIGN KEY ("acknowledgment_waived_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "policy_versions" ADD CONSTRAINT "policy_versions_scheduled_by_fkey" FOREIGN KEY ("scheduled_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "policy_versions" ADD CONSTRAINT "policy_versions_published_by_fkey" FOREIGN KEY ("published_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_uploaded_by_fkey" FOREIGN KEY ("uploaded_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "policy_version_documents" ADD CONSTRAINT "policy_version_documents_policy_version_id_fkey" FOREIGN KEY ("policy_version_id") REFERENCES "policy_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "policy_version_documents" ADD CONSTRAINT "policy_version_documents_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "documents"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "policy_version_documents" ADD CONSTRAINT "policy_version_documents_attached_by_fkey" FOREIGN KEY ("attached_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "policy_reviews" ADD CONSTRAINT "policy_reviews_policy_version_id_fkey" FOREIGN KEY ("policy_version_id") REFERENCES "policy_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "policy_reviews" ADD CONSTRAINT "policy_reviews_reviewer_id_fkey" FOREIGN KEY ("reviewer_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "policy_reviews" ADD CONSTRAINT "policy_reviews_reassigned_from_id_fkey" FOREIGN KEY ("reassigned_from_id") REFERENCES "policy_reviews"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "policy_reviews" ADD CONSTRAINT "policy_reviews_reassigned_by_fkey" FOREIGN KEY ("reassigned_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "policy_approvals" ADD CONSTRAINT "policy_approvals_policy_version_id_fkey" FOREIGN KEY ("policy_version_id") REFERENCES "policy_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "policy_approvals" ADD CONSTRAINT "policy_approvals_approver_id_fkey" FOREIGN KEY ("approver_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "policy_approvals" ADD CONSTRAINT "policy_approvals_reassigned_from_id_fkey" FOREIGN KEY ("reassigned_from_id") REFERENCES "policy_approvals"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "policy_approvals" ADD CONSTRAINT "policy_approvals_reassigned_by_fkey" FOREIGN KEY ("reassigned_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "policy_audience_targets" ADD CONSTRAINT "policy_audience_targets_policy_version_id_fkey" FOREIGN KEY ("policy_version_id") REFERENCES "policy_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "policy_audience_targets" ADD CONSTRAINT "policy_audience_targets_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "policy_audience_members" ADD CONSTRAINT "policy_audience_members_policy_version_id_fkey" FOREIGN KEY ("policy_version_id") REFERENCES "policy_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "policy_audience_members" ADD CONSTRAINT "policy_audience_members_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "policy_audience_members" ADD CONSTRAINT "policy_audience_members_department_id_snapshot_fkey" FOREIGN KEY ("department_id_snapshot") REFERENCES "departments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "policy_acknowledgments" ADD CONSTRAINT "policy_acknowledgments_policy_version_id_user_id_fkey" FOREIGN KEY ("policy_version_id", "user_id") REFERENCES "policy_audience_members"("policy_version_id", "user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "policy_review_reminders" ADD CONSTRAINT "policy_review_reminders_policy_id_fkey" FOREIGN KEY ("policy_id") REFERENCES "policies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ============================================================================
-- Custom PostgreSQL Constraints, Partial Unique Indexes & Audit Protection
-- ============================================================================

-- 1. Partial Unique Indexes
CREATE UNIQUE INDEX "uq_policy_versions_single_published"
ON "policy_versions" ("policy_id")
WHERE "status" = 'PUBLISHED';

CREATE UNIQUE INDEX "uq_policy_versions_single_scheduled"
ON "policy_versions" ("policy_id")
WHERE "status" = 'SCHEDULED_PUBLICATION';

CREATE UNIQUE INDEX "uq_policy_reviews_active_per_round"
ON "policy_reviews" ("policy_version_id", "round_number", "reviewer_id")
WHERE "assignment_status" = 'ACTIVE';

CREATE UNIQUE INDEX "uq_policy_approvals_queued_or_active_per_round"
ON "policy_approvals" ("policy_version_id", "round_number", "approver_id")
WHERE "assignment_status" IN ('QUEUED', 'ACTIVE');

-- 2. Check Constraints
ALTER TABLE "policies"
ADD CONSTRAINT "chk_policies_review_frequency_positive"
CHECK ("review_frequency_months" > 0);

ALTER TABLE "policy_versions"
ADD CONSTRAINT "chk_policy_versions_version_number_min"
CHECK ("version_number" >= 1);

ALTER TABLE "policy_versions"
ADD CONSTRAINT "chk_policy_versions_review_round_min"
CHECK ("review_round" >= 0);

ALTER TABLE "policy_versions"
ADD CONSTRAINT "chk_policy_versions_ack_due_days_min"
CHECK ("acknowledgment_due_days" >= 1);

ALTER TABLE "policy_versions"
ADD CONSTRAINT "chk_policy_versions_date_order"
CHECK ("effective_date" IS NULL OR "expiry_date" IS NULL OR "expiry_date" >= "effective_date");

ALTER TABLE "policy_versions"
ADD CONSTRAINT "chk_policy_versions_waiver_reason"
CHECK (
  ("requires_acknowledgment" = true AND "acknowledgment_waiver_reason" IS NULL)
  OR ("requires_acknowledgment" = false AND "acknowledgment_waiver_reason" IS NOT NULL)
);

ALTER TABLE "documents"
ADD CONSTRAINT "chk_documents_size_bytes_positive"
CHECK ("size_bytes" > 0);

ALTER TABLE "policy_audience_targets"
ADD CONSTRAINT "chk_policy_audience_targets_consistency"
CHECK (
  ("target_type" = 'ALL_EMPLOYEES' AND "department_id" IS NULL)
  OR ("target_type" = 'DEPARTMENT' AND "department_id" IS NOT NULL)
);

-- 3. Append-Only Audit Log Protection
CREATE OR REPLACE FUNCTION prevent_audit_log_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only; % is not allowed', TG_OP;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_audit_logs_immutable
BEFORE UPDATE OR DELETE ON "audit_logs"
FOR EACH ROW EXECUTE FUNCTION prevent_audit_log_mutation();

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gpms_app') THEN
    REVOKE UPDATE, DELETE ON "audit_logs" FROM gpms_app;
  END IF;
END $$;
