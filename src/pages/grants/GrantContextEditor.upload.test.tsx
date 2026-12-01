import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { GrantRecipe } from '../../types';

const mocks = vi.hoisted(() => ({ process: vi.fn(), error: vi.fn(), files: [] as File[] }));
vi.mock('@digitalaidseattle/core', () => ({
    useNotifications: () => ({ error: mocks.error }),
    useHelp: () => ({ setShowHelp: vi.fn() }),
}));
vi.mock('@digitalaidseattle/firebase', () => ({ firebaseClient: {} }));
vi.mock('../../services/Configuration', () => ({ Configuration: { getInstance: () => ({ aiService: {} }) } }));
vi.mock('../../services/projectContextFiles', async importOriginal => ({
    ...await importOriginal<typeof import('../../services/projectContextFiles')>(),
    processContextFile: mocks.process,
}));
vi.mock('../../components/FileUploadDialog', () => ({
    FileUploadDialog: ({ open, onChange }: { open: boolean; onChange: (files: File[]) => void }) => open
        ? <button onClick={() => onChange(mocks.files)}>Confirm files</button> : null,
}));

import { GrantContextEditor } from './GrantContextEditor';
import { GrantRecipeContext } from '../../components/GrantRecipeContext';

afterEach(cleanup);
beforeEach(() => {
    mocks.process.mockReset().mockResolvedValue({ part: { text: 'Processed' }, tokenCount: 10 });
    mocks.error.mockReset();
});

function setup() {
    const onChange = vi.fn();
    const onUploadingChange = vi.fn();
    const recipe = { id: 'recipe-id', contexts: [], modelType: 'gemini-2.5-flash' } as unknown as GrantRecipe;
    render(<GrantRecipeContext.Provider value={{ recipe, setRecipe: vi.fn() }}>
        <GrantContextEditor onChange={onChange} onUploadingChange={onUploadingChange} />
    </GrantRecipeContext.Provider>);
    fireEvent.click(screen.getByText('File'));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm files' }));
    return { onChange, onUploadingChange };
}

it('accepts a valid DOCX and image, normalizes MIME metadata, and adds their counts', async () => {
    mocks.files = [new File(['docx'], 'context.docx'), new File(['pixels'], 'diagram.png')];
    const { onChange, onUploadingChange } = setup();
    await waitFor(() => expect(onUploadingChange).toHaveBeenLastCalledWith(false));
    const contexts = onChange.mock.calls[0][0].contexts;
    expect(contexts.map((context: { name: string }) => context.name)).toEqual(['context.docx', 'diagram.png']);
    expect(contexts[0].type).toBe('application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    expect(contexts[1].file.type).toBe('image/png');
    expect(contexts[1].tokenCount).toBe(10);
});

it('reports invalid and unsupported files while preserving successful attachments and clearing processing state', async () => {
    mocks.files = [new File(['bad'], 'corrupt.png'), new File(['text'], 'context.txt'), new File(['exe'], 'program.exe')];
    mocks.process.mockImplementation(async file => {
        if (file.name === 'corrupt.png') throw new Error('Invalid .png file');
        return { part: { text: 'text' }, tokenCount: null };
    });
    const { onChange, onUploadingChange } = setup();
    await waitFor(() => expect(onUploadingChange).toHaveBeenLastCalledWith(false));
    expect(mocks.error).toHaveBeenCalledWith(expect.stringContaining('Unsupported file type'));
    expect(mocks.error).toHaveBeenCalledWith(expect.stringContaining('Invalid .png file'));
    expect(onChange.mock.calls[0][0].contexts).toHaveLength(1);
    expect(onChange.mock.calls[0][0].contexts[0]).not.toHaveProperty('tokenCount');
    expect(screen.queryByText('Processing...')).toBeNull();
});
