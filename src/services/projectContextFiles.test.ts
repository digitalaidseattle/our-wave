import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock('@digitalaidseattle/firebase', () => ({ firebaseClient: {} }));
vi.mock('firebase/functions', () => ({
    getFunctions: vi.fn(() => ({})),
    connectFunctionsEmulator: vi.fn(),
    httpsCallable: vi.fn(() => mocks.call),
}));

import { contextFileType, processContextFile, processSavedContext } from './projectContextFiles';

beforeEach(() => {
    mocks.call.mockReset().mockResolvedValue({ data: { part: { text: 'Extracted' }, tokenCount: 12 } });
});

describe('context file validation', () => {
    it.each([
        ['file.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
        ['file.PNG', 'image/png'], ['file.jpg', 'image/jpeg'], ['file.jpeg', 'image/jpeg'],
        ['file.webp', 'image/webp'], ['file.txt', 'text/plain'], ['file.pdf', 'application/pdf'],
        ['file.html', 'text/html'], ['file.json', 'application/json'], ['file.md', 'text/markdown'],
    ])('recognizes %s without browser MIME metadata', (name, mime) => {
        expect(contextFileType(new File(['content'], name))).toBe(mime);
    });

    it('rejects unsupported extensions, empty files, incorrect types, and large files', () => {
        expect(() => contextFileType(new File(['x'], 'file.exe'))).toThrow('Unsupported');
        expect(() => contextFileType(new File([], 'file.png'))).toThrow('empty');
        expect(() => contextFileType(new File(['x'], 'file.png', { type: 'image/jpeg' }))).toThrow('does not match');
        expect(() => contextFileType({ name: 'file.txt', type: '', size: 11 * 1024 * 1024 })).toThrow('10 MB');
    });
});

it('sends file bytes and model to the callable function', async () => {
    const result = await processContextFile(new File(['hello'], 'file.txt'), 'gemini-2.5-flash');
    expect(mocks.call).toHaveBeenCalledWith({ name: 'file.txt', data: 'aGVsbG8=', model: 'gemini-2.5-flash' });
    expect(result.tokenCount).toBe(12);
});

it('loads older saved attachments using their complete recipe folder path', async () => {
    await processSavedContext({ name: 'image.png', type: 'image/png', value: '', fileUrl: 'https://firebasestorage.googleapis.com/v0/b/bucket/o/contexts%2Frecipe-id%2Fimage.png?alt=media&token=secret' });
    expect(mocks.call).toHaveBeenCalledWith({ name: 'image.png', storagePath: 'contexts/recipe-id/image.png' });
});

it('shows an error when a saved attachment cannot be located', async () => {
    await expect(processSavedContext({ name: 'missing.png', type: 'image/png', value: '' })).rejects.toThrow('upload it again');
});

it('counts saved files through the server function', async () => {
    await processSavedContext({ name: 'file.pdf', type: 'application/pdf', value: '', storagePath: 'contexts/recipe-id/file.pdf' }, 'gemini-2.5-flash');
    expect(mocks.call).toHaveBeenCalledWith({ name: 'file.pdf', storagePath: 'contexts/recipe-id/file.pdf', model: 'gemini-2.5-flash' });
});
