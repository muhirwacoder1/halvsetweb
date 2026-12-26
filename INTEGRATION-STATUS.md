# ZONO service integration status

Updated December 25, 2026. The development backend is deployed. The live reply status query returned `enabled: false` with a synthetic development identity. The project owner will add the OpenRouter key directly in Convex.

| Service | Verified configuration | Remaining work |
| --- | --- | --- |
| Convex | Project `zono`, team `muhirwa-alex`, development deployment `honorable-crow-414`. Functions deployed successfully. Clerk issuer and four R2 settings configured. | Test signed-in round trips from the app. |
| OpenRouter | Chat action and status query deployed. The last live check found replies disabled. | Add `OPENROUTER_API_KEY` in the development deployment and verify a real reply. Optionally set `OPENROUTER_MODEL`. |
| Clerk | App `ZONO`, ID `app_3Nw7m2RELzs28arm2zMVs20tnti`; Native API enabled; phone/password and SMS recovery factors enabled; Convex integration adds audience `convex`. | Test registration, sign-in, recovery, account phone changes, restart and logout from the app. |
| Cloudflare R2 | Private `zono-media-dev` bucket, Standard storage in Western Europe; public access disabled; local web CORS saved. Scoped token created after user approval, object read/write limited to this bucket. | Test authenticated avatar PUT/finalization/read/cancel with the deployed backend; add exact hosted origins when deploying the frontend. |

## Credential handling

The R2 token `zono-convex-dev-media` expires **January 23, 2027**. Rotate it before expiry. Its S3 access key and secret were transferred only to Convex server settings, not local files or client environment variables. The token-management value was not retained. `.env.local` is Git-ignored and contains public development connection values plus the deployment selector and issuer.

Convex server settings:

- `CLERK_FRONTEND_API_URL`: `https://caring-oriole-9782.clerk.accounts.dev`
- `R2_BUCKET`: `zono-media-dev`
- `R2_ENDPOINT`: `https://a31e737726410a1766818e517d4aff57.r2.cloudflarestorage.com`
- `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY`: saved as server settings; values intentionally omitted here.

R2 CORS allows GET, HEAD and PUT from `http://localhost:8092` and `http://127.0.0.1:8092`, with `Content-Type`, exposed `ETag`, and max age 3600. The bucket has no public URL.

## Implemented source

- Official Clerk Expo provider, native secure token cache, custom phone/password registration and sign-in, SMS recovery, verification, resend cooldown, and verified primary-phone changes. Additional session tasks block entry instead of being bypassed.
- ConvexProviderWithClerk, authenticated profile/preferences, indexed paginated conversation metadata, and official Agent component message history. Request IDs make retries idempotent. Local demo conversations are never automatically uploaded.
- Official R2 component plus authenticated upload intents, server-side ownership checks, five-minute signed URLs, finalization size/MIME checks, cancellation and scheduled abandoned-upload cleanup. Avatars permit JPEG/PNG/WebP up to 5 MiB; voice policy permits selected audio formats up to 10 MiB. Limits are checked at finalization, not an ingress byte cap. MIME headers are not a malware scan. Replaced avatar objects currently remain private in storage; retention cleanup is future work.
- Avatar picker/upload UI. Voice recording/playback and push delivery are unfinished.
- The Convex action calls OpenRouter with `openai/gpt-4.1-mini` by default. It includes up to 12 recent messages with a 12,000-character limit and an instruction based on the selected vibes. It omits earlier storage-only messages. Requests use `data_collection: deny` and `zdr: true`. These filters can restrict provider availability. A failed reply stays retryable without inserting another user message. Per-account limits cover new requests and retries.

## Validation and deployment

`npm run check` passed both TypeScript checks, 13 model and validation tests and 14 Convex regression tests. These include simulated OpenRouter replies, context isolation, retries, timeouts, concurrent sends, deleted conversations and rate limits. No provider credits were used in testing.

Web export and Android/iOS Hermes exports passed. These are compilation artifacts; browser interaction, physical-device tests and live service acceptance remain unverified.

On December 25, `npm run backend:deploy` completed successfully for `honorable-crow-414`. The live `chat:replyStatus` query returned the unconfigured state. This checked server availability and configuration only. Clerk sign-in and a billable OpenRouter response still need live verification.

To launch the app after adding the key, run

```sh
cd "/Users/alex/Desktop/projects/x code/test/zono"
npm run web
```

The existing ignored development configuration selects the intended deployment. If Convex requires authentication, sign in to the `muhirwa-alex` team. Do not deploy to production as part of this development check.

## Live acceptance checklist

1. Add the key in the [ZONO development deployment](https://dashboard.convex.dev/t/muhirwa-alex/zono/honorable-crow-414) under Settings → Environment Variables. Reopen the app, confirm that it identifies OpenRouter in the composer, then use a non-sensitive test message and a follow-up to verify context. Changing the key alone does not require a code deployment.
2. Use two distinct development accounts. Verify registration/SMS code, wrong-code errors, password sign-in, recovery, restart and logout. Clerk requires six-digit codes and a minimum 15-character password in this instance. Avoid sending paid SMS or changing an existing real account just to test.
3. Save a name/vibes and conversation as account A; reload and verify persistence. Retry a failed send and verify one saved message. Switch conversations during a pending send and confirm the new selection remains active.
4. Sign out, sign in as B, and confirm A's profile, history and avatar are absent. Backend regression tests also verify direct ID access is denied.
5. Upload a small supported avatar and verify persistence/reload. Try an unsupported type, an oversized file, cancellation and expired URLs. Confirm the bucket remains private and credentials never appear in the browser bundle.
6. Verify phone change only becomes primary after a correct code. Confirm notification preferences persist while delivery is clearly identified as unavailable.
7. Compare each screen and input/error state with the saved boards on phone-sized web, Android and iOS; test keyboards, back navigation and screen-reader labels.
