import { Module } from '@nestjs/common';
import { DocumentsModule } from '../documents/documents.module.js';
import { IngestionController } from './ingestion.controller.js';
import { IngestionService } from './ingestion.service.js';
import { PdfParserService } from './pdf-parser.service.js';

@Module({
  imports: [DocumentsModule],
  controllers: [IngestionController],
  providers: [IngestionService, PdfParserService],
})
export class IngestionModule {}
