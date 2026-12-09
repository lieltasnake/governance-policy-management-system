import fs from 'node:fs/promises';
import { createReadStream, type ReadStream } from 'node:fs';
import path from 'node:path';
import { ForbiddenError, NotFoundError } from '../common/errors/appError';
import { env } from './env';

const SAFE_STORAGE_KEY_PATTERN = /^[a-f0-9-]{36}\.(pdf|docx)$/i;

export interface DocumentStorage {
  save(storageKey: string, content: Buffer): Promise<void>;
  getReadStream(storageKey: string): Promise<ReadStream>;
  delete(storageKey: string): Promise<void>;
}

export class LocalDocumentStorage implements DocumentStorage {
  private readonly baseDir: string;

  constructor(baseDir: string = env.STORAGE_DIR) {
    this.baseDir = path.resolve(baseDir);
  }

  private resolveSafePath(storageKey: string): string {
    if (!SAFE_STORAGE_KEY_PATTERN.test(storageKey)) {
      throw new ForbiddenError('Unsafe document storage key', 'INVALID_STORAGE_KEY');
    }
    const resolved = path.resolve(this.baseDir, storageKey);
    const relative = path.relative(this.baseDir, resolved);
    if (relative.startsWith('..') || path.isAbsolute(relative)) {
      throw new ForbiddenError('Path traversal detected', 'PATH_TRAVERSAL_FORBIDDEN');
    }
    return resolved;
  }

  async save(storageKey: string, content: Buffer): Promise<void> {
    const targetPath = this.resolveSafePath(storageKey);
    await fs.mkdir(this.baseDir, { recursive: true });
    await fs.writeFile(targetPath, content, { flag: 'wx' });
  }

  async getReadStream(storageKey: string): Promise<ReadStream> {
    const targetPath = this.resolveSafePath(storageKey);
    try {
      await fs.access(targetPath);
    } catch {
      throw new NotFoundError('Document file not found in storage', 'DOCUMENT_FILE_NOT_FOUND');
    }
    return createReadStream(targetPath);
  }

  async delete(storageKey: string): Promise<void> {
    const targetPath = this.resolveSafePath(storageKey);
    try {
      await fs.unlink(targetPath);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
        throw err;
      }
    }
  }
}

export const documentStorage: DocumentStorage = new LocalDocumentStorage();
