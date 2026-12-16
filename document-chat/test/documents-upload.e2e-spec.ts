import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module.js';

function createTextPdf(): Buffer {
  const textStream = 'BT /F1 12 Tf 30 100 Td (Hello from the PDF) Tj ET';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${textStream.length} >>\nstream\n${textStream}\nendstream`,
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((object, index) => {
    const offset = pdf.length;
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return `${String(offset).padStart(10, '0')} 00000 n \n`;
  });
  const xref = pdf.length;
  const count = objects.length + 1;
  pdf += `xref\n0 ${count}\n0000000000 65535 f \n${offsets.join('')}`;
  pdf += `trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf);
}

describe('Resumable document uploads', () => {
  const uploads = '/documents/uploads';
  const partSize = 5 * 1024 * 1024;
  let app: INestApplication<App> | undefined;
  let directory: string;
  let previousDirectory: string | undefined;

  async function startApp() {
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = module.createNestApplication();
    await app.init();
    return request(app.getHttpServer());
  }

  beforeEach(async () => {
    previousDirectory = process.env.DOCUMENT_UPLOAD_DIR;
    directory = await mkdtemp(join(tmpdir(), 'document-chat-uploads-'));
    process.env.DOCUMENT_UPLOAD_DIR = directory;
  });

  afterEach(async () => {
    await app?.close();
    app = undefined;
    if (previousDirectory === undefined) delete process.env.DOCUMENT_UPLOAD_DIR;
    else process.env.DOCUMENT_UPLOAD_DIR = previousDirectory;
    await rm(directory, { recursive: true, force: true });
  });

  it('resumes after a restart and assembles the parts in order once', async () => {
    let api = await startApp();
    const parts = [
      Buffer.alloc(partSize, 65),
      Buffer.alloc(partSize, 66),
      Buffer.from('last part'),
    ];
    const size = parts.reduce((total, part) => total + part.length, 0);
    const { body: session } = await api
      .post(uploads)
      .send({ filename: 'large.pdf', mimeType: 'application/pdf', size })
      .expect(201);
    expect(session).toMatchObject({
      partSize,
      totalParts: 3,
      uploadedParts: [],
    });
    const upload = `${uploads}/${session.uploadId}`;
    const sendPart = (number: number, data: Buffer) =>
      api.put(`${upload}/parts/${number}`).attach('file', data, 'part.bin');

    await sendPart(2, parts[1]).expect(204);
    await api.post(`${upload}/complete`).expect(409);
    await api.get('/documents').expect(200, []);
    await app?.close();
    api = await startApp();
    expect((await api.get(upload).expect(200)).body.uploadedParts).toEqual([2]);

    await sendPart(1, parts[2]).expect(400);
    await sendPart(4, parts[2]).expect(400);
    await Promise.all([
      sendPart(3, parts[2]).expect(204),
      sendPart(1, parts[0]).expect(204),
      sendPart(2, parts[1]).expect(204),
    ]);
    expect((await api.get(upload).expect(200)).body.uploadedParts).toEqual([
      1, 2, 3,
    ]);

    const [first, retry] = await Promise.all([
      api.post(`${upload}/complete`).expect(200),
      api.post(`${upload}/complete`).expect(200),
    ]);
    expect(retry.body).toEqual(first.body);
    expect(first.body).toMatchObject({
      id: session.uploadId,
      filename: 'large.pdf',
      size,
    });

    const data = await readFile(join(directory, session.uploadId, 'document'));
    const expectedHash = createHash('sha256');
    for (const part of parts) expectedHash.update(part);
    expect(createHash('sha256').update(data).digest('hex')).toBe(
      expectedHash.digest('hex'),
    );

    await app?.close();
    api = await startApp();
    await api.get('/documents').expect(200, [first.body]);
    await api.get(`/documents/${first.body.id}`).expect(200, first.body);
    expect((await api.get(upload).expect(200)).body.status).toBe('completed');
    await api.delete(upload).expect(409);
    await api.delete(`/documents/${first.body.id}`).expect(204);
    await api.get(upload).expect(404);
    await api.get('/documents').expect(200, []);
  }, 15000);

  it('rejects invalid sizes and cancels an unfinished upload', async () => {
    const api = await startApp();
    const file = {
      filename: 'small.pdf',
      mimeType: 'application/pdf',
      size: 1,
    };
    await api
      .post(uploads)
      .send({ ...file, size: '1' })
      .expect(400);
    await api
      .post(uploads)
      .send({ ...file, size: 1024 ** 3 + 1 })
      .expect(413);

    const { body: session } = await api.post(uploads).send(file).expect(201);
    const upload = `${uploads}/${session.uploadId}`;
    await api.put(`${upload}/parts/1`).expect(400);
    await api
      .put(`${upload}/parts/1`)
      .attach('file', Buffer.alloc(1), 'part.bin')
      .expect(204);
    await api.delete(upload).expect(204);
    await api.get(upload).expect(404);
    await api.post(`${upload}/complete`).expect(404);
  });

  it('persists direct uploads across restarts and deletes their file bytes', async () => {
    let api = await startApp();
    const content = Buffer.from('%PDF-1.7');
    const { body: document } = await api
      .post('/documents/upload')
      .attach('file', content, 'existing.pdf')
      .expect(201);

    const filePath = join(directory, 'direct', document.id, 'document');
    expect(await readFile(filePath)).toEqual(content);

    await app?.close();
    api = await startApp();
    await api.get('/documents').expect(200, [document]);
    await api.get(`/documents/${document.id}`).expect(200, document);
    await api.delete(`/documents/${document.id}`).expect(204);
    await api.get(`/documents/${document.id}`).expect(404);
    await expect(readFile(filePath)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it.each(['direct', 'resumable'])(
    'extracts text from a %s PDF upload',
    async (mode) => {
      const api = await startApp();
      const content = createTextPdf();
      let documentId: string;
      if (mode === 'direct') {
        const { body } = await api
          .post('/documents/upload')
          .attach('file', content, 'report.pdf')
          .expect(201);
        documentId = body.id;
      } else {
        const { body } = await api
          .post(uploads)
          .send({
            filename: 'report.pdf',
            mimeType: 'application/pdf',
            size: content.length,
          })
          .expect(201);
        documentId = body.uploadId;
        await api.get(`/documents/${documentId}/text`).expect(404);
        await api
          .put(`${uploads}/${documentId}/parts/1`)
          .attach('file', content, 'part.bin')
          .expect(204);
        await api.post(`${uploads}/${documentId}/complete`).expect(200);
      }

      const text = 'Hello from the PDF';
      await api.get(`/documents/${documentId}/text`).expect(200, {
        documentId,
        pageCount: 1,
        text,
        pages: [{ pageNumber: 1, text }],
      });
    },
  );

  it.each([
    [415, 'plain text'],
    [422, '%PDF-1.4\ninvalid PDF'],
  ])(
    'rejects unreadable upload content with status %i',
    async (status, content) => {
      const api = await startApp();
      const { body } = await api
        .post('/documents/upload')
        .attach('file', Buffer.from(content), 'report.pdf')
        .expect(201);
      await api.get(`/documents/${body.id}/text`).expect(status);
    },
  );
});
