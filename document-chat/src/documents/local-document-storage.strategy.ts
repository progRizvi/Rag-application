import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises';
import { join } from 'node:path';
import { Injectable } from '@nestjs/common';
import { DocumentStorageStrategy } from './document-storage.strategy.js';
import type { DocumentMetadata } from './documents.service.js';
import { ifExists, resolveUploadRoot, UUID_V4 } from './local-upload-files.js';

@Injectable()
export class LocalDocumentStorageStrategy implements DocumentStorageStrategy {
  private readonly root = join(resolveUploadRoot(), 'direct');

  async save(metadata: DocumentMetadata, content: Buffer): Promise<void> {
    await mkdir(this.root, { recursive: true });
    const staging = await mkdtemp(join(this.root, 'upload-'));
    try {
      await writeFile(join(staging, 'document'), content);
      await writeFile(join(staging, 'metadata.json'), JSON.stringify(metadata));
      await rename(staging, join(this.root, metadata.id));
    } catch (error) {
      await rm(staging, { recursive: true, force: true });
      throw error;
    }
  }

  async findAll(): Promise<DocumentMetadata[]> {
    const entries =
      (await ifExists(readdir(this.root, { withFileTypes: true }))) ?? [];
    const documents = await Promise.all(
      entries
        .filter((entry) => entry.isDirectory() && UUID_V4.test(entry.name))
        .map((entry) => this.findOne(entry.name)),
    );
    return documents
      .filter((document) => document !== undefined)
      .sort((left, right) => left.uploadedAt.localeCompare(right.uploadedAt));
  }

  async findOne(id: string): Promise<DocumentMetadata | undefined> {
    if (!UUID_V4.test(id)) return undefined;
    const metadata = await ifExists(
      readFile(join(this.root, id, 'metadata.json'), 'utf8'),
    );
    return metadata === undefined
      ? undefined
      : (JSON.parse(metadata) as DocumentMetadata);
  }

  readContent(id: string): Promise<Buffer | undefined> {
    if (!UUID_V4.test(id)) return Promise.resolve(undefined);
    return ifExists(readFile(join(this.root, id, 'document')));
  }

  async remove(id: string): Promise<boolean> {
    if (!UUID_V4.test(id)) return false;
    const removed = join(this.root, `removed-${id}`);
    const moved = await ifExists(
      rename(join(this.root, id), removed).then(() => true),
    );
    if (!moved) return false;
    await rm(removed, { recursive: true, force: true });
    return true;
  }
}
