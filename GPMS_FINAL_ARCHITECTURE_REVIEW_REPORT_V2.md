# GPMS_FINAL_ARCHITECTURE_REVIEW_REPORT_V2.md

**Reviewed Document**: `GPMS_FINAL_BACKEND_ARCHITECTURE_AND_DATABASE_DESIGN.md`  
**Previous Report**: `GPMS_FINAL_ARCHITECTURE_REVIEW_REPORT.md`  
**Reviewer Role**: Principal Software Architect & Senior Backend Engineer  

---

## 1. Resolution of Original Findings (V1)

### HIGH Findings
| ID | Finding | Resolution in Final Architecture Document | Status |
| :--- | :--- | :--- | :--- |
| **HIGH-01** | Unvoted `ACTIVE` reviewers/approvers not cancelled on `REVISION_REQUIRED` | Section 10 (lines in `IN_REVIEW -> REVISION_REQUIRED` and `PENDING_APPROVAL -> REVISION_REQUIRED`) and Section 9 #3 now require atomically marking all remaining `PENDING` (`ACTIVE` and `QUEUED`) review and approval assignments in the current `round_number` as `CANCELLED` inside the same transaction, while preserving completed decisions and excluding cancelled rows from pending inboxes. | **RESOLVED** |
| **HIGH-02** | `reviewReminder.job.ts` daily overdue notification spam & missing `is_archived` filter | Added `policy_review_reminders` table (`UNIQUE (policy_id, review_cycle_date, period_key)`) in Section 7.2 #13, updated ERD (Section 8), and updated Section 13 #2 to filter `is_archived = false`, exclude policies with newer in-flight versions, throttle overdue reminders via `OVERDUE_REMINDER_INTERVAL_DAYS`, and use `ON CONFLICT DO NOTHING` for idempotency across retries. | **RESOLVED** |
| **HIGH-03** | Undefined behavior for `requires_acknowledgment = false` | Section 7.2 #6 adds `acknowledgment_waiver_reason`, `acknowledgment_waived_by`, `acknowledgment_waived_at`, and a DB check constraint. Section 9, Section 11, and Section 12 specify `GOVERNANCE_ADMIN`-only waiver with mandatory audited reason, `409 Conflict` on `/acknowledge`, exclusion from `/my-pending`, and exclusion from the required compliance denominator (reported separately as waived) while preserving historical acknowledgments. | **RESOLVED** |

### MEDIUM & LOW Findings
| ID | Finding | Resolution | Status |
| :--- | :--- | :--- | :--- |
| **MEDIUM-01** | `cancel-schedule` cleanup of targets & metadata | Section 10 explicitly clears `policy_audience_targets`, `effective_date`, `expiry_date`, `scheduled_by`, and `scheduled_at` on `cancel-schedule`. | **RESOLVED** |
| **MEDIUM-02** | `scheduledPublication.job.ts` error isolation & backdated `effective_date` | Section 9 #5 requires `effective_date >= org_today`; Section 13 #1 specifies per-version isolated transactions with error logging and `GOVERNANCE_ADMIN` alerting. | **RESOLVED** |
| **MEDIUM-03** | Reactivated users & `due_date` for post-publication enrollments | Section 9 #6 and Section 11 specify `due_date = org_today + acknowledgment_due_days` and enroll reactivated users (`is_active: false -> true`) via `ON CONFLICT DO NOTHING`. | **RESOLVED** |
| **MEDIUM-04** | Two-phase orphan cleanup & uploader ownership check | Section 12 #5 and Section 13 #3 specify atomic DB `DELETE ... WHERE NOT EXISTS` before storage deletion; Section 11 enforces `document.uploaded_by === req.user.id` or `GOVERNANCE_ADMIN` on attach. | **RESOLVED** |
| **MEDIUM-05** | `audit_logs` PostgreSQL runtime role separation | Section 7.1, Section 7.3 #3, and Section 12 #6 require a dedicated least-privilege non-owner runtime DB role for `DATABASE_URL`. | **RESOLVED** |
| **MEDIUM-06** | Inactive department / category guard | Section 11 prohibits assigning `is_active = false` departments or categories to new users or policies. | **RESOLVED** |
| **LOW-01** | `version_label` generation rule | Section 7.2 #6 and Section 10 specify `version_label = "${version_number}.0"`. | **RESOLVED** |
| **LOW-02** | Resource-scoped `policy:read` permission | Section 2.2 includes `policy:read` for `EMPLOYEE`, `POLICY_OWNER`, `REVIEWER`, and `APPROVER`. | **RESOLVED** |
| **LOW-03** | Section 16 open decisions | Section 16 now documents all three approved business decisions. | **RESOLVED** |

---

## 2. Implementation of Approved Section 16 Business Decisions

1. **Reviewer/Approver Overlap**:
   - Users may hold both `REVIEWER` and `APPROVER` roles globally.
   - Section 1.2 #3, Section 10, and Section 11 enforce that the same user cannot both review and approve the same `policy_version` (checked at `submit-review` and during `reassign`, alongside owner/creator Separation of Duties).
2. **Deactivated Assignees**:
   - Section 11 and Section 1.2 #4 specify that deactivating a user cancels all their `PENDING` (`ACTIVE` and `QUEUED`) review/approval assignments (`assignment_status = 'CANCELLED'`), preserves completed decisions, does **not** silently transfer assignments, blocks auto-advancement if zero `ACTIVE` assignees remain, and notifies `GOVERNANCE_ADMIN` (and `owner_id` for reviews) for explicit reassignment.
3. **Minor-Edit Acknowledgment Waiver**:
   - Default `requires_acknowledgment = true`; only `GOVERNANCE_ADMIN` may waive it at `publish` with a mandatory `acknowledgment_waiver_reason` (enforced by DB check constraint and audited).
   - Excluded from `/my-pending` and required compliance denominators; `POST /acknowledge` returns `409 Conflict`; historical `policy_acknowledgments` on prior versions remain untouched and valid.

---

## 3. Remaining MEDIUM or LOW Findings

**None.** All 3 HIGH, 6 MEDIUM, and 3 LOW findings from `GPMS_FINAL_ARCHITECTURE_REVIEW_REPORT.md` have been resolved in `GPMS_FINAL_BACKEND_ARCHITECTURE_AND_DATABASE_DESIGN.md`.

*(Note: As an architecture document, none of these rules are implemented in application code yet; all behavior remains to be built and verified by the automated test suite in Steps 1–9.)*

---

## 4. Final Consistency Checklist

| Area | Verification Result |
| :--- | :--- |
| **Database Schema & Relationships** | **PASS** — 15 table groups, no circular FKs, composite FK from `policy_acknowledgments` to `policy_audience_members`, `policy_review_reminders` added. |
| **ERD** | **PASS** — Matches all schema tables and relationships including `policy_review_reminders`. |
| **Workflow & State Transitions** | **PASS** — All 9 states (`DRAFT`..`ARCHIVED`) have explicit guards, atomic cancellation on `REVISION_REQUIRED` and `ARCHIVED`, and zero-active-assignee safety. |
| **Role & Permission Matrix** | **PASS** — All 7 roles and 20 canonical permission codes align with API endpoints. |
| **REST API & Validation** | **PASS** — Endpoints, Zod/state guards, reassignment rules, and waiver responses (`409 Conflict`) are consistent. |
| **Transactions & Concurrency** | **PASS** — `SELECT ... FOR UPDATE` row locking on `policy_versions` and `policies`; isolated per-version transactions in `scheduledPublication.job.ts`. |
| **Scheduled Jobs & Notifications** | **PASS** — `scheduledPublication`, `reviewReminder` (DB-deduplicated), and `orphanDocumentCleanup` (DB-first) are consistent. |
| **Audit Logging & Security** | **PASS** — Append-only trigger + non-owner DB role, refresh-token reuse detection, `must_change_password`, magic-byte upload checks. |
| **Testing Strategy** | **PASS** — Covers all new rules: `REVISION_REQUIRED` cancellation, deactivation cancellation, waiver endpoints/reports, and job idempotency. |

---

## 5. Final Recommendation

**APPROVE** — `GPMS_FINAL_BACKEND_ARCHITECTURE_AND_DATABASE_DESIGN.md` is internally consistent, complete, and ready to proceed to **Step 1** of implementation upon your authorization.
