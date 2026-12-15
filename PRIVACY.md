# Privacy policy — Scryfall Toolkit

**Last updated: 2026-10-01**

This policy describes what the extension does with data, and it changes when the code
changes — not when the version number does. A version beside the date said nothing a
reader could act on and went stale four releases before anyone noticed, because the file
carrying it was the one document the version tool did not write.

This is what this extension actually does with data, written from the shipped code in
this repository rather than from intention. If the code changes, this document changes
with it.

Scryfall Toolkit is an independent extension. It is not produced, endorsed or approved by
Scryfall, EDHREC or CardTrader. There is no account, no server of ours, and no analytics.

## The short version

- Your settings and your card clipboard stay in your browser.
- Nothing is sold, shared with advertisers, or sent to any server of ours. We have no
  server and collect nothing.
- The extension does talk to Scryfall, Tagger, EDHREC and CardTrader, because that is
  where the features get their data. Those requests contain card identifiers and, for
  EDHREC, the card name. Details below.
- Your CardTrader personal access token is stored only in your browser and is sent only
  to CardTrader's API.

## What is stored, and where

All of it is in `chrome.storage.local`, which is local to your browser profile and is not
synchronised to any account.

| Stored | Why |
| --- | --- |
| Your card clipboard: card name, set code, collector number, Scryfall link — and any other named lists you keep | the shared clipboard feature |
| Your collection, if you load one: how many copies of each card and printing (names, set codes, collector numbers, counts), the file's name and when it was loaded | showing how many copies you own. The file is read in the settings page and only these counts are kept; nothing from it is sent anywhere. **Delete the collection** in the settings removes them. |
| Saved searches, and saved searches per deck (the deck's id and the queries) | the saved-search features |
| Every setting in the popup: theme, tag and price options, thresholds, format order and visibility, language choices | so the extension behaves the same next time |
| Your CardTrader personal access token | the optional CardTrader price feature |
| Cached data: tag indexes, Scryfall set categories, set platforms, discovered format names | to avoid re-downloading large lists |
| EDHREC's answers for up to 250 recent cards and commanders, with the timing of the request queue (`edhrecState`); the CardTrader request timing (`traderThrottle`) | so the same page is not asked for twice and the services' rate limits hold across restarts |
| Whether the deck editor modules started, and what went wrong if they did not (`deckModuleStatus`), with the path of the deck page it was read on — which includes your Scryfall username | the **Diagnostics** section of the settings page |
| How you last chose to view results in the deck editor's panels (`deckResultsView`) | so the panels open the way you left them |
| The extension reads Scryfall's own `localStorage.cardClipboard` **once** | to import an older CardClip clipboard. It is read, not written, and the read stops after the import. |

The token field in the settings stays empty on purpose: a blank field is only used to
replace a stored token, so your token is never shown back to you or logged. The **Remove**
button deletes the stored token and turns the feature off.

## What leaves your browser

Every request is made by the extension's background worker. There is no background
telemetry, no error reporting and no usage tracking. Chrome's own network layer sees these
requests, and so does each service named below.

**Scryfall (`api.scryfall.com`, `data.scryfall.io`) — used for core features**

- Card lookups by Scryfall card ID, print lists by Oracle ID, set lists, and search
  queries such as `oracleid:…`, `illustrationid:…` and `e:<set>`.
- A POST to `/cards/collection` carrying Scryfall card UUIDs, in batches of up to 75.
- The tag bulk files (`oracle_tags`, `art_tags`) are downloaded and cached locally.
- If you turn on the deck editor's search and type a query there, that query is sent to
  `/cards/search`. It is your own text — Scryfall sees what you searched for, as it would
  if you had typed it into their search box. **+ All** on a search page sends that page's
  own query the same way, a page of results at a time.
- When you press one of the buttons on a deck page — **Show Tokens**, the legality check or
  **Tags in this deck** — every printing in that deck (set code and collector number) goes to
  `/cards/collection`, because that is how Scryfall answers about a whole deck at once.
- When the clipboard's list is open, the set code and collector number of each card in it go
  to `/cards/collection` to show the list's total price. Only while the list is open, and each
  printing only once.
- Sent: Scryfall card and set identifiers, and search queries — including, as above, the
  printings of a deck when you ask about it and of your clipboard while its list is open.
  Not your account, not your collection, not your token.
- Requests to the API use `credentials: 'omit'`, so your Scryfall login cookies are not
  attached to them.

**Scryfall Tagger (`tagger.scryfall.com`) — card and art tags, related cards**

- A POST to `graphql/registry` with the set code and collector number of the card you are
  viewing, to fetch tag and relationship data.
- Sent: the printing you are looking at. `credentials: 'omit'` here too.

**EDHREC (`json.edhrec.com`) — optional**

- When you turn on EDHREC usage or Salt Meter, the extension requests
  `json.edhrec.com/pages/cards/<card-name>.json` for the card on the page you are viewing.
- When you click the EDHREC button in the deck editor — the suggestions are off until you turn them on —
  it makes one request of two kinds:
  - `json.edhrec.com/pages/commanders/<commander-name>.json`, the commander's page;
  - `edhrec.com/api/recs/`, which is the endpoint EDHREC's own site posts to when it
    suggests cards for a deck. **This one sends the whole deck list** — every card in it
    with its count, and the commanders that lead it. Not your account, not your other
    decks, not your collection: this deck, by name and count, and nothing more.
- That second request is what makes the suggestions answer to your deck rather than to
  your commander alone. It is also the largest thing this extension ever sends anywhere.
  It is sent only when you click the button, and turning the feature off stops it.
- With the suggestions on, a search in the deck editor's own search panel also asks for the
  commander's page (the first kind above, not the deck list), to show beside each result how
  many of that commander's decks play it. Turning the suggestions off stops that too.
- **EDHREC does not publish that endpoint.** It is the one their own site uses, it has no
  documented contract, and it may change or disappear without notice. If it does, the
  panel falls back to their published commander page rather than failing.
- Sent: the card name or the commander name, as part of the URL, and — for suggestions —
  the deck list as described above. EDHREC can see your IP address like any website can.
- Both requests go through one queue, at most one a second, and are cached. The feature is
  off unless you turn it on.
- The clickable "EDHREC" link on the page is a normal link to `edhrec.com/cards/<card-name>`.
  It is only followed if you click it.

**CardTrader (`api.cardtrader.com`) — optional, needs your own token**

- When you enable CardTrader prices and store a token, the extension requests
  `expansions`, `blueprints/export` and `marketplace/products` to match the printing on the
  page and find the cheapest listed offers.
- Sent: your CardTrader personal access token in the `Authorization: Bearer` header, and
  the CardTrader expansion and blueprint identifiers for the card being viewed.
- The token is never sent anywhere else. It is not sent to Scryfall, EDHREC or Tagger.
- The listed prices link to `www.cardtrader.com/en/cards/<blueprint>`, which is only
  followed if you click it.

**Cardmarket** — the extension renders a link to the card's Cardmarket listing. No request
is made to Cardmarket unless you click it.

## What is not collected

Not by this extension, in this version: your name, your email, your browsing history, your
deck lists (they are sent to Scryfall or EDHREC only as described above, when you ask, and
never kept), your Scryfall account, your payment details, your IP address (as data we keep),
your keystrokes, or anything about how you use the extension. We have no server to send it
to and no analytics SDK in the build.

To be exact about what that claim rests on: the extension's only network calls go to the
four services listed above, and its only persistent storage is `chrome.storage.local`. The
build ships no analytics, no remote code and no third-party script — `src/ui/options.html` loads
only this project's own files.

**A note on how the hosts are asked for.** EDHREC is reached on two of them, and the two are
not interchangeable. `json.edhrec.com` serves their published card and commander
JSON; the recommendations for a specific deck live on `edhrec.com` itself, at
`api/recs/`, which is the endpoint their own site posts to. Both hosts are optional,
and each is asked for when a feature that needs it is turned on — not at install.

The settings page asks for a host when a feature that needs one is turned on, and a feature that
is on without the access it needs shows a **Grant** button on its own row. That is there because
a host added in a later version is not covered by a grant the user gave earlier, and a feature
running without its host fails quietly: the panel falls back to something blander and says
nothing. Where a fallback is in use, the panel names which of the two it is showing.

## Permissions this extension asks for

| Permission | Why |
| --- | --- |
| `storage`, `unlimitedStorage` | your settings, clipboard and the cached tag indexes, which are large |
| `alarms` | refresh the bundled tag data at most once every seven days |
| `contextMenus` | one item, "Search Scryfall for …", on selected text; it opens a Scryfall search in a new tab and keeps nothing |
| `scripting` | load the deck editor tools into scryfall.com only while that module is turned on in the settings; it reaches no other site |
| Host access to `scryfall.com`, `www.scryfall.com` | the pages the extension draws on; named as hosts so the optional deck editor module can load there while it is on |
| Host access to `api.scryfall.com`, `data.scryfall.io`, `tagger.scryfall.com` | the features above |
| Host access to `json.edhrec.com` *(asked for when the feature is turned on)* | the optional EDHREC usage and salt features |
| Host access to `edhrec.com` *(asked for when EDHREC suggestions are turned on)* | the deck-specific recommendations, which live on that host — see the note above |
| Host access to `api.cardtrader.com` *(asked for when the feature is turned on)* | the optional CardTrader price feature |

Content scripts run only on `scryfall.com`, `www.scryfall.com` and `tagger.scryfall.com`.

## The question about the deck editor's tools

After an update the settings page opens once with a question: do you use the tools inside
Scryfall's deck editor? The extension sends nothing. Your answer is kept in its local
storage so the question is not asked again, and "I don't need them" turns those tools off.
Each answer button also opens a Google Form in a new tab with that answer filled in; opening
the page tells Google which answer the link carries, and the answer is recorded only if you
press Submit there. Google's own privacy policy covers that form.

## Your choices

The deck editor's Clean Up and Scryfall search are on by default, like the core clipboard
and theme features; EDHREC usage, Salt Meter and the deck editor's EDHREC suggestions, and
CardTrader, are off until you turn them on. You can turn
any feature off at any time; turning EDHREC or CardTrader off stops the requests. Removing
the stored CardTrader token stops the token being used immediately. To delete everything at
once, remove the extension: Chrome deletes its local storage with it.

## Changes

If the code changes what it collects or where it sends data, this document is updated in
the same commit as the code change, and the release notes name the change.

## Contact

Questions belong in the issue tracker of the source repository:
<https://github.com/Solomag/scryfall-toolkit/issues>
