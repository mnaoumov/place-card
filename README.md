# Place Card

[![Buy Me a Coffee](https://img.shields.io/badge/Buy%20Me%20a%20Coffee-ffdd00?logo=buy-me-a-coffee&logoColor=black)](https://www.buymeacoffee.com/mnaoumov) [![CI](https://img.shields.io/github/actions/workflow/status/mnaoumov/place-card/ci.yml?branch=main&label=CI)](https://github.com/mnaoumov/place-card/actions/workflows/ci.yml) [![License](https://img.shields.io/github/license/mnaoumov/place-card)](https://github.com/mnaoumov/place-card/blob/main/LICENSE)

A place, from a maps app or your current location, turned into what you need next:

1. an address card with a copy button for each standard line, for shopping sites and apps;
2. a taxi app opened with the place as the destination;
3. a delivery app opened with the place as the delivery address, prefilled where the app allows and ready to paste where it does not.

Status: early. The [design](docs/design.md) was approved on 2026-12-03. It starts as a web app for PC and Android, for Mexico first; iPhone comes later. What exists today is the helper that expands maps short links (`/api/expand`), with a one-field preview page at [place.mnaoumov.dev](https://place.mnaoumov.dev).

## How it works

One Cloudflare Worker serves the page and a small helper:

- `POST /api/expand` with `{"url": "<maps short link>"}` follows the link's redirects and answers with the full link it stands for. A web page cannot do this itself, because the browser hides where a redirect leads.
- It opens only maps short links (`maps.app.goo.gl`, `goo.gl/maps`, `maps.apple`), at most five of them, and limits requests per minute, so it cannot be used to reach other sites. The full Google Maps or Apple Maps link they lead to is returned without being opened: it already holds the place, and Google answers a server that opens it with a bot check.
- It accepts only POST, so a place is never part of a web address a server could log, and Workers logs are switched off in [`wrangler.jsonc`](wrangler.jsonc), with a test that fails if they are turned on.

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
npm run dev      # builds, then serves the page and the Worker locally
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
