import {
  Injectable,
  UnprocessableEntityException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { PDFParse } from 'pdf-parse';

@Injectable()
export class PdfParserService {
  async parse(content: Buffer) {
    if (!content.subarray(0, 1024).includes('%PDF-')) {
      throw new UnsupportedMediaTypeException(
        'Only PDF documents are supported.',
      );
    }

    const parser = new PDFParse({ data: content, isEvalSupported: false });
    let result;
    try {
      result = await parser.getText();
    } catch (error) {
      throw new UnprocessableEntityException('Could not parse the PDF.', {
        cause: error,
      });
    } finally {
      await parser.destroy();
    }

    const pages = result.pages.map(({ num, text }) => ({
      pageNumber: num,
      text: text.trim(),
    }));
    const text = pages
      .map((page) => page.text)
      .filter(Boolean)
      .join('\n\n');
    if (!text) {
      throw new UnprocessableEntityException(
        'The PDF has no extractable text.',
      );
    }
    return { pageCount: result.total, text, pages };
  }
}
