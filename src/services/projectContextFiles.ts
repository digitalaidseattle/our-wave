import { firebaseClient } from '@digitalaidseattle/firebase';
import { connectFunctionsEmulator, getFunctions, httpsCallable } from 'firebase/functions';
import type { Part } from '@google/genai';
import formats from '../../functions/formats.json';
import type { GrantContext } from '../types';

export const SUPPORTED_FILE_TYPES = Object.values(formats);
export const SUPPORTED_FILE_LABEL = Object.keys(formats).map(extension => `.${extension}`).join(', ');
export const MAX_CONTEXT_FILE_BYTES = 10 * 1024 * 1024;

export function contextFileType(file: Pick<File, 'name' | 'type' | 'size'>): string {
    const extension = file.name.split('.').pop()?.toLowerCase() as keyof typeof formats;
    const mime = Object.prototype.hasOwnProperty.call(formats, extension) ? formats[extension] : undefined;
    if (!mime) throw new Error(`Unsupported file type: ${file.name}. Supported types are: ${SUPPORTED_FILE_LABEL}`);
    // Browsers may omit MIME types or report generic binary data for valid files.
    if (file.type && file.type !== 'application/octet-stream' && file.type !== mime &&
        !(extension === 'md' && file.type === 'text/plain')) {
        throw new Error(`Invalid file: ${file.name}. Its type does not match its extension.`);
    }
    if (file.size === 0) throw new Error(`Invalid file: ${file.name} is empty.`);
    if (file.size > MAX_CONTEXT_FILE_BYTES) throw new Error(`${file.name} exceeds the 10 MB limit.`);
    return mime;
}

type ProcessedFile = { part: Part; tokenCount: number | null };
let processor: ReturnType<typeof httpsCallable<Record<string, unknown>, ProcessedFile>> | undefined;

function getProcessor() {
    if (!processor) {
        const functions = getFunctions(firebaseClient, 'us-central1');
        if (import.meta.env.VITE_FUNCTIONS_EMULATOR_HOST) {
            connectFunctionsEmulator(functions, import.meta.env.VITE_FUNCTIONS_EMULATOR_HOST, 5001);
        }
        // Firebase's callable SDK adds the current user's ID token to Authorization.
        processor = httpsCallable<Record<string, unknown>, ProcessedFile>(functions, 'processProjectContext', { timeout: 120_000 });
    }
    return processor;
}

export async function processContextFile(file: File, model?: string): Promise<ProcessedFile> {
    contextFileType(file);
    const data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve((reader.result as string).split(',')[1]);
        reader.onerror = () => reject(new Error(`Unable to read ${file.name}.`));
        reader.readAsDataURL(file);
    });
    return (await getProcessor()({ name: file.name, data, ...(model ? { model } : {}) })).data;
}

export async function processSavedContext(context: GrantContext, model?: string): Promise<ProcessedFile> {
    if (context.file) return processContextFile(context.file, model);
    let storagePath = context.storagePath;
    // Older recipes store a Firebase download URL, which contains the complete path.
    if (!storagePath && context.fileUrl) {
        const url = new URL(context.fileUrl);
        const match = url.pathname.match(/^\/v0\/b\/[^/]+\/o\/(.+)$/);
        if (match) storagePath = decodeURIComponent(match[1]);
    }
    if (!storagePath) throw new Error(`Unable to locate project context file "${context.name}". Please upload it again.`);
    return (await getProcessor()({ name: context.name, storagePath, ...(model ? { model } : {}) })).data;
}
