import assert from "node:assert/strict";
import { after, test } from "node:test";
import { getProblemset, getUserInfo } from "./codeforces.js";

const originalFetch = globalThis.fetch;
after(() => {
  globalThis.fetch = originalFetch;
});

test("prioritizes handle lookups over queued bulk requests", async () => {
  const requestedEndpoints = [];
  globalThis.fetch = async (url) => {
    requestedEndpoints.push(new URL(url).pathname);
    return new Response(JSON.stringify({ status: "OK", result: [] }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };

  await Promise.all([getProblemset(), getUserInfo("tourist")]);

  assert.deepEqual(requestedEndpoints, [
    "/api/user.info",
    "/api/problemset.problems",
  ]);
});

test("retries a transient Codeforces server failure once", async () => {
  let attempts = 0;
  globalThis.fetch = async () => {
    attempts += 1;
    if (attempts === 1)
      return new Response("temporarily unavailable", { status: 503 });
    return new Response(
      JSON.stringify({ status: "OK", result: [{ handle: "tourist" }] }),
      {
        status: 200,
        headers: { "content-type": "application/json" },
      },
    );
  };

  const result = await getUserInfo("tourist");

  assert.equal(attempts, 2);
  assert.equal(result[0].handle, "tourist");
});

test("reports a nonexistent Codeforces handle as not found", async () => {
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        status: "FAILED",
        comment: "handles: User with handle does-not-exist not found",
      }),
      { status: 400, headers: { "content-type": "application/json" } },
    );

  await assert.rejects(getUserInfo("does-not-exist"), (error) => {
    assert.equal(error.statusCode, 404);
    assert.equal(error.code, "CF_HANDLE_NOT_FOUND");
    return true;
  });
});
