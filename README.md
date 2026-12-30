# AM5 motherboard database

Search, filter and compare every AMD AM5 motherboard in the
[Thriplerex spreadsheet](https://docs.google.com/spreadsheets/d/1NQHkDEcgDPm34Mns3C93K6SJoBnua-x9O-y_6hv8sPs).

Live at **https://am5mobo.razortek.nl**

## How it works

The site is static: SvelteKit pages that load one JSON file, served by Caddy.

```
spreadsheet ──fetch_sheet.py──▶ .xlsx ──build_data.py──▶ web/static ──pnpm build──▶ web/build
```

| Folder | Contents |
| --- | --- |
| `loaders/` | Reads the spreadsheet: headers, values, cell comments and photos |
| `scripts/` | `fetch_sheet.py`, `build_data.py`, `fetch_board_images.py` |
| `web/src/` | The site |
| `web/static/data`, `web/static/img` | Generated data and photos. Committed, so a deploy needs only Node |
| `tests/` | Checks on the loaders, the catalog and the built site |

## Run it

```bash
cd web
pnpm install
pnpm dev
```

## Update the data

A GitHub Action (`.github/workflows/update-sheet.yml`) does this every Monday.
It downloads the spreadsheet, rebuilds the data, runs every check and pushes to
`main`. If a check fails, the site keeps its current data and the Action opens
an issue. To run it now: Actions > Update from the sheet > Run workflow.

By hand, with [uv](https://docs.astral.sh/uv/):

```bash
uv run python scripts/fetch_sheet.py
uv run python scripts/build_data.py
```

A board's id comes from its brand and model (`loaders/ids.py`). When the
spreadsheet renames a board, add the old id to
`web/src/lib/utils/board_ids.ts` so existing links keep working.

## Test

```bash
uv run pytest                 # loaders and catalog
cd web && pnpm check && pnpm test
cd web && pnpm build && cd .. && uv run pytest -m browser
```

`python scripts/install_hooks.py` runs the first two before every commit.

## Deploy

Pushing to `main` on GitHub deploys to Google Cloud Run in about 5 minutes
(service `app`, project `central-perk-259621`, region `us-central1`).

## Scope

- The spreadsheet is the only source. No scraping of specs or shop prices.
- MSRP is not a default column: it differs per region and says little about
  what a board costs.
- The site is for people who care about VRM phases and lane sharing, so it
  shows the detail instead of hiding it.

## License

Do whatever you want with it. The data belongs to the people behind the
spreadsheet.
