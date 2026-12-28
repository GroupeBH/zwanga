// Guard the fields used to open a service form or navigate to an existing case.
function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

export function validCatalogue(value: unknown) {
  return Array.isArray(value) && value.every(item => record(item) &&
    typeof item.code === 'string' && !!item.code.trim() &&
    (item.code !== 'documents' || (Array.isArray(item.documentOptions) &&
      item.documentOptions.every(option => record(option) && typeof option.code === 'string' &&
        !!option.code.trim() && typeof option.label === 'string' && !!option.label.trim()))));
}

export function validCurrentDocuments(value: unknown) {
  const hasId = (item: unknown) => record(item) && typeof item.id === 'string' && /^[a-zA-Z0-9_-]+$/.test(item.id);
  return record(value) && (value.request === null || hasId(value.request)) &&
    (value.cancelledRequest == null || hasId(value.cancelledRequest));
}

export function validIdentitySource(value: unknown) {
  return record(value) && (value.source === 'kyc' || value.source === 'existing' || value.source === 'upload');
}

export const successfulResponse = (validate: (body: unknown) => boolean) =>
  (response: Response, body: unknown) => response.status >= 200 && response.status < 300 && validate(body);
