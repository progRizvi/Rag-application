import type { DocumentMetadata } from './documents.service.js';

export abstract class DocumentStorageStrategy {
  abstract save(metadata: DocumentMetadata, content: Buffer): Promise<void>;
  abstract findAll(): Promise<DocumentMetadata[]>;
  abstract findOne(id: string): Promise<DocumentMetadata | undefined>;
  abstract readContent(id: string): Promise<Buffer | undefined>;
  abstract remove(id: string): Promise<boolean>;
}
