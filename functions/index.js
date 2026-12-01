import { initializeApp } from 'firebase-admin/app';
import { getStorage } from 'firebase-admin/storage';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { defineSecret } from 'firebase-functions/params';
import { GoogleGenAI } from '@google/genai';
import { MAX_FILE_BYTES, processFile } from './processFile.js';

initializeApp();
const geminiApiKey = defineSecret('GEMINI_API_KEY');

export const processProjectContext = onCall({
  region: 'us-central1', memory: '1GiB', timeoutSeconds: 120,
  secrets: [geminiApiKey],
}, async request => {
  // Callable SDK forwards the Firebase ID token in Authorization and verifies it.
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in to process project context files.');
  const { name, data, storagePath, model } = request.data ?? {};
  if (typeof name !== 'string' || !name || name.length > 255 ||
      (model !== undefined && (typeof model !== 'string' || !/^gemini-[a-zA-Z0-9.-]+$/.test(model)))) {
    throw new HttpsError('invalid-argument', 'A valid file name and Gemini model are required.');
  }
  let buffer;
  if (typeof storagePath === 'string' && data === undefined) {
    const bucket = getStorage().bucket().name;
    // Use the caller's token rather than Admin download so Storage rules still apply.
    const response = await fetch(`https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(bucket)}/o/${encodeURIComponent(storagePath)}?alt=media`, {
      // Storage's REST API uses the Firebase scheme for Firebase ID tokens.
      headers: { Authorization: request.rawRequest.get('Authorization').replace(/^Bearer /i, 'Firebase ') },
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw new HttpsError('permission-denied', 'Unable to read this project context file. Check your access and try again.');
    const chunks = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.length;
      if (size > MAX_FILE_BYTES) throw new HttpsError('invalid-argument', 'The file exceeds the 10 MB limit.');
      chunks.push(chunk);
    }
    buffer = Buffer.concat(chunks);
  } else if (typeof data === 'string' && storagePath === undefined && data.length <= Math.ceil(MAX_FILE_BYTES / 3) * 4 && /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(data)) {
    buffer = Buffer.from(data, 'base64');
  } else {
    throw new HttpsError('invalid-argument', 'Provide a file up to 10 MB or a saved file path.');
  }
  let part;
  try {
    part = await processFile(name, buffer);
  } catch (error) {
    throw new HttpsError('invalid-argument', error.message);
  }
  let tokenCount = null;
  // Counting failure must not discard an otherwise valid attachment.
  if (model) {
    try {
      const ai = new GoogleGenAI({ apiKey: geminiApiKey.value() });
      const response = await ai.models.countTokens({ model, contents: [{ role: 'user', parts: [part] }] });
      tokenCount = response.totalTokens ?? null;
    } catch {
      console.warn('Project context token count unavailable.');
    }
  }
  return { part, tokenCount };
});
