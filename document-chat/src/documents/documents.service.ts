import { randomUUID } from 'node:crypto';
import { Injectable, NotFoundException } from '@nestjs/common';

export interface DocumentUpload {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

export interface DocumentMetadata {
  id: string;
  filename: string;
  mimeType: string;
  size: number;
  uploadedAt: string;
}

@Injectable()
export class DocumentsService {
  private readonly documents = new Map<
    string,
    { metadata: DocumentMetadata; content: Buffer }
  >();

  create(file: DocumentUpload): DocumentMetadata {
    const metadata = {
      id: randomUUID(),
      filename: file.originalname,
      mimeType: file.mimetype,
      size: file.size,
      uploadedAt: new Date().toISOString(),
    };

    this.documents.set(metadata.id, { metadata, content: file.buffer });
    return metadata;
  }

  findAll(): DocumentMetadata[] {
    return Array.from(this.documents.values(), ({ metadata }) => metadata);
  }

  findOne(id: string): DocumentMetadata {
    const document = this.documents.get(id);
    if (!document) {
      throw new NotFoundException('Document not found.');
    }

    return document.metadata;
  }

  remove(id: string): void {
    if (!this.documents.delete(id)) {
      throw new NotFoundException('Document not found.');
    }
  }
}
