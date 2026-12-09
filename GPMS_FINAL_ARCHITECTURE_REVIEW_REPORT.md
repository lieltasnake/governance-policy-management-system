# GPMS_FINAL_ARCHITECTURE_REVIEW_REPORT.md

**Reviewed Document**: `GPMS_FINAL_BACKEND_ARCHITECTURE_AND_DATABASE_DESIGN.md`  
**Reviewer Role**: Principal Backend Architect & Senior PostgreSQL Database Engineer  
**Review Scope**: Architecture, Database Schema, Constraints, ERD, Workflow State Machine, REST APIs, Background Jobs, Security, and Testing Strategy  

---

## 1. Executive Summary of Review

The architecture in `GPMS_FINAL_BACKEND_ARCHITECTURE_AND_DATABASE_DESIGN.md` is well-structured, cohesive, and demonstrates strong PostgreSQL and backend engineering fundamentals. Eliminating the circular foreign key on `policies`, introducing `SCHEDULED_PUBLICATION`, adding `policy_audience_members` with a composite foreign key to `policy_acknowledgments`, and enforcing append-only `audit_logs` via database triggers are all sound production patterns.

However, an independent line-by-line review identified **0 CRITICAL**, **3 HIGH**, **6 MEDIUM**, and **3 LOW** issues that should be resolved in the design document before starting Step 1 of implementation.

---

## 2. Verification Against the 7 Required Corrections

1. **Future-Effective Publication (`SCHEDULED_PUBLICATION`)**: **Verified (with minor gaps)**. `SCHEDULED_PUBLICATION`, the partial unique index, `scheduledPublication.job.ts`, and `cancel-schedule` are defined. Gaps exist around `cancel-schedule` field cleanup, backdated `effective_date` validation, and per-item failure isolation in the job.
2. **Complete Archive Workflow**: **Verified**. `ARCHIVED` is reachable from all non-terminal states, closing pending `ACTIVE`/`QUEUED` reviews and approvals as `CANCELLED`.
3. **Strict Reassignment Rules**: **Verified**. Reassignment is restricted to `PENDING` (`ACTIVE`/`QUEUED`) rows, validates role and Separation of Duties, preserves `REASSIGNED` rows, and uses partial unique indexes to allow reassigning back if needed.
4. **Immutable Audience Snapshots & Transfers**: **Verified (with minor gaps)**. `policy_audience_members` snapshots, new-hire onboarding, department transfers, and `PUBLIC_INTERNAL` vs `RESTRICTED_DEPARTMENT` visibility are covered. Reactivation (`is_active: false -> true`) and `due_date` calculation for post-publication enrollments need explicit mention.
5. **Document Immutability & Orphan Cleanup**: **Verified (with minor gaps)**. `policy_version_documents` restricts edits to `DRAFT`/`REVISION_REQUIRED` and `orphanDocumentCleanup.job.ts` uses a 24h grace period. Two-phase deletion ordering and uploader ownership check on attach should be specified.
6. **Audit FK, Baseline `EMPLOYEE`, Permissions, Visibility, Timezone, Review Date, Bootstrap Admin**: **Verified (with minor gaps)**. All 7 sub-items are addressed; `reviewReminder.job.ts` needs deduplication, and `audit_logs` DB role separation (runtime role != migration owner) should be noted.
7. **Approver Pre-Storage & Activation**: **Verified**. Approvers are stored as `QUEUED` at `submit-review` and activated to `ACTIVE` upon `IN_REVIEW -> PENDING_APPROVAL`.

---

## 3. Detailed Findings

### HIGH-01: Unvoted `ACTIVE` Reviewers/Approvers Not Cancelled on `REVISION_REQUIRED`
- **Severity**: `HIGH`
- **Exact Document Section**: Section 10 (State Transition Matrix, lines 323 & 325)
- **Explanation**: When a version transitions `IN_REVIEW -> REVISION_REQUIRED` (because Reviewer 1 submitted `CHANGES_REQUESTED`), line 323 specifies marking `QUEUED` approvals as `CANCELLED`, **but does not mark other `ACTIVE` + `PENDING` reviewers in that same round as `CANCELLED`**. Similarly, in `PENDING_APPROVAL -> REVISION_REQUIRED` (line 325), if Approver 1 rejects while Approver 2 is still `ACTIVE` + `PENDING`, Approver 2's assignment remains `ACTIVE` and `PENDING` indefinitely. This leaves phantom pending tasks in other reviewers'/approvers' inboxes.
- **Recommended Correction**: Explicitly state in Section 10 (lines 323 and 325) that transitioning to `REVISION_REQUIRED` marks **all** remaining `PENDING` (`ACTIVE` and `QUEUED`) `policy_reviews` and `policy_approvals` rows for the current `round_number` as `assignment_status = 'CANCELLED'`.

### HIGH-02: `reviewReminder.job.ts` Will Spam Daily Overdue Notifications
- **Severity**: `HIGH`
- **Exact Document Section**: Section 13 (Background Jobs, line 383)
- **Explanation**: Line 383 states `reviewReminder.job.ts` runs daily and notifies `owner_id` and `GOVERNANCE_ADMIN` "at 30 days, 7 days, and **on/after** `policies.next_review_date`". Because there is no reminder-tracking column or deduplication rule, once a policy passes `next_review_date` it will send duplicate notifications every single day. Additionally, the rule does not explicitly filter out `is_archived = true` policies.
- **Recommended Correction**: Filter `WHERE is_archived = false AND next_review_date IS NOT NULL`, and add a deduplication mechanism (e.g., `last_review_reminder_type` / `last_review_reminder_sent_at` on `policies`, or checking existing notifications) so 30-day, 7-day, and overdue reminders fire once per threshold (or at a bounded weekly cadence when overdue).

### HIGH-03: Undefined Behavior for `requires_acknowledgment = false`
- **Severity**: `HIGH`
- **Exact Document Section**: Section 7.2 #6 (line 196), Section 11 (lines 357–358), Section 16 (line 417)
- **Explanation**: `policy_versions.requires_acknowledgment` (default `true`) is defined in the schema and mentioned in Section 16, but the workflow, API, and compliance rules do not define what happens when it is `false`:
  1. Who can set it (`POLICY_OWNER` in `DRAFT` or `GOVERNANCE_ADMIN` at `publish`)?
  2. Are `policy_audience_members` still created for `RESTRICTED_DEPARTMENT` access?
  3. Should `POST /policy-versions/:versionId/acknowledge`, `GET /acknowledgments/my-pending`, and `GET /reports/compliance` exclude or reject versions where `requires_acknowledgment = false`?
- **Recommended Correction**: Specify that `requires_acknowledgment` is set on `policy_versions` (editable in `DRAFT`/`REVISION_REQUIRED` or overridable by `GOVERNANCE_ADMIN` at `publish`), `policy_audience_members` is still populated for visibility, and `my-pending` / `compliance` / `acknowledge` enforce `requires_acknowledgment = true` (returning `409 Conflict` if someone attempts to acknowledge a version that does not require it).

---

### MEDIUM-01: `cancel-schedule` Does Not Specify Cleanup of Schedule Metadata & Targets
- **Severity**: `MEDIUM`
- **Exact Document Section**: Section 10 (line 330), Section 11 (line 354)
- **Explanation**: Transitioning `SCHEDULED_PUBLICATION -> APPROVED` via `POST /policy-versions/:versionId/cancel-schedule` does not state whether `policy_audience_targets`, `effective_date`, `expiry_date`, `scheduled_by`, and `scheduled_at` are cleared. Leaving stale `policy_audience_targets` rows on an `APPROVED` version could cause conflicts or stale targets if re-published later.
- **Recommended Correction**: Specify that `cancel-schedule` deletes `policy_audience_targets` for that `policy_version_id` and resets `effective_date`, `expiry_date`, `scheduled_by`, and `scheduled_at` to `NULL` inside the transaction.

### MEDIUM-02: `scheduledPublication.job.ts` Error Isolation & Past `effective_date` Validation
- **Severity**: `MEDIUM`
- **Exact Document Section**: Section 10 (lines 327–329), Section 13 (line 382)
- **Explanation**:
  1. Section 13 does not state whether `scheduledPublication.job.ts` processes each due version in an isolated transaction so one failure does not roll back other due publications.
  2. Section 10 does not state whether `POST /publish` allows backdating `effective_date < org_today` or requires `effective_date >= org_today` (and `expiry_date > org_today` if provided).
- **Recommended Correction**: Specify that `scheduledPublication.job.ts` processes each `SCHEDULED_PUBLICATION` version in its own transaction, logging failures and alerting `GOVERNANCE_ADMIN` without aborting the batch. Clarify whether `effective_date < org_today` is rejected (`400 Bad Request`) or permitted for historical backfills.

### MEDIUM-03: Reactivated Users & `due_date` Calculation for Post-Publication Enrollments
- **Severity**: `MEDIUM`
- **Exact Document Section**: Section 9 (line 309), Section 11 (line 341)
- **Explanation**: Section 11 covers `NEW_HIRE_ONBOARDING` on `POST /users` and `DEPARTMENT_TRANSFER` on `PATCH /users/:id`, but omits:
  1. What `due_date` is assigned (`org_today + policy_version.acknowledgment_due_days`).
  2. What happens when a previously deactivated user is reactivated (`is_active: false -> true`)—they may have missed `PUBLISHED` policies while inactive.
- **Recommended Correction**: State that post-publication enrollments set `due_date = org_today + acknowledgment_due_days`, and reactivating a user (`is_active: false -> true`) runs the same `NEW_HIRE_ONBOARDING` enrollment check (`ON CONFLICT DO NOTHING` on `(policy_version_id, user_id)`).

### MEDIUM-04: Two-Phase Orphan Document Cleanup & Attachment Ownership Check
- **Severity**: `MEDIUM`
- **Exact Document Section**: Section 11 (line 348), Section 13 (line 384)
- **Explanation**:
  1. `orphanDocumentCleanup.job.ts` does not specify deletion ordering. If it deletes from disk before deleting from PostgreSQL (or without re-checking `policy_version_documents` in a transaction), a concurrent `POST /policy-versions/:id/documents` could attach a deleted file.
  2. `POST /policy-versions/:versionId/documents` does not specify verifying that `documents.uploaded_by === req.user.id` (unless `GOVERNANCE_ADMIN`), preventing one owner from attaching another user's unattached `documentId`.
- **Recommended Correction**: In `orphanDocumentCleanup.job.ts`, atomically `DELETE FROM documents WHERE id = $1 AND created_at < now() - interval '24 hours' AND NOT EXISTS (SELECT 1 FROM policy_version_documents WHERE document_id = $1) RETURNING storage_key` first, then delete the file from storage. In `POST /policy-versions/:versionId/documents`, enforce `document.uploaded_by === req.user.id` or `GOVERNANCE_ADMIN`.

### MEDIUM-05: `audit_logs` PostgreSQL Role Separation Not Explicitly Stated
- **Severity**: `MEDIUM`
- **Exact Document Section**: Section 7.3 #3 (line 252), Section 12 #6 (line 376)
- **Explanation**: `REVOKE UPDATE, DELETE ON audit_logs` only blocks mutations if the application connects as a non-owner/non-superuser PostgreSQL role. If the app connects with the same role that runs Prisma migrations (the table owner), `REVOKE` has no effect (though the `BEFORE UPDATE OR DELETE` trigger still blocks normal `UPDATE`/`DELETE` statements).
- **Recommended Correction**: Document that production deployments must use a separate least-privilege runtime DB role (non-owner, non-superuser) for `DATABASE_URL` while reserving the owner role for migrations.

### MEDIUM-06: Inactive Department / Category Guard Missing
- **Severity**: `MEDIUM`
- **Exact Document Section**: Section 7.2 #4 (lines 185–186), Section 11 (lines 342, 344)
- **Explanation**: `departments` and `policy_categories` have `is_active` flags, but there is no rule preventing `POST /users` or `POST /policies` from referencing an inactive department or category, nor defining what happens to existing `PUBLISHED` policies if a category/department is deactivated.
- **Recommended Correction**: Specify that creating/updating users or policies cannot reference an `is_active = false` department or category (`409 Conflict`), while existing historical/published records remain intact.

---

### LOW-01: `POST /policies` & `POST /policy-versions` `version_label` Generation Rule
- **Severity**: `LOW`
- **Exact Document Section**: Section 7.2 #6 (line 196)
- **Explanation**: `policy_versions` has both `version_number` (`1, 2, 3...`) and `version_label` (e.g., `1.0`, `2.0`), but it is not stated whether `version_label` is system-derived (`${version_number}.0`) or user-supplied.
- **Recommended Correction**: Clarify that `version_label` is system-generated as `${version_number}.0` for MVP to avoid ambiguity.

### LOW-02: Missing `policy:read_own` / Resource-Scoped Read Documentation in Section 2.2
- **Severity**: `LOW`
- **Exact Document Section**: Section 2.2 (lines 36–56)
- **Explanation**: Section 2.2 lists `policy:read_all` (`GOVERNANCE_ADMIN`, `AUDITOR`), but does not list a baseline read permission for `POLICY_OWNER`, `REVIEWER`, `APPROVER`, or `EMPLOYEE` (who read via resource-scoped queries). While fine in code, listing `policy:read` (resource-scoped) in the permission table makes the RBAC matrix complete.
- **Recommended Correction**: Add `policy:read` (resource-scoped) to Section 2.2 for `EMPLOYEE`, `POLICY_OWNER`, `REVIEWER`, and `APPROVER`.

### LOW-03: Unresolved Business Decisions in Section 16 Need Recommended Defaults
- **Severity**: `LOW`
- **Exact Document Section**: Section 16 (lines 414–417)
- **Explanation**: The 3 unresolved business decisions are clearly listed, which is good, but they do not state recommended defaults in the final document (unlike the earlier draft).
- **Recommended Correction**: Keep the 3 items as open questions requiring user sign-off, with explicit recommended defaults:
  1. **Reviewer/Approver Overlap**: Disallow overlap in the same round (strictly disjoint Reviewer and Approver sets) for stronger governance.
  2. **Deactivated Assignee Handling**: Auto-notify `GOVERNANCE_ADMIN` to reassign rather than blocking user offboarding/deactivation.
  3. **Minor-Edit Re-Acknowledgment**: Keep `requires_acknowledgment` (default `true`, configurable to `false` by `GOVERNANCE_ADMIN`).

---

## 4. Verification Checklist of the 7 Required Corrections

| # | Correction Area | Status | Notes |
| :- | :--- | :--- | :--- |
| 1 | Future-effective publication (`SCHEDULED_PUBLICATION`, constraints, job, transactions, matrix) | **PASS (with MEDIUM-01, MEDIUM-02)** | Core mechanism & partial index are solid; clarify `cancel-schedule` cleanup & job error isolation. |
| 2 | Archive workflow for all non-terminal states & closing assignments | **PASS (with HIGH-01)** | Archive itself is complete; `REVISION_REQUIRED` needs the same `ACTIVE` assignment cancellation rule. |
| 3 | Strict reviewer/approver reassignment rules | **PASS** | Role, SoD, `PENDING`-only, `REASSIGNED` history, and partial unique indexes are well designed. |
| 4 | Immutable audience snapshots, new hires, transfers, access restrictions | **PASS (with MEDIUM-03)** | `policy_audience_members` + composite FK is strong; add reactivation & `due_date` rule. |
| 5 | Document attachment immutability & safe orphan cleanup | **PASS (with MEDIUM-04)** | Immutability in `DRAFT`/`REVISION_REQUIRED` is solid; specify DB-first delete & uploader check. |
| 6 | Audit FK, baseline `EMPLOYEE`, permissions, visibility, timezone, review date, bootstrap admin | **PASS (with HIGH-02, MEDIUM-05, LOW-02)** | All addressed; add reminder deduplication & DB role separation. |
| 7 | Approver assignments stored (`QUEUED`) & activated (`ACTIVE`) | **PASS** | Cleanly modeled in `policy_approvals` and Section 10. |

---

## 5. Overall Assessment & Recommendation

- **Overall Assessment**: The architecture and database design are **technically sound and well-engineered** for a production-oriented Modular Monolith. All major structural risks (circular FKs, future-effective publication gaps, multi-round history loss, audit tampering, and refresh-token reuse) have been properly addressed.
- **Remaining Blockers Before Step 1**:
  1. Resolve **HIGH-01** (`REVISION_REQUIRED` cancelling other `ACTIVE` + `PENDING` reviewers/approvers in the round).
  2. Resolve **HIGH-02** (`reviewReminder.job.ts` deduplication and `is_archived = false` filter).
  3. Resolve **HIGH-03** (`requires_acknowledgment = false` behavior across `acknowledge`, `my-pending`, and `compliance`).
  4. Confirm the **3 Open Business Decisions** in Section 16.
- **Final Recommendation**: **CHANGES REQUIRED** (minor targeted updates to `GPMS_FINAL_BACKEND_ARCHITECTURE_AND_DATABASE_DESIGN.md` to close the 3 HIGH findings and 6 MEDIUM clarifications before beginning Step 1).
