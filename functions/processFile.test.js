import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Document, Packer, Paragraph } from 'docx';
import { PDFDocument } from 'pdf-lib';
import sharp from 'sharp';
import { MAX_FILE_BYTES, processFile } from './processFile.js';

test('extracts DOCX paragraphs as text, not binary data', async () => {
  const buffer = await Packer.toBuffer(new Document({ sections: [{ children: [new Paragraph('Mission statement'), new Paragraph('Program budget')] }] }));
  const part = await processFile('context.docx', buffer);
  assert.match(part.text, /Mission statement/);
  assert.match(part.text, /Program budget/);
  assert.equal(part.inlineData, undefined);
});

for (const extension of ['png', 'jpg', 'jpeg', 'webp']) {
  test(`preserves ${extension} pixels as Gemini inline data`, async () => {
    const format = extension === 'jpg' ? 'jpeg' : extension;
    const buffer = await sharp({ create: { width: 8, height: 8, channels: 3, background: 'red' } }).toFormat(format).toBuffer();
    const part = await processFile(`image.${extension}`, buffer);
    assert.equal(part.inlineData.mimeType, `image/${format}`);
    assert.deepEqual(Buffer.from(part.inlineData.data, 'base64'), buffer);
  });
}

for (const [extension, text] of [['txt', 'Plain text'], ['md', '# Heading'], ['html', '<h1>Heading</h1>'], ['json', '{"budget":100}']]) {
  test(`continues processing ${extension} as text`, async () => {
    assert.deepEqual(await processFile(`file.${extension}`, Buffer.from(text)), { text });
  });
}

test('preserves a valid PDF for Gemini', async () => {
  const pdf = await PDFDocument.create();
  pdf.addPage();
  const buffer = Buffer.from(await pdf.save());
  const part = await processFile('file.pdf', buffer);
  assert.equal(part.inlineData.mimeType, 'application/pdf');
  assert.equal(part.inlineData.data, buffer.toString('base64'));
});

test('rejects unsupported, empty, oversized, corrupt, and mislabeled files', async () => {
  for (const [name, buffer, message] of [
    ['file.exe', Buffer.from('binary'), /Unsupported/],
    ['file.txt', Buffer.alloc(0), /empty/],
    ['file.txt', Buffer.alloc(MAX_FILE_BYTES + 1), /10 MB/],
    ['file.json', Buffer.from('{broken'), /Invalid .json/],
    ['file.txt', Buffer.from([0xff]), /Invalid .txt/],
    ['file.docx', Buffer.from('broken'), /Invalid .docx/],
    ['file.png', Buffer.from('broken'), /Invalid .png/],
    ['file.pdf', Buffer.from('%PDF-broken\n%%EOF'), /Invalid .pdf/],
  ]) await assert.rejects(processFile(name, buffer), message);
  const png = await sharp({ create: { width: 8, height: 8, channels: 3, background: 'blue' } }).png().toBuffer();
  await assert.rejects(processFile('file.jpg', png), /do not match/);
});
