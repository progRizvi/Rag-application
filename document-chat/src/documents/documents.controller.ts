import {
  BadRequestException,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { DocumentsService } from './documents.service.js';
import type { DocumentMetadata, DocumentUpload } from './documents.service.js';

@Controller('documents')
export class DocumentsController {
  constructor(private readonly documentsService: DocumentsService) {}

  @Get()
  findAll(): DocumentMetadata[] {
    return this.documentsService.findAll();
  }

  @Post('upload')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024 } }),
  )
  upload(@UploadedFile() file?: DocumentUpload): DocumentMetadata {
    if (!file?.size) {
      throw new BadRequestException('Upload a non-empty file in the file field.');
    }

    return this.documentsService.create(file);
  }

  @Get(':id')
  findOne(@Param('id') id: string): DocumentMetadata {
    return this.documentsService.findOne(id);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Param('id') id: string) {
    this.documentsService.remove(id);
  }
}
