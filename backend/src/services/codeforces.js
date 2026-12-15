import { AppError } from "../utils/errors.js";
import { env } from "../config/env.js";

let lastRequestAt = 0;
const requestQueue = [];
let queueProcessing = false;
let requestSequence = 0;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchCodeforcesResult(url) {
  let response;
  try {
    response = await fetch(url, {
      headers: { "User-Agent": "Codeforces-Insights/1.0" },
      signal: AbortSignal.timeout(15000),
    });
  } catch (error) {
    if (error?.name === "TimeoutError" || error?.name === "AbortError") {
      throw new AppError(503, "Codeforces request timed out.", "CF_TIMEOUT");
    }
    throw new AppError(
      503,
      "Could not connect to the Codeforces API.",
      "CF_UNAVAILABLE",
    );
  }

  if (response.status === 429)
    throw new AppError(
      429,
      "Codeforces is rate limiting requests. Please wait and try again.",
      "CF_RATE_LIMITED",
      { upstreamStatus: response.status },
    );
  if (response.status >= 500)
    return { retry: true, upstreamStatus: response.status };

  let body;
  try {
    body = JSON.parse(await response.text());
  } catch {
    throw new AppError(
      503,
      "Invalid response from Codeforces.",
      "CF_BAD_RESPONSE",
    );
  }

  if (body.status !== "OK") {
    const comment = body.comment || "Codeforces request failed.";
    if (/call limit|too many requests/i.test(comment))
      throw new AppError(429, comment, "CF_RATE_LIMITED");
    if (
      new URL(url).pathname.endsWith("/user.info") &&
      /user.*not found/i.test(comment)
    )
      throw new AppError(
        404,
        "Codeforces handle not found.",
        "CF_HANDLE_NOT_FOUND",
      );
    throw new AppError(502, comment, "CF_API_FAILED");
  }

  if (!response.ok)
    throw new AppError(
      502,
      "Codeforces rejected the API request.",
      "CF_API_FAILED",
      { upstreamStatus: response.status },
    );

  return { result: body.result };
}

async function runQueuedRequests() {
  if (queueProcessing) return;
  queueProcessing = true;

  try {
    while (requestQueue.length) {
      requestQueue.sort(
        (a, b) => a.priority - b.priority || a.sequence - b.sequence,
      );
      const { url, resolve, reject } = requestQueue.shift();
      let attempt = 0;
      while (true) {
        const wait = Math.max(0, 2200 - (Date.now() - lastRequestAt));
        if (wait) await sleep(wait);
        lastRequestAt = Date.now();

        try {
          const response = await fetchCodeforcesResult(url);
          if (response.retry && attempt === 0) {
            attempt += 1;
            console.warn(
              `[codeforces] HTTP ${response.upstreamStatus}; retrying once.`,
            );
            continue;
          }
          if (response.retry) {
            throw new AppError(
              503,
              "Codeforces API is temporarily unavailable. Please try again.",
              "CF_UNAVAILABLE",
              { upstreamStatus: response.upstreamStatus },
            );
          }
          console.log("correctly data", {
            endpoint: new URL(url).pathname,
            count: Array.isArray(response.result) ? response.result.length : 1,
          });
          resolve(response.result);
        } catch (error) {
          if (error.code === "CF_UNAVAILABLE" && attempt === 0) {
            attempt += 1;
            console.warn("[codeforces] Connection failed; retrying once.");
            continue;
          }
          reject(error);
        }
        break;
      }
    }
  } finally {
    queueProcessing = false;
    if (requestQueue.length) setImmediate(runQueuedRequests);
  }
}

function throttledFetch(url, priority = 10) {
  return new Promise((resolve, reject) => {
    requestQueue.push({
      url,
      priority,
      sequence: requestSequence++,
      resolve,
      reject,
    });
    setImmediate(runQueuedRequests);
  });
}

function api(path, params, priority) {
  const url = new URL(`${env.cfApiUrl}${path}`);
  Object.entries(params || {}).forEach(([k, v]) => url.searchParams.set(k, v));
  return throttledFetch(url.toString(), priority);
}

export function getUserInfo(handle) {
  return api("/user.info", { handles: handle }, 0);
}

export function getUserRating(handle) {
  return api("/user.rating", { handle });
}

export function getUserStatus(handle, count = 1000) {
  return api("/user.status", { handle, from: 1, count });
}

export function getProblemset() {
  return api("/problemset.problems");
}

export function getContestStandings(contestId, handle, count = 1) {
  return api("/contest.standings", {
    contestId,
    handles: handle,
    from: 1,
    count,
  });
}
