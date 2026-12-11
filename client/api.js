export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

export async function request(path, options) {
  const response = await fetch(path, options);
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiError(body?.error || 'The request failed. Try again.', response.status);
  }
  return body;
}

export function sendCredentials(action, credentials) {
  return request('/api/auth/' + action, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(credentials),
  });
}

export function authorizedRequest(token, path, { method = 'GET', body, signal } = {}) {
  const headers = { Authorization: 'Bearer ' + token };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  return request(path, {
    method, headers, signal,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
