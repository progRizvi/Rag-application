import { randomUUID } from 'node:crypto';
import { Injectable, NotFoundException } from '@nestjs/common';
import { DocumentStorageStrategy } from './document-storage.strategy.js';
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
  constructor(
    private readonly storage: DocumentStorageStrategy,
    private readonly multipartUploads: MultipartUploadsService,
  ) {}

  async create(file: DocumentUpload): Promise<DocumentMetadata> {
    const metadata = {
      id: randomUUID(),
      filename: file.originalname,
      mimeType: file.mimetype,
      size: file.size,
      uploadedAt: new Date().toISOString(),
    };

    await this.storage.save(metadata, file.buffer);
    return metadata;
  }

  async findAll(): Promise<DocumentMetadata[]> {
    const [direct, multipart] = await Promise.all([
      this.storage.findAll(),
      this.multipartUploads.findAllDocuments(),
    ]);
    return [...direct, ...multipart];
  }

  async findOne(id: string): Promise<DocumentMetadata> {
    const document =
      (await this.storage.findOne(id)) ??
      (await this.multipartUploads.findDocument(id));
    if (!document) {
      throw new NotFoundException('Document not found.');
    }

    return document;
  }

  async readContent(id: string): Promise<Buffer> {
    const content =
      (await this.storage.readContent(id)) ??
      (await this.multipartUploads.readDocumentContent(id));
    if (content === undefined) {
      throw new NotFoundException('Document not found.');
    }
    return content;
  }

  async remove(id: string): Promise<void> {
    if (
      !(await this.storage.remove(id)) &&
      !(await this.multipartUploads.removeDocument(id))
    ) {
      throw new NotFoundException('Document not found.');
    }
  }
}
