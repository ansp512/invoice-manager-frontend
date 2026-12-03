import type {
  DocumentRecord,
  DocumentTemplate,
  ReviewUpdate,
  TemplateInput,
} from './types';
import { createHttpApi } from './httpApi';
import { createMockApi } from './mockApi';
import { isDemo } from '../config';

/**
 * Everything the UI needs from the backend. `httpApi.ts` documents the REST
 * endpoints the Spring Boot service should implement.
 */
export interface Api {
  listTemplates(): Promise<DocumentTemplate[]>;
  getTemplate(id: string): Promise<DocumentTemplate>;
  saveTemplate(template: TemplateInput): Promise<DocumentTemplate>;
  deleteTemplate(id: string): Promise<void>;

  listDocuments(): Promise<DocumentRecord[]>;
  getDocument(id: string): Promise<DocumentRecord>;
  getDocumentFile(id: string): Promise<Blob>;
  /** Stores the file and starts extraction; returns the record in `extracting` state. */
  uploadDocument(file: File, templateId: string): Promise<DocumentRecord>;
  retryExtraction(id: string): Promise<DocumentRecord>;
  saveReview(id: string, update: ReviewUpdate): Promise<DocumentRecord>;
  deleteDocument(id: string): Promise<void>;
}

/** Demo builds run entirely in the browser; live builds talk to the backend (vite.config.ts requires its URL). */
export const api: Api = isDemo ? createMockApi() : createHttpApi(import.meta.env.VITE_API_URL as string);

export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
