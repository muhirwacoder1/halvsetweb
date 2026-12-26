# ZONO companion

React Native / Expo 57 app based on the saved ZONO Behance case study. Clerk and private Cloudflare R2 are configured for development. The Convex development backend is deployed. OpenRouter activation and end-to-end checks are pending.

## Run

```sh
cd "/Users/alex/Desktop/projects/x code/test/zono"
npm ci --legacy-peer-deps
npm run backend:deploy
npm run web
```

The existing Git-ignored `.env.local` selects ZONO's development resources. For a fresh checkout, set `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY`, `EXPO_PUBLIC_CONVEX_URL` and `CONVEX_DEPLOYMENT`. The Clerk issuer and R2 credentials belong in Convex's server settings; never prefix secrets with `EXPO_PUBLIC_`.

## OpenRouter text replies

In [ZONO development](https://dashboard.convex.dev/t/muhirwa-alex/zono/honorable-crow-414), open Settings → Environment Variables. Add `OPENROUTER_API_KEY` there. The optional `OPENROUTER_MODEL` setting defaults to `openai/gpt-4.1-mini`. Use a chat model that supports the requested privacy filters. Keep the key out of Expo and Git.

The development backend already includes the reply functions. After adding the key, reopen the app or start it with `npm run web`. In a signed-in chat, send a short test message and a follow-up. Verify that each has one assistant reply and that the conversation survives reopening. These requests use OpenRouter credits. If the key is absent, the app still saves messages and shows that replies are off.

The backend sends up to 12 recent messages from this chat, capped at 12,000 characters, plus the selected companion style. Storage-only messages reset the context window. The request omits account identifiers, profile names and media. Anything typed directly in the chat can be part of the request. ZONO requests restrictive provider routing and caps output at 400 tokens. The app allows eight attempts per account per minute, including retries. A failed reply can be retried without duplicating the user's message.

Web uses http://localhost:8092. `npm run android` and `npm run ios` open configured development environments. Native compilation exports do not install the app or prove device behavior.

To review the original local demo, set `EXPO_PUBLIC_DEMO_MODE=true` before starting Expo. The demo stores data with AsyncStorage and labels its scripted replies. It does not upload local conversations. `npm run preview:offline` builds that demo into `zono-preview.html`; normal localhost development is preferred, and this session's browser policy does not permit opening that local file.

## Coverage

Implemented source includes custom Clerk phone/password authentication and recovery, verification, editable companion preferences, text chat and history in Convex, OpenRouter text replies, settings, notification preference switches, account name, verified phone changes and private R2 avatars.

Voice recording/playback, push delivery and full visual matching are unfinished. OpenRouter replies still need live verification. Geist substitutes for Cabinet Grotesk. The mark is a vector interpretation. See `DESIGN-AUDIT.md` for each reference screen and `INTEGRATION-STATUS.md` for resource details and live acceptance steps. The scoped R2 credential expires January 23, 2027.

Reference boards remain in `reference/` and are not used as app screenshots. Design reference: https://www.behance.net/gallery/258423599/ZONO-AI-Companion-App-UXUI-Case-Study

## Checks

```sh
npm run check
npm run build:web
npx expo export --platform android --platform ios --output-dir dist-native
```

The check command runs application and backend TypeScript, 13 model and validation tests and 14 Convex tests. Tests simulate OpenRouter responses. Live authentication, storage, visual fidelity and native installation need separate checks.
# halvsetweb
