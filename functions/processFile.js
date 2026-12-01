import mammoth from 'mammoth';
import sharp from 'sharp';
import JSZip from 'jszip';
import { PDFDocument } from 'pdf-lib';
import { readFileSync } from 'node:fs';

export const formats = JSON.parse(readFileSync(new URL('./formats.json', import.meta.url)));
export const MAX_FILE_BYTES = 10 * 1024 * 1024;

export async function processFile(name, buffer) {
  const extension = name.split('.').pop().toLowerCase();
  const mimeType = Object.prototype.hasOwnProperty.call(formats, extension) ? formats[extension] : undefined;
  if (!mimeType) throw new Error('Unsupported file type. Use .txt, .pdf, .html, .json, .md, .docx, .png, .jpg, .jpeg, or .webp.');
  if (!buffer.length) throw new Error('The file is empty.');
  if (buffer.length > MAX_FILE_BYTES) throw new Error('The file exceeds the 10 MB limit.');
  try {
    if (extension === 'docx') {
      const zip = await JSZip.loadAsync(buffer);
      // Inspect directory sizes before Mammoth expands the archive.
      const entries = Object.values(zip.files);
      const expandedSize = entries.reduce((total, entry) => total + (entry._data?.uncompressedSize ?? 0), 0);
      if (entries.length > 2000 || expandedSize > 50 * 1024 * 1024) throw new Error('Document contents exceed the processing limit.');
      if (!zip.file('word/document.xml')) throw new Error('The archive is not a Word document.');
      const result = await mammoth.extractRawText({ buffer });
      if (!result.value.trim()) throw new Error('The document contains no readable text.');
      if (Buffer.byteLength(result.value) > MAX_FILE_BYTES) throw new Error('Extracted text exceeds the 10 MB limit.');
      return { text: result.value };
    }
    if (mimeType.startsWith('image/')) {
      const image = sharp(buffer, { limitInputPixels: 40_000_000 });
      const metadata = await image.metadata();
      const expected = extension === 'jpg' ? 'jpeg' : extension;
      if (metadata.format !== expected) throw new Error('Image contents do not match the file extension.');
      // Decode the pixels as well as the header to reject truncated images.
      await image.stats();
    } else if (extension === 'pdf') {
      if (!buffer.subarray(0, 1024).includes(Buffer.from('%PDF-')) || !buffer.subarray(-1024).includes(Buffer.from('%%EOF'))) {
        throw new Error('The PDF is invalid or incomplete.');
      }
      const document = await PDFDocument.load(buffer, { throwOnInvalidObject: true });
      if (!document.getPageCount()) throw new Error('The PDF contains no pages.');
    } else {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
      if (text.includes('\0')) throw new Error('The file contains binary data.');
      if (extension === 'json') JSON.parse(text);
      return { text };
    }
    return { inlineData: { mimeType, data: buffer.toString('base64') } };
  } catch (error) {
    throw new Error(`Invalid .${extension} file: ${error.message}`);
  }
}
