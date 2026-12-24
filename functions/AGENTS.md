# Agent instructions

## Project overview

This directory contains the Firebase Cloud Functions backend for ChatAICloudFunction.
It runs on Node.js 22 and TypeScript, targets Firebase Functions v2, and uses the
`asia-east1` region.

The backend provides:

- Streaming and non-streaming text generation through Google, OpenAI, Anthropic,
  Mistral, DeepSeek, and xAI.
- Image generation and editing through Google, OpenAI, and Stability AI.
- Text-to-speech endpoints.
- Firebase Cloud Messaging topic operations and Firestore notification triggers.
- Google Play subscription verification, server timestamps, and image likes.

## Source layout

- `src/index.ts` initializes Firebase and exports the public functions. Keep this
  file as the entry point.
- `src/features/ai.ts` contains text-generation providers and streaming logic.
- `src/features/images.ts` contains image-generation and image-editing logic.
- `src/features/speech.ts` contains text-to-speech endpoints.
- `src/features/notifications.ts` contains FCM and Firestore notification logic.
- `src/features/account.ts` contains account, subscription, and image-like logic.
- `src/shared/http.ts` contains shared HTTP/App Check helpers.
- `src/constants.ts` and `src/utils.ts` contain shared constants and utilities.

## Change rules

1. Preserve existing exported Firebase function names and endpoint behavior unless
   the user explicitly requests an API change.
2. Keep provider-specific logic in the matching `src/features` module. Put shared
   behavior in `src/shared` instead of duplicating it.
3. Never commit API keys, service-account credentials, or other secrets. Use the
   existing Firebase Secret Manager environment variables.
4. Run `npm run build` after TypeScript changes when the local Node.js toolchain is
   available, and check for TypeScript diagnostics before handing off the change.

## Prettier rules

Formatting is defined by `.prettierrc.json`. For TypeScript and JavaScript changes:

- Use 2 spaces and spaces instead of tabs.
- Use double quotes, semicolons, and trailing commas where valid.
- Keep lines within 80 columns where practical.
- Use LF line endings.
- Run `prettier --write` on changed source files before finishing.
- Do not manually reformat generated output in `lib/` or dependencies in
  `node_modules/`.

If Prettier is installed locally, format the project with:

```bash
npx prettier --write "src/**/*.{ts,tsx,js,json}"
```
