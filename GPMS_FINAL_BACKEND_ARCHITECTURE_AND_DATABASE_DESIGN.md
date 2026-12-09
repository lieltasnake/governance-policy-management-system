# GPMS_FINAL_BACKEND_ARCHITECTURE_AND_DATABASE_DESIGN.md

## 1. Business Requirements

### 1.1 Problem Statement
Organizations require a centralized, auditable system to manage official policies (HR, Information Security, Data Privacy, Finance, IT Usage). Managing policies across shared drives and email threads leads to outdated versions in circulation, unverified employee acknowledgments, bypassed approvals, and missed periodic compliance reviews.

### 1.2 Core Business Rules
1. **Version-Centric Lifecycle**: A policy has one permanent identity (`policies`) and one or more versioned snapshots (`policy_versions`). Drafting `v2` never disrupts `v1` while `v1` is `PUBLISHED`.
2. **Single Active & Single Scheduled Version**: At most one `policy_version` per `policy` may be `PUBLISHED` at any time, and at most one may be `SCHEDULED_PUBLICATION` at any time.
3. **Separation of Duties (SoD)**:
   - A Policy Owner (`policies.owner_id`) or version creator (`policy_versions.created_by`) cannot be assigned—or reassigned—as a Reviewer or Approver of that policy version.
   - A user may hold both `REVIEWER` and `APPROVER` roles globally, **but the same user must never both review and approve the same `policy_version`** (enforced at submission and reassignment).
4. **Unanimous Sign-Off (MVP)**: All active assigned reviewers in the current round must approve before moving to `PENDING_APPROVAL`; all active assigned approvers in the current round must approve before moving to `APPROVED`. A round with zero remaining `ACTIVE` reviewers/approvers (e.g., due to user deactivation) cannot auto-advance and awaits explicit reassignment.
5. **Immutable Audience Snapshot & Version-Pinned Acknowledgment**: When a version transitions to `PUBLISHED`, targeted active employees are snapshotted into `policy_audience_members`. Acknowledgments bind to `(policy_version_id, user_id)` and are only permitted for `PUBLISHED` versions where `requires_acknowledgment = true`.
6. **Acknowledgment Waiver**: Acknowledgment is required by default (`requires_acknowledgment = true`). Only `GOVERNANCE_ADMIN` may waive it at publication/schedule time with a mandatory reason, recorded in the audit log.
7. **Workflow & History Immutability**: Statuses cannot be edited directly. Content and attachments lock once submitted for review. Review/approval rounds, audience snapshots, acknowledgments, and audit logs are never overwritten or hard-deleted.

---

## 2. User Roles and Permissions

Users can hold **multiple roles** via `user_roles`. Every user automatically receives the baseline `EMPLOYEE` role upon creation, and `EMPLOYEE` **cannot** be removed via role-update endpoints.

### 2.1 Role Definitions

| Role | Responsibility | Key Capabilities |
| :--- | :--- | :--- |
| **SUPER_ADMIN** | System & security administrator | User CRUD, role assignment (`user_roles`), view audit logs, system config. Cannot bypass policy approval workflows. |
| **GOVERNANCE_ADMIN** | Compliance program manager | Manage departments & categories, publish/schedule `APPROVED` policies, waive acknowledgment with reason, cancel scheduled publications, archive policies, reassign reviewers/approvers, view all policies & compliance reports. |
| **POLICY_OWNER** | Policy author & maintainer | Create policies, edit `DRAFT`/`REVISION_REQUIRED` versions they own, upload/attach documents, submit for review, reassign reviewers (while `IN_REVIEW`), initiate new versions. |
| **REVIEWER** | Subject-matter expert | View assigned versions in `IN_REVIEW`, submit `APPROVED` or `CHANGES_REQUESTED`. |
| **APPROVER** | Executive / committee sign-off | View assigned versions in `PENDING_APPROVAL`, submit `APPROVED` or `REJECTED`. |
| **EMPLOYEE** | General staff (baseline role) | View accessible `PUBLISHED` policies, download attachments, submit acknowledgments, view own notifications and acknowledgment history. |
| **AUDITOR** | Compliance auditor | **Strictly read-only** across all policies, versions, review/approval history, audience snapshots, acknowledgments, reports, and audit logs. |

### 2.2 Canonical Permission Codes

| Permission Code | Description | Assigned Roles |
| :--- | :--- | :--- |
| `user:read` | View user directory | `SUPER_ADMIN`, `GOVERNANCE_ADMIN` |
| `user:manage` | Create, update, deactivate/reactivate users | `SUPER_ADMIN` |
| `role:assign` | Assign/revoke non-baseline roles | `SUPER_ADMIN` |
| `department:manage` | Create/update departments | `SUPER_ADMIN`, `GOVERNANCE_ADMIN` |
| `category:manage` | Create/update policy categories | `GOVERNANCE_ADMIN` |
| `policy:read` | Read resource-scoped policies (owned, assigned, or accessible `PUBLISHED`) | `EMPLOYEE`, `POLICY_OWNER`, `REVIEWER`, `APPROVER` |
| `policy:read_all` | Read all policies/versions regardless of department | `GOVERNANCE_ADMIN`, `AUDITOR` |
| `policy:create` | Create policies and new draft versions | `POLICY_OWNER`, `GOVERNANCE_ADMIN` |
| `policy:edit` | Edit owned `DRAFT`/`REVISION_REQUIRED` versions | `POLICY_OWNER`, `GOVERNANCE_ADMIN` |
| `policy:submit_review` | Submit owned drafts for review | `POLICY_OWNER`, `GOVERNANCE_ADMIN` |
| `policy:review` | Submit review decisions on assigned versions | `REVIEWER` |
| `policy:approve` | Submit approval decisions on assigned versions | `APPROVER` |
| `policy:reassign_reviewer` | Reassign pending/deactivated-cancelled reviewer in `IN_REVIEW` | `POLICY_OWNER`, `GOVERNANCE_ADMIN` |
| `policy:reassign_approver` | Reassign queued/pending/deactivated-cancelled approver | `GOVERNANCE_ADMIN` |
| `policy:publish` | Publish or schedule `APPROVED` versions, waive acknowledgment, cancel schedule | `GOVERNANCE_ADMIN` |
| `policy:archive` | Archive policies in any non-terminal state | `GOVERNANCE_ADMIN` |
| `policy:acknowledge` | Acknowledge targeted `PUBLISHED` versions (`requires_acknowledgment = true`) | `EMPLOYEE` |
| `document:upload` | Upload policy attachment files | `POLICY_OWNER`, `GOVERNANCE_ADMIN` |
| `audit:read` | Query immutable audit logs | `AUDITOR`, `SUPER_ADMIN`, `GOVERNANCE_ADMIN` |
| `report:read` | View compliance & review reports | `GOVERNANCE_ADMIN`, `AUDITOR` |

---

## 3. Final MVP Scope

### Included in MVP
- JWT authentication (short-lived access tokens + rotating refresh tokens with reuse detection) and forced password change on bootstrap.
- Multi-role RBAC with protected baseline `EMPLOYEE` role, user management, and department management.
- Policy categories, policies, and multi-version management (`version_label` system-generated as `${version_number}.0`).
- Multiple document attachments (PDF/DOCX) per policy version with strict immutability and two-phase orphan cleanup.
- Enforced workflow state machine (`DRAFT`, `IN_REVIEW`, `REVISION_REQUIRED`, `PENDING_APPROVAL`, `APPROVED`, `SCHEDULED_PUBLICATION`, `PUBLISHED`, `SUPERSEDED`, `ARCHIVED`).
- Multi-round review/approval history, pre-stored/activated approver assignments, atomic cancellation on `REVISION_REQUIRED` / `ARCHIVED` / deactivation, and strict reassignment rules.
- Immediate and scheduled (`effective_date > org_today`) publication with atomic replacement of prior `PUBLISHED` versions.
- Minor-edit acknowledgment waiver (`GOVERNANCE_ADMIN` only, mandatory reason, audited, excluded from required denominators).
- Immutable employee audience snapshots (`policy_audience_members`), new-hire/reactivation onboarding, department-transfer enrollment, and version-pinned acknowledgments.
- Append-only, DB-protected audit logs (supporting `USER` and `SYSTEM_JOB` actors).
- In-app notifications, compliance reports, and idempotent background jobs (`scheduledPublication`, `reviewReminder` with DB deduplication, `orphanDocumentCleanup`).

### Postponed (Post-MVP)
- SSO (SAML / OIDC), email/Slack notification adapters, multi-stage sequential approval chains, inline text diffing, policy exception/waiver workflows, and external auditor guest portals.

---

## 4. Technology Stack

| Component | Technology | Role |
| :--- | :--- | :--- |
| **Runtime & Language** | Node.js (LTS) + TypeScript | Type-safe backend execution |
| **Web Framework** | Express.js | Routing and middleware pipeline |
| **Database** | PostgreSQL | ACID transactions, partial unique indexes, check constraints, triggers, JSONB |
| **ORM** | Prisma ORM | Type-safe queries, parameterized SQL, migration management |
| **Validation** | Zod | Strict runtime schema validation for DTOs and env vars |
| **Security** | Argon2 (`argon2id`), JWT, Helmet, CORS, `express-rate-limit` | Hashing, auth tokens, HTTP hardening |
| **Logging** | Pino | Structured JSON logging with request correlation IDs |
| **Testing** | Vitest + Supertest | Unit, workflow, database, and HTTP integration tests |

---

## 5. Backend Architecture

The backend is a **Modular Monolith** with a strict **Layered Architecture** inside each domain module:

```text
HTTP Request
  -> Global Middleware (Helmet, CORS, RequestId, RateLimit, Pino)
  -> Module Route (authenticate -> requirePermission -> Zod validate)
  -> Controller (HTTP adapter only; no business logic or Prisma calls)
  -> Service (Business rules, SoD, state machine, prisma.$transaction, Audit & Notification calls)
  -> Repository (Prisma data access & SELECT ... FOR UPDATE row locking)
  -> PostgreSQL
```

### Operational Rules
- **Module Isolation**: Modules interact only through public Service interfaces, never by importing another module's repository.
- **Error Handling**: Typed `AppError` subclasses (`ValidationError`, `UnauthorizedError`, `ForbiddenError`, `NotFoundError`, `ConflictError`) handled by a global error middleware returning `{ success: false, error: { code, message, requestId } }`.
- **Timezone & Date Handling**: All `TIMESTAMPTZ` values are stored in **UTC**. All `DATE` comparisons (`effective_date`, `expiry_date`, `next_review_date`, `due_date`) are evaluated against `ORG_TIMEZONE` (configured in `env.ts`, defaulting to `UTC`).

---

## 6. Folder Structure

```text
backend/
├── prisma/
│   ├── schema.prisma
│   ├── migrations/                 # Includes custom SQL migrations (partial indexes, checks, audit trigger)
│   └── seed.ts
├── src/
│   ├── app.ts
│   ├── server.ts
│   ├── config/
│   │   ├── env.ts
│   │   ├── logger.ts
│   │   └── storage.ts
│   ├── common/
│   │   ├── errors/
│   │   ├── middleware/             # authenticate, requirePermission, validate, errorHandler, requestId
│   │   ├── types/
│   │   └── utils/                  # argon2, jwt, sha256, orgDate helpers
│   ├── modules/
│   │   ├── auth/
│   │   ├── users/
│   │   ├── roles/
│   │   ├── departments/
│   │   ├── categories/
│   │   ├── policies/
│   │   ├── workflow/
│   │   ├── acknowledgments/
│   │   ├── documents/
│   │   ├── notifications/
│   │   ├── audit/
│   │   └── reports/
│   └── jobs/
│       ├── scheduledPublication.job.ts
│       ├── reviewReminder.job.ts
│       └── orphanDocumentCleanup.job.ts
└── tests/
    ├── unit/
    └── integration/
```

---

## 7. Final Database Schema

### 7.1 Integrity & Circular-Reference Verification
- **No Circular Foreign Keys**: `policies` does **not** hold a `current_published_version_id` FK. The active published version is guaranteed by a partial unique index on `policy_versions (policy_id) WHERE status = 'PUBLISHED'`.
- **Single Scheduled Replacement**: Guaranteed by a partial unique index on `policy_versions (policy_id) WHERE status = 'SCHEDULED_PUBLICATION'`.
- **Audit Log Protection**: `audit_logs.actor_id` uses `ON DELETE RESTRICT` (users are soft-deactivated, never hard-deleted), a PostgreSQL `BEFORE UPDATE OR DELETE` trigger enforces append-only immutability, and the production runtime `DATABASE_URL` connects as a least-privilege non-owner role with `UPDATE`/`DELETE` revoked on `audit_logs`.

### 7.2 Table Definitions

#### 1. `users`
- **Purpose**: User accounts, credentials, and organizational membership.
- **Columns**: `id` (UUID, PK), `employee_code` (VARCHAR, unique), `email` (VARCHAR, unique), `password_hash` (VARCHAR), `full_name` (VARCHAR), `department_id` (UUID, FK → `departments.id`, nullable), `is_active` (BOOLEAN, default `true`), `must_change_password` (BOOLEAN, default `false`), `deactivated_at` (TIMESTAMPTZ, nullable), `last_login_at` (TIMESTAMPTZ, nullable), `created_at`, `updated_at`.
- **Indexes**: `email` (unique), `employee_code` (unique), `department_id`, `is_active`.

#### 2. `roles`, `permissions`, `role_permissions`, `user_roles`
- `roles`: `id` (UUID, PK), `name` (VARCHAR, unique), `description` (TEXT), `created_at`.
- `permissions`: `id` (UUID, PK), `code` (VARCHAR, unique), `description` (TEXT), `created_at`.
- `role_permissions`: `role_id` (PK/FK → `roles.id`), `permission_id` (PK/FK → `permissions.id`).
- `user_roles`: `id` (UUID, PK), `user_id` (FK → `users.id`), `role_id` (FK → `roles.id`), `assigned_by` (FK → `users.id`, nullable for bootstrap), `assigned_at` (TIMESTAMPTZ). Unique: `(user_id, role_id)`. Indexes: `user_id`, `role_id`.

#### 3. `refresh_tokens`
- **Purpose**: Supports refresh token rotation, logout revocation, and reuse detection.
- **Columns**: `id` (UUID, PK), `user_id` (FK → `users.id`), `token_family_id` (UUID), `token_hash` (VARCHAR, unique), `replaced_by_token_id` (UUID, FK → `refresh_tokens.id`, nullable), `expires_at` (TIMESTAMPTZ), `revoked_at` (TIMESTAMPTZ, nullable), `revocation_reason` (VARCHAR, nullable), `created_at`.
- **Indexes**: `user_id`, `token_family_id`, `expires_at`.

#### 4. `departments` & `policy_categories`
- `departments`: `id` (UUID, PK), `name` (VARCHAR, unique), `code` (VARCHAR, unique), `description` (TEXT, nullable), `is_active` (BOOLEAN, default `true`), `created_at`, `updated_at`.
- `policy_categories`: `id` (UUID, PK), `name` (VARCHAR, unique), `code` (VARCHAR, unique), `description` (TEXT, nullable), `is_active` (BOOLEAN, default `true`), `created_at`, `updated_at`.

#### 5. `policies`
- **Purpose**: Permanent policy identity and governance metadata.
- **Columns**: `id` (UUID, PK), `policy_code` (VARCHAR, unique), `title` (VARCHAR), `category_id` (FK → `policy_categories.id`), `owning_department_id` (FK → `departments.id`), `owner_id` (FK → `users.id`), `visibility` (ENUM: `PUBLIC_INTERNAL`, `RESTRICTED_DEPARTMENT`), `review_frequency_months` (INT, default `12`), `next_review_date` (DATE, nullable), `is_archived` (BOOLEAN, default `false`), `archived_at` (TIMESTAMPTZ, nullable), `archived_by` (FK → `users.id`, nullable), `archive_reason` (TEXT, nullable), `created_at`, `updated_at`.
- **Check Constraints**: `review_frequency_months > 0`.
- **Indexes**: `policy_code` (unique), `category_id`, `owning_department_id`, `owner_id`, `next_review_date`, `is_archived`.

#### 6. `policy_versions`
- **Purpose**: Versioned policy content, workflow state, acknowledgment waiver, and publication/schedule metadata.
- **Columns**: `id` (UUID, PK), `policy_id` (FK → `policies.id`), `version_number` (INT), `version_label` (VARCHAR — system-generated as `${version_number}.0`), `title` (VARCHAR), `summary` (TEXT), `content` (TEXT), `status` (ENUM: `DRAFT`, `IN_REVIEW`, `REVISION_REQUIRED`, `PENDING_APPROVAL`, `APPROVED`, `SCHEDULED_PUBLICATION`, `PUBLISHED`, `SUPERSEDED`, `ARCHIVED`), `review_round` (INT, default `0`), `requires_acknowledgment` (BOOLEAN, default `true`), `acknowledgment_waiver_reason` (TEXT, nullable), `acknowledgment_waived_by` (FK → `users.id`, nullable), `acknowledgment_waived_at` (TIMESTAMPTZ, nullable), `acknowledgment_due_days` (INT, default `30`), `effective_date` (DATE, nullable), `expiry_date` (DATE, nullable), `change_notes` (TEXT, nullable), `created_by` (FK → `users.id`), `scheduled_by` (FK → `users.id`, nullable), `scheduled_at` (TIMESTAMPTZ, nullable), `published_by` (FK → `users.id`, nullable), `published_at` (TIMESTAMPTZ, nullable), `created_at`, `updated_at`.
- **Unique Constraints**: `(policy_id, version_number)`.
- **Check Constraints**: `version_number >= 1`, `review_round >= 0`, `acknowledgment_due_days >= 1`, `(effective_date IS NULL OR expiry_date IS NULL OR expiry_date >= effective_date)`, `(requires_acknowledgment = true AND acknowledgment_waiver_reason IS NULL) OR (requires_acknowledgment = false AND acknowledgment_waiver_reason IS NOT NULL)`.
- **Indexes**: `policy_id`, `status`, `effective_date`, plus **Partial Unique Indexes** on `(policy_id) WHERE status = 'PUBLISHED'` and `(policy_id) WHERE status = 'SCHEDULED_PUBLICATION'`.

#### 7. `documents` & `policy_version_documents`
- `documents`: `id` (UUID, PK), `original_filename` (VARCHAR), `storage_key` (VARCHAR, unique), `mime_type` (VARCHAR), `size_bytes` (INT), `checksum_sha256` (VARCHAR), `uploaded_by` (FK → `users.id`), `created_at`. Check: `size_bytes > 0`.
- `policy_version_documents`: `id` (UUID, PK), `policy_version_id` (FK → `policy_versions.id`), `document_id` (FK → `documents.id`), `display_order` (INT, default `0`), `attached_by` (FK → `users.id`), `attached_at` (TIMESTAMPTZ). Unique: `(policy_version_id, document_id)`. Indexes: `policy_version_id`, `document_id`.

#### 8. `policy_reviews`
- **Purpose**: Multi-round reviewer assignments, decisions, and reassignments.
- **Columns**: `id` (UUID, PK), `policy_version_id` (FK → `policy_versions.id`), `round_number` (INT), `reviewer_id` (FK → `users.id`), `assignment_status` (ENUM: `ACTIVE`, `REASSIGNED`, `CANCELLED`), `decision` (ENUM: `PENDING`, `APPROVED`, `CHANGES_REQUESTED`), `comments` (TEXT, nullable), `reassigned_from_id` (UUID, FK → `policy_reviews.id`, nullable), `reassigned_by` (FK → `users.id`, nullable), `reassigned_at` (TIMESTAMPTZ, nullable), `reassignment_reason` (TEXT, nullable), `reviewed_at` (TIMESTAMPTZ, nullable), `created_at`.
- **Partial Unique Index**: `(policy_version_id, round_number, reviewer_id) WHERE assignment_status = 'ACTIVE'`.
- **Indexes**: `(policy_version_id, round_number, assignment_status)`, `reviewer_id`, `decision`.

#### 9. `policy_approvals`
- **Purpose**: Pre-stored and activated approver assignments, formal decisions, and reassignments.
- **Columns**: `id` (UUID, PK), `policy_version_id` (FK → `policy_versions.id`), `round_number` (INT), `approver_id` (FK → `users.id`), `assignment_status` (ENUM: `QUEUED`, `ACTIVE`, `REASSIGNED`, `CANCELLED`), `decision` (ENUM: `PENDING`, `APPROVED`, `REJECTED`), `comments` (TEXT, nullable), `reassigned_from_id` (UUID, FK → `policy_approvals.id`, nullable), `reassigned_by` (FK → `users.id`, nullable), `reassigned_at` (TIMESTAMPTZ, nullable), `reassignment_reason` (TEXT, nullable), `activated_at` (TIMESTAMPTZ, nullable), `decided_at` (TIMESTAMPTZ, nullable), `created_at`.
- **Partial Unique Index**: `(policy_version_id, round_number, approver_id) WHERE assignment_status IN ('QUEUED', 'ACTIVE')`.
- **Indexes**: `(policy_version_id, round_number, assignment_status)`, `approver_id`, `decision`.

#### 10. `policy_audience_targets`
- **Purpose**: Publication/schedule-time targeting rules (`ALL_EMPLOYEES` or specific `DEPARTMENT`s).
- **Columns**: `id` (UUID, PK), `policy_version_id` (FK → `policy_versions.id`), `target_type` (ENUM: `ALL_EMPLOYEES`, `DEPARTMENT`), `department_id` (FK → `departments.id`, nullable), `created_at`.
- **Check Constraint**: `(target_type = 'ALL_EMPLOYEES' AND department_id IS NULL) OR (target_type = 'DEPARTMENT' AND department_id IS NOT NULL)`.
- **Indexes**: `policy_version_id`, `department_id`.

#### 11. `policy_audience_members`
- **Purpose**: Immutable snapshot of exact employees targeted when a version is `PUBLISHED`, plus new-hire/reactivation and department-transfer enrollments.
- **Columns**: `id` (UUID, PK), `policy_version_id` (FK → `policy_versions.id`), `user_id` (FK → `users.id`), `department_id_snapshot` (FK → `departments.id`, nullable), `source_type` (ENUM: `PUBLICATION_SNAPSHOT`, `NEW_HIRE_ONBOARDING`, `DEPARTMENT_TRANSFER`), `due_date` (DATE, nullable), `added_at` (TIMESTAMPTZ).
- **Unique Constraints**: `(policy_version_id, user_id)`.
- **Indexes**: `policy_version_id`, `user_id`, `department_id_snapshot`.

#### 12. `policy_acknowledgments`
- **Purpose**: Verifiable compliance proof that an audience member acknowledged a specific `PUBLISHED` version.
- **Columns**: `id` (UUID, PK), `policy_version_id` (UUID), `user_id` (UUID), `acknowledged_at` (TIMESTAMPTZ), `ip_address` (VARCHAR), `user_agent` (VARCHAR, nullable).
- **Unique Constraints**: `(policy_version_id, user_id)`.
- **Composite Foreign Key**: `(policy_version_id, user_id)` → `policy_audience_members(policy_version_id, user_id)`.
- **Indexes**: `user_id`, `acknowledged_at`.

#### 13. `policy_review_reminders`
- **Purpose**: Guarantees idempotency and deduplication for `reviewReminder.job.ts`.
- **Columns**: `id` (UUID, PK), `policy_id` (FK → `policies.id`), `review_cycle_date` (DATE), `reminder_type` (ENUM: `DUE_30_DAYS`, `DUE_7_DAYS`, `OVERDUE_PERIODIC`), `period_key` (VARCHAR — e.g., `2026-12-02:DUE_30_DAYS` or `2026-12-02:OVERDUE_PERIODIC:2026-W49`), `sent_at` (TIMESTAMPTZ).
- **Unique Constraints**: `(policy_id, review_cycle_date, period_key)`.
- **Indexes**: `policy_id`, `sent_at`.

#### 14. `notifications`
- **Columns**: `id` (UUID, PK), `user_id` (FK → `users.id`), `type` (VARCHAR), `title` (VARCHAR), `message` (TEXT), `entity_type` (VARCHAR), `entity_id` (UUID), `is_read` (BOOLEAN, default `false`), `read_at` (TIMESTAMPTZ, nullable), `created_at`.
- **Indexes**: `(user_id, is_read, created_at)`.

#### 15. `audit_logs`
- **Purpose**: Append-only security and compliance log.
- **Columns**: `id` (UUID, PK), `actor_type` (ENUM: `USER`, `SYSTEM_JOB`), `actor_id` (FK → `users.id` `ON DELETE RESTRICT`, nullable for `SYSTEM_JOB`), `actor_email_snapshot` (VARCHAR, nullable), `action` (VARCHAR), `entity_type` (VARCHAR), `entity_id` (UUID), `before_state` (JSONB, nullable), `after_state` (JSONB, nullable), `ip_address` (VARCHAR, nullable), `request_id` (VARCHAR, nullable), `created_at` (TIMESTAMPTZ).
- **Indexes**: `(entity_type, entity_id)`, `actor_id`, `action`, `created_at`.

### 7.3 Prisma-Specific Custom SQL Migrations Required
1. **Partial Unique Indexes**:
   - `UNIQUE (policy_id) WHERE status = 'PUBLISHED'` on `policy_versions`.
   - `UNIQUE (policy_id) WHERE status = 'SCHEDULED_PUBLICATION'` on `policy_versions`.
   - `UNIQUE (policy_version_id, round_number, reviewer_id) WHERE assignment_status = 'ACTIVE'` on `policy_reviews`.
   - `UNIQUE (policy_version_id, round_number, approver_id) WHERE assignment_status IN ('QUEUED', 'ACTIVE')` on `policy_approvals`.
2. **Check Constraints**: `policy_audience_targets` target/department rule; `policy_versions` numeric, date-order, and waiver-reason checks; `policies.review_frequency_months > 0`; `documents.size_bytes > 0`.
3. **Append-Only Audit Trigger**: `BEFORE UPDATE OR DELETE ON audit_logs` trigger raising an exception, plus `REVOKE UPDATE, DELETE ON audit_logs` for the non-owner runtime DB role.

---

## 8. Entity Relationship Diagram

```mermaid
erDiagram
    departments ||--o{ users : "employs"
    departments ||--o{ policies : "owns"
    departments ||--o{ policy_audience_targets : "targeted_by"
    departments ||--o{ policy_audience_members : "snapshot_dept"

    users ||--o{ user_roles : "has"
    roles ||--o{ user_roles : "assigned_to"
    roles ||--o{ role_permissions : "grants"
    permissions ||--o{ role_permissions : "granted_by"
    users ||--o{ refresh_tokens : "holds"

    policy_categories ||--o{ policies : "classifies"
    users ||--o{ policies : "owns"

    policies ||--o{ policy_versions : "has_versions"
    policies ||--o{ policy_review_reminders : "reminded_by"
    policy_versions ||--o{ policy_version_documents : "attaches"
    documents ||--o{ policy_version_documents : "attached_in"
    users ||--o{ documents : "uploads"

    policy_versions ||--o{ policy_reviews : "reviewed_in"
    users ||--o{ policy_reviews : "reviews"

    policy_versions ||--o{ policy_approvals : "approved_in"
    users ||--o{ policy_approvals : "approves"

    policy_versions ||--o{ policy_audience_targets : "defines_targets"
    policy_versions ||--o{ policy_audience_members : "snapshots_audience"
    users ||--o{ policy_audience_members : "targeted_user"

    policy_audience_members ||--o| policy_acknowledgments : "acknowledged_by"

    users ||--o{ notifications : "receives"
    users ||--o{ audit_logs : "performs"
```

---

## 9. Policy Lifecycle

1. **Drafting (`DRAFT`)**: Owner creates policy + v1 (or `vN+1` when no version is in `DRAFT`, `IN_REVIEW`, `REVISION_REQUIRED`, `PENDING_APPROVAL`, `APPROVED`, or `SCHEDULED_PUBLICATION`). Content and attachments are editable.
2. **Review (`IN_REVIEW`)**: Owner submits `reviewerIds` and `approverIds` (disjoint sets; SoD checked). `review_round` increments; content & attachments lock. `policy_reviews` are created as `ACTIVE`; `policy_approvals` are created as `QUEUED`.
3. **Revision (`REVISION_REQUIRED`)**: Triggered if any active Reviewer requests changes or any active Approver rejects. All remaining `PENDING` (`ACTIVE` and `QUEUED`) review and approval assignments in the current round are atomically marked `CANCELLED`, while completed decisions remain preserved. Content & attachments unlock.
4. **Approval (`PENDING_APPROVAL` → `APPROVED`)**: Entered automatically when all active Reviewers in the current round approve (provided ≥1 `ACTIVE` reviewer exists); `QUEUED` `policy_approvals` in that round flip to `ACTIVE` (`activated_at = now()`). Moves to `APPROVED` when all active Approvers approve (provided ≥1 `ACTIVE` approver exists).
5. **Publication (`SCHEDULED_PUBLICATION` or `PUBLISHED`)**:
   - `effective_date` must be `>= org_today`.
   - `GOVERNANCE_ADMIN` may optionally set `requiresAcknowledgment: false` with a mandatory `acknowledgmentWaiverReason` (logged to `audit_logs`).
   - If `effective_date == org_today`: Immediately transitions to `PUBLISHED`, marking any prior `PUBLISHED` version `SUPERSEDED`, snapshotting `policy_audience_members` (`due_date = org_today + acknowledgment_due_days` when required), and setting `policies.next_review_date = effective_date + review_frequency_months`.
   - If `effective_date > org_today`: Transitions to `SCHEDULED_PUBLICATION` with `policy_audience_targets` saved. **The current `PUBLISHED` version remains active** until `scheduledPublication.job.ts` executes the atomic cutover on `effective_date`.
6. **Audience Updates, Waivers & Visibility**:
   - `PUBLIC_INTERNAL`: Visible to all active `EMPLOYEE`s once `PUBLISHED`.
   - `RESTRICTED_DEPARTMENT`: Visible only to `GOVERNANCE_ADMIN`, `AUDITOR`, `owner_id`, assigned reviewers/approvers, `owning_department_id` members, and `policy_audience_members`.
   - New hires, reactivated users, and department transfers are enrolled into `policy_audience_members` (`due_date = org_today + acknowledgment_due_days`) for matching `PUBLISHED` policies without altering existing snapshots.
   - When a minor-edit version is published with `requires_acknowledgment = false`, historical `policy_acknowledgments` on prior versions remain untouched; employees are not asked to re-acknowledge, and compliance reporting preserves prior-version compliance separately from waived versions.
7. **Archival (`ARCHIVED`)**: `GOVERNANCE_ADMIN` can archive a policy from any non-terminal state, closing all `PENDING` (`ACTIVE`/`QUEUED`) review/approval rows as `CANCELLED`.

---

## 10. State Transition Matrix

All transitions run inside `prisma.$transaction` with `SELECT ... FOR UPDATE` on `policy_versions` (and `policies` on publish/schedule/archive).

| Current State | Target State | Allowed Actor | Guard Conditions & Atomic Side Effects |
| :--- | :--- | :--- | :--- |
| *(New)* | `DRAFT` | `POLICY_OWNER`, `GOVERNANCE_ADMIN` | No in-flight version (`DRAFT`..`SCHEDULED_PUBLICATION`) exists. Creates `v1` or `vN+1` (`version_label = "${n}.0"`). |
| `DRAFT` | `IN_REVIEW` | `POLICY_OWNER` (owner), `GOVERNANCE_ADMIN` | Has title, content/doc, ≥1 Reviewer (`REVIEWER`), ≥1 Approver (`APPROVER`), disjoint sets & SoD valid. `review_round = 1`. Creates `ACTIVE` reviews & `QUEUED` approvals. |
| `REVISION_REQUIRED` | `IN_REVIEW` | `POLICY_OWNER` (owner), `GOVERNANCE_ADMIN` | Increments `review_round`, locks edits, validates disjointness & SoD (including vs prior rounds of same version), creates fresh `ACTIVE` reviews & `QUEUED` approvals. |
| `IN_REVIEW` | `REVISION_REQUIRED` | Active `REVIEWER` | Mandatory comments (`CHANGES_REQUESTED`). Atomically marks **all remaining `PENDING` (`ACTIVE` & `QUEUED`) reviews and approvals in current round** as `CANCELLED`; preserves completed decisions; unlocks edits. |
| `IN_REVIEW` | `PENDING_APPROVAL` | System (last `REVIEWER` `APPROVED`) | ≥1 `ACTIVE` reviewer & all `ACTIVE` reviewers in round are `APPROVED`. Activates `QUEUED` approvals in round → `ACTIVE` (`activated_at = now()`). |
| `PENDING_APPROVAL` | `REVISION_REQUIRED` | Active `APPROVER` | Mandatory comments (`REJECTED`). Atomically marks **all remaining `PENDING` (`ACTIVE`) approvals in current round** as `CANCELLED`; preserves completed decisions; unlocks edits. |
| `PENDING_APPROVAL` | `APPROVED` | System (last `APPROVER` `APPROVED`) | ≥1 `ACTIVE` approver & all `ACTIVE` approvers in round are `APPROVED`. |
| `APPROVED` | `PUBLISHED` | `GOVERNANCE_ADMIN` | `effective_date == org_today`. Locks `policies`, prior `PUBLISHED` → `SUPERSEDED`, sets `PUBLISHED`, snapshots `policy_audience_members`, sets `next_review_date`. |
| `APPROVED` | `SCHEDULED_PUBLICATION` | `GOVERNANCE_ADMIN` | `effective_date > org_today`. Saves `policy_audience_targets`, sets `scheduled_by`/`scheduled_at`. Prior `PUBLISHED` version stays active. |
| `SCHEDULED_PUBLICATION` | `PUBLISHED` | System (`scheduledPublication.job`) | `effective_date <= org_today`. Locks `policies`, prior `PUBLISHED` → `SUPERSEDED`, sets `PUBLISHED`, snapshots `policy_audience_members`, sets `next_review_date`. |
| `SCHEDULED_PUBLICATION` | `APPROVED` | `GOVERNANCE_ADMIN` | `cancel-schedule`: clears `policy_audience_targets`, `effective_date`, `expiry_date`, `scheduled_by`, `scheduled_at`. |
| Any non-terminal state | `ARCHIVED` | `GOVERNANCE_ADMIN` | Mandatory `archive_reason`. Sets `policies.is_archived = true`, non-terminal versions → `ARCHIVED`, all `PENDING` (`ACTIVE`/`QUEUED`) reviews/approvals → `CANCELLED`. |

---

## 11. REST API Specification

Base prefix: `/api/v1`. Protected endpoints require `Authorization: Bearer <accessToken>`.

- **Auth & Users**:
  - `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`, `GET /auth/me`, `PATCH /auth/change-password`
  - `GET /users`, `POST /users` (auto-assigns `EMPLOYEE`, validates active `departmentId`, enrolls into matching `PUBLISHED` policies with `due_date = org_today + acknowledgment_due_days`)
  - `PATCH /users/:id` (deactivation revokes tokens & cancels `PENDING` `ACTIVE`/`QUEUED` assignments with admin notification; reactivation & department change enroll into matching `PUBLISHED` policies without mutating historical snapshots)
  - `PUT /users/:id/roles` (rejects removing `EMPLOYEE`), `GET /roles`
- **Organization**: `GET/POST/PATCH /departments`, `GET/POST/PATCH /categories` (inactive departments/categories cannot be assigned to new users/policies)
- **Policies & Versions**:
  - `GET /policies`, `POST /policies`, `GET /policies/:id`, `GET /policies/:id/versions`, `POST /policies/:id/versions`
  - `GET /policy-versions/:versionId`, `PATCH /policy-versions/:versionId` (`DRAFT`/`REVISION_REQUIRED` only; rejects `status` and `requiresAcknowledgment: false`)
- **Documents**:
  - `POST /documents` (PDF/DOCX magic-byte check, max 10 MB)
  - `POST /policy-versions/:versionId/documents` (`DRAFT`/`REVISION_REQUIRED` only; requires `document.uploaded_by === req.user.id` or `GOVERNANCE_ADMIN`)
  - `DELETE /policy-versions/:versionId/documents/:documentId` (`DRAFT`/`REVISION_REQUIRED` only)
  - `GET /documents/:id/download` (enforces visibility & audience access)
- **Workflow**:
  - `POST /policy-versions/:versionId/submit-review`
  - `POST /policy-versions/:versionId/reviews`, `POST /policy-versions/:versionId/reviews/:reviewId/reassign`
  - `POST /policy-versions/:versionId/approvals`, `POST /policy-versions/:versionId/approvals/:approvalId/reassign`
  - `POST /policy-versions/:versionId/publish` (`{ effectiveDate, expiryDate?, audienceTargets, requiresAcknowledgment?, acknowledgmentWaiverReason? }`), `POST /policy-versions/:versionId/cancel-schedule`
  - `POST /policies/:id/archive`
- **Compliance, Notifications, Audit & Reports**:
  - `POST /policy-versions/:versionId/acknowledge` (`PUBLISHED` + member of `policy_audience_members` + `requires_acknowledgment = true`; returns `409 Conflict` if waived)
  - `GET /acknowledgments/my-pending` (excludes `requires_acknowledgment = false`)
  - `GET /policy-versions/:versionId/acknowledgments`
  - `GET /notifications`, `PATCH /notifications/:id/read`
  - `GET /audit-logs`, `GET /reports/compliance` (excludes waived versions from required denominator; lists them separately as waived/not required)

### Strict Reassignment & Deactivation Rules
- Reassignment is allowed when `decision = 'PENDING'` and either `assignment_status IN ('ACTIVE', 'QUEUED')` or `assignment_status = 'CANCELLED'` due to user deactivation (while the version remains `IN_REVIEW` or `PENDING_APPROVAL`). Completed decisions (`APPROVED`, `CHANGES_REQUESTED`, `REJECTED`) cannot be reassigned.
- New assignee must be `is_active = true`, hold the target role (`REVIEWER` or `APPROVER`), pass Separation of Duties (`!== owner_id`, `!== created_by`, and has not reviewed/approved the same `policy_version_id` in the opposite role), and not already hold an `ACTIVE`/`QUEUED` assignment in the same round.
- Old row becomes `REASSIGNED` with `reassigned_by`, `reassigned_at`, and mandatory `reassignment_reason`; new row links `reassigned_from_id` (`ACTIVE` or `QUEUED` matching current stage).

---

## 12. Security Architecture

1. **Bootstrap First `SUPER_ADMIN`**: `prisma/seed.ts` creates the initial `SUPER_ADMIN` only when no `SUPER_ADMIN` exists, reading `BOOTSTRAP_ADMIN_EMAIL` / `BOOTSTRAP_ADMIN_PASSWORD` from env (or generating a one-time secret printed once to stdout) with `must_change_password = true` enforced before any other API access.
2. **Refresh Token Rotation & Reuse Detection**: Token families (`token_family_id`) revoke the entire family and emit `REFRESH_TOKEN_REUSE_DETECTED` if a revoked token is re-presented.
3. **Immediate Deactivation & Password-Change Revocation**: Both actions revoke all active `refresh_tokens`; `authenticate` verifies `users.is_active` so deactivated users are blocked immediately.
4. **Anti-Tampering & SoD**: `req.user.id` is read solely from the verified JWT; `status` is never writable via `PATCH`; SoD and Reviewer/Approver disjointness are enforced on submission and reassignment.
5. **Document Security & Two-Phase Orphan Cleanup**: Magic-byte validation, UUID storage keys outside web root, uploader ownership check on attach, per-download access checks, and DB-first orphan cleanup (`DELETE ... WHERE NOT EXISTS ... RETURNING storage_key` before storage deletion).
6. **Audit Log Immutability**: PostgreSQL trigger + revoked `UPDATE`/`DELETE` privileges on a dedicated non-owner runtime DB role; secret redaction on `before_state`/`after_state`.

---

## 13. Background Jobs

1. **`scheduledPublication.job.ts`**: Runs every 15 minutes; queries `SCHEDULED_PUBLICATION` versions where `effective_date <= org_today` and processes **each version in its own isolated transaction** (`SYSTEM_JOB`), logging errors and alerting `GOVERNANCE_ADMIN` on individual failure without aborting the batch.
2. **`reviewReminder.job.ts`**: Runs daily; queries `policies WHERE is_archived = false AND next_review_date IS NOT NULL` that have a `PUBLISHED` version and no newer in-flight version. Inserts into `policy_review_reminders` (`ON CONFLICT DO NOTHING`) for `DUE_30_DAYS`, `DUE_7_DAYS`, and `OVERDUE_PERIODIC` (throttled via `OVERDUE_REMINDER_INTERVAL_DAYS`, default `7`) before creating notifications, guaranteeing idempotency across retries and repeated runs.
3. **`orphanDocumentCleanup.job.ts`**: Runs daily; atomically deletes unlinked `documents` older than 24 hours (`NOT EXISTS` in `policy_version_documents`) and then deletes the corresponding storage objects.

---

## 14. Testing Strategy

- **Unit Tests (Vitest)**: State-transition guards, SoD & Reviewer/Approver disjointness checks, `org_today` date comparisons, reassignment validation, Zod schemas.
- **Database Integrity Tests**: Partial unique indexes (`PUBLISHED`, `SCHEDULED_PUBLICATION`, active/queued assignments), `audit_logs` immutability trigger, composite FK on `policy_acknowledgments`, `policy_review_reminders` uniqueness, waiver-reason check constraint.
- **Auth & Security Tests (Supertest)**: Refresh-token reuse family revocation, `must_change_password` enforcement, baseline `EMPLOYEE` role protection, deactivated user rejection, `AUDITOR` write rejection, spoofed file extension rejection, cross-owner document attach rejection.
- **Workflow, Job & Concurrency Tests**:
  - `REVISION_REQUIRED` cancelling all remaining `ACTIVE` & `QUEUED` assignments in the round while preserving completed decisions and clearing inboxes.
  - User deactivation cancelling `ACTIVE`/`QUEUED` pending assignments, blocking auto-advance when 0 active assignees remain, and explicit admin reassignment.
  - `requires_acknowledgment = false` (waiver): `GOVERNANCE_ADMIN`-only enforcement, mandatory reason, audit log, `409` on `acknowledge`, exclusion from `my-pending` and compliance denominator.
  - `reviewReminder.job`: archived policy exclusion, retry/repeated-run idempotency, and overdue throttling.
  - `scheduledPublication.job`: isolated per-version transactions, `v1` staying `PUBLISHED` until `effective_date`, and `cancel-schedule` cleanup.
  - Parallel `publish` / `approve` serialization (`409 Conflict`).

---

## 15. Implementation Roadmap

1. **Step 1 — Foundation**: Express + TypeScript, Zod env config (`ORG_TIMEZONE`, `OVERDUE_REMINDER_INTERVAL_DAYS`), Pino, Helmet/CORS, error handler, `/health`.
2. **Step 2 — Database & Custom Migrations**: `schema.prisma`, custom SQL migrations (partial unique indexes, checks, audit trigger, least-privilege DB role setup), `seed.ts` (roles, permissions, bootstrap `SUPER_ADMIN`).
3. **Step 3 — Auth & RBAC**: Login, refresh rotation + reuse detection, logout, `must_change_password`, `authenticate` & `requirePermission`.
4. **Step 4 — Org, Users & Audit**: `audit`, `users` (onboarding, reactivation, deactivation assignment cancellation, transfer hooks), `roles` (protected `EMPLOYEE`), `departments`, `categories`.
5. **Step 5 — Policies, Versions & Documents**: `policies`, `policy_versions`, `documents`, `policy_version_documents`, secure download.
6. **Step 6 — Workflow Engine**: `submit-review` (`QUEUED` approvers, disjointness), `reviews`, `approvals`, reassignment, immediate/scheduled `publish` (with waiver), `cancel-schedule`, `archive`, `notifications`.
7. **Step 7 — Acknowledgments & Reports**: `acknowledge` (waiver guard), `my-pending`, `reports/compliance`.
8. **Step 8 — Background Jobs**: `scheduledPublication`, `reviewReminder` (with `policy_review_reminders` deduplication), `orphanDocumentCleanup`.
9. **Step 9 — Full Test Suite & API Docs**: Unit, DB, concurrency, security, and E2E workflow tests.

---

## 16. Resolved Decisions & Assumptions

- **Assumptions**: Single-tenant deployment; `ORG_TIMEZONE` governs all `DATE` cutovers; local disk storage behind a storage abstraction for MVP.
- **Approved Business Decisions**:
  1. **Reviewer/Approver Overlap**: Users may hold both roles globally, but the same user must never both review and approve the same `policy_version`.
  2. **Deactivated Assignees**: Deactivation cancels `PENDING` (`ACTIVE`/`QUEUED`) assignments without silent transfer and notifies `GOVERNANCE_ADMIN` for explicit reassignment; completed decisions remain preserved.
  3. **Minor-Edit Acknowledgment Waiver**: Acknowledgment is required by default (`true`); only `GOVERNANCE_ADMIN` may waive it with a mandatory audited reason, excluding the version from `my-pending` and required compliance denominators while preserving historical acknowledgments.

---

Waiting for your review and approval before beginning **Step 1** of implementation.
