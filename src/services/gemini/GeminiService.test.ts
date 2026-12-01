import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    processSaved: vi.fn(), processFile: vi.fn(), generate: vi.fn(), count: vi.fn(),
}));
vi.mock('../projectContextFiles', () => ({ processSavedContext: mocks.processSaved, processContextFile: mocks.processFile }));
vi.mock('../settingsService', () => ({ SettingsService: { getInstance: () => ({ getSettings: async () => ({ models: ['gemini-2.5-flash'] }) }) } }));
vi.mock('../urlContextService', () => ({ UrlContextService: { getInstance: () => ({ fetchPageText: async () => 'URL content' }) } }));
vi.mock('@google/genai', () => ({
    GoogleGenAI: class { models = { generateContent: mocks.generate, countTokens: mocks.count }; },
    createPartFromText: (text: string) => ({ text }),
    createUserContent: (parts: unknown[]) => ({ role: 'user', parts }),
}));

import { GeminiService } from './GeminiService';

beforeEach(() => {
    vi.stubEnv('VITE_GEMINI_API_KEY', 'test-key');
    mocks.generate.mockReset().mockResolvedValue({ text: '{"Summary":"Draft"}' });
    mocks.processSaved.mockReset().mockImplementation(async context => context.type.startsWith('image/')
        ? { part: { inlineData: { mimeType: context.type, data: 'pixels' } } }
        : { part: { text: 'DOCX extracted text' } });
});

const contexts = [
    { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', name: 'file.docx', value: '', storagePath: 'recipe/file.docx' },
    { type: 'image/png', name: 'diagram.png', value: '', storagePath: 'recipe/diagram.png' },
];

it('includes DOCX text and image pixels in ordinary generation', async () => {
    await new GeminiService().query('Draft', 'gemini-2.5-flash', contexts);
    expect(mocks.generate.mock.calls[0][0].contents.parts).toEqual([
        'Draft', { text: 'DOCX extracted text' }, { inlineData: { mimeType: 'image/png', data: 'pixels' } },
    ]);
});

it('includes DOCX text and image pixels in structured generation', async () => {
    await new GeminiService().structuredQuery('Draft', ['Summary'], 'gemini-2.5-flash', contexts);
    expect(mocks.generate.mock.calls[0][0].contents).toEqual([
        'Draft', { text: 'DOCX extracted text' }, { inlineData: { mimeType: 'image/png', data: 'pixels' } },
    ]);
});

it('fails generation clearly if an attachment cannot be processed', async () => {
    mocks.processSaved.mockRejectedValueOnce(new Error('Unable to read this project context file.'));
    await expect(new GeminiService().query('Draft', 'gemini-2.5-flash', contexts)).rejects.toThrow('Unable to read');
    expect(mocks.generate).not.toHaveBeenCalled();
});

it('preserves text and URL context support', async () => {
    const parts = await new GeminiService().createParts([
        { type: 'text', name: null, value: 'Mission' },
        { type: 'url', name: null, value: 'https://example.com' },
    ]);
    expect(parts).toEqual([{ text: 'Mission' }, { text: 'URL content' }]);
});
