import { Injectable } from '@nestjs/common';
import { DocumentsService } from '../documents/documents.service.js';
import { PdfParserService } from './pdf-parser.service.js';

@Injectable()
export class IngestionService {
  constructor(
    private readonly documents: DocumentsService,
    private readonly pdfParser: PdfParserService,
  ) {}

  async parseDocument(documentId: string) {
    const content = await this.documents.readContent(documentId);
    const parsed = await this.pdfParser.parse(content);
    return { documentId, ...parsed };
  }
}
