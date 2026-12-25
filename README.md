# Place Card

[![Buy Me a Coffee](https://img.shields.io/badge/Buy%20Me%20a%20Coffee-ffdd00?logo=buy-me-a-coffee&logoColor=black)](https://www.buymeacoffee.com/mnaoumov) [![CI](https://img.shields.io/github/actions/workflow/status/mnaoumov/place-card/ci.yml?branch=main&label=CI)](https://github.com/mnaoumov/place-card/actions/workflows/ci.yml) [![License](https://img.shields.io/github/license/mnaoumov/place-card)](https://github.com/mnaoumov/place-card/blob/main/LICENSE)

A place, from a maps app or your current location, turned into what you need next:

1. an address card with a copy button for each standard line, for shopping sites and apps;
2. a taxi app opened with the place as the destination;
3. a delivery app opened with the place as the delivery address, prefilled where the app allows and ready to paste where it does not.

<!-- markdownlint-disable MD033 -->
<img src="images/address-card.png" alt="The address card for Londres 247 in Mexico City: street and number, apartment, colonia, postal code, city, state, country and courier notes, each with its own Copy button, then Copy the whole address and Use in an app" width="320">
<!-- markdownlint-enable MD033 -->

Status: released on 2026-12-14, for Mexico first, as a web app for PC and Android, and on iPhone through an Apple Shortcut you make once ([iPhone](#iphone)). The [design](docs/design.md) was approved on 2026-12-03. It is the address card at [place.mnaoumov.dev](https://place.mnaoumov.dev): paste a maps link, an address or coordinates, share a place from a maps app on Android or iPhone, or use your location, and get one line per address part with a copy button on each. Save a card to keep it in this browser, with its edited lines, apartment and notes; saved places open offline, and move between browsers as an exported file. From the card, "Use in an app" copies the address and opens a taxi or delivery app for Mexico (Uber, DiDi, inDrive, Uber Eats, Rappi, DiDi Food), with apps you can pin or hide. Each app says in words whether it takes the place: Uber and inDrive open with the destination filled in, and in the others you paste the copied address. On a PC, a QR code opens the same card on your phone.

## How it works

One Cloudflare Worker serves the page and a small helper:

- `POST /api/expand` with `{"url": "<maps short link>"}` follows the link's redirects and answers with the full link it stands for. A web page cannot do this itself, because the browser hides where a redirect leads.
- It opens only maps short links (`maps.app.goo.gl`, `goo.gl/maps`, `maps.apple`), at most five of them, and limits requests per minute, so it cannot be used to reach other sites. The full Google Maps or Apple Maps link they lead to is returned without being opened: it already holds the place, and Google answers a server that opens it with a bot check.
- `POST /api/lookup` with `{"query": "<address or name>"}` or `{"point": {"lat": .., "lon": ..}}` looks the place up with [Geoapify](https://www.geoapify.com/), so Geoapify sees the place but not who asked. Its key is a Worker secret, `GEOAPIFY_API_KEY`; without it the page says lookups are not set up and still shows what the link held.
- `POST /api/colonias` with `{"point": {"lat": .., "lon": ..}}` answers with up to three colonias that businesses near the point give, from [INEGI's DENUE](https://www.inegi.org.mx/app/mapa/denue/). The page asks only when a Mexican card's colonia line is empty, and fills the line only when you tap a name. Its token is a Worker secret, `DENUE_TOKEN`; without it no names are offered.
- All three accept only POST, so a place is never part of a web address a server could log, and Workers logs are switched off in [`wrangler.jsonc`](wrangler.jsonc), with a test that fails if they are turned on.

The page reads Google Maps, Apple Maps, Waze, OpenStreetMap and `geo:` links and coordinates on the device. The card's line order and checks come from Google's open address data. The map is [OpenFreeMap](https://openfreemap.org/) and loads only when it is opened. An Android share is taken by the service worker and never leaves the device. Saved places are kept in the browser's own storage, with no account, sync, analytics or cookie, and the service worker keeps the page itself so they open with no connection.

## iPhone

iOS does not let a web app join the Share menu, so an Apple Shortcut does it. It takes what a maps app shares and opens the card page with it. The place travels after `#text=` in the link it opens, and a browser never sends that part to a server, so the place is never in a web address a server could log.

To make it, in the Shortcuts app:

1. Tap **+** to make a new shortcut, and name it `Place Card`.
2. Open its details (the **i** button, or the name at the top and then **Details**), turn on **Show in Share Sheet**, and tap **Done**.
3. Tap the input types in the first block, **Receive Any input from Share Sheet**, and keep only **URLs** and **Text**. Set **If there's no input** to **Get Clipboard**, so a copied link works when the shortcut is run from the Home Screen.
4. Add the **Text** action and put the **Shortcut Input** variable in it. This joins a shared name and link into one text.
5. Add the **URL Encode** action, set to **Encode**, with the **Text** from step 4 as its input.
6. Add the **URL** action with `https://place.mnaoumov.dev/#text=` followed by the **URL Encoded Text** variable, with no space between them.
7. Add the **Open URLs** action.

Then share a place from Apple Maps or Google Maps and pick **Place Card** in the Share menu. The card opens in Safari. A web app added to the Home Screen keeps its own saved places, apart from Safari's.

These steps have not been tried on an iPhone yet.

## See also

| Project | Features | How `Place Card` differs |
| --- | --- | --- |
| [`Maps2Uber`](https://github.com/vasilyespana/maps2uber-android) | Android app; turns a shared Google Maps place into an Uber ride link | Covers part of the same goal: Uber only, no address card, Android only |
| [`maps-to-uber-link`](https://github.com/Proyectoscol/maps-to-uber-link) | Chrome extension; turns a Google Maps place into an Uber link | Covers part of the same goal: Uber only, no address card, desktop Chrome only |

Last searched for similar projects on 2026-12-03.

## Development

```bash
npm install
npm run build    # builds the page into dist/
npm run dev      # builds, then serves the page and the Worker locally; put GEOAPIFY_API_KEY=<key> in .dev.vars for lookups, and DENUE_TOKEN=<token> for colonia choices
npm test
```

[CONTRIBUTING.md](CONTRIBUTING.md) lists every check CI runs.

## Contributing

Corrections to the app catalog are especially welcome.

## Support

<!-- markdownlint-disable MD033 -->

<a href="https://www.buymeacoffee.com/mnaoumov" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me A Coffee" height="60" width="217"></a>

<!-- markdownlint-enable MD033 -->

### Filing an issue (for AI agents and humans)

Open issues through the [issue forms](https://github.com/mnaoumov/place-card/issues/new/choose), not as blank issues.

Filing from the CLI or the API (`gh issue create --body`, or an AI agent filing for you) skips the form, and `gh issue create --template` cannot load an issue form. In that case, open the matching form in [`.github/ISSUE_TEMPLATE/`](https://github.com/mnaoumov/place-card/tree/HEAD/.github/ISSUE_TEMPLATE), copy every field as a `### <label>` heading in the form's order, and fill in each one. Always state the version you used and your operating system.

## License

[MIT](LICENSE)
