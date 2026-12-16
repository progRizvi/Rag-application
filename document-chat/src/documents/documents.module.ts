import { Module } from '@nestjs/common';
import { DocumentStorageStrategy } from './document-storage.strategy.js';
import { DocumentsController } from './documents.controller.js';
import { DocumentsService } from './documents.service.js';
import { LocalDocumentStorageStrategy } from './local-document-storage.strategy.js';
import { MultipartUploadsService } from './multipart-uploads.service.js';

@Module({
  controllers: [DocumentsController],
  providers: [
    DocumentsService,
    MultipartUploadsService,
    { provide: DocumentStorageStrategy, useClass: LocalDocumentStorageStrategy },
  ],
  exports: [DocumentsService],
})
export class DocumentsModule {}
