type HttpMethod = 'GET' | 'PUT' | 'POST';

const env = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env;
// THANE_-prefixed environment variables are injected at build time (see docs/cli.md).
const apiBaseURL = env?.THANE_API_BASE_URL ?? 'https://fakestoreapi.com';

// One request: its answer as JSON, or an error for a status that is not ok. Given the `AbortSignal` of the async
// computed that asks, the request is cancelled when that run is overtaken or its owner is destroyed.
const sendRequest = async <TRequest, TResponse>(
  method: HttpMethod,
  endpoint: string,
  body?: TRequest,
  signal?: AbortSignal,
): Promise<TResponse> => {
  const response = await fetch(`${apiBaseURL}${endpoint}`, {
    method,
    headers: {
      'Accept': 'application/json',
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : null,
    signal: signal ?? null,
  });
  if (!response.ok) throw new Error(`HTTP error ${response.status.toString()}`);
  return (await response.json()) as TResponse;
};

export const GET = <TResponse>(endpoint: string, signal?: AbortSignal) =>
  sendRequest<never, TResponse>('GET', endpoint, undefined, signal);

export const POST = <TRequest, TResponse>(endpoint: string, data: TRequest, signal?: AbortSignal) =>
  sendRequest<TRequest, TResponse>('POST', endpoint, data, signal);

export const PUT = <TRequest, TResponse>(endpoint: string, data: TRequest, signal?: AbortSignal) =>
  sendRequest<TRequest, TResponse>('PUT', endpoint, data, signal);
