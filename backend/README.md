# CodePulse Backend

Node.js + Express + MongoDB backend for the existing React frontend.

## Run

```bash
cp .env.example .env
npm install
npm run dev
```

The API runs on `http://localhost:4000`.

## Core integration

- `/api/v1/auth/*` authentication + email OTP
- `/api/v1/codeforces/*` handle verification + synchronization
- `/api/v1/analytics/*` dashboard analytics
- `/api/v1/problems/*` problem explorer/history
- `/api/v1/recommendations/*` personalized practice
- `/api/v1/ai/*` AI coach/insights/reports
- `/api/v1/progress/*` progress
- `/api/v1/contests/*` contests
- `/api/v1/users/*` profile/settings/account deletion

After a successful Codeforces verification, the initial sync imports profile, submissions, problem metadata and contests, then creates the first daily recommendations and AI insight before completing the setup flow.

## Email

Configure at least one real email provider for OTP and password-reset delivery:

- **SMTP:** Set `SMTP_HOST`, `SMTP_USER`, and `SMTP_PASS`. Use port `587` with `SMTP_SECURE=false` (STARTTLS), or port `465` with `SMTP_SECURE=true`. `EMAIL_FROM` must be accepted by your provider; if omitted, the authenticated SMTP user is used.
- **Resend:** Set `RESEND_API_KEY` and `RESEND_FROM_EMAIL`. The sender address/domain must be verified with Resend. The restricted onboarding sender is not used.
- **Brevo:** Set `BREVO_API_KEY` and `EMAIL_FROM`; the sender address/domain must be verified with Brevo.

On Render, prefer Brevo or Resend's HTTP API; outbound SMTP may be blocked. Configure one provider at a time while diagnosing delivery. The backend reports success only after a provider accepts the request, and Render logs identify the provider and its message ID when available. Acceptance does not guarantee inbox placement; check that provider's delivery/activity logs, sender-domain authentication (SPF/DKIM), and the recipient's spam folder.

## Codeforces

The service uses the public Codeforces API for `user.info`, `user.status`, `user.rating`, `problemset.problems`, and lazy contest standings. Codeforces currently documents a global API request limit of one request every two seconds, so the backend serializes Codeforces calls through a throttled request queue.

## Verification

The current frontend asks the user to add the generated verification code to a Codeforces profile field and then presses Verify Ownership. The backend checks public profile fields for the challenge before enabling synchronization.

# Backend + AI Integration

The supplied frontend expects the REST paths in `backend/src/routes`.

Flow:

React → Express → MongoDB / Codeforces API
React → Express → Python FastAPI → LLM

The Node service owns authentication, persistence, Codeforces synchronization, analytics, recommendations, conversations and authorization. The Python service is stateless and receives only the authenticated user's summarized analytics/context.

Codeforces synchronization stores individual submissions and problem metadata, which allows incremental updates and user-specific analytics. The Codeforces API exposes `user.info`, `user.status`, `user.rating`, and `problemset.problems`; requests are throttled to respect the current API rate limit.
