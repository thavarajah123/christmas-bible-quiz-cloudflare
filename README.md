# Christmas Bible Quiz – Cloudflare V4.2

Separate deployment. This does not replace your Render backup, and existing Render data is not imported.

## GitHub and Cloudflare setup
1. Create a private GitHub repository named christmas-bible-quiz-cloudflare.
2. Upload the contents of this folder (not the outer ZIP), including src/ and public/. Keep wrangler.jsonc and package.json in the repository root.
3. Cloudflare dashboard > Workers & Pages > Create application > Import a Git repository > GitHub. Grant access to this new repository only.
4. Worker name: christmas-bible-quiz-cloudflare (must match wrangler.jsonc). Branch: main. Root directory: empty/default. Build command: leave blank (no static build). Deploy command: npx wrangler deploy. Wrangler is installed by the project's npm dependency step.
5. Deploy. The SQLite-backed QuizRoom Durable Object is configured by wrangler.jsonc.
6. Open the deployed Worker > Settings > Variables and Secrets. Add a Secret named ADMIN_PASSWORD with a long private password, then deploy the configuration change. Never commit the password in GitHub. Admin login fails closed until the secret is configured.
7. Open the provided workers.dev URL for players; append /admin for host. Open lobby and test with two phones using different internet connections. Export CSV before resetting.

## Local development (optional)
npm install
Create a .dev.vars file containing ADMIN_PASSWORD="your-local-test-password".
npm run dev
npm run deploy (requires Cloudflare login and account; for CLI secrets run npx wrangler secret put ADMIN_PASSWORD after first deploy).

## Design
Uses a single SQLite-backed Durable Object for shared game state. Reads and updates are serialized and stored durably. State expires questions on incoming requests based on server time, so there is no need for a continuously running timer. The UI retains existing polling, same 20 questions per round in shuffled order, 7/8/5 difficulty distribution, 15s question timer, 380 points, optional sudden-death, and CSV export. One event per deployment, up to 100 participants. Durable Objects and Workers limits apply; monitor request usage for larger events.
The 100-question bank is bundled in the backend, not in public assets. New service starts with no players and no scores. Test in the actual Cloudflare environment before the event. Node mock tests are included: node test.mjs. These test the API and storage logic but do not emulate the Cloudflare runtime itself.
