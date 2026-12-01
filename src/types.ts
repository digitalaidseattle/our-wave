/**
 * grants/types.ts
 */

import { Entity, Identifier } from "@digitalaidseattle/core";

export type Timestamp = {
  seconds: number;
  nanoseconds: number;
};

export type GrantInput = {
  key: string;
  value: string;
};

export type GrantOutput = {
  name: string;
  maxWords: number;
  unit: 'words' | 'characters';
}

export type GrantContext = {
  type: string;
  name: string | null;
  value: string | null;
  tokenCount?: number;
  file?: File;
  fileUrl?: string;
  storagePath?: string;
}

export type GrantRecipe = Entity & {
  createdAt: Timestamp | Date;
  createdBy: string;
  updatedAt: Timestamp | Date;
  updatedBy: string;
  lastSubmitted: Timestamp | Date | null;
  description: string;
  rating: number;
  tags: string[];
  template: string;
  prompt: string;
  contexts: GrantContext[];
  inputParameters: GrantInput[];
  outputsWithWordCount: GrantOutput[];
  tokenCount: number;
  modelType: string; // "gemini-2.5-flash", etc.
};

export type GrantProposal = Entity & {
  createdAt: Timestamp | Date;
  createdBy: string;
  updatedAt: Timestamp | Date;
  updatedBy: string;
  grantRecipeId: Identifier;
  name: string;
  rating: number | null;
  structuredResponse?: { [key: string]: string };
  totalTokenCount: number | null;
  model: string;
  outputs: GrantOutput[];
};

export type AiResponse = {
  content: { [key: string]: string } | string;
  tokenCount: number | undefined;
};
