import { randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import {
  mkdir,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
} from '@nestjs/common';
import type { DocumentMetadata } from './documents.service.js';

export const PART_SIZE = 5 * 1024 * 1024;
const MAX_DOCUMENT_SIZE = 1024 * 1024 * 1024;
const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export interface UploadSession {
  uploadId: string;
  filename: string;
  mimeType: string;
  size: number;
  partSize: number;
  totalParts: number;
}

export type UploadStatus = UploadSession &
  (
    | { status: 'uploading'; uploadedParts: number[] }
    | { status: 'completed'; document: DocumentMetadata }
  );

async function ifExists<T>(operation: Promise<T>): Promise<T | undefined> {
  try {
    return await operation;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

@Injectable()
export class MultipartUploadsService {
  private readonly root = resolve(
    process.env.DOCUMENT_UPLOAD_DIR || '.data/document-uploads',
  );
  private readonly pending = new Map<string, Promise<void>>();

  async start(
    filename: unknown,
    mimeType: unknown,
    size: unknown,
  ): Promise<UploadStatus> {
    if (
      typeof filename !== 'string' ||
      !filename.trim() ||
      filename.length > 255
    ) {
      throw new BadRequestException(
        'Provide a filename of 1 to 255 characters.',
      );
    }
    if (
      typeof mimeType !== 'string' ||
      !mimeType.trim() ||
      mimeType.length > 127
    ) {
      throw new BadRequestException(
        'Provide a MIME type of 1 to 127 characters.',
      );
    }
    if (typeof size !== 'number' || !Number.isSafeInteger(size) || size < 1) {
      throw new BadRequestException(
        'Provide a positive integer file size in bytes.',
      );
    }
    if (size > MAX_DOCUMENT_SIZE) {
      throw new PayloadTooLargeException('A document can be at most 1 GiB.');
    }

    const session: UploadSession = {
      uploadId: randomUUID(),
      filename,
      mimeType,
      size,
      partSize: PART_SIZE,
      totalParts: Math.ceil(size / PART_SIZE),
    };
    const directory = join(this.root, session.uploadId);
    await mkdir(join(directory, 'parts'), { recursive: true });
    await writeFile(join(directory, 'session.json'), JSON.stringify(session));
    return { ...session, status: 'uploading', uploadedParts: [] };
  }

  getStatus(id: string): Promise<UploadStatus> {
    return this.withUploadLock(id, async () => {
      const session = await this.getSession(id);
      const document = await this.getCompletedDocument(session);
      if (document) return { ...session, status: 'completed', document };

      return {
        ...session,
        status: 'uploading',
        uploadedParts: await this.getUploadedParts(id),
      };
    });
  }

  savePart(id: string, partNumber: number, content: Buffer): Promise<void> {
    return this.withUploadLock(id, async () => {
      const session = await this.getSession(id);
      if (await this.getCompletedDocument(session)) {
        throw new ConflictException('This upload is already complete.');
      }
      if (
        !Number.isSafeInteger(partNumber) ||
        partNumber < 1 ||
        partNumber > session.totalParts
      ) {
        throw new BadRequestException(
          'Part number is outside the upload range.',
        );
      }
      const expectedSize = Math.min(
        session.partSize,
        session.size - (partNumber - 1) * session.partSize,
      );
      if (content.length !== expectedSize) {
        throw new BadRequestException(
          `Part ${partNumber} must contain ${expectedSize} bytes.`,
        );
      }

      const partPath = join(this.root, id, 'parts', String(partNumber));
      const temporary = `${partPath}.tmp`;
      await writeFile(temporary, content);
      await rename(temporary, partPath);
    });
  }

  complete(id: string): Promise<DocumentMetadata> {
    return this.withUploadLock(id, async () => {
      const session = await this.getSession(id);
      const existing = await this.getCompletedDocument(session);
      if (existing) {
        await this.removeParts(id);
        return existing;
      }

      const parts = await this.getUploadedParts(id);
      if (parts.length !== session.totalParts) {
        throw new ConflictException(
          'Upload all parts before completing the upload.',
        );
      }

      const directory = join(this.root, id);
      const temporary = join(directory, 'assembling');
      const partPaths = parts.map((number) =>
        join(directory, 'parts', String(number)),
      );
      try {
        await pipeline(this.readParts(partPaths), createWriteStream(temporary));
        const assembled = await stat(temporary);
        if (assembled.size !== session.size) {
          throw new ConflictException(
            'The assembled file size differs from the declared size.',
          );
        }
        await rename(temporary, join(directory, 'document'));
        await this.removeParts(id);
        return this.toDocument(session, assembled.mtime);
      } finally {
        await rm(temporary, { force: true });
      }
    });
  }

  abort(id: string): Promise<void> {
    return this.withUploadLock(id, async () => {
      const session = await this.getSession(id);
      if (await this.getCompletedDocument(session)) {
        throw new ConflictException(
          'Delete the completed document through the documents route.',
        );
      }
      await this.removeSessionDirectory(id);
    });
  }

  async findAllDocuments(): Promise<DocumentMetadata[]> {
    const entries =
      (await ifExists(readdir(this.root, { withFileTypes: true }))) ?? [];
    const documents = await Promise.all(
      entries
        .filter((entry) => entry.isDirectory() && UUID_V4.test(entry.name))
        .map((entry) => this.findDocument(entry.name)),
    );
    return documents.filter((document) => document !== undefined);
  }

  async findDocument(id: string): Promise<DocumentMetadata | undefined> {
    if (!UUID_V4.test(id)) return undefined;
    const info = await ifExists(stat(join(this.root, id, 'document')));
    if (!info) return undefined;
    const session = await this.readSession(id);
    return session ? this.toDocument(session, info.mtime) : undefined;
  }

  async removeDocument(id: string): Promise<boolean> {
    if (!UUID_V4.test(id)) return false;
    return this.withUploadLock(id, async () => {
      if (!(await this.findDocument(id))) return false;
      await this.removeSessionDirectory(id);
      return true;
    });
  }

  private async getSession(id: string): Promise<UploadSession> {
    const session = UUID_V4.test(id) ? await this.readSession(id) : undefined;
    if (!session) throw new NotFoundException('Upload session not found.');
    return session;
  }

  private async readSession(id: string): Promise<UploadSession | undefined> {
    const contents = await ifExists(
      readFile(join(this.root, id, 'session.json'), 'utf8'),
    );
    return contents === undefined
      ? undefined
      : (JSON.parse(contents) as UploadSession);
  }

  private async getUploadedParts(id: string): Promise<number[]> {
    const names = await readdir(join(this.root, id, 'parts'));
    return names
      .filter((name) => /^[1-9]\d*$/.test(name))
      .map(Number)
      .sort((left, right) => left - right);
  }

  private async getCompletedDocument(
    session: UploadSession,
  ): Promise<DocumentMetadata | undefined> {
    const info = await ifExists(
      stat(join(this.root, session.uploadId, 'document')),
    );
    return info ? this.toDocument(session, info.mtime) : undefined;
  }

  private toDocument(
    session: UploadSession,
    uploadedAt: Date,
  ): DocumentMetadata {
    return {
      id: session.uploadId,
      filename: session.filename,
      mimeType: session.mimeType,
      size: session.size,
      uploadedAt: uploadedAt.toISOString(),
    };
  }

  private async *readParts(paths: string[]): AsyncGenerator<Buffer> {
    for (const path of paths) {
      const stream = createReadStream(path);
      for await (const chunk of stream) yield chunk as Buffer;
    }
  }

  private removeParts(id: string): Promise<void> {
    return rm(join(this.root, id, 'parts'), { recursive: true, force: true });
  }

  private async removeSessionDirectory(id: string): Promise<void> {
    const removedDirectory = join(this.root, `removed-${id}`);
    await rename(join(this.root, id), removedDirectory);
    await rm(removedDirectory, { recursive: true, force: true });
  }

  private withUploadLock<T>(
    id: string,
    operation: () => Promise<T>,
  ): Promise<T> {
    const previous = this.pending.get(id) ?? Promise.resolve();
    const result = previous.then(operation);
    const settled = result.then(
      () => undefined,
      () => undefined,
    );
    this.pending.set(id, settled);
    return result.finally(() => {
      if (this.pending.get(id) === settled) this.pending.delete(id);
    });
  }
}
