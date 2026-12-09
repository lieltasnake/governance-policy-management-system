import { PrismaClient } from '@prisma/client';
import { logger } from '../config/logger';
import { documentStorage, type DocumentStorage } from '../config/storage';

export interface OrphanCleanupResult {
  candidates: number;
  deletedCount: number;
  failedIds: string[];
}

/**
 * Safely deletes unlinked documents older than `olderThanHours` (default 24h)
 * using DB-first atomic deletion (NOT EXISTS in policy_version_documents)
 * before removing the blob from storage.
 */
export async function runOrphanDocumentCleanupJob(
  prisma: PrismaClient,
  storage: DocumentStorage = documentStorage,
  olderThanHours = 24,
): Promise<OrphanCleanupResult> {
  const cutoff = new Date(Date.now() - olderThanHours * 60 * 60 * 1000);

  const candidates = await prisma.document.findMany({
    where: {
      createdAt: { lt: cutoff },
      versionLinks: { none: {} },
    },
    select: { id: true },
  });

  let deletedCount = 0;
  const failedIds: string[] = [];

  for (const candidate of candidates) {
    try {
      const deletedRows = await prisma.$queryRaw<Array<{ storage_key: string }>>`
        DELETE FROM documents
        WHERE id = ${candidate.id}::uuid
          AND created_at < ${cutoff}
          AND NOT EXISTS (
            SELECT 1 FROM policy_version_documents WHERE document_id = ${candidate.id}::uuid
          )
        RETURNING storage_key
      `;

      const row = deletedRows[0];
      if (!row) {
        // Attached concurrently before cleanup ran
        continue;
      }

      try {
        await storage.delete(row.storage_key);
      } catch (storageErr) {
        logger.warn(
          { err: storageErr, documentId: candidate.id, storageKey: row.storage_key },
          'Orphan DB row deleted, but storage file deletion failed',
        );
      }
      deletedCount += 1;
    } catch (err) {
      failedIds.push(candidate.id);
      logger.error({ err, documentId: candidate.id }, 'Failed to clean up orphan document');
    }
  }

  return {
    candidates: candidates.length,
    deletedCount,
    failedIds,
  };
}
