import { API_BASE_URL } from "../constants/app.js";

const DEFAULT_HEADERS = { "Content-Type": "application/json" };
const GET_CACHE_TTL = 15000;
const responseCache = new Map();
const pendingRequests = new Map();

export function clearApiCache() {
  responseCache.clear();
}

async function request(method, path, data, options = {}) {
  const cacheKey = `${method}:${path}`;
  const cacheable = method === "GET" && !options.skipCache;
  if (cacheable) {
    const cached = responseCache.get(cacheKey);
    if (cached && Date.now() - cached.createdAt < GET_CACHE_TTL) {
      return cached.data;
    }
    const pending = pendingRequests.get(cacheKey);
    if (pending) return pending;
  }

  const operation = performRequest(method, path, data, options);
  if (cacheable) {
    pendingRequests.set(cacheKey, operation);
    operation
      .then(
        (result) =>
          responseCache.set(cacheKey, { createdAt: Date.now(), data: result }),
        () => undefined,
      )
      .finally(() => pendingRequests.delete(cacheKey));
  } else {
    clearApiCache();
  }
  return operation;
}

async function performRequest(method, path, data, options = {}) {
  const url = `${API_BASE_URL}${path}`;
  const { timeoutMs = 15000 } = options;
  const fetchOptions = { ...options };
  delete fetchOptions.timeoutMs;
  delete fetchOptions.skipCache;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  const config = {
    method,
    headers: { ...DEFAULT_HEADERS, ...options.headers },
    credentials: "include",
    signal: controller.signal,
    ...fetchOptions,
  };
  if (data !== undefined) {
    config.body = JSON.stringify(data);
  }
  let response;
  try {
    response = await fetch(url, config);
  } catch (error) {
    if (error.name === "AbortError") {
      throw new Error("Request timed out. Please try again.");
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
  let body;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  if (!response.ok) {
    const error = new Error(
      body?.message || `Request failed: ${response.status}`,
    );
    error.status = response.status;
    error.data = body;
    throw error;
  }
  return body;
}

export const apiClient = {
  get: (path, options) => request("GET", path, undefined, options),
  post: (path, data, options) => request("POST", path, data, options),
  patch: (path, data, options) => request("PATCH", path, data, options),
  put: (path, data, options) => request("PUT", path, data, options),
  delete: (path, options) => request("DELETE", path, undefined, options),
};
