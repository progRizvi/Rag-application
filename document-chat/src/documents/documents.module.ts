import { Module } from '@nestjs/common';
import { DocumentsController } from './documents.controller.js';
import { DocumentsService } from './documents.service.js';
import { MultipartUploadsService } from './multipart-uploads.service.js';

@Module({
  controllers: [DocumentsController],
  providers: [DocumentsService, MultipartUploadsService],
})
export class DocumentsModule {}
