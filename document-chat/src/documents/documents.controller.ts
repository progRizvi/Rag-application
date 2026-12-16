import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Post,
  Put,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { DocumentsService } from './documents.service.js';
import type { DocumentMetadata, DocumentUpload } from './documents.service.js';
import {
  MultipartUploadsService,
  PART_SIZE,
} from './multipart-uploads.service.js';
import type { UploadStatus } from './multipart-uploads.service.js';

@Controller('documents')
export class DocumentsController {
  constructor(
    private readonly documentsService: DocumentsService,
    private readonly multipartUploads: MultipartUploadsService,
  ) {}

  @Get()
  findAll(): Promise<DocumentMetadata[]> {
    return this.documentsService.findAll();
  }

  @Post('upload')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024 } }),
  )
  upload(@UploadedFile() file?: DocumentUpload): Promise<DocumentMetadata> {
    if (!file?.size) {
      throw new BadRequestException(
        'Upload a non-empty file in the file field.',
      );
    }

    return this.documentsService.create(file);
  }

  @Post('uploads')
  startUpload(
    @Body('filename') filename: unknown,
    @Body('mimeType') mimeType: unknown,
    @Body('size') size: unknown,
  ): Promise<UploadStatus> {
    return this.multipartUploads.start(filename, mimeType, size);
  }

  @Get('uploads/:uploadId')
  getUpload(
    @Param('uploadId', new ParseUUIDPipe({ version: '4' })) id: string,
  ): Promise<UploadStatus> {
    return this.multipartUploads.getStatus(id);
  }

  @Put('uploads/:uploadId/parts/:partNumber')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: PART_SIZE + 1, files: 1, fields: 0 },
    }),
  )
  uploadPart(
    @Param('uploadId', new ParseUUIDPipe({ version: '4' })) id: string,
    @Param('partNumber', ParseIntPipe) partNumber: number,
    @UploadedFile() file?: DocumentUpload,
  ): Promise<void> {
    if (!file?.size) {
      throw new BadRequestException(
        'Upload a non-empty part in the file field.',
      );
    }

    return this.multipartUploads.savePart(id, partNumber, file.buffer);
  }

  @Post('uploads/:uploadId/complete')
  @HttpCode(HttpStatus.OK)
  completeUpload(
    @Param('uploadId', new ParseUUIDPipe({ version: '4' })) id: string,
  ): Promise<DocumentMetadata> {
    return this.multipartUploads.complete(id);
  }

  @Delete('uploads/:uploadId')
  @HttpCode(HttpStatus.NO_CONTENT)
  abortUpload(
    @Param('uploadId', new ParseUUIDPipe({ version: '4' })) id: string,
  ): Promise<void> {
    return this.multipartUploads.abort(id);
  }

  @Get(':id')
  findOne(@Param('id') id: string): Promise<DocumentMetadata> {
    return this.documentsService.findOne(id);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Param('id') id: string): Promise<void> {
    return this.documentsService.remove(id);
  }
}
