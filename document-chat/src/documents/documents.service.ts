import { randomUUID } from 'node:crypto';
import { Injectable, NotFoundException } from '@nestjs/common';
import { MultipartUploadsService } from './multipart-uploads.service.js';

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

  constructor(private readonly multipartUploads: MultipartUploadsService) {}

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

  async findAll(): Promise<DocumentMetadata[]> {
    const uploaded = await this.multipartUploads.findAllDocuments();
    return [
      ...Array.from(this.documents.values(), ({ metadata }) => metadata),
      ...uploaded,
    ];
  }

  async findOne(id: string): Promise<DocumentMetadata> {
    const document =
      this.documents.get(id)?.metadata ??
      (await this.multipartUploads.findDocument(id));
    if (!document) {
      throw new NotFoundException('Document not found.');
    }

    return document;
  }

  async remove(id: string): Promise<void> {
    if (
      !this.documents.delete(id) &&
      !(await this.multipartUploads.removeDocument(id))
    ) {
      throw new NotFoundException('Document not found.');
    }
  }
}
