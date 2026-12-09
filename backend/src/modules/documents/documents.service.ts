import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import { AuditActorType, PolicyVersionStatus, Prisma, PrismaClient } from '@prisma/client';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../../common/errors/appError';
import { documentStorage, type DocumentStorage } from '../../config/storage';
import type { PoliciesService } from '../policies/policies.service';
import type { Actor } from '../users/users.service';
import type { AttachDocumentBody } from './dtos/document.dto';

export const MAX_DOCUMENT_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

const EDITABLE_VERSION_STATUSES = new Set<PolicyVersionStatus>([
  PolicyVersionStatus.DRAFT,
  PolicyVersionStatus.REVISION_REQUIRED,
]);

const PDF_MIME = 'application/pdf';
const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

function detectAllowedFileType(
  buffer: Buffer,
  originalFilename: string,
): { ext: 'pdf' | 'docx'; mimeType: string } {
  const ext = path.extname(originalFilename).toLowerCase();

  // PDF magic bytes: %PDF-
  if (
    buffer.length >= 5 &&
    buffer[0] === 0x25 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x44 &&
    buffer[3] === 0x46 &&
    buffer[4] === 0x2d
  ) {
    if (ext !== '.pdf') {
      throw new ValidationError(
        'File extension must match PDF content (.pdf)',
        [{ field: 'file', message: 'Extension mismatch' }],
        'INVALID_FILE_TYPE',
      );
    }
    return { ext: 'pdf', mimeType: PDF_MIME };
  }

  // DOCX (ZIP container) magic bytes: PK\x03\x04
  if (
    buffer.length >= 4 &&
    buffer[0] === 0x50 &&
    buffer[1] === 0x4b &&
    buffer[2] === 0x03 &&
    buffer[3] === 0x04 &&
    ext === '.docx'
  ) {
    return { ext: 'docx', mimeType: DOCX_MIME };
  }

  throw new ValidationError(
    'Only valid PDF (.pdf) and DOCX (.docx) files are allowed',
    [{ field: 'file', message: 'Unsupported or invalid file signature' }],
    'INVALID_FILE_TYPE',
  );
}

function sanitizeDownloadFilename(name: string): string {
  return path.basename(name).replace(/["\r\n\\]/g, '_');
}

export class DocumentsService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly policiesService: PoliciesService,
    private readonly storage: DocumentStorage = documentStorage,
  ) {}

  async upload(
    file: { originalname: string; buffer: Buffer; size: number } | undefined,
    actor: Actor,
  ) {
    if (!file || file.size <= 0 || file.buffer.length === 0) {
      throw new ValidationError(
        'A non-empty file is required',
        [{ field: 'file', message: 'File is required' }],
        'FILE_REQUIRED',
      );
    }
    if (file.size > MAX_DOCUMENT_SIZE_BYTES) {
      throw new ValidationError(
        'File exceeds maximum allowed size of 10 MB',
        [{ field: 'file', message: 'Max file size is 10 MB' }],
        'FILE_TOO_LARGE',
      );
    }

    const { ext, mimeType } = detectAllowedFileType(file.buffer, file.originalname);
    const checksumSha256 = createHash('sha256').update(file.buffer).digest('hex');
    const storageKey = `${randomUUID()}.${ext}`;
    const safeOriginalName = sanitizeDownloadFilename(file.originalname) || `document.${ext}`;

    await this.storage.save(storageKey, file.buffer);

    try {
      return await this.prisma.$transaction(async (tx) => {
        const doc = await tx.document.create({
          data: {
            originalFilename: safeOriginalName,
            storageKey,
            mimeType,
            sizeBytes: file.buffer.length,
            checksumSha256,
            uploadedBy: actor.id,
          },
        });

        await tx.auditLog.create({
          data: {
            actorType: AuditActorType.USER,
            actorId: actor.id,
            actorEmailSnapshot: actor.email,
            action: 'DOCUMENT_UPLOADED',
            entityType: 'document',
            entityId: doc.id,
            afterState: {
              originalFilename: doc.originalFilename,
              mimeType: doc.mimeType,
              sizeBytes: doc.sizeBytes,
              checksumSha256: doc.checksumSha256,
            } as Prisma.InputJsonValue,
          },
        });

        return doc;
      });
    } catch (err) {
      await this.storage.delete(storageKey).catch(() => {});
      throw err;
    }
  }

  async attachToVersion(versionId: string, body: AttachDocumentBody, actor: Actor) {
    const canReadAll = actor.permissions.includes('policy:read_all');

    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM policy_versions WHERE id = ${versionId}::uuid FOR UPDATE`;

      const version = await tx.policyVersion.findUnique({
        where: { id: versionId },
        include: { policy: { select: { id: true, ownerId: true, isArchived: true } } },
      });
      if (!version) {
        throw new NotFoundError('Policy version not found', 'POLICY_VERSION_NOT_FOUND');
      }
      if (!canReadAll && version.policy.ownerId !== actor.id) {
        throw new ForbiddenError(
          'Only the policy owner or Governance Admin can attach documents',
          'FORBIDDEN',
        );
      }
      if (version.policy.isArchived) {
        throw new ConflictError('Cannot attach documents to an archived policy', 'POLICY_ARCHIVED');
      }
      if (!EDITABLE_VERSION_STATUSES.has(version.status)) {
        throw new ConflictError(
          `Cannot modify attachments when version is in ${version.status} status`,
          'VERSION_IMMUTABLE',
        );
      }

      const document = await tx.document.findUnique({
        where: { id: body.documentId },
      });
      if (!document) {
        throw new NotFoundError('Document not found', 'DOCUMENT_NOT_FOUND');
      }
      if (!canReadAll && document.uploadedBy !== actor.id) {
        throw new ForbiddenError(
          'You can only attach documents that you uploaded',
          'DOCUMENT_OWNERSHIP_FORBIDDEN',
        );
      }

      const existingLink = await tx.policyVersionDocument.findUnique({
        where: {
          policyVersionId_documentId: {
            policyVersionId: versionId,
            documentId: body.documentId,
          },
        },
      });
      if (existingLink) {
        throw new ConflictError('Document is already attached to this version', 'DOCUMENT_ALREADY_ATTACHED');
      }

      const link = await tx.policyVersionDocument.create({
        data: {
          policyVersionId: versionId,
          documentId: body.documentId,
          displayOrder: body.displayOrder,
          attachedBy: actor.id,
        },
        include: {
          document: {
            select: {
              id: true,
              originalFilename: true,
              mimeType: true,
              sizeBytes: true,
              checksumSha256: true,
              createdAt: true,
            },
          },
        },
      });

      await tx.auditLog.create({
        data: {
          actorType: AuditActorType.USER,
          actorId: actor.id,
          actorEmailSnapshot: actor.email,
          action: 'POLICY_VERSION_DOCUMENT_ATTACHED',
          entityType: 'policy_version',
          entityId: versionId,
          afterState: {
            documentId: body.documentId,
            originalFilename: document.originalFilename,
          } as Prisma.InputJsonValue,
        },
      });

      return link;
    });
  }

  async detachFromVersion(versionId: string, documentId: string, actor: Actor) {
    const canReadAll = actor.permissions.includes('policy:read_all');

    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM policy_versions WHERE id = ${versionId}::uuid FOR UPDATE`;

      const version = await tx.policyVersion.findUnique({
        where: { id: versionId },
        include: { policy: { select: { id: true, ownerId: true, isArchived: true } } },
      });
      if (!version) {
        throw new NotFoundError('Policy version not found', 'POLICY_VERSION_NOT_FOUND');
      }
      if (!canReadAll && version.policy.ownerId !== actor.id) {
        throw new ForbiddenError(
          'Only the policy owner or Governance Admin can detach documents',
          'FORBIDDEN',
        );
      }
      if (version.policy.isArchived) {
        throw new ConflictError('Cannot detach documents from an archived policy', 'POLICY_ARCHIVED');
      }
      if (!EDITABLE_VERSION_STATUSES.has(version.status)) {
        throw new ConflictError(
          `Cannot modify attachments when version is in ${version.status} status`,
          'VERSION_IMMUTABLE',
        );
      }

      const link = await tx.policyVersionDocument.findUnique({
        where: {
          policyVersionId_documentId: {
            policyVersionId: versionId,
            documentId,
          },
        },
      });
      if (!link) {
        throw new NotFoundError('Document attachment not found on this version', 'ATTACHMENT_NOT_FOUND');
      }

      await tx.policyVersionDocument.delete({ where: { id: link.id } });

      await tx.auditLog.create({
        data: {
          actorType: AuditActorType.USER,
          actorId: actor.id,
          actorEmailSnapshot: actor.email,
          action: 'POLICY_VERSION_DOCUMENT_DETACHED',
          entityType: 'policy_version',
          entityId: versionId,
          beforeState: { documentId } as Prisma.InputJsonValue,
        },
      });
    });
  }

  async listForVersion(versionId: string, actor: Actor) {
    // Reuses PoliciesService visibility/ownership/assignment access checks
    const version = await this.policiesService.getVersionById(versionId, actor);
    return version.documents;
  }

  async getDownloadStream(documentId: string, actor: Actor) {
    const document = await this.prisma.document.findUnique({
      where: { id: documentId },
      include: {
        versionLinks: {
          select: { policyVersionId: true },
        },
      },
    });

    if (!document) {
      throw new NotFoundError('Document not found', 'DOCUMENT_NOT_FOUND');
    }

    const canReadAll = actor.permissions.includes('policy:read_all');
    let authorized = canReadAll || document.uploadedBy === actor.id;

    if (!authorized) {
      for (const link of document.versionLinks) {
        try {
          await this.policiesService.getVersionById(link.policyVersionId, actor);
          authorized = true;
          break;
        } catch {
          // Check next linked version if attached to multiple
        }
      }
    }

    if (!authorized) {
      throw new ForbiddenError('You do not have access to download this document', 'DOCUMENT_ACCESS_DENIED');
    }

    const stream = await this.storage.getReadStream(document.storageKey);
    return {
      stream,
      filename: sanitizeDownloadFilename(document.originalFilename),
      mimeType: document.mimeType,
      sizeBytes: document.sizeBytes,
    };
  }
}
