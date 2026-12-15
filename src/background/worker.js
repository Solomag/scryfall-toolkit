/*
 * Scryfall Toolkit. Copyright (c) 2026 Scryfall Toolkit contributors.
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 *
 * Third-party data, images and code in this project keep their own licence and
 * are described in THIRD_PARTY_NOTICES.md. The MPL does not cover them.
 */
// Bundled compact tag data originates from MoxTags v1.8.3 (MIT).
// Chrome loads these two through importScripts, which resolves against this file. Firefox's
// background is a page, not a worker, and has no importScripts at all: the call threw before a
// single listener below was registered, so the whole background was dead there and every request
// the card page makes — tags included — went unanswered. The Firefox manifest names the same two
// files ahead of this one instead, so they are already in place when the guard is false. One file,
// working in both.
if (typeof importScripts === "function") {
  importScripts("../../assets/data/set-platforms.js");
  importScripts("../core/format-overrides.js");
}
// Answers kept while the worker lives — which on Firefox, whose background is a persistent
// page, can be hours. So each entry expires, and the oldest go first past a fixed count.
const cache = new Map();
const CACHE_LIMIT = 500;
function cached(key, ttl, load) {
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) return hit.promise;
  cache.delete(key);
  const promise = load().catch(error => { if (cache.get(key)?.promise === promise) cache.delete(key); throw error; });
  cache.set(key, { expires: Date.now() + ttl, promise });
  while (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value);
  return promise;
}
const traderCache = new Map();
let digitalSetRequest;

let setPlatformRequest;
// The bundled snapshot answers almost every digital set; Scryfall's own index
// never says which client carries one. See assets/data/set-platforms.js.
const bundledSetPlatforms = self.__STK_SET_PLATFORMS || {};
delete self.__STK_SET_PLATFORMS;
// Marketplace calls are spaced 1.1s apart by CardTrader's own expectations, and
// the moment until which the next one must wait is kept in storage: a global
// would reset to zero when the worker is unloaded and let the next start burst.
let traderNextMarketplaceRequest = 0;
let traderThrottleLoading = null;
function loadTraderThrottle() {
  if (!traderThrottleLoading) {
    traderThrottleLoading = chrome.storage.local.get('traderThrottle').then(stored => {
      const saved = stored && stored.traderThrottle;
      if (Number.isFinite(saved)) traderNextMarketplaceRequest = saved;
    }).catch(() => {});
  }
  return traderThrottleLoading;
}
chrome.storage.onChanged?.addListener(changes => {
  if (changes.cardtraderToken) traderCache.clear();
  // The deck editor module's one switch, on the settings page's "Deck editor" tab.
  if (changes.deckEditorTools) syncDeckEditorScripts().catch(() => {});
});
function traderMemo(key, ttl, load) {
  const old = traderCache.get(key);
  if (old && old.expires > Date.now()) return old.promise;
  const promise = load().catch(error => { traderCache.delete(key); throw error; });
  traderCache.set(key, { expires: Date.now() + ttl, promise });
  return promise;
}
async function cardTrader(path, token) {
  if (path.startsWith('marketplace/products?')) {
    await loadTraderThrottle();
    const wait = Math.max(0, traderNextMarketplaceRequest - Date.now());
    traderNextMarketplaceRequest = Date.now() + wait + 1100;
    Promise.resolve(chrome.storage.local.set({ traderThrottle: traderNextMarketplaceRequest })).catch(() => {});
    if (wait) await new Promise(resolve => setTimeout(resolve, wait));
  }
  return getJSON(`https://api.cardtrader.com/api/v2/${path}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }, credentials: 'omit'
  });
}
async function cardTraderPrices(id, set, token) {
  const expansions = await traderMemo('trader:expansions', 24 * 3600000, () => cardTrader('expansions', token));
  const expansion = expansions.find(item => item.game_id === 1 && item.code?.toLowerCase() === set.toLowerCase());
  if (!expansion) return { available: false };
  const blueprints = await traderMemo(`trader:blueprints:${expansion.id}`, 24 * 3600000,
    () => cardTrader(`blueprints/export?expansion_id=${expansion.id}`, token));
  const blueprint = blueprints.find(item => item.scryfall_id?.toLowerCase() === id.toLowerCase());
  if (!blueprint) return { available: false };
  const raw = await traderMemo(`trader:products:${blueprint.id}`, 5 * 60000,
    () => cardTrader(`marketplace/products?blueprint_id=${blueprint.id}`, token));
  const products = Array.isArray(raw) ? raw : Array.isArray(raw?.data) ? raw.data :
    Object.values(raw || {}).flatMap(value => Array.isArray(value) ? value : []);
  // The price the API returns is in the account's own currency — CardTrader's docs say so, and the
  // endpoint has no currency parameter — so there is nothing to prefer and nothing to fall back
  // from: the cheapest offer of each kind is the answer, in whichever currency it came in.
  // Cheapest per kind *and* currency: two prices in different currencies cannot be compared, and
  // keeping only the first currency seen made the answer depend on the order of the response.
  const byCurrency = { foil: {}, nonfoil: {} };
  const counts = {};
  for (const product of products) {
    if (product.blueprint_id !== blueprint.id || product.quantity <= 0) continue;
    const cents = product.price?.cents ?? product.price_cents;
    const currency = product.price?.currency ?? product.price_currency;
    if (!Number.isFinite(cents) || !/^[A-Z]{3}$/.test(currency || '')) continue;
    const kind = product.properties_hash?.mtg_foil === true || product.properties?.mtg_foil === true ? 'foil' : 'nonfoil';
    counts[currency] = (counts[currency] || 0) + 1;
    const best = byCurrency[kind][currency];
    if (!best || cents < best.cents) byCurrency[kind][currency] = { cents, currency };
  }
  // The account's currency is the one most offers come back in.
  const order = Object.keys(counts).sort((a, b) => counts[b] - counts[a]);
  const pick = kind => order.map(code => byCurrency[kind][code]).find(Boolean) || null;
  const cheapest = { foil: pick('foil'), nonfoil: pick('nonfoil') };
  return { available: true, url: `https://www.cardtrader.com/en/cards/${blueprint.id}`, ...cheapest };
}
// EDHREC publishes a data policy for community projects: at most one request a
// second, at least two seconds before trying again after a 429, and no repeated
// attempts while something is broken -- "requestors that violate this may be
// banned". The requests are made by the user's own browser, which is the case
// their policy exempts from the User-Agent requirement.
//
// What makes this hold up rather than merely look like it does:
//
//   - Every request joins one queue and the next slot is taken before waiting,
//     so two callers cannot wake into the same second.
//   - The cache and the backoff live in chrome.storage.local, because an MV3
//     worker is unloaded when idle and its globals go with it. In memory a
//     "six hour" cache is six hours at most, and the hold-back after a 429
//     disappears exactly when it matters.
let edhrecState = { cache: {}, nextRequest: 0, heldUntil: 0, failures: 0 };
let edhrecStateLoading = null;
let edhrecQueue = Promise.resolve();
let edhrecInFlight = new Map();
let edhrecSaveTimer = null;

const EDHREC_TTL = 6 * 3600000;

function loadEdhrecState() {
  if (!edhrecStateLoading) {
    edhrecStateLoading = chrome.storage.local.get(['edhrecState', 'edhrecTiming']).then(stored => {
      const saved = stored && stored.edhrecState;
      // The timing lives under its own key since it is written on every request; a state
      // written before that carries it inside, and is read from there once.
      const timing = (stored && stored.edhrecTiming) || saved || {};
      if (saved && typeof saved === 'object') {
        edhrecState.cache = saved.cache && typeof saved.cache === 'object' ? saved.cache : {};
      }
      edhrecState.nextRequest = Number.isFinite(timing.nextRequest) ? timing.nextRequest : 0;
      edhrecState.heldUntil = Number.isFinite(timing.heldUntil) ? timing.heldUntil : 0;
      edhrecState.failures = Number.isFinite(timing.failures) ? timing.failures : 0;
    }).catch(() => {});
  }
  return edhrecStateLoading;
}

// Coalesced onto the next turn, so a page that looks up ten cards costs one
// write rather than ten. The queue's timing changes on every request and is a few
// numbers; the cache changes only when an answer arrives and can be megabytes of
// commander pages. So the cache is written only when it changed (`withCache`), and the
// timing alone otherwise, into the same stored object.
let edhrecCacheDirty = false;
function saveEdhrecState(withCache = false) {
  if (withCache) edhrecCacheDirty = true;
  if (edhrecSaveTimer !== null) return;
  edhrecSaveTimer = setTimeout(() => {
    edhrecSaveTimer = null;
    // Two keys, each written whole from memory: nothing is read back and merged, so a
    // timing write can never put an older cache back over a newer one.
    const edhrecTiming = { nextRequest: edhrecState.nextRequest, heldUntil: edhrecState.heldUntil, failures: edhrecState.failures };
    const values = edhrecCacheDirty ? { edhrecTiming, edhrecState: { cache: edhrecState.cache } } : { edhrecTiming };
    edhrecCacheDirty = false;
    Promise.resolve(chrome.storage.local.set(values)).catch(() => {});
  }, 0);
}

function edhrecPenalty() {
  edhrecState.failures = Math.min(edhrecState.failures + 1, 6);
  // Well over the two seconds EDHREC asks for rather than exactly two: measured
  // from the request that follows, in-flight work already eats a millisecond or
  // two, and "at least" should not mean "by a hair". Doubles to a minute.
  edhrecState.heldUntil = Date.now() + Math.min(60000, 2500 * 2 ** (edhrecState.failures - 1));
  saveEdhrecState();
}

// Bounded so the storage entry cannot grow with browsing: the oldest entries go first,
// and a card is asked for again only after six hours.
function edhrecRemember(path, value) {
  const cache = edhrecState.cache;
  delete cache[path];
  cache[path] = { value, expires: Date.now() + EDHREC_TTL };
  const keys = Object.keys(cache);
  for (let i = 0; i < keys.length - 250; i++) delete cache[keys[i]];
  saveEdhrecState(true);
}

// A switch turned on from the popup in Firefox, whose permission prompt closed the popup
// before the answer could be saved. The popup leaves `edhrecPermissionPending` naming the
// switch; here, before anything goes to EDHREC, it is settled: with the host granted the
// marker goes, without it the switch goes off and nothing is sent. Only that one case is
// checked — EDHREC's public JSON answers without the permission, and a reader who never
// went through the popup has the features working without ever being asked.
async function settlePendingEdhrecPermission() {
  const { edhrecPermissionPending: pending } = await chrome.storage.local.get({ edhrecPermissionPending: null });
  if (!pending || !['edhrecUsage', 'edhrecSalt'].includes(pending)) return;
  const granted = !chrome.permissions?.contains || await new Promise(resolve => {
    try { chrome.permissions.contains({ origins: ['https://json.edhrec.com/*'] }, has => { void chrome.runtime.lastError; resolve(Boolean(has)); }); }
    catch { resolve(true); }
  });
  if (granted) {
    await chrome.storage.local.remove('edhrecPermissionPending');
    return;
  }
  await chrome.storage.local.set({ [pending]: false });
  await chrome.storage.local.remove('edhrecPermissionPending');
  throw new Error('EDHREC access was not granted');
}

function edhrecCached(slug) {
  const hit = edhrecState.cache[slug];
  return hit && hit.expires > Date.now() ? hit : null;
}

// Two tabs on the same card ask for the same slug; only one request goes out.
// EDHREC's commander page carries its card lists already grouped, each card with
// the Scryfall id this extension needs to add it to a deck. Only what the feature
// shows is taken; the rest of their page is not stored here.
function edhrecCommanderLists(body) {
  const lists = body && body.container && body.container.json_dict &&
    body.container.json_dict.cardlists;
  if (!Array.isArray(lists)) throw new Error('EDHREC returned no card lists');
  return lists.map(list => ({
    header: String(list && list.header || '').slice(0, 60),
    cards: (Array.isArray(list && list.cardviews) ? list.cardviews : [])
      .filter(card => /^[0-9a-f-]{36}$/.test(card && card.id || ''))
      .map(card => ({
        id: card.id,
        name: String(card.name || '').slice(0, 120),
        synergy: Number.isFinite(card.synergy) ? Math.round(card.synergy * 1000) / 1000 : null,
        numDecks: Number.isFinite(card.num_decks) ? card.num_decks : null,
        potentialDecks: Number.isFinite(card.potential_decks) ? card.potential_decks : null
      }))
  })).filter(list => list.cards.length > 0);
}

// Everything that goes to EDHREC goes through this one queue, whatever shape it
// takes: a card's page, a commander's page, or a deck posted for
// recommendations. Between them they cannot outrun the rate their policy asks
// for, and one in flight is not asked for twice.
function edhrecRun(key, task) {
  const running = edhrecInFlight.get(key);
  if (running) return running;
  const run = edhrecQueue.then(() => edhrecWaitTurn()).then(task);
  edhrecQueue = run.then(() => {}, () => {});
  edhrecInFlight.set(key, run);
  run.then(() => {}, () => {}).then(() => { edhrecInFlight.delete(key); });
  return run;
}

// Resolves to the parsed body, not the Response: callers that coalesce onto one request share
// this promise, and a Response body can be read only once — the second reader used to fail with
// "body already used".
function edhrecFetch(path) {
  return edhrecRun('GET:' + path, async () => {
    const response = await edhrecRoundTrip(path);
    if (!response.ok) throw new Error(`EDHREC HTTP ${response.status}`);
    return response.json();
  });
}

// What EDHREC themselves make of a deck. This is the endpoint their own site
// posts to, and the request carries the deck list: which cards are in it, and
// which commanders lead it. It is not an interface they publish, so it is named
// as such wherever this project talks about it and it is allowed to stop
// working without notice.
function edhrecRecs(commanders, cards) {
  // The key carries the whole payload, not a summary of it. It was the commanders and the
  // *number* of cards, so two different decks of the same size led by the same commander — one
  // Counterspell against one Sol Ring — coalesced into a single request and the second reader got
  // the first deck's suggestions. Sorted, because two requests for the same deck can list its
  // cards in different orders and coalescing them is the point; the counts are inside the strings
  // ("1 Counterspell"), so they are part of the key too.
  const key = 'RECS:' + JSON.stringify([[...commanders].sort(), [...cards].sort()]);
  return edhrecRun(key, () => edhrecRecsRoundTrip(commanders, cards));
}

// One request a second at most. The slot is taken before the wait, not after.
// Taking it afterwards is what let three callers sleep into the same second and
// fetch together.
//
// The extra 20 ms is deliberate and is not slack for the tests. EDHREC's rule
// is a ceiling, so erring slow is the right side to err on: a timer that wakes a
// hair early or a wall clock that steps between two Date.now() calls must never
// turn "one a second" into "just under one a second".
const EDHREC_MIN_GAP_MS = 1020;

async function edhrecWaitTurn() {
  await loadEdhrecState();
  for (;;) {
    const now = Date.now();
    const waitUntil = Math.max(edhrecState.nextRequest, edhrecState.heldUntil);
    if (waitUntil <= now) break;
    // Re-read on the way round: a 429 raised while this one slept must hold it
    // back too.
    await new Promise(resolve => setTimeout(resolve, waitUntil - now));
  }
  edhrecState.nextRequest = Date.now() + EDHREC_MIN_GAP_MS;
  saveEdhrecState();
}

// What EDHREC makes of a deck. Their own site posts here, and the answer is
// what their suggestions panel shows. The response is passed through as it
// stands apart from the errors, which become a message rather than a stack.
async function edhrecRecsRoundTrip(commanders, cards) {
  let response;
  try {
    response = await fetch('https://edhrec.com/api/recs/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      credentials: 'omit',
      body: JSON.stringify({ commanders: commanders, cards: cards, name: '' })
    });
  } catch (error) {
    edhrecPenalty();
    throw error;
  }
  if (response.status === 429) {
    edhrecPenalty();
    throw new Error('EDHREC HTTP 429');
  }
  if (!response.ok) {
    edhrecPenalty();
    throw new Error('EDHREC HTTP ' + response.status);
  }
  edhrecState.failures = 0;
  const body = await response.json();
  const errors = Array.isArray(body && body.errors) ? body.errors : [];
  if (errors.length) throw new Error(String(errors[0] || 'EDHREC could not suggest'));
  return {
    inRecs: Array.isArray(body && body.inRecs) ? body.inRecs : [],
    outRecs: Array.isArray(body && body.outRecs) ? body.outRecs : []
  };
}

// `path` is what follows /pages/ on json.edhrec.com — `cards/<slug>` for a card,
// `commanders/<slug>` for a commander's page. Both are the same public JSON
// family and both go through this one queue, so a card lookup and a commander
// lookup can never outrun the rate EDHREC asks for.
async function edhrecRoundTrip(path) {
  let response;
  try {
    response = await fetch(`https://json.edhrec.com/pages/${path}.json`,
      { headers: { Accept: 'application/json' }, credentials: 'omit' });
  } catch (error) {
    edhrecPenalty();
    throw error;
  }
  if (response.status === 429) {
    edhrecPenalty();
    throw new Error('EDHREC HTTP 429');
  }
  // A 4xx other than 429 is an answer — EDHREC has no page for this card — not a sign that
  // something is broken, so it does not hold back the queue. Only server errors do.
  if (response.status >= 500) {
    edhrecPenalty();
  } else if (response.ok) {
    edhrecState.failures = 0;
  }
  return response;
}

// The bundled tag snapshot ships as upstream wrote it: JavaScript that assigns a
// global. Its value is JSON, so it is read as text and parsed here rather than
// executed -- and rather than being parsed at every worker start through
// importScripts, which cannot be deferred.
//
// The files end in .txt for the same reason: they are never run, and Mozilla's
// add-on linter refuses to parse a .js file over 4 MB (illustration-tags-1 is 4.6),
// reporting the archive with an error. The bytes are upstream's; only the name changed.
const BUNDLED_TAG_FILES = {
  oracle: 'assets/data/oracle-tags.txt',
  art1: 'assets/data/illustration-tags-1.txt',
  art2: 'assets/data/illustration-tags-2.txt'
};

async function loadBundledIndex(part) {
  const response = await fetch(chrome.runtime.getURL(BUNDLED_TAG_FILES[part]));
  if (!response.ok) throw new Error('Bundled tag index unavailable: ' + part);
  const text = await response.text();
  const at = text.indexOf('=');
  if (at === -1) throw new Error('Bundled tag index is not in the expected shape: ' + part);
  return JSON.parse(text.slice(at + 1).trim().replace(/;\s*$/, ''));
}

let tagIndexes = { oracle: null, art1: null, art2: null };
let indexesLoading = null;

chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === "stk-tags-refresh") refreshIndexes().catch(() => {});
});
// A service worker starts and stops on its own, and some Chromium builds do not
// keep alarms across that. Checking at every start and putting the alarm back is
// what Chrome recommends for one that matters; onInstalled alone only runs on
// install and update.
function ensureRefreshAlarm() {
  if (!chrome.alarms?.get || !chrome.alarms?.create) return;
  chrome.alarms.get("stk-tags-refresh", existing => {
    if (chrome.runtime.lastError || !existing) {
      chrome.alarms.create("stk-tags-refresh", { periodInMinutes: 7 * 24 * 60 });
    }
  });
}
ensureRefreshAlarm();

chrome.runtime.onInstalled.addListener(details => {
  chrome.alarms.create("stk-tags-refresh", { periodInMinutes: 7 * 24 * 60 });
  ensureSearchMenu();
  refreshIndexes().catch(() => {});
  migrateDeckEditorTools(details && details.reason).catch(() => {});
});

// ---- the deck editor module ---------------------------------------------------------------
//
// Clean Up with sorting, Scryfall search and EDHREC suggestions inside Scryfall's deck editor
// are one optional module with one switch, `deckEditorTools`. Each tool keeps its own switch
// under it; the module switch decides whether any of them runs at all.
//
// The module's scripts run in the page's own world and are registered here, only while the
// module is on, rather than listed in the manifest. With the module off they are not loaded
// into any Scryfall page. A registration is kept across browser restarts; it is put back
// whenever the worker starts, so a lost or stale one (an update can change the file list) is
// repaired, and a switch flipped on the settings page takes effect from the next page load.
const DECK_EDITOR_SCRIPT = {
  id: 'stk-deck-editor',
  matches: ['https://scryfall.com/*', 'https://www.scryfall.com/*'],
  js: [
    'src/deck-page/tools.js',
    'src/deck-page/scryfall.js',
    'src/deck-page/results.js',
    'src/deck-page/clean-up.js',
    'src/deck-page/edhrec.js',
    'src/deck-page/search.js',
    'src/deck-page/bridge.js'
  ],
  world: 'MAIN',
  runAt: 'document_idle',
  persistAcrossSessions: true
};
// The three tools and their defaults before the module existed: Clean Up and search were on
// unless turned off, EDHREC suggestions off unless turned on.
const DECK_EDITOR_LEGACY = { deckCleanUpImprover: true, deckSearch: true, edhrecSuggestions: false };
// Registration calls are queued, so two quick flips cannot interleave a check and a change.
let deckEditorSync = Promise.resolve();
function syncDeckEditorScripts({ refresh = false } = {}) {
  const run = deckEditorSync.then(async () => {
    const api = chrome.scripting;
    if (!api?.registerContentScripts || !api.getRegisteredContentScripts) return;
    const { deckEditorTools } = await chrome.storage.local.get({ deckEditorTools: false });
    const registered = (await api.getRegisteredContentScripts({ ids: [DECK_EDITOR_SCRIPT.id] })).length > 0;
    if (registered && (refresh || deckEditorTools !== true)) {
      await api.unregisterContentScripts({ ids: [DECK_EDITOR_SCRIPT.id] });
    }
    if (deckEditorTools === true && (refresh || !registered)) {
      await api.registerContentScripts([DECK_EDITOR_SCRIPT]);
    }
  });
  deckEditorSync = run.catch(() => {});
  return run;
}
// Who gets the module on. A new install: off — it is niche, and turning it on is one switch on
// its own tab. An update from a version without the switch: exactly what the reader had, which
// is on when any of the three tools was on (the poll's "I don't need them" turned all three off,
// and that reader stays off). A reader who already has the switch keeps it.
//
// The poll about these tools is over; its keys mean nothing any more and go with it.
async function migrateDeckEditorTools(reason) {
  const stored = await chrome.storage.local.get(['deckEditorTools', ...Object.keys(DECK_EDITOR_LEGACY)]);
  if (typeof stored.deckEditorTools !== 'boolean') {
    const on = reason === 'install' ? false
      : Object.keys(DECK_EDITOR_LEGACY).some(key => (key in stored ? stored[key] : DECK_EDITOR_LEGACY[key]) === true);
    await chrome.storage.local.set({ deckEditorTools: on });
  }
  if (reason === 'update') await chrome.storage.local.remove(['deckPollPending', 'deckPollAsked', 'deckPollAnswer']);
  // After an update the registered file list may be the old one, so it is written afresh.
  await syncDeckEditorScripts({ refresh: true });
}
// Every start of the worker. onInstalled is where the migration normally runs; this covers an
// update whose onInstalled never came (one installed while the extension was disabled, a worker
// that failed its first start). The switch is missing, yet the store shows an older install:
// tagIndexes, written by the tag download that runs on install, on update and weekly, or the
// tools' own keys, written by a reader who changed one. A fresh install has none of them when its worker first starts, and its own
// onInstalled turns the module off.
const DECK_EDITOR_OLD_INSTALL = ['tagIndexes', 'deckPollAsked', ...Object.keys(DECK_EDITOR_LEGACY)];
async function startDeckEditorModule() {
  const stored = await chrome.storage.local.get(['deckEditorTools', ...DECK_EDITOR_OLD_INSTALL]);
  if (typeof stored.deckEditorTools !== 'boolean' && DECK_EDITOR_OLD_INSTALL.some(key => stored[key] !== undefined)) {
    return migrateDeckEditorTools('update');
  }
  return syncDeckEditorScripts();
}
const deckEditorStart = startDeckEditorModule().catch(() => {});

// Scryfall's colour arrays (`colors`, `color_identity`) hold capitals: ["W", "U"]. Everything
// here that reads them (the commander's-colours box, `id<=`, the results filter) uses lower case.
const colourLetters = list => (Array.isArray(list) ? list : [])
  .map(c => String(c).toLowerCase()).filter(c => /^[wubrg]$/.test(c)).join("");

// Searching Scryfall from outside it: the right-click menu on selected text, and the
// address bar after the keyword "sf". Both open an ordinary search page in a new tab;
// nothing is fetched here and nothing about the selection is kept.
const scryfallSearchURL = text => 'https://scryfall.com/search?q=' +
  encodeURIComponent(String(text || '').replace(/\s+/g, ' ').trim().slice(0, 300));
function ensureSearchMenu() {
  if (!chrome.contextMenus?.create) return;
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: 'stk-search-selection', title: 'Search Scryfall for “%s”', contexts: ['selection'] },
      () => void chrome.runtime.lastError);
  });
}
chrome.runtime.onStartup?.addListener(ensureSearchMenu);
chrome.contextMenus?.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== 'stk-search-selection' || !String(info.selectionText || '').trim()) return;
  chrome.tabs.create({ url: scryfallSearchURL(info.selectionText), index: tab ? tab.index + 1 : undefined });
});
chrome.omnibox?.setDefaultSuggestion?.({ description: 'Search Scryfall for %s' });
chrome.omnibox?.onInputEntered.addListener((text, disposition) => {
  if (!String(text || '').trim()) return;
  const url = scryfallSearchURL(text);
  if (disposition === 'currentTab') chrome.tabs.update({ url });
  else chrome.tabs.create({ url, active: disposition !== 'newBackgroundTab' });
});

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (!sender.url?.startsWith("https://scryfall.com/") &&
      !sender.url?.startsWith("https://www.scryfall.com/")) return;
  (async () => {
    if (message.type === "tags") {
      const set = String(message.set || "");
      const number = String(message.number || "");
      if (!/^[a-zA-Z0-9_-]{1,16}$/.test(set) || !/^[a-zA-Z0-9★-]{1,24}$/.test(number)) {
        throw new Error("Invalid card identity");
      }
      return await cached(`${set}/${number}`, 3600000, () => fetchTags(set, number));
    }
    if (message.type === "card") {
      if (!/^[0-9a-f-]{36}$/.test(String(message.id))) throw new Error("Invalid Scryfall ID");
      return await scryfallJSON(`https://api.scryfall.com/cards/${message.id}`);
    }
    if (message.type === 'digitalSets' || message.type === 'setCategories') {
      const categories = await loadSetCategories();
      return message.type === 'digitalSets' ? categories.digital : categories;
    }
    if (message.type === 'setPlatforms') {
      if (!setPlatformRequest) setPlatformRequest = loadSetPlatforms().finally(() => { setPlatformRequest = null; });
      return await setPlatformRequest;
    }
    if (message.type === 'searchVocabulary') {
      // The words the search box suggests: every oracle and art tag name this extension
      // already holds for its tag panels, and the sets by code and name. Asked once per
      // page, on the first keystroke, and kept for a day.
      return await cached('searchVocabulary', 24 * 3600000, async () => {
        await loadStoredIndexes();
        let sets = [];
        try {
          const setIndex = await scryfallJSON('https://api.scryfall.com/sets',
            { headers: { Accept: 'application/json' }, credentials: 'omit' });
          sets = (setIndex?.data || [])
            .filter(set => /^[a-z0-9_-]+$/i.test(set.code || '') && typeof set.name === 'string')
            .map(set => [String(set.code).toLowerCase(), set.name, set.released_at || '']);
        } catch { /* Tags still help without the set list. */ }
        return { oracle: tagIndexes.oracle?.t || [], art: tagIndexes.art1?.t || [], sets };
      });
    }
    if (message.type === "finishes") {
      const ids = message.ids;
      if (!Array.isArray(ids) || ids.length > 75 || ids.some(id => !/^[0-9a-f-]{36}$/.test(String(id)))) {
        throw new Error("Invalid printing IDs");
      }
      const result = await scryfallJSON("https://api.scryfall.com/cards/collection", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifiers: ids.map(id => ({ id })) })
      });
      return Object.fromEntries((result.data || []).map(card => [card.id, {
        finishes: card.finishes || [], promoTypes: card.promo_types || [],
        // The printing's own platforms, for the prints-table filter (decided per printing).
        games: Array.isArray(card.games) ? card.games.filter(game => /^[a-z]{1,16}$/.test(game)) : []
      }]));
    }
    if (message.type === "cardBySet") {
      // EDHREC's suggestions name a printing rather than a Scryfall id; this is
      // the turn of the handle that finds it. Asked once per card the reader
      // actually adds, not for the whole list.
      const set = String(message.set || "").toLowerCase();
      const number = String(message.number || "").trim();
      if (!/^[a-z0-9_-]{1,16}$/.test(set) || !/^[a-z0-9★-]{1,24}$/.test(number)) throw new Error("Invalid printing");
      const card = await scryfallJSON(`https://api.scryfall.com/cards/${encodeURIComponent(set)}/${encodeURIComponent(number)}`);
      return { id: /^[0-9a-f-]{36}$/.test(card.id || "") ? card.id : "" };
    }
    if (message.type === "cardImages") {
      // Card art and the fields a query needs to be answered: what it is, what
      // it costs, what it does. Identified either by Scryfall's id or by the
      // printing EDHREC names. Same batched collection call the finish column
      // uses, at Scryfall's limit.
      const ids = Array.isArray(message.ids) ? message.ids : [];
      const printings = Array.isArray(message.printings) ? message.printings : [];
      // EDHREC's recommendations name a card by its Scryfall oracle id and carry
      // neither a printing nor any art, so the art and the id needed to add the
      // card have to come from Scryfall. Oracle ids go in the same batches as
      // everything else: Scryfall takes 75 identifiers per call and answers
      // "bad_identifiers" for the whole call if one is wrong.
      //
      // A list of suggestions is longer than 75 — EDHREC sends a hundred at a
      // time — so it is split and sent in order. Asking for the art is the whole
      // point of the panel: a suggestion with no art and no id cannot be shown
      // or added, and one refused request left the reader with neither.
      const oracleIds = Array.isArray(message.oracleIds) ? message.oracleIds : [];
      const identifiers = ids.map(id => ({ id }));
      for (const oracleId of oracleIds) {
        if (/^[0-9a-f-]{36}$/i.test(String(oracleId || ''))) identifiers.push({ oracle_id: String(oracleId) });
      }
      for (const printing of printings) {
        identifiers.push({
          set: String(printing && printing.set || "").toLowerCase(),
          collector_number: String(printing && printing.number || "").trim()
        });
      }
      if (!identifiers.length || identifiers.length > 300) throw new Error("Invalid card identifiers");
      if (identifiers.some(item => 'id' in item
        ? !/^[0-9a-f-]{36}$/.test(String(item.id || ''))
        : item.oracle_id
          ? !/^[0-9a-f-]{36}$/i.test(item.oracle_id)
          : (!/^[a-z0-9_-]{1,16}$/.test(item.set) || !/^[a-z0-9★-]{1,24}$/.test(item.collector_number)))) {
        throw new Error("Invalid card identifiers");
      }
      const collected = [];
      for (let i = 0; i < identifiers.length; i += 75) {
        const result = await scryfallJSON("https://api.scryfall.com/cards/collection", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ identifiers: identifiers.slice(i, i + 75) })
        });
        collected.push(...(result.data || []));
      }
      return collected.map(card => {
        const image = card.image_uris?.normal || card.card_faces?.[0]?.image_uris?.normal || "";
        return {
          id: /^[0-9a-f-]{36}$/.test(card.id || "") ? card.id : "",
          image: /^https:\/\/cards\.scryfall\.io\//.test(image) ? image : "",
          name: String(card.name || "").slice(0, 120),
          typeLine: String(card.type_line || "").slice(0, 120),
          manaCost: String(card.mana_cost || "").slice(0, 60),
          oracleText: String(card.oracle_text || "").slice(0, 2000),
          cmc: Number.isFinite(card.cmc) ? card.cmc : null,
          colors: colourLetters(card.colors),
          colorIdentity: colourLetters(card.color_identity),
          power: String(card.power ?? "").slice(0, 8),
          toughness: String(card.toughness ?? "").slice(0, 8),
          rarity: String(card.rarity || "").slice(0, 20),
          // So the caller can match a card back to whatever asked for it. EDHREC
          // asks by oracle id and has nothing else to match on.
          oracleId: /^[0-9a-f-]{36}$/i.test(card.oracle_id || "") ? card.oracle_id : ""
        };
      }).filter(card => card.id);
    }
    // The deck's own cards, by set and collector number, validated the same way wherever it
    // is asked for.
//
// One collector of card objects for the whole page, used by the token lookup and by the
    // legality check alike. They were separate requests of the same kind — both post the
    // deck's identifiers to /cards/collection in batches of seventy-five — and the answer
    // carries everything both of them need: `all_parts` for the tokens, `legalities` for
    // the check. The check needs no endpoint this project did not already call.
    async function deckCards(entries) {
      // A set code of three to six characters, which is what Scryfall says it accepts - it
      // refused a two-letter code with "a `set` identifier must be between 3-6 characters" -
      // and also what all 1,053 codes in /sets are. The bound used to be one to sixteen, so
      // it accepted values Scryfall rejects and the failure arrived as a 400 from the API
      // rather than as this error. The collector number keeps the star, because cards with
      // no printed number have one.
      if (!Array.isArray(entries) || entries.length > 150 || entries.some(item =>
        !/^[a-z0-9_-]{3,6}$/i.test(item?.set || '') ||
        !/^[a-z0-9★-]{1,24}$/i.test(item?.collector_number || ''))) throw new Error('Invalid deck cards');
      const collect = async identifiers => {
        const output = [];
        for (let i = 0; i < identifiers.length; i += 75) {
          const result = await scryfallJSON('https://api.scryfall.com/cards/collection', {
            method:'POST', headers:{'Content-Type':'application/json'},
            body:JSON.stringify({identifiers:identifiers.slice(i,i+75)})
          });
          output.push(...(result.data || []));
        }
        return output;
      };
      return { cards: await collect(entries), byIds: ids => collect(ids.map(id => ({ id }))) };
    }
    if (message.type === 'deckTokens') {
      const { cards, byIds } = await deckCards(message.entries);
      const ids = [...new Set(cards.flatMap(card => (card.all_parts || [])
        .filter(part => part.component === 'token' && /^[0-9a-f-]{36}$/.test(part.id || ''))
        .map(part => part.id)))].slice(0,150);
      const tokens = await byIds(ids);
      return tokens.map(token => ({ name:token.name, uri:token.scryfall_uri,
        image:token.image_uris?.normal || token.card_faces?.[0]?.image_uris?.normal }))
        .filter(token => /^https:\/\/scryfall\.com\//.test(token.uri || '') &&
          /^https:\/\/cards\.scryfall\.io\//.test(token.image || ''))
        .sort((a,b) => a.name.localeCompare(b.name));
    }
    // Legality of the deck's cards, read off the same collection answer the tokens come
    // from. Nothing new is called: `/cards/collection` returns each card's `legalities`,
    // so the check costs the request the token button makes and the parsing after it.
    //
    // **One format, and it is Commander**, because the deck editor on Scryfall builds
    // commander decks and the deck names its commander. That is a fact about the page the
    // check runs on, not a preference; the format is therefore not a parameter, because a
    // parameter is a promise of formats this build does not offer.
    //
    // What this is not, and what the panel says out loud rather than letting a reader
    // assume: it is Scryfall's per-format answer for each card, one at a time. It does not
    // check the colour identity of the deck's commander, the hundred-card limit, or the
    // one-copy rule for cards that say "Commander only". Those are rules about the deck
    // as a whole, Scryfall has no endpoint that applies them to a deck, and computing
    // them here would mean writing a mana-symbol parser and then trusting it.
    if (message.type === 'deckLegality') {
      // Commander by default, which is what the deck editor builds. Any other format
      // Scryfall rules on is read off the same `legalities`; the three this extension
      // adds itself (Heritage, Classic and Peak Legacy) are answered by the same search
      // clauses the card page uses, asked for twenty cards at a time rather than one.
      const FORMAT = String(message.format || 'commander');
      if (!DECK_FORMATS.has(FORMAT) && !(FORMAT in EXTRA_FORMAT_CLAUSES)) throw new Error('Invalid format');
      const { cards } = await deckCards(message.entries);
      if (FORMAT in EXTRA_FORMAT_CLAUSES) {
        const verdicts = await extraFormatVerdicts(FORMAT, cards.map(card => card.oracle_id));
        for (const card of cards) card.legalities = { ...card.legalities, [FORMAT]: verdicts.get(card.oracle_id) };
      }
      // Scryfall's whole vocabulary for one format, read off live answers rather than
      // assumed: `legal`, `not_legal`, `banned` and `restricted` are the four values that
      // come back across every format in `legalities`, and for Commander the two that are
      // not "you may play this" are `not_legal` and `banned` - Black Lotus and Ancestral
      // Recall are both banned in Commander and both say so.
      //
      // The first version of this branch acted on `legal` and `not_legal` and filed
      // everything else under "Scryfall said nothing". That is the one thing a card Scryfall
      // has an opinion about must never be filed as: a banned card came out as an
      // unknown, and a reader with Ancestral Recall in the deck was told Scryfall had no
      // answer about it, which is the opposite of the answer Scryfall gave. Two of the most
      // iconic cards in the format were invisible to the check built to catch them.
      //
      // Anything outside this set is still counted as no answer, because a value this
      // build has never seen is not one to invent a meaning for.
      //
      // `restricted` is not one of the refusals: it means one copy may be played (Vintage's
      // Black Lotus), so listing it under "not legal" told a Vintage player their legal deck
      // was not. It is kept apart instead, in its own list, so the panel can still say which
      // cards are limited to a single copy.
      const REFUSED = new Set(['not_legal', 'banned']);
      // Kept apart from the rest rather than folded into either list, because "refused" and
      // "no answer" are different findings and a reader acting on them does different
      // things: one replaces a card, the other is a card Scryfall has no verdict on.
      const notLegal = [];
      const restricted = [];
      let unknown = 0;
      for (const card of cards) {
        const verdict = card.legalities?.[FORMAT];
        if (verdict === 'legal') continue;
        if (verdict !== 'restricted' && !REFUSED.has(verdict)) { unknown += 1; continue; }
        (verdict === 'restricted' ? restricted : notLegal).push({
          name: card.name,
          set: card.set,
          collector_number: card.collector_number,
          verdict,
          uri: card.scryfall_uri
        });
      }
      // Banned first, then not legal: a card you cannot play at all in this format is
      // a harder stop than one that is simply outside it, and the list is sorted by
      // name inside each so the reader can find their own card either way. Ranked
      // rather than compared pairwise, so the order is the same whatever the engine's sort.
      const RANK = { banned: 0, not_legal: 1, restricted: 2 };
      const listed = list => list
        .filter(card => /^https:\/\/scryfall\.com\//.test(card.uri || ''))
        .sort((a, b) => (RANK[a.verdict] - RANK[b.verdict]) || String(a.name).localeCompare(String(b.name)));
      // A printing the collection call did not find has no verdict either; leaving it out of
      // the count let a deck with one read as "every card is legal".
      unknown += Math.max(0, message.entries.length - cards.length);
      return {
        format: FORMAT,
        checked: cards.length,
        unknown,
        notLegal: listed(notLegal),
        restricted: listed(restricted)
      };
    }
    // What the deck does, by Tagger oracle tag: for each tag asked for, the deck's cards
    // that carry it. The cards come from the same collection answer the token and legality
    // buttons read, and the tags from the index already cached for the card pages, so a
    // whole deck costs the collection call and nothing per card.
    // Prices for the clipboard's total: each printing's own, from the collection endpoint
    // seventy-five at a time through the paced queue.
    if (message.type === 'clipboardPrices') {
      if (!Array.isArray(message.cards) || message.cards.length > 600) throw new Error('Invalid cards');
      // A printing Scryfall would refuse is left out rather than failing the rest: one odd
      // collector number must not take the whole clipboard's total with it. The caller
      // treats a printing that comes back with no row as one with no price.
      const list = message.cards.filter(card =>
        /^[a-z0-9_-]{3,6}$/i.test(card?.set || '') && /^[a-z0-9★-]{1,24}$/i.test(card?.number || ''));
      if (!list.length) return [];
      const out = [];
      for (let i = 0; i < list.length; i += 75) {
        const result = await scryfallJSON('https://api.scryfall.com/cards/collection', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ identifiers: list.slice(i, i + 75).map(card => ({ set: card.set, collector_number: card.number })) })
        });
        for (const card of result.data || []) {
          const prices = card.prices || {};
          const pick = (a, b) => (prices[a] ?? prices[b] ?? null);
          out.push({ set: String(card.set || ''), number: String(card.collector_number || ''),
            usd: pick('usd', 'usd_foil'), eur: pick('eur', 'eur_foil'), tix: prices.tix ?? null });
        }
      }
      return out;
    }
    if (message.type === 'deckTags') {
      const tags = Array.isArray(message.tags) ? message.tags.map(String) : [];
      if (!tags.length || tags.length > 40 || tags.some(tag => !/^[a-z0-9-]{1,60}$/.test(tag))) throw new Error('Invalid tags');
      const { cards } = await deckCards(message.entries);
      await loadStoredIndexes();
      const index = tagIndexes.oracle;
      const ids = new Map((index?.t || []).map((name, i) => [name, i]));
      const result = tags.map(tag => ({ tag, known: ids.has(tag), cards: [] }));
      const seen = new Set();
      for (const card of cards) {
        const oracleId = card.oracle_id || card.card_faces?.[0]?.oracle_id;
        // A card listed twice (two printings of it in the deck) is one card here.
        if (!oracleId || seen.has(oracleId)) continue;
        seen.add(oracleId);
        const has = new Set(index?.d?.[oracleId] || []);
        for (const row of result) {
          if (row.known && has.has(ids.get(row.tag)) && /^https:\/\/scryfall\.com\//.test(card.scryfall_uri || '')) {
            row.cards.push({ name: String(card.name || '').slice(0, 200), uri: card.scryfall_uri });
          }
        }
      }
      for (const row of result) row.cards.sort((a, b) => a.name.localeCompare(b.name));
      return { checked: seen.size, tags: result };
    }
    // The deck editor's EDHREC requests: only with the feature on. The content script's
    // bridge already checks; this is the same rule where the request actually leaves.
    if (message.type === 'edhrecRecs' || message.type === 'edhrecCommander') {
      const on = await chrome.storage.local.get({ edhrecSuggestions: false, deckEditorTools: false });
      if (!on.edhrecSuggestions || !on.deckEditorTools) throw new Error('EDHREC suggestions are off');
    }
    if (message.type === 'edhrecRecs') {
      // The whole deck list, as the names EDHREC's own site would send. This is
      // the one request in the extension that carries a deck rather than one
      // card, and the privacy policy says so in as many words.
      const commanders = Array.isArray(message.commanders) ? message.commanders : [];
      const cards = Array.isArray(message.cards) ? message.cards : [];
      if (commanders.length > 4 || cards.length > 400) throw new Error('Deck too large');
      const name = value => {
        const text = String(value || '').trim();
        if (!text || text.length > 120 || /[<>\u0000-\u001f]/.test(text)) throw new Error('Invalid card name');
        return text;
      };
      await loadEdhrecState();
      return edhrecRecs(commanders.map(name), cards.map(name));
    }
    if (message.type === 'edhrec') await settlePendingEdhrecPermission();
    if (message.type === 'edhrec' || message.type === 'edhrecCommander') {
      const name = String(message.name || '').trim();
      if (!name || name.length > 180 || /[<>\u0000-\u001f]/.test(name)) throw new Error('Invalid card name');
      const slugOf = text => text.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
        .replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
      // EDHREC names a double-faced or adventure card by its front face ("delver-of-secrets")
      // and a split card by both halves ("fire-ice"), and the name alone does not say which
      // it is. The front face is asked for first, the whole name only if that has no page.
      const slugs = [...new Set([slugOf(name.split(' // ')[0]), slugOf(name)])].filter(Boolean);
      if (!slugs.length || slugs.some(slug => slug.length > 180)) throw new Error('Invalid EDHREC slug');
      const kind = message.type === 'edhrecCommander' ? 'commanders/' : 'cards/';
      const path = kind + slugs[slugs.length - 1];
      await loadEdhrecState();
      const already = edhrecCached(path);
      if (already) {
        if (already.value && already.value.missing) throw new Error('EDHREC has no page for this card');
        return already.value;
      }
      let slug = slugs[0];
      const promise = (async () => {
        let body = null;
        for (const candidate of slugs) {
          try {
            const answer = await edhrecFetch(kind + candidate);
            // A 200 is not always the card: EDHREC answers "protect" (the front half of
            // Protect // Serve) with a page that has no card in it. That is a miss as well.
            const json = answer && answer.container && answer.container.json_dict;
            if (!(kind === 'cards/' ? json && json.card : json && Array.isArray(json.cardlists))) continue;
            body = answer;
            slug = candidate;
            break;
          } catch (error) {
            if (!/EDHREC HTTP 404/.test(String(error && error.message))) throw error;
          }
        }
        // No page under any name: remembered like an answer, so the card is not asked for
        // again on every visit, and reported as the failure it is.
        if (!body) {
          edhrecRemember(path, { missing: true });
          throw new Error('EDHREC has no page for this card');
        }
        if (message.type === 'edhrecCommander') return edhrecCommanderLists(body);
        const card = body?.container?.json_dict?.card;
        const canonical = value => String(value || '').toLowerCase().replace(/[^a-z0-9]/g,'');
        // EDHREC names a double-faced card by its front face and lists the faces in `names`;
        // the page here joins them with " // ". Any of those spellings is the same card.
        const ours = new Set([canonical(name), canonical(name.split(' // ')[0])]);
        const theirs = [card?.name, ...(Array.isArray(card?.names) ? card.names : []),
          Array.isArray(card?.names) ? card.names.join(' // ') : ''].map(canonical).filter(Boolean);
        if (!card || !theirs.some(value => ours.has(value))) throw new Error('EDHREC card mismatch');
        return {
          numDecks: Number.isFinite(card.num_decks) ? card.num_decks : null,
          potentialDecks: Number.isFinite(card.potential_decks) ? card.potential_decks : null,
          salt: Number.isFinite(card.salt) && card.salt >= 0 && card.salt <= 4 ? card.salt : null,
          url: `https://edhrec.com/cards/${slug}`
        };
      })().then(value => {
        edhrecRemember(path, value);
        return value;
      });
      return promise;
    }
    if (message.type === "cardIdentity") {
      // A search can be narrowed to the commander's colours, which needs to know
      // what those are. One lookup, through the same Scryfall queue.
      const name = String(message.name || "").trim();
      if (!name || name.length > 120 || /[<>\u0000-\u001f]/.test(name)) throw new Error("Invalid card name");
      const card = await scryfallJSON(`https://api.scryfall.com/cards/named?exact=${encodeURIComponent(name)}`);
      // Scryfall writes colours in capitals ("U"), and the box and `id<=` use lower case.
      return { colorIdentity: colourLetters(card.color_identity) };
    }
    if (message.type === "scryfallSearch") {
      // A search typed into the deck editor. The query is the user's own, but it
      // is still going into a URL and out of this worker, so it is bounded here
      // rather than trusted.
      const query = String(message.query || "").trim();
      const page = Math.min(200, Math.max(1, Number(message.page) || 1));
      // `<` and `>` are Scryfall syntax (`cmc<=3`, and the `id<=` the commander's-colours box
      // adds), so only control characters are refused; the query is URL-encoded below.
      if (!query || query.length > 300 || /[\u0000-\u001f]/.test(query)) throw new Error("Invalid search query");
      const result = await scryfallJSON(
        `https://api.scryfall.com/cards/search?q=${encodeURIComponent(query)}&unique=cards&page=${page}`
      );
      const cards = (result.data || []).slice(0, 60).map(card => {
        // The same size the EDHREC panel shows. The small one is a thumbnail and
        // reads as blur on a screen where the art is the point.
        const image = card.image_uris?.normal || card.card_faces?.[0]?.image_uris?.normal || "";
        return {
          id: /^[0-9a-f-]{36}$/.test(card.id || "") ? card.id : "",
          name: String(card.name || "").slice(0, 120),
          typeLine: String(card.type_line || "").slice(0, 120),
          manaCost: String(card.mana_cost || "").slice(0, 60),
          image: /^https:\/\/cards\.scryfall\.io\//.test(image) ? image : ""
        };
      }).filter(card => card.id);
      return { cards, hasMore: Boolean(result.has_more), page };
    }
    if (message.type === 'searchAll') {
      // Every result of the search on screen, for the clipboard's "add all". The page
      // shows 60 at a time and the reader wants the list, so this walks the API's pages
      // through the same paced queue as every other /cards/search call, and stops at
      // MAX_PAGES rather than letting a search for "t:creature" run for minutes.
      const MAX_PAGES = 10;
      const query = String(message.query || '').trim();
      // Comparison operators are Scryfall syntax and allowed; see scryfallSearch above.
      if (!query || query.length > 1000 || /[\u0000-\u001f]/.test(query)) throw new Error('Invalid search query');
      const unique = ['cards', 'prints', 'art'].includes(message.unique) ? message.unique : 'cards';
      const params = new URLSearchParams({ q: query, unique });
      if (/^[a-z]{1,20}$/.test(String(message.order || ''))) params.set('order', message.order);
      if (['asc', 'desc', 'auto'].includes(message.dir)) params.set('dir', message.dir);
      let url = 'https://api.scryfall.com/cards/search?' + params;
      const cards = [];
      let total = 0;
      for (let page = 0; page < MAX_PAGES && url; page++) {
        const response = await scryfallJSON(url);
        if (!Array.isArray(response.data)) throw new Error('Invalid search result');
        total = Number(response.total_cards) || total;
        for (const card of response.data) {
          const uri = card.scryfall_uri && new URL(card.scryfall_uri);
          if (!uri || uri.protocol !== 'https:' || uri.hostname !== 'scryfall.com' || !uri.pathname.startsWith('/card/')) continue;
          cards.push({
            name: String(card.name || '').slice(0, 200),
            url: uri.origin + uri.pathname,
            set: String(card.set || '').slice(0, 16),
            number: String(card.collector_number || '').slice(0, 16)
          });
        }
        const next = response.has_more && response.next_page ? new URL(response.next_page) : null;
        if (next && (next.protocol !== 'https:' || next.hostname !== 'api.scryfall.com' || next.pathname !== '/cards/search')) throw new Error('Invalid next page');
        url = next?.href || '';
      }
      return { cards: cards.filter(card => card.name && card.set && card.number), total, truncated: Boolean(url) };
    }
    if (message.type === 'cardtrader') {
      const id = String(message.id), set = String(message.set);
      if (!/^[0-9a-f-]{36}$/.test(id) || !/^[a-z0-9_-]{1,16}$/i.test(set)) throw new Error('Invalid card');
      const stored = await chrome.storage.local.get(['cardtraderToken','cardtraderPrices','setFilters']);
      // Either CardTrader feature being on is enough, and the column's own switch lives in the
      // hiding group with the other columns. A value written before that switch existed has no
      // `cardtrader` key of its own, so it is read as "not off": the page only asks when a switch
      // it drew is on, and refusing a request the page has already decided to make would be the
      // wrong side of that guess.
      const column = stored.setFilters?.prices?.cardtrader;
      if ((!stored.cardtraderPrices && column === false) || !stored.cardtraderToken) throw new Error('CardTrader is not configured');
      return cardTraderPrices(id, set, stored.cardtraderToken);
    }
    if (message.type === "preview") {
      if (!/^(oracleid|illustrationid)$/.test(String(message.kind)) ||
          !/^[0-9a-f-]{36}$/.test(String(message.id))) throw new Error("Invalid preview identity");
      const key = `preview:${message.kind}:${message.id}`;
      // /cards/search, and this one is asked for every card the reader hovers, so
      // it goes through the paced queue like every other call to that endpoint.
      return await cached(key, 3600000, () => scryfallJSON(
        `https://api.scryfall.com/cards/search?q=${encodeURIComponent(`${message.kind}:${message.id}`)}`
      ).then(result => {
        const card = result.data?.[0];
        const image = card?.image_uris?.normal || card?.card_faces?.[0]?.image_uris?.normal;
        const imageURL = image && new URL(image);
        if (imageURL?.protocol !== 'https:' || imageURL.hostname !== "cards.scryfall.io") throw new Error("No preview available");
        const page = card?.scryfall_uri && new URL(card.scryfall_uri);
        if (page?.protocol !== 'https:' || !['scryfall.com','www.scryfall.com'].includes(page.hostname) || !page.pathname.startsWith('/card/')) throw new Error('Invalid card page');
        return { name: card.name, image, uri: page.href };
      }));
    }
    if (message.type === 'allPrints') {
      const oracleId = String(message.oracleId || '');
      if (!/^[0-9a-f-]{36}$/i.test(oracleId)) throw new Error('Invalid Oracle ID');
      const key = `allPrints:${oracleId}`;
      // Ten minutes: the list carries prices, and they move.
      return await cached(key, 600000, async () => {
        let url = `https://api.scryfall.com/cards/search?q=${encodeURIComponent(`oracleid:${oracleId}`)}&unique=prints&order=released&dir=desc`;
        const prints = [];
        let truncated = false;
        for (let page = 0; page < 8 && url; page++) {
          if (page) await new Promise(resolve => setTimeout(resolve, 120));
          const response = await scryfallJSON(url);
          if (!Array.isArray(response.data)) throw new Error('Invalid print list');
          prints.push(...response.data.map(card => ({
            id: card.id, name: card.name, uri: card.scryfall_uri, set: card.set,
            setName: card.set_name, number: card.collector_number, lang: card.lang,
            digital: card.digital, finishes: card.finishes, prices: card.prices,
            // The row preview reuses the printing's own art, so it needs no
            // extra request once the print list is in.
            image: card.image_uris?.normal || card.card_faces?.[0]?.image_uris?.normal || null,
            // The platform of this printing, which is not the platform of its set. Measured
            // 2026-10-04: Scryfall puts `games` on every printing and never omits it, and a
            // paper printing carries "paper" in it — so "is this printing somewhere I keep"
            // can be answered per printing. Answering it per set is what made turning off
            // Arena lose the paper printing of a set that was on both.
            games: Array.isArray(card.games) ? card.games.slice().sort() : []
          })));
          const next = response.has_more && response.next_page ? new URL(response.next_page) : null;
          if (next && (next.protocol !== 'https:' || next.hostname !== 'api.scryfall.com' || next.pathname !== '/cards/search')) throw new Error('Invalid next page');
          url = next?.href || '';
          truncated = Boolean(url);
        }
        return { prints, truncated };
      });
    }
    if (message.type === "query") {
      if (!/^[0-9a-f-]{36}$/.test(String(message.oracleId))) throw new Error("Invalid Oracle ID");
      if (!/^(classic|peak|heritage)$/.test(String(message.format))) throw new Error("Invalid format");
      const override = self.STK_FORMAT_OVERRIDES?.[message.format]?.[message.oracleId];
      if (override) return { legality: override };
      const q = `oracleid:${message.oracleId} AND ${EXTRA_FORMAT_CLAUSES[message.format]}`;
      // /cards/search is one of the endpoints limited to two a second, and this one
      // is asked once per format the reader turns on, so it goes through the paced
      // queue like the rest rather than straight to fetch.
      let result;
      try {
        result = await scryfallJSON(
          `https://api.scryfall.com/cards/search?q=${encodeURIComponent(q)}`);
      } catch (error) {
        // No such card is an answer, not a fault: the reader sees "not legal".
        if (error && error.status === 404) return { legality: "not_legal" };
        throw error;
      }
      return { legality: result.total_cards > 0 ? result.data?.[0]?.legalities?.legacy : "not_legal" };
    }
    throw new Error("Unknown request");
  })().then(data => respond({ ok: true, data }), error => respond({ ok: false, error: String(error.message || error) }));
  return true;
});

// The formats a whole deck can be checked in. Scryfall's own, read off `legalities`,
// and the ones this extension computes from a search.
const DECK_FORMATS = new Set(['commander', 'standard', 'pioneer', 'modern', 'legacy', 'vintage',
  'pauper', 'paupercommander', 'oathbreaker', 'brawl', 'historic', 'timeless', 'premodern', 'oldschool', 'predh']);
const EXTRA_FORMAT_CLAUSES = {
  classic: "legal:legacy AND date<=roe",
  peak: "legal:legacy AND date<=emn",
  heritage: "(st:core OR st:expansion) AND -atag:external-ip"
};
// Each card's verdict in one of the computed formats, by Oracle ID. The search names
// twenty cards at a time, so a hundred-card deck is five calls, not a hundred. A card
// the search does not return is not legal; a correction in the overrides file wins.
async function extraFormatVerdicts(format, oracleIds) {
  const ids = [...new Set(oracleIds.filter(id => /^[0-9a-f-]{36}$/.test(id || '')))];
  const verdicts = new Map(ids.map(id => [id, 'not_legal']));
  for (let i = 0; i < ids.length; i += 20) {
    const group = ids.slice(i, i + 20);
    const q = `(${group.map(id => 'oracleid:' + id).join(' OR ')}) AND ${EXTRA_FORMAT_CLAUSES[format]}`;
    let url = `https://api.scryfall.com/cards/search?q=${encodeURIComponent(q)}`;
    while (url) {
      let result;
      try { result = await scryfallJSON(url); } catch (error) {
        if (error && error.status === 404) break;
        throw error;
      }
      for (const card of result.data || []) {
        if (!verdicts.has(card.oracle_id)) continue;
        verdicts.set(card.oracle_id, card.legalities?.legacy || 'legal');
      }
      const next = result.has_more && result.next_page ? new URL(result.next_page) : null;
      url = next && next.hostname === 'api.scryfall.com' && next.pathname === '/cards/search' ? next.href : '';
    }
  }
  for (const id of ids) {
    const override = self.STK_FORMAT_OVERRIDES?.[format]?.[id];
    if (override) verdicts.set(id, override);
  }
  return verdicts;
}

// Scryfall publishes its rate limits per endpoint class, and the classes are not
// the same size:
//
//   /cards/search, /cards/named, /cards/random, /cards/collection  2/second (500ms)
//   /cards/manifest                                                 10/minute
//   every other method                                              10/second (100ms)
//
// This used to be one queue with one 130 ms slot for everything, taken from the
// "ten a second" figure. That is roughly four times their limit for the card
// endpoints, and the card endpoints are the ones this extension leans on hardest:
// the finish column, the EDHREC artwork and the deck search all go through
// /cards/collection, and a deck of a hundred suggestions is two of those back to
// back. Scryfall's words for what follows are a thirty-second limitation and then
// a temporary or permanent ban of the application, so being over by four is not
// a rounding error.
//
// Each class therefore has its own queue, at their ceiling plus a margin, because
// a ceiling is a ceiling: a timer that wakes a hair early must not turn "two a
// second" into "just under three".
const SCRYFALL_LIMITS = {
  slowCards: 520,   // 2/second, as published. 500 would be exactly at the line.
  manifest: 6100,   // 10/minute
  other: 120        // 10/second, as published
};
const scryfallQueues = { slowCards: 0, manifest: 0, other: 0 };
let scryfallHeldUntil = 0;

// Which class a URL is in, decided once here rather than at each of the twelve
// call sites, which is how the single-queue version came to be wrong in the first
// place: there was nowhere that knew what the limits actually were.
function scryfallClass(url) {
  if (/\/cards\/(search|named|random|collection)(\?|$|\/)/.test(url)) return 'slowCards';
  if (/\/cards\/manifest(\?|$)/.test(url)) return 'manifest';
  return 'other';
}

async function scryfallJSON(url, options = {}) {
  const kind = scryfallClass(String(url));
  const gap = SCRYFALL_LIMITS[kind];
  // At most one retry, and the retry goes through the same wait as every other call. A 429 sets
  // the hold on every queue; the call that caused it is held with the rest rather than slipping
  // past them to fetch again immediately, which is what it did before — the comment and the
  // documentation promised a pause the code did not take on the one request that needed it most.
  for (let attemptNo = 0; ; attemptNo += 1) {
    // Wait our turn, re-reading on the way round: a 429 raised while this one slept, or another
    // call taking the slot while it did, has to hold this one back as well.
    for (;;) {
      const now = Date.now();
      const waitUntil = Math.max(scryfallQueues[kind], scryfallHeldUntil);
      if (waitUntil <= now) break;
      await new Promise(resolve => setTimeout(resolve, waitUntil - now));
    }
    scryfallQueues[kind] = Date.now() + gap;
    const attempt = await scryfallGetJSON(url, options);
    if (attempt.failed && attempt.status === 429 && attemptNo === 0) {
      scryfallHeldUntil = Date.now() + SCRYFALL_HOLD_MS;
      for (const key of Object.keys(scryfallQueues)) scryfallQueues[key] = scryfallHeldUntil;
      continue;
    }
    if (attempt.failed) {
      // The status rides along on the error because some callers need to tell one
      // failure from another: a card that does not exist is an answer, not a fault.
      const error = new Error(`HTTP ${attempt.status}`);
      error.status = attempt.status;
      throw error;
    }
    return attempt.body;
  }
}

// Their documentation says a 429 is not something to shrug at: access is limited
// for thirty seconds, and going on afterwards can get the extension blocked. The
// EDHREC queue has held back on a 429 since the start; this one holds every Scryfall
// queue back for the same thirty seconds, and the retry waits with them rather than
// fetching again at once.
const SCRYFALL_HOLD_MS = 30000;

// Fetch and give the body back, or the response itself if it is not a success, so
// the caller can tell a 429 from a 404 — they need different things done about them.
async function scryfallGetJSON(url, options) {
  // No cookies go out on any of these calls: the extension asks services for
  // data, it does not act as the user on them. Set once here rather than at
  // thirteen call sites, one of which used to forget.
  const response = await fetch(url, { credentials: 'omit', ...options });
  if (!response.ok) return { failed: true, status: response.status };
  return { failed: false, body: await response.json() };
}

async function getJSON(url, options = {}) {
  const response = await fetch(url, { credentials: 'omit', ...options });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

// Which sets Scryfall calls digital. One list, and it is the only one this worker builds.
//
// Everything else this file used to answer with is gone with the settings that read it: the
// non-tournament types, the oversized walk, the two border categories, the two non-English
// categories and a measured list of thirty-four codes. Six lists and five pages of requests to
// produce an answer the reader could not have asked for.
//
// A rule that nothing asks for is a rule that still runs, still costs a request and still has
// to be right, and this one cost five pages of `is:oversized` every time the day turned over.
// What is left is a single boolean Scryfall publishes on the set itself.
function loadSetCategories() {
  if (!digitalSetRequest) digitalSetRequest = (async () => {
    const { digitalSetIndex } = await chrome.storage.local.get('digitalSetIndex');
    // The shape is part of the key. A cache written by a build that answered with more lists
    // than this one does is still there for a day after an update, and serving it would hand
    // the page fields it no longer reads — which is harmless. The other direction is the one
    // that matters, and it is why the list is named rather than assumed.
    const cached = digitalSetIndex?.categories;
    const cacheIsCurrent = cached && Array.isArray(cached.digital) &&
      digitalSetIndex.expires > Date.now();
    if (cacheIsCurrent) return cached;
    try {
      const result = await scryfallJSON('https://api.scryfall.com/sets',
        {headers:{Accept:'application/json'},credentials:'omit'});
      if (!Array.isArray(result?.data) || result.has_more) throw new Error('Incomplete set index');
      const categories = { digital: [] };
      for (const set of result.data) {
        if (!/^[a-z0-9_-]+$/i.test(set.code || '')) continue;
        if (set.digital === true) categories.digital.push(String(set.code).toLowerCase());
      }
      await chrome.storage.local.set({ digitalSetIndex:{ categories, expires:Date.now() + 24 * 3600000 } });
      return categories;
    } catch (error) {
      if (digitalSetIndex?.categories) return digitalSetIndex.categories;
      throw error;
    }
  })().finally(() => { digitalSetRequest = null; });
  return digitalSetRequest;
}


// Scryfall answers 10 requests a second, so a burst of set lookups earns a 429.
// The walk is sequential on purpose: it keeps the platform index cheap without
// ever asking for more than one request at a time.
let setPlatformNextRequest = 0;
async function setPlatformGames(code) {
  for (let attempt = 0; attempt < 3; attempt++) {
    // Pacing lives in scryfallJSON now.
    try {
      // A page, not one card. Reading a single printing assumed every card in a set was
      // released for the same clients, which is usually true and demonstrably not always:
      // of the 61 sets Scryfall calls digital, one — vma, Vintage Masters — has 320
      // printings saying `mtgo` and 5 saying `arena` and `mtgo`. The five are Dack Fayden,
      // Fireblast, Hymn to Tourach, Library of Alexandria and Strip Mine, with nothing
      // about them that marks them: not a promo, not a border printing, not a different
      // finish. So the first card said `mtgo` and the extension reported that Vintage
      // Masters was never on Arena, which is false and was false in the only direction a
      // reader would notice.
      //
      // One page is enough because a set that disagrees is a set where a handful of
      // printings disagree, and they are not spread across thousands: vma's five are within
      // the first 325 cards. A set needing a second page would mean the disagreement is
      // spread out, and that is worth a check rather than an assumption — so `unique=cards`
      // keeps one row per card, and the answer is the union across the rows returned, which
      // is what the settings page asks about anyway ("which platforms was this set on").
      const result = await scryfallJSON(
        `https://api.scryfall.com/cards/search?q=${encodeURIComponent(`e:${code}`)}&unique=cards&page_size=175`);
      const rows = Array.isArray(result?.data) ? result.data : [];
      const games = [...new Set(rows.flatMap(card => Array.isArray(card?.games) ? card.games : []))];
      // Sorted, because the order rows happen to arrive in is Scryfall's, not the
      // extension's, and the settings page shows this list as a set of switches. An answer
      // whose order changes with the order of a search result is one nothing can compare.
      if (games.length) return games.sort();
    } catch (error) {
      // A rate limit or a hiccup is worth one more try; a set that stays
      // unknown is reported as such instead of being guessed at.
    }
    await new Promise(resolve => setTimeout(resolve, 700 * (attempt + 1)));
  }
  return null;
}

async function loadSetPlatforms() {
  const { setPlatformIndex } = await chrome.storage.local.get('setPlatformIndex');
  const stale = !setPlatformIndex || setPlatformIndex.expires <= Date.now();
  // The snapshot ages with the cache: a month later every set is asked again
  // in case Scryfall moved a printing to another client.
  const platforms = stale ? { ...bundledSetPlatforms } : { ...bundledSetPlatforms, ...(setPlatformIndex.platforms || {}) };
  let digital;
  try { digital = (await loadSetCategories()).digital; }
  catch (error) {
    if (Object.keys(platforms).length) return platforms;
    throw error;
  }
  // A set whose platform could not be read (a new digital set with no cards yet) is not
  // asked about again for a day, rather than on every page that needs the index.
  const now = Date.now();
  const missing = { ...((!stale && setPlatformIndex.missing) || {}) };
  const unknown = digital.filter(code => !(code in platforms) && !(missing[code] > now));
  if (!stale && !unknown.length) return platforms;
  let changed = stale;
  try {
    for (const code of unknown) {
      const games = await setPlatformGames(code);
      if (games) { platforms[code] = games; delete missing[code]; }
      else missing[code] = Date.now() + 24 * 3600000;
      changed = true;
    }
  } finally {
    // Written whenever anything was learnt, and whenever the index was stale, so a stale
    // index with nothing new to ask about gets a fresh expiry instead of being rebuilt again.
    if (changed) {
      const expires = stale ? Date.now() + 30 * 24 * 3600000 : setPlatformIndex.expires;
      await chrome.storage.local.set({ setPlatformIndex: { platforms, missing, expires } }).catch(() => {});
    }
  }
  return platforms;
}

async function fetchTags(set, number) {
  await loadStoredIndexes();
  const cardRequest = scryfallJSON(`https://api.scryfall.com/cards/${encodeURIComponent(set)}/${encodeURIComponent(number)}`)
    .then(card => ({ card }), error => ({ error }));
  let live = null;
  // Tagger exposes relationship edges that are absent from the bulk tag files.
  try {
    const response = await getJSON(
      `https://tagger.scryfall.com/graphql/registry?name=shambleshark_card_edges&set=${encodeURIComponent(set)}&number=${encodeURIComponent(number)}`,
      { method: "POST", headers: { Accept: "application/json" }, credentials: "omit" }
    );
    if (Array.isArray(response?.data?.card?.edges)) live = parseTaggerCard(response.data.card);
  } catch { /* Keep the bundled index usable if Tagger changes or is unavailable. */ }
  const { card, error } = await cardRequest;
  if (error) throw error;
  const illustrationId = card.illustration_id || card.card_faces?.[0]?.illustration_id;
  const bundled = {
    card: lookup(tagIndexes.oracle, card.oracle_id),
    art: [...lookup(tagIndexes.art1, illustrationId), ...lookup(tagIndexes.art2, illustrationId)]
  };
  if (!live) return { ...bundled, fallback: true };
  for (const kind of ["card", "art"]) {
    const known = new Set(live[kind].filter(item => !item.relation).map(item => item.slug));
    for (const item of bundled[kind]) {
      if (!known.has(item.slug)) { live[kind].push(item); known.add(item.slug); }
    }
  }
  return live;
}

function parseTaggerCard(card) {
  const result = { card: [], art: [], fallback: false };
  const tagKinds = { ORACLE_CARD_TAG: "card", ILLUSTRATION_TAG: "art", PRINTING_TAG: "art" };
  for (const edge of card.edges) {
    if (edge?.__typename === "Tagging" && edge.tag) {
      const kind = tagKinds[edge.tag.type];
      if (!kind || !edge.tag.name || !edge.tag.slug) continue;
      result[kind].push({ name: edge.tag.name, slug: edge.tag.slug, tagType: edge.tag.type });
    } else if (edge?.__typename === "Relationship") {
      const kind = edge.foreignKey === "oracleId" ? "card" : edge.foreignKey === "illustrationId" ? "art" : null;
      if (!kind) continue;
      const reverse = card[edge.foreignKey] === edge.relatedId;
      const name = reverse ? edge.subjectName : edge.relatedName;
      const targetId = reverse ? edge.subjectId : edge.relatedId;
      // Label the relationship from the card currently being viewed. Tagger's
      // edge classifier describes the opposite endpoint in this payload.
      const type = reverse ? edge.classifierInverse : edge.classifier;
      if (!name || !/^[0-9a-f-]{36}$/.test(String(targetId))) continue;
      result[kind].push({ name, targetId, tagType: type, relation: true, targetKind: kind });
    }
  }
  return result;
}

function lookup(compact, id) {
  if (!compact || !id) return [];
  return (compact.d[id] || []).map(i => ({ name: compact.t[i], slug: compact.t[i] }));
}

// Bumped by a refresh. A load that started before it must not put older data back over it.
let indexesGeneration = 0;
async function loadStoredIndexes() {
  if (!indexesLoading) {
    indexesLoading = (async () => {
      const generation = indexesGeneration;
      const stored = await chrome.storage.local.get("tagIndexes");
      const saved = stored.tagIndexes;
      if (generation !== indexesGeneration) return;
      if (saved?.oracle && saved?.art1 && saved?.art2) {
        tagIndexes = saved;
        return;
      }
      // Nothing fresher in storage: read the bundled snapshot. This is the only
      // place it is paid for, and a tag lookup is the only thing that needs it.
      const [oracle, art1, art2] = await Promise.all([
        loadBundledIndex('oracle'), loadBundledIndex('art1'), loadBundledIndex('art2')
      ]);
      if (generation !== indexesGeneration) return;
      tagIndexes = { oracle, art1, art2 };
    })().catch(error => { indexesLoading = null; throw error; });
  }
  await indexesLoading;
}

function compact(tags, idKey) {
  const labels = [];
  const labelIds = new Map();
  const byId = {};
  for (const tag of tags) {
    const label = tag?.slug || tag?.label || tag?.name;
    const ids = Array.isArray(tag?.taggings)
      ? tag.taggings.map(tagging => tagging[idKey]).filter(Boolean)
      : tag?.[idKey === "oracle_id" ? "oracle_ids" : "illustration_ids"];
    if (!label || !Array.isArray(ids)) continue;
    let tagId = labelIds.get(label);
    if (tagId === undefined) { tagId = labels.length; labels.push(label); labelIds.set(label, tagId); }
    for (const id of ids) (byId[id] ||= []).push(tagId);
  }
  return { t: labels, d: byId };
}

async function refreshIndexes() {
  const headers = { Accept: "application/json" };
  // Download URIs are read from Scryfall's documented public bulk-data API.
  const [oracleMeta, artMeta] = await Promise.all([
    scryfallJSON("https://api.scryfall.com/bulk-data/oracle_tags", { headers }),
    scryfallJSON("https://api.scryfall.com/bulk-data/art_tags", { headers })
  ]);
  const download = async metadata => {
    const uri = new URL(metadata.download_uri);
    if (uri.protocol !== "https:" || uri.hostname !== "data.scryfall.io") throw new Error("Unexpected tag download host");
    return getJSON(uri.href, { headers });
  };
  const [oracle, art] = await Promise.all([download(oracleMeta), download(artMeta)]);
  if (!Array.isArray(oracle) || !Array.isArray(art)) throw new Error("Invalid tag data");
  const oracleCompact = compact(oracle, "oracle_id");
  const artCompact = compact(art, "illustration_id");
  if (Object.keys(oracleCompact.d).length < 100 || Object.keys(artCompact.d).length < 100) {
    throw new Error("Incomplete tag index");
  }
  const entries = Object.entries(artCompact.d);
  const middle = Math.ceil(entries.length / 2);
  const next = {
    oracle: oracleCompact,
    art1: { t: artCompact.t, d: Object.fromEntries(entries.slice(0, middle)) },
    art2: { t: artCompact.t, d: Object.fromEntries(entries.slice(middle)) }
  };
  await chrome.storage.local.set({ tagIndexes: next });
  indexesGeneration += 1;
  tagIndexes = next;
  cache.clear();
}