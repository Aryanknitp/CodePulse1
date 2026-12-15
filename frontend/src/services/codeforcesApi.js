import { apiClient } from "./apiClient.js";

export const codeforcesApi = {
  connectHandle: (data) =>
    apiClient.post("/api/v1/codeforces/connect", data, { timeoutMs: 35000 }),
  verifyOwnership: (data) =>
    apiClient.post("/api/v1/codeforces/verify", data, { timeoutMs: 180000 }),
  getVerificationChallenge: () =>
    apiClient.get("/api/v1/codeforces/verification-challenge"),
  syncAccount: () =>
    apiClient.post("/api/v1/codeforces/sync", undefined, { timeoutMs: 30000 }),
  getSyncJob: (jobId) =>
    apiClient.get(`/api/v1/codeforces/sync/${jobId}`, { skipCache: true }),
  getProfile: () => apiClient.get("/api/v1/codeforces/profile"),
  disconnect: () => apiClient.post("/api/v1/codeforces/disconnect"),
};
