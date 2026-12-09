import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

describe('Initial PostgreSQL migration SQL invariants', () => {
  const migrationPath = path.resolve(
    __dirname,
    '../../prisma/migrations/0001_init/migration.sql',
  );
  const sql = fs.readFileSync(migrationPath, 'utf8');

  it('includes all four partial unique indexes required by the architecture', () => {
    expect(sql).toContain('uq_policy_versions_single_published');
    expect(sql).toContain('WHERE "status" = \'PUBLISHED\'');

    expect(sql).toContain('uq_policy_versions_single_scheduled');
    expect(sql).toContain('WHERE "status" = \'SCHEDULED_PUBLICATION\'');

    expect(sql).toContain('uq_policy_reviews_active_per_round');
    expect(sql).toContain('WHERE "assignment_status" = \'ACTIVE\'');

    expect(sql).toContain('uq_policy_approvals_queued_or_active_per_round');
    expect(sql).toContain('WHERE "assignment_status" IN (\'QUEUED\', \'ACTIVE\')');
  });

  it('includes all required CHECK constraints', () => {
    expect(sql).toContain('chk_policies_review_frequency_positive');
    expect(sql).toContain('chk_policy_versions_version_number_min');
    expect(sql).toContain('chk_policy_versions_review_round_min');
    expect(sql).toContain('chk_policy_versions_ack_due_days_min');
    expect(sql).toContain('chk_policy_versions_date_order');
    expect(sql).toContain('chk_policy_versions_waiver_reason');
    expect(sql).toContain('chk_documents_size_bytes_positive');
    expect(sql).toContain('chk_policy_audience_targets_consistency');
  });

  it('enforces append-only audit_logs trigger and composite FK on policy_acknowledgments', () => {
    expect(sql).toContain('CREATE TRIGGER trg_audit_logs_immutable');
    expect(sql).toContain('BEFORE UPDATE OR DELETE ON "audit_logs"');
    expect(sql).toContain(
      'FOREIGN KEY ("policy_version_id", "user_id") REFERENCES "policy_audience_members"("policy_version_id", "user_id")',
    );
  });
});
