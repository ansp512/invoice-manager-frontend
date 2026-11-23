import type { Api } from './client';

/**
 * REST client for the Spring Boot backend. This doubles as the contract:
 *
 *   GET    /api/templates                 -> DocumentTemplate[]
 *   GET    /api/templates/{id}            -> DocumentTemplate
 *   POST   /api/templates                 TemplateInput -> DocumentTemplate
 *   PUT    /api/templates/{id}            TemplateInput -> DocumentTemplate
 *   DELETE /api/templates/{id}            -> 204 (409 if documents use it)
 *
 *   GET    /api/documents                 -> DocumentRecord[] (newest first)
 *   GET    /api/documents/{id}            -> DocumentRecord
 *   GET    /api/documents/{id}/file       -> application/pdf
 *   POST   /api/documents                 multipart(file, templateId) -> DocumentRecord (status=extracting)
 *   POST   /api/documents/{id}/extract    -> DocumentRecord (re-run extraction)
 *   PUT    /api/documents/{id}/review     ReviewUpdate -> DocumentRecord
 *   DELETE /api/documents/{id}            -> 204
 *
 * Errors: non-2xx with a plain-text or JSON `{ "message": "..." }` body.
 */
export function createHttpApi(baseUrl: string): Api {
  const root = baseUrl.replace(/\/$/, '');

  async function send(path: string, init?: RequestInit): Promise<Response> {
    const res = await fetch(`${root}${path}`, init);
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      let message = body;
      try {
        message = (JSON.parse(body) as { message?: string }).message ?? body;
      } catch {
        // plain-text body
      }
      throw new Error(message || `${res.status} ${res.statusText}`);
    }
    return res;
  }

  async function request<T>(path: string, init?: RequestInit): Promise<T> {
    const res = await send(path, init);
    return (res.status === 204 ? undefined : await res.json()) as T;
  }

  const json = (method: string, body: unknown): RequestInit => ({
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  return {
    listTemplates: () => request('/api/templates'),
    getTemplate: (id) => request(`/api/templates/${id}`),
    saveTemplate: (t) =>
      t.id ? request(`/api/templates/${t.id}`, json('PUT', t)) : request('/api/templates', json('POST', t)),
    deleteTemplate: (id) => request(`/api/templates/${id}`, { method: 'DELETE' }),

    listDocuments: () => request('/api/documents'),
    getDocument: (id) => request(`/api/documents/${id}`),
    getDocumentFile: async (id) => (await send(`/api/documents/${id}/file`)).blob(),
    uploadDocument: (file, templateId) => {
      const form = new FormData();
      form.append('file', file);
      form.append('templateId', templateId);
      return request('/api/documents', { method: 'POST', body: form });
    },
    retryExtraction: (id) => request(`/api/documents/${id}/extract`, { method: 'POST' }),
    saveReview: (id, update) => request(`/api/documents/${id}/review`, json('PUT', update)),
    deleteDocument: (id) => request(`/api/documents/${id}`, { method: 'DELETE' }),
  };
}
