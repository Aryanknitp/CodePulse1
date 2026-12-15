import { User } from "../models/User.js";
import { SyncJob } from "../models/SyncJob.js";
import { AppError, asyncHandler } from "../utils/errors.js";
import { randomCode } from "../utils/crypto.js";
import { env } from "../config/env.js";
import { getUserInfo } from "../services/codeforces.js";
import { profileContainsVerificationCode } from "../services/codeforcesVerification.js";
import { syncUser } from "../services/sync.js";

// Connection Controller for CodeForces
export const connect = asyncHandler(async (req, res) => {
  const handle = String(req.body?.handle || "").trim();
  if (!/^[A-Za-z0-9_.-]{3,24}$/.test(handle))
    throw new AppError(400, "Invalid Codeforces handle.", "VALIDATION_ERROR");
  const info = await getUserInfo(handle);
  if (!info?.length)
    throw new AppError(
      404,
      "Codeforces handle not found.",
      "CF_HANDLE_NOT_FOUND",
    );
  const code = randomCode("CFI");
  const user = await User.findById(req.user._id);
  user.codeforcesHandle = info[0].handle;
  user.codeforcesVerified = false;
  user.cfVerificationCode = code;
  user.cfVerificationExpiresAt = new Date(
    Date.now() + env.cfVerificationTtlMinutes * 60000,
  );
  user.cfVerificationAttempts = 0;
  await user.save();
  res.json({
    handle: info[0].handle,
    status: "pending",
    verificationCode: code,
    expiresAt: user.cfVerificationExpiresAt,
    message: "Handle found. Complete ownership verification.",
  });
});
// VerifyOwnership Controller for verification purpose
export const verifyOwnership = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id).select("+cfVerificationCode");
  if (user?.codeforcesVerified)
    return res.json({
      handle: user.codeforcesHandle,
      codeforcesVerified: true,
      alreadyVerified: true,
    });
  if (!user?.codeforcesHandle)
    throw new AppError(
      400,
      "Connect a Codeforces handle first.",
      "CF_NOT_CONNECTED",
    );
  if (user.cfVerificationAttempts >= env.cfVerificationMaxAttempts)
    throw new AppError(
      429,
      "Too many verification attempts.",
      "CF_TOO_MANY_ATTEMPTS",
    );
  if (
    !user.cfVerificationExpiresAt ||
    user.cfVerificationExpiresAt < new Date()
  )
    throw new AppError(
      410,
      "Codeforces verification expired. Start again.",
      "CF_VERIFICATION_EXPIRED",
    );

  user.cfVerificationAttempts += 1;

  const info = (await getUserInfo(user.codeforcesHandle))[0];
  if (!info) {
    await user.save();
    throw new AppError(
      404,
      "Codeforces handle not found.",
      "CF_HANDLE_NOT_FOUND",
    );
  }

  // The challenge is checked against Codeforces' public user.info fields,
  // including the VK/OpenID fields exposed for social-service profiles.
  const valid = profileContainsVerificationCode(user.cfVerificationCode, info);

  if (!valid) {
    await user.save();
    throw new AppError(
      401,
      "Verification code was not found on the Codeforces profile. Save it and try again.",
      "CF_OWNERSHIP_NOT_VERIFIED",
      {
        attemptsLeft: Math.max(
          0,
          env.cfVerificationMaxAttempts - user.cfVerificationAttempts,
        ),
      },
    );
  }

  user.codeforcesVerified = true;
  user.cfVerificationCode = undefined;
  user.cfVerificationExpiresAt = undefined;
  user.cfVerificationAttempts = 0;
  await user.save();
  res.json({ handle: user.codeforcesHandle, codeforcesVerified: true });
});

// Real Verification Challenge is here
export const verificationChallenge = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id).select("+cfVerificationCode");
  if (!user?.codeforcesHandle || user.codeforcesVerified) {
    throw new AppError(
      404,
      "No pending Codeforces verification.",
      "CF_VERIFICATION_NOT_PENDING",
    );
  }
  if (
    !user.cfVerificationCode ||
    !user.cfVerificationExpiresAt ||
    user.cfVerificationExpiresAt < new Date()
  ) {
    throw new AppError(
      410,
      "Codeforces verification expired. Start again.",
      "CF_VERIFICATION_EXPIRED",
    );
  }
  res.json({
    handle: user.codeforcesHandle,
    verificationCode: user.cfVerificationCode,
    expiresAt: user.cfVerificationExpiresAt,
    attemptsLeft: Math.max(
      0,
      env.cfVerificationMaxAttempts - (user.cfVerificationAttempts || 0),
    ),
  });
});
// Sync Controller
export const sync = asyncHandler(async (req, res) => {
  let resolveJob;
  const jobCreated = new Promise((resolve) => {
    resolveJob = resolve;
  });
  const syncPromise = syncUser(req.user._id, {
    includeProblemset: true,
    onJobCreated: resolveJob,
  });
  syncPromise.catch((error) => {
    console.error("[codeforces] Initial sync failed:", error.message);
  });

  const job = await Promise.race([jobCreated, syncPromise]);
  if (!job) {
    throw new AppError(
      409,
      "Connect and verify a Codeforces handle before syncing.",
      "CF_NOT_VERIFIED",
    );
  }
  res.status(202).json({
    message: "Synchronization started.",
    job: { id: String(job._id), status: job.status, stages: job.stages },
  });
});

export const syncStatus = asyncHandler(async (req, res) => {
  if (!/^[a-f\d]{24}$/i.test(req.params.jobId)) {
    throw new AppError(404, "Sync job not found.", "SYNC_JOB_NOT_FOUND");
  }
  const job = await SyncJob.findOne({
    _id: req.params.jobId,
    userId: req.user._id,
  }).lean();
  if (!job) {
    throw new AppError(404, "Sync job not found.", "SYNC_JOB_NOT_FOUND");
  }
  res.json({
    job: {
      id: String(job._id),
      status: job.status,
      stages: job.stages,
      error: job.error,
    },
  });
});

// Profile Controller
export const profile = asyncHandler(async (req, res) => {
  if (!req.user.codeforcesHandle)
    throw new AppError(
      404,
      "No Codeforces account connected.",
      "CF_NOT_CONNECTED",
    );
  res.json(req.user.cfProfile || { handle: req.user.codeforcesHandle });
});

// Disconnnection Controller from codefoces account
export const disconnect = asyncHandler(async (req, res) => {
  const user = req.user;
  user.codeforcesHandle = undefined;
  user.codeforcesVerified = false;
  user.cfProfile = undefined;
  user.cfVerificationCode = undefined;
  user.cfVerificationExpiresAt = undefined;
  await user.save();
  res.json({ message: "Codeforces account disconnected." });
});
