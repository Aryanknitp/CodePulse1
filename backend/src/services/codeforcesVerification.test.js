import assert from "node:assert/strict";
import { test } from "node:test";
import { profileContainsVerificationCode } from "./codeforcesVerification.js";

const code = "CFI-0102ABCD";

test("matches the code in the profile name fields", () => {
  assert.equal(
    profileContainsVerificationCode(code, { firstName: "CFI 0102ABCD" }),
    true,
  );
});

test("matches the code in the public VK ID or OpenID field", () => {
  assert.equal(
    profileContainsVerificationCode(code, { vkId: "CFI-0102ABCD" }),
    true,
  );
  assert.equal(
    profileContainsVerificationCode(code, {
      openId: "https://openid.example/CFI-0102ABCD",
    }),
    true,
  );
});

test("does not accept a code absent from the profile", () => {
  assert.equal(
    profileContainsVerificationCode(code, {
      firstName: "Aryan",
      organization: "Codeforces",
      vkId: "some-other-id",
    }),
    false,
  );
});
