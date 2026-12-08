# Scryfall Toolkit

<img src="assets/icons/icon128.png" width="96" height="96" align="right" alt="">

**A browser extension that adds what Scryfall leaves out:** a card clipboard shared by Scryfall and Tagger, Tagger's card and art tags on card pages, extra format legalities, search suggestions and saved searches, your collection's counts, deck tools, and a dark theme. EDHREC and CardTrader data are there when you turn them on.

<p>
  <a href="https://chromewebstore.google.com/detail/scryfall-toolkit-preview/ofpociogpmmgfjgjnfppnllabhjjnclf"><img src="https://developer.chrome.com/static/docs/webstore/branding/image/206x58-chrome-web-bcb82d15b2486.png" height="58" alt="Available in the Chrome Web Store"></a>
  <a href="https://addons.mozilla.org/firefox/addon/scryfall-toolkit/"><img src="https://extensionworkshop.com/assets/img/documentation/publish/get-the-addon-178x60px.dad84b42.png" height="58" alt="Get the add-on for Firefox"></a>
</p>

<p>
  <a href="https://chromewebstore.google.com/detail/scryfall-toolkit-preview/ofpociogpmmgfjgjnfppnllabhjjnclf"><img src="https://img.shields.io/chrome-web-store/v/ofpociogpmmgfjgjnfppnllabhjjnclf?label=Chrome%20Web%20Store&color=6f4f8f" alt="Chrome Web Store version"></a>
  <a href="https://addons.mozilla.org/firefox/addon/scryfall-toolkit/"><img src="https://img.shields.io/amo/v/scryfall-toolkit?label=Firefox%20Add-ons&color=6f4f8f" alt="Firefox Add-ons version"></a>
  <a href="https://github.com/Solomag/scryfall-toolkit/releases/latest"><img src="https://img.shields.io/github/v/release/Solomag/scryfall-toolkit?label=release&color=6f4f8f" alt="Latest release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MPL--2.0-6f4f8f" alt="License: MPL-2.0"></a>
</p>

Works in Chrome, Edge, Opera, Brave and other Chromium browsers, and in Firefox on desktop and Android. No account, no analytics, no server of ours.

<sub>An independent project. Not produced, endorsed or approved by Scryfall, Wizards of the Coast, EDHREC, CardTrader or Cardmarket.</sub>

## Screenshots

A Scryfall card page with the extension's dark theme, the extra Premodern legality, the card tags under the printings and the clipboard in the corner:

![A Scryfall card page: Counterspell with tags, an extra legality and the clipboard](store-assets/01-card-page.png)

Search results with the clipboard open — a tick marks the cards already in it, `+` adds the rest:

![Search results with three cards in the open clipboard](store-assets/02-search-clipboard.png)

<details>
<summary>Close-ups: tags, the legality block, the clipboard</summary>

![Counterspell's card tags and art tags](assets/shots/tags.png)

![The legality block with Premodern added](assets/shots/legality.png)

![The shared card clipboard](assets/shots/cardclip.png)

</details>

## Features

| | |
| --- | --- |
| **Shared clipboard** | Press `+` on any printing — in every search view or on a card page. The list follows you across Scryfall and Tagger with set codes and collector numbers, and copies as a deck list. `+ All` adds every result of a search, Shift with a second `+` adds every card in between, the open list shows its total price, and you can keep several named lists. |
| **Card and art tags** | Tagger's tags on the card page, next to the printings. Click a tag to search by it. Related cards with image previews. |
| **Extra format legalities** | Heritage, Classic Legacy, Peak Legacy and Premodern in Scryfall's own legality block. Reorder or hide any row. |
| **Search help** | Suggestions for Scryfall's syntax as you type (every Tagger tag, every set, formats, colours, rarities), saved searches, a query builder, and an optional filter added to every search (`game:paper`, `lang:en`…). Search Scryfall from the right-click menu or by typing `sf` and a space in the address bar. |
| **Your collection** | Load a CSV export from Moxfield, Manabox, Archidekt, Deckbox and others: card pages, search results and deck lists show how many copies you own and what a deck still lacks. Kept in the browser only. |
| **Deck pages** | A token list, stacked cards, a No Prices mode, a legality check in Commander or any other format, and a count of the deck's cards by Tagger tag. |
| **In the deck editor** | Three more tools: an improved Clean Up that sorts the deck and puts lands back in their column, and a Scryfall search that adds cards without leaving the editor — both **on** by default — and EDHREC's suggestions for this deck and commander, **off** until you turn them on. |
| **Dark theme** | For Scryfall and Tagger. Follows your system until you pick otherwise. |
| **Optional extras** | EDHREC deck usage and Salt Meter, CardTrader prices for the exact printing (with your own API key), finish badges, type and mana search links, set and printing filters by platform (Paper, Arena, MTGO), and "Search on" links to Card Kingdom, Mana Pool and Cardsphere. |

Every feature in detail: **[docs/FEATURES.md](docs/FEATURES.md)**.

> [!NOTE]
> **A question in 2.4.8.** We are thinking about removing the three deck editor tools. After the update the settings page opens once and asks whether you use them: *I don't need them* (turns them off), *I need them*, or *Don't care*. Each answer opens a short Google Form with that answer filled in; nothing is sent unless you press Submit there. *Don't answer* closes the question.

> [!TIP]
> **The dark theme paints over Scryfall's own styles** rather than replacing them. When Scryfall changes its markup, a page can come out partly unthemed until the extension is updated. Everything else keeps working.

## Install

**From the store** — the easy way, with automatic updates:

- **Chrome, Edge, Opera, Brave and other Chromium browsers:** [Chrome Web Store](https://chromewebstore.google.com/detail/scryfall-toolkit-preview/ofpociogpmmgfjgjnfppnllabhjjnclf)
- **Firefox, desktop and Android:** [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/scryfall-toolkit/)

<details>
<summary><b>Manually, from a release archive</b></summary>

1. Download the archive for your browser from the [latest release](https://github.com/Solomag/scryfall-toolkit/releases/latest): `scryfall-toolkit-<version>.zip` for Chromium browsers, or `scryfall-toolkit-<version>-firefox.zip` for Firefox.
2. Unzip it into a folder you keep.
3. Chromium browsers: open `chrome://extensions` (or `opera://extensions`), turn on **Developer mode**, choose **Load unpacked** and pick the unzipped folder — the one with `manifest.json` in it.
4. Firefox: open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on** and pick that `manifest.json`. Firefox keeps it only until it is closed; for a permanent install use the store.

To update, replace the folder's contents and press **Reload** on the extension. Keeping the same folder keeps your clipboard and settings.

</details>

## Settings

The toolbar button opens a popup with the switches you reach for most — theme, tags, clipboard, EDHREC — and a link to the full settings page. Every section that changes a Scryfall page has a **?** that shows where on the page its panel goes.

![The settings page: General, Tags and CardClip, with the "?" beside each heading](store-assets/readme-settings.png)

| Section | What is in it |
| --- | --- |
| **General** | Settings language (the controls added to Scryfall are always in English) and theme |
| **Tags** | Card and art tags, related cards, a Tagger link on search results |
| **CardClip** | The clipboard, its copy format, the per-printing `+` |
| **Search** | Syntax suggestions, saved searches, the query builder, a filter for every search |
| **Visibility** | Per platform (Paper, Arena, MTGO): what shows in the prints table, search and the sets list; prices (USD, EUR, TIX, CardTrader) and store links |
| **Additional info** | One-line features with their own switch and **Set up**: the finish column, type and mana search, EDHREC popularity and Salt Meter |
| **Legality** | The extra formats and their order |
| **Scryfall Deckbuilder** | The deck page and deck editor tools, each with its own switch and a **?** |
| **Collection** | Load or remove your collection CSV, and whether pages show the counts |
| **Diagnostics** | What the deck modules found on the last editor page, for bug reports |

## Privacy

Settings, the clipboard and your collection stay in the browser's local storage. There is no account, no analytics and no server of ours. The extension talks only to Scryfall and Scryfall Tagger, and to EDHREC and CardTrader once you turn those on — the browser asks for that access at that moment. The deck editor question above opens a Google Form only when you answer it. Request by request: **[PRIVACY.md](PRIVACY.md)**.

## FAQ and support

- **[docs/FAQ.md](docs/FAQ.md)** — where the data comes from, what is sent where, the CardTrader key, and what to do when something looks wrong.
- **[CHANGELOG.md](CHANGELOG.md)** and **[Releases](https://github.com/Solomag/scryfall-toolkit/releases)** — what changed in each version.
- **[Issues](https://github.com/Solomag/scryfall-toolkit/issues)** — bug reports and ideas. For a deck editor problem, include the **Diagnostics** section from the settings page.
- **[docs/ROADMAP.md](docs/ROADMAP.md)** — what is deliberately not being worked on right now.

## Development

```
npm install      # linkedom, for the tests
npm test         # the test suites, ending with a build-and-load check of the archive
npm run render   # draw every panel in a real Chrome and measure it at four widths
npm run package  # build both release archives into dist/
```

The suites run on linkedom, without layout or CSS; `npm run render` covers what they cannot see and needs Chrome, so it is not part of `npm test`. Scryfall can change its markup at any time, so before a release run the live pass in **[docs/RELEASE_CHECKLIST.md](docs/RELEASE_CHECKLIST.md)**.

Release archives are built by CI from the tag and uploaded to both stores; the workflow prints the SHA-256 of each file it publishes. A zip built locally is for trying things out.

## License and third-party notices

This project's own code is **MPL-2.0** — see [`LICENSE`](LICENSE).

Material from other projects keeps its own licence and notice. The MPL covers none of it and grants no rights in anyone's trademarks:

| Files | Terms |
| --- | --- |
| `assets/data/oracle-tags.txt`, `assets/data/illustration-tags-1.txt`, `assets/data/illustration-tags-2.txt` | MoxTags v1.8.3 data — MIT, © 2026 Nate Finch |
| `assets/icons/clip.svg`, `assets/icons/duplicate.svg`, `assets/icons/trash.svg` | CardClip icons — MIT, © 2022 Jacob Hearst |
| `assets/icons/cardtrader.svg`, `assets/icons/cardtrader.png` | Third-party brand marks, **not covered by any licence of this project**. No permission was requested from those services and none was received; they ship on the basis set out in `THIRD_PARTY_NOTICES.md` — the mark says whose data is on screen, is never altered, and sits on a control that already carries the name in words. |
| `assets/icons/cardmarket-white.png` | **Cardmarket's symbol**, cropped out of the logo file they publish for download and used on their terms. Drawn as a mask, so the shape is theirs and the colour is the heading's own ink. `THIRD_PARTY_NOTICES.md` quotes the terms and says what is done to stay inside them. |
| `manifest.json`, `package.json`, and everything under `src/` and `assets/` that is not listed above | MPL-2.0 |

Full detail, source by source: **[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)**. Licence texts are in [`assets/licences/`](assets/licences/) and ship inside the extension archive. The store badges are Google's and Mozilla's, used as their branding guidelines describe.
