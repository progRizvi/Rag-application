import { Controller, Get, Param } from '@nestjs/common';
import { IngestionService } from './ingestion.service.js';

@Controller('documents')
export class IngestionController {
  constructor(private readonly ingestion: IngestionService) {}

  @Get(':id/text')
  getText(@Param('id') id: string) {
    return this.ingestion.parseDocument(id);
  }
}
