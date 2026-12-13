# place-card

The default branch is `main`. The design is [docs/design.md](docs/design.md) (screens in `docs/mockup.html`). The owner approved it on 2026-12-03, with Mexico as the only first country. Build in the order of its section 12, and keep the design up to date when a decision changes.

## Filing an issue (for AI agents and humans)

Open issues through the [issue forms](https://github.com/mnaoumov/place-card/issues/new/choose), not as blank issues. Filing from the CLI skips the form: copy every field of the matching form in `.github/ISSUE_TEMPLATE/` as a `### <label>` heading, in the form's order, and fill in each one.

## Commands

| Task             | Command                      |
| ---------------- | ---------------------------- |
| Dependency check | `npm run check:dependencies` |
| TypeScript check | `npm run build:compile`      |
| Lint             | `npm run lint`               |
| Format (check)   | `npm run format:check`       |
| Spellcheck       | `npm run spellcheck`         |
| Markdown lint    | `npm run lint:md`            |
| Test             | `npm run test`               |
| Build the page   | `npm run build`              |
| Run locally      | `npm run dev`                |
| Deploy           | `npm run deploy`             |

## Architecture

- **One Cloudflare Worker serves everything** (`wrangler.jsonc`). Static files come from `dist`, built by Vite from `src/page`. Only `/api/*` runs the Worker code (`assets.run_worker_first`), whose entry is `src/worker/main.ts`.
- **`src/worker/expand.ts`** follows a maps short link. It opens only `https` short links (`isShortLink`: `maps.app.goo.gl`, `goo.gl/maps`, `maps.apple`), at most `MAX_REDIRECTS` (5), with `redirect: 'manual'`. **It never opens the full maps link a short link leads to (`isFullMapsLink`)**: that link already holds the name and, from Google, the coordinates, and Google answered the deployed Worker's request for it with its `/sorry` bot check for 2 of 3 real links on 2026-12-03 (`docs/design.md` section 9). A redirect to `consent.google.com` or `google.com/sorry` is not opened either: its target is read from the `continue` parameter. A redirect to any other host is returned unopened.
- **`src/worker/handler.ts`** routes requests and checks `/api/expand` and `/api/lookup`: POST only, a 4 KB body cap, and a rate-limit binding each (`EXPAND_RATE_LIMIT` 30 and `LOOKUP_RATE_LIMIT` 20 a minute per client address). The link opener and the geocoder are injected, so the unit tests use fakes and never reach the network. A POST to `/share` reaches the Worker only when the service worker missed a share; it redirects to `/?share=missed` without reading the body.
- **`src/worker/lookup.ts`** is the geocoder adapter (`Geocoder`); **`src/worker/geoapify.ts`** is its only implementation. The key is the Worker secret `GEOAPIFY_API_KEY` (`.dev.vars` locally); without it `/api/lookup` answers 503. The colonia is read from Geoapify's `neighbourhood`, then `quarter`, then `suburb`, never `district`, which is the borough in Mexico City; `suburb` there is often a wider area (Roma for Roma Norte), so it comes last.
- **The page (`src/page`)**: `read-input.ts` reads links and coordinates without the network (`organic-maps.ts` decodes Organic Maps' `ge0` short links, following the app's `libs/ge0/parser.cpp`), `resolve.ts` decides what to look up, `address-format.ts` holds Google's address data for Mexico (and the `ZZ` default) and builds the card's lines, `card.ts` draws the card, `map.ts` loads MapLibre and OpenFreeMap only when a map opens (its worker URL is set explicitly, or tiles stay blank), and `sw.ts` is built as `/sw.js` to take Android shares and keep the page for offline use (its rules are in `offline.ts`: `/api/`, `/share` and `/sw.js` are never cached), and `saved-places.ts` keeps saved places in `localStorage` and reads and writes the export file (`place-card-saved-places`, version 1; an import is untrusted, so every field is checked; `readCardSnapshot` is the check a card link shares).
- **The hand-offs**: `catalog/apps/<id>.json` is one app each, checked against `catalog/app.schema.json` by `catalog.ts` when the page loads (`import.meta.glob`, so a new app is one new file) and by `catalog.test.ts`, which also keeps the schema's field list and the checker's equal. A level other than `copy-and-open` needs a `tested` date and version. `catalog.ts` builds each link (`{lat}`, `{lon}`, `{name}`, `{address}`, and `{ "json": ... }` for a JSON query value such as Uber's `drop[0]`). `apps-screen.ts` is the "Use in an app" screen, `app-preferences.ts` keeps pinned and hidden apps (`place-card.app-preferences`) and orders them, `card-link.ts` puts a card after `#card=` for the PC's QR code (`qr.ts`, drawn with `uqr`) and checks it on the way in, and `dom.ts` holds the small DOM helpers the screens share. `scripts/make-icons.ts` redraws the committed PNG icons.
- **Workers logs stay off.** `scripts/wrangler-config.test.ts` fails if `observability`, `logpush` or `tail_consumers` would keep request data, or if a `workers.dev` or preview address is turned on.
- **Tooling** comes from the `typescript-template` setup: ESLint, dprint, cspell (English with British spellings), markdownlint with a link check, commitlint and husky, all run through `jiti scripts/<name>.ts`. `scripts/eslint-config.ts` is the shared `defineEslintConfigs` from `@mnaoumov/typescript-dev-toolkit/linters/eslint-config` plus a short `customConfigs` list: the JSDoc / TSDoc rules for `src/`, the ES2023 and ES2024 `unicorn` re-enables (`lib` is ES2024), and `n/no-unsupported-features/node-builtins` off for `src/page`, which runs in the browser. `vite.config.ts` joins the shared root config files through `editContext`. Every other rule comes from the toolkit (`unicorn/no-null` off among them, because a mandatory value that can be absent is `null` here), and so do the ESLint plugins, so only `eslint-plugin-jsdoc` and `eslint-plugin-tsdoc` are devDependencies. Put a project setting in `customConfigs`, never a copy of a shared block.
- **`check:dependencies` is the toolkit's `assertCleanDependencies`**: it fails on an npm audit advisory and on any npm warning during install, a blocked install script included. `allowScripts` in `package.json` denies the dprint, esbuild and workerd install scripts, because each tool runs from its prebuilt platform package (`@cloudflare/workerd-<platform>` for workerd, which `wrangler dev` uses). Decide a new one with `npm install-scripts approve|deny <pkg>`. An advisory or warning nothing here can fix goes in `dependency-check-exceptions.json` (`advisory` or `warning`, `reason`, `expires`).
- **Deploying** needs a Cloudflare login (`npx wrangler login`). The custom domain `place.mnaoumov.dev` is created by `wrangler deploy` in the `mnaoumov.dev` zone.
