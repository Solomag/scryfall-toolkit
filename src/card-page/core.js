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

// The part of the card page every other content script is built on: the settings,
// what page this is, the request wrapper, the shared clipboard list and the hover
// preview. It also owns the boot.
//
// This file used to be content.js and held all of this and every feature, 1901
// lines in one closure. The features are now their own files and read what they
// need from self.STK_CONTENT. The one thing that made that safe is written down
// at the foot: the order the features run in is a list here, not implied by the
// order the manifest happens to list the files in.
(async () => {
  // --- the registry, before anything can need it -----------------------------
  //
  // A feature file is injected one after another, and the first thing this file
  // does is wait for storage, so a feature file runs while this one is still
  // loading. Two things follow, and both are the reason this shape is here:
  //
  //  - `context` is a promise, because a feature file cannot destructure a
  //    settings object that has not been read yet. Destructuring at load time
  //    gives every feature undefined for everything, quietly.
  //  - `on()` only registers. The boot runs later, in a macrotask, by which time
  //    every feature file has been given the chance to register.
  const pending = {};
  let context = null;
  let booted = false;
  let releaseContext;
  const arrived = new Promise(resolve => { releaseContext = resolve; });
  // Function declarations, not consts: on() can reach start() before the settings
  // arrive, and a const would be in its temporal dead zone until then.
  function on(step, run) {
    (pending[step] = pending[step] || []).push(run);
    // Only if the boot has already been and gone, which should not happen: a
    // feature file registers in a microtask and the boot waits for a macrotask.
    if (booted) start(step, run);
  }
  function start(step, run) {
    Promise.resolve()
      .then(() => run(context))
      // One feature failing is one feature failing. Before the split a throw here
      // stopped every feature below it from running, and the only sign was an empty
      // panel and nothing in the log.
      .catch(error => reportFeature(step, error));
  }
  function reportFeature(step, error) {
    // Reported rather than swallowed. This is a content script with nowhere useful
    // to write it, so it goes to the console the developer has open.
    try {
      console.warn('Scryfall Toolkit: ' + step + ' failed:', error);
    } catch (ignored) { /* nothing left to report it to */ }
  }
  self.STK_CONTENT = { on, reportFeature, context: arrived };

  const defaults = {
    clipboard: true, tags: true, cardTags: true, artTags: false, relationships: true,
    printAddButtons: true,
    legalities: true, finishBadges: true, cardtraderPrices: false,
    edhrecUsage: false, edhrecSalt: false, showSaltScale: false, edhrecUsageDisplay: 'both',
    usageColorMetric: 'decks', usageMediumDecks: 50000, usageHighDecks: 100000,
    usageMediumPercent: 1, usageHighPercent: 2.6, saltMediumThreshold: 1, saltHighThreshold: 2,
    taggerSearchLinks: false, cardSearchLinks: true, searchAutocomplete: true, savedSearches: true, defaultSearchFilter: '', extraShopLinks: true, queryBuilder: true, deckTagSummary: true, deckTagList: '', showOwned: true, deckNoPrices: true, stackedDeckCards: true, deckLegality: true,
    premodern: true, heritage: false, classic: false, peak: false,
    formatOrder: null, formatVisibility: null,
    deckCleanUpImprover: true, cleanUpLandsInSingleton: true,
    sortEntriesPrimary: 'none', insertSortingHeadings: true,
    edhrecSuggestions: false, deckSearch: true, deckResultsView: 'images',
    // The deck editor module's own switch. The worker sets it on install and on update.
    deckEditorTools: false,
    exportFormat: "moxfield", cards: null,
    // Read with no default, on purpose: passing one here would make every old key look
    // as though it had a value, and the migration reads those keys to decide what the
    // reader had chosen. The second read below is the whole of storage.
    setFilters: null, setFiltersMigrated: false
  };
  const settings = await chrome.storage.local.get(defaults);

  // The hiding settings, and the old flat ones, in one place. See src/core/set-filters.js
  // for the shape and for what each old key meant.
  //
  // The old keys are named explicitly rather than the whole of storage being read,
  // because the migration has to see them, and a read that asked only for the new pair
  // would hand it an object holding nothing else - quietly resetting everybody's
  // settings to the defaults. That is the worst thing this change could do, so what it
  // reads is written down in the model rather than implied, because the settings page
  // has to read the very same keys to draw the very same migrated values.
  const stored = await chrome.storage.local.get(
    Object.fromEntries(window.STK_SET_FILTERS.LEGACY_KEYS.map(key => [key, null])));
  const filtersRead = window.STK_SET_FILTERS.read(stored);
  const setFilters = filtersRead.filters;
  const hiding = window.STK_SET_FILTERS.effective(setFilters);
  // Written back once, so the migration is not repeated on every page load and a later
  // build has something to compare against. The old keys are left in place: a reader who
  // installs an older build again should not find their settings silently reset, and
  // nothing reads them any more either way.
  if (filtersRead.migrated) {
    chrome.storage.local.set({ setFilters, setFiltersMigrated: true });
  }
  // What the feature files read: the stored shape, with nothing named "hide" and no alias.
  //
  // The aliases this replaces were the third place a rule could be spelled, and one of them
  // was wrong in a way nothing tested: `hideNonTournamentSets` was handed `hiding.nonTournament`
  // where the old shape meant *hide*, and the old `effective()` returned the opposite, so the
  // two senses met there.
  //
  // There is no `settings.filterAreas` and no `settings.setPlatforms` any more. Both were a
  // second spelling of the same thing — one list of places and one list of platforms — and the
  // places now belong to the platforms, so a surface is asked as "which platforms are in force
  // here" rather than as two independent lists that had to agree.
  //
  // There is no `hideDigitalSets` here, and there was never a decision behind the old one. It
  // used to be derived from the platform switches, which hid every Arena and Magic Online set
  // twice over and took Arena sets with it even when Arena was the platform being kept; so it
  // was pinned to false and three branches went on reading it. A flag that is written once as
  // a constant and read in three places is not a setting, it is a question nobody asked any
  // more. Which sets are digital is still asked, in `setPlatformsOf`, because that is how a
  // set is known to be paper.
  // Whether anything is hidden at all, which is what decides whether the price features run.
  // The price keys are positive — a price is shown — so "something is hidden" is one of them
  // being off, and this used to be the only line in the settings that had to remember that.
  //
  // The "Buy This Card" block is in here too: it is not a price kind, so it cannot be found by
  // walking `prices`, and a reader who hid the whole block and nothing else would otherwise get a
  // feature that never boots — a switch that saves and does nothing.
  //
  // The CardTrader column is the one price that starts off, and it is not a Scryfall column this
  // filter hides: it is a column the CardTrader feature adds. Counting it here would say "something
  // is hidden" for every reader who has never turned CardTrader on, and boot the price filter on
  // every card page to hide nothing.
  settings.onlyCardmarket = Object.entries(setFilters.prices)
    .some(([kind, shown]) => kind !== 'cardtrader' && shown === false);
  // The two price columns the CardTrader feature draws from, read from the model like every other
  // switch. `cardtraderColumn` is the added column; `cardtraderPrices` is the buy-block links.
  settings.cardtraderColumn = setFilters.prices.cardtrader !== false;
  settings.showStores = setFilters.showStores !== false;
  settings.deckTokens = setFilters.tokens;
  // The Caster marker, kept under the name that means *hide* so nothing downstream has to be
  // told about the rename: the model stores "show" and the class is its opposite.
  settings.hideCasterIndicator = setFilters.showCaster === false;
  // --- the page-world bridge -------------------------------------------------
  // The deck features have to run in Scryfall's own page world, because they
  // work through window.Scryfall and window.ScryfallAPI and this script lives
  // in an isolated world that can see neither. Only this side can read the
  // settings. So the two meet at the window itself.
  const deckSettingsNow = () => {
    // The module's switch is over the three: with it off nothing runs, whatever each one says.
    // (Its scripts are not even loaded then; this covers a page that was open when it went off.)
    const wanted = settings.deckEditorTools &&
      (settings.deckCleanUpImprover || settings.edhrecSuggestions || settings.deckSearch);
    if (!wanted) return {};
    const value = {};
    if (settings.deckCleanUpImprover) {
      value.cleanUpLandsInSingleton = settings.cleanUpLandsInSingleton;
      value.sortEntriesPrimary = settings.sortEntriesPrimary;
      value.insertSortingHeadings = settings.insertSortingHeadings;
    }
    if (settings.edhrecSuggestions) value.edhrecSuggestions = true;
    if (settings.deckSearch) value.deckSearch = true;
    // Whichever way the reader last looked at results, in either panel.
    if (settings.deckResultsView) value.deckResultsView = settings.deckResultsView;
    return value;
  };
  const sendDeckSettings = () => window.postMessage({
    channel: 'scryfall-toolkit', version: 1, source: 'content',
    type: 'settings', value: deckSettingsNow()
  }, '*');
  let lastStatusAt = 0;
  let pendingStatus = null;
  let statusTimer = null;
  function writeStatus() {
    const now = Date.now();
    lastStatusAt = now;
    const value = pendingStatus || {};
    pendingStatus = null;
    const words = list => (Array.isArray(list) ? list : []).slice(0, 20).map(item => String(item).slice(0, 200));
    const flag = name => value[name] === true;
    const adapter = value.scryfall && typeof value.scryfall === 'object' ? value.scryfall : null;
    chrome.storage.local.set({
      deckModuleStatus: {
        at: now, page: location.pathname.slice(0, 200),
        wired: value.wired !== false, off: flag('off'), cleanUp: flag('cleanUp'),
        edhrecSuggestions: flag('edhrecSuggestions'), deckSearch: flag('deckSearch'),
        problems: words(value.problems),
        scryfall: adapter && {
          problems: words(adapter.problems), hooksInstalled: adapter.hooksInstalled === true,
          hasScryfall: adapter.hasScryfall === true, hasScryfallApi: adapter.hasScryfallApi === true,
          hasDeckbuilder: adapter.hasDeckbuilder === true
        }
      }
    }).catch(() => {});
  }
  let bridgeTimes = [];
  window.addEventListener('message', event => {
    if (event.source !== window && event.source !== self) return;
    const data = event.data;
    if (!data || data.channel !== 'scryfall-toolkit' || data.version !== 1) return;
    // The page side announces itself when it is listening, which may be before
    // or after this script runs.
    if (data.source === 'page' && data.type === 'ready') sendDeckSettings();
    // What the page world reports back about the deck modules: whether the hooks
    // into Scryfall took, and what did not. It is kept so that "the feature does
    // not work" can be answered with a reason instead of a guess.
    //
    // Any script on the page can post this message, so it is rebuilt from the fields the
    // modules actually send — booleans and short lists of short strings — and written at most
    // every two seconds — the latest one wins, a burst is written once at its end rather than
    // dropped. Copying the object as it came let a page fill storage at will.
    if (data.source === 'page' && data.type === 'status') {
      pendingStatus = data.value && typeof data.value === 'object' ? data.value : {};
      if (statusTimer) return;
      statusTimer = setTimeout(() => { statusTimer = null; writeStatus(); }, Math.max(0, 2000 - (Date.now() - lastStatusAt)));
    }
    // The page world cannot reach the extension's background worker; this is
    // the only bridge to it. The name is the request type the worker answers.
    if (data.source === 'page' && data.type === 'request' && data.value && data.value.id) {
      const { id, name, value } = data.value;
      const reply = (ok, result) => window.postMessage({
        channel: 'scryfall-toolkit', version: 1, source: 'content', type: 'response',
        value: ok ? { id, value: result } : { id, error: String(result && result.message || result) }
      }, '*');
      // Only the requests the deck modules actually make cross this bridge. The check that a
      // message came "from this window" cannot tell our page-world module from any other script
      // running on the same Scryfall page, so the list of names is what limits it — a regex
      // over letters let page code reach every worker request, and the payload's spread came
      // after `type`, so it could replace the type with one of its own. `cardtrader`, which
      // carries the user's token, is deliberately not here: nothing the deck editor does needs
      // it, and the card page reaches it through its own script.
      const BRIDGE_REQUESTS = new Set([
        'setDeckResultsView', 'cardBySet', 'cardImages', 'cardIdentity',
        'scryfallSearch', 'edhrecRecs', 'edhrecCommander', 'deckSearchesGet', 'deckSearchesSet'
      ]);
      if (typeof name !== 'string' || !BRIDGE_REQUESTS.has(name)) return reply(false, 'Unknown request');
      // The list of names is not enough on its own: the page world is shared with every
      // other script on Scryfall, and a name on the list still sends something out. So each
      // request also needs the feature that makes it to be on, and a deck page to be open —
      // with EDHREC switched off, nothing on the page can reach EDHREC through here.
      const NEEDS = {
        edhrecRecs: ['edhrecSuggestions'], edhrecCommander: ['edhrecSuggestions'], cardBySet: ['edhrecSuggestions'],
        scryfallSearch: ['deckSearch'], cardIdentity: ['deckSearch'], deckSearchesGet: ['deckSearch'], deckSearchesSet: ['deckSearch'],
        cardImages: ['edhrecSuggestions', 'deckSearch'], setDeckResultsView: ['edhrecSuggestions', 'deckSearch']
      };
      if (!/^\/(?:@[^/]+\/)?decks\//.test(location.pathname)) return reply(false, 'Not a deck page');
      // A name with no entry needs a feature that does not exist, so it is refused like one
      // that is off, rather than thrown on inside the message listener.
      if (!settings.deckEditorTools || !(NEEDS[name] || []).some(feature => settings[feature])) return reply(false, 'That feature is off');
      // And a ceiling on how often: the modules make a handful of requests per action, so a
      // page asking for more than 240 in a minute is not one of them.
      const now = Date.now();
      bridgeTimes = bridgeTimes.filter(at => now - at < 60000);
      if (bridgeTimes.length >= 240) return reply(false, 'Too many requests');
      bridgeTimes.push(now);
      // Which way results are shown is the page's business and this script's to
      // store; it is not a question for the background worker.
      if (name === 'setDeckResultsView') {
        const view = value && value.view === 'list' ? 'list' : 'images';
        settings.deckResultsView = view;
        chrome.storage.local.set({ deckResultsView: view }).catch(() => {});
        return reply(true, view);
      }
      // The deck editor's saved searches, one list per deck, kept here for the same reason:
      // storage is this script's, and the page world cannot reach it. Bounded on the way in,
      // because the page world is also where any other script on Scryfall runs.
      if (name === 'deckSearchesGet' || name === 'deckSearchesSet') {
        const deck = String(value && value.deck || '');
        if (!/^[0-9a-f-]{36}$/.test(deck)) return reply(false, 'Invalid deck');
        return chrome.storage.local.get({ deckSavedSearches: {} }).then(({ deckSavedSearches }) => {
          const all = deckSavedSearches && typeof deckSavedSearches === 'object' ? deckSavedSearches : {};
          if (name === 'deckSearchesGet') return reply(true, Array.isArray(all[deck]) ? all[deck] : []);
          const list = (Array.isArray(value.list) ? value.list : [])
            .map(query => String(query).replace(/\s+/g, ' ').trim().slice(0, 300)).filter(Boolean);
          // Taken out and put back at the end, so the order of the keys is the order they were
          // last written in, and the cap below drops the deck left alone longest.
          const next = { ...all };
          delete next[deck];
          const kept = [...new Set(list)].slice(0, 20);
          if (kept.length) next[deck] = kept;
          // At most 200 decks: the least recently written go first, so a list cannot grow forever.
          const decks = Object.keys(next);
          for (const old of decks.slice(0, Math.max(0, decks.length - 200))) delete next[old];
          return chrome.storage.local.set({ deckSavedSearches: next }).then(() => reply(true, next[deck] || []));
        }).catch(error => reply(false, error));
      }
      // `type` last, so the payload cannot overwrite it.
      chrome.runtime.sendMessage({ ...(value || {}), type: name })
        .then(result => {
          // The worker answers in an envelope: {ok, data} or {ok, error}. The
          // page modules want the data or the reason, not the wrapper — leaving
          // it on made every one of them read an object where it expected a list.
          if (result && result.ok === false) return reply(false, result.error);
          reply(true, result && typeof result === 'object' && 'data' in result ? result.data : result);
        })
        .catch(error => reply(false, error));
    }
  });
  sendDeckSettings();
  // Turning the feature on or off should not need a page reload.
  chrome.storage.onChanged.addListener(changes => {
    const keys = ['deckEditorTools', 'deckCleanUpImprover', 'cleanUpLandsInSingleton', 'sortEntriesPrimary', 'insertSortingHeadings', 'edhrecSuggestions', 'deckSearch', 'deckResultsView'];
    if (!keys.some(key => changes[key])) return;
    keys.forEach(key => { if (changes[key]) settings[key] = changes[key].newValue; });
    sendDeckSettings();
  });
  // The controls this adds to Scryfall and Tagger are English, and only English. There used to
  // be a language for them, and it was merged with the settings page's own choice, so a reader
  // whose settings page was Russian got a Russian card page too — on a site that is English, in
  // a language nobody chose for it. The settings page keeps its language; the site does not.
  const cardPath = location.pathname.match(/^\/card\/([^/]+)\/([^/]+)/);
  const cardPage = Boolean(cardPath && document.querySelector('.card-image') && document.querySelector('#main .prints-table'));
  const advancedPage = location.pathname === '/advanced';
  // Paper is every set Scryfall does not mark digital; Arena and Magic Online
  // sets answer for themselves in the platform index.
  const PLATFORM_NAMES = ['paper', 'arena', 'mtgo'];
  // The platforms in force on one surface: a platform counts when it is shown *and* the
  // reader left it in force there. That is the whole of the settings as this page sees them,
  // and every place that hides anything asks it per surface.
  //
  // Three surfaces and three answers, which is the point of the areas being per platform: a
  // reader who wants Arena out of the search dropdown and Arena left in the prints table gets
  // two different answers here, and with one shared list they could not.
  //
  // An empty answer means every platform was switched off on that surface, and that is a
  // choice this build offers on purpose: the settings page has three switches per surface with
  // no master above them, and a reader who unticks all of them has said so. There used to be
  // a fallback that put all three back on an empty answer, on the grounds that an empty list is
  // more likely a value this build cannot read — it cannot tell those apart, and the settings
  // page kept the empty choice, so the two disagreed and only the settings page had been
  // checked. Unreadable values are refused where they can be told from a choice, in
  // `normalise` and `migrate`, which is why neither can hand this line an empty answer it did
  // not mean.
  const platformsOn = area => PLATFORM_NAMES.filter(name =>
    hiding.platforms[name]?.show === true && hiding.platforms[name]?.areas?.[area] === true);
  const chosenPlatforms = new Set(platformsOn('prints'));
  const chosenForSets = new Set(platformsOn('sets'));
  const chosenForSearch = new Set(platformsOn('search'));
  // Whether anything is being hidden at all. Every surface asks this, so a reader who has
  // touched nothing does not fetch a set index they do not need — and a reader who turned one
  // platform off on one surface does, on that surface only.
  const filteringOn = area => platformsOn(area).length < PLATFORM_NAMES.length;
  // The three surfaces, named. Kept as three functions rather than one call with an argument
  // because each call site reads better as a sentence about where it is, and because three
  // surfaces asking the same question separately is how a rule once reached one of them and
  // not another.
  const setsFilterOn = () => filteringOn('sets');
  const searchFilterOn = () => filteringOn('search');
  const printsFilterOn = () => filteringOn('prints');
  const platformFilterOn = filteringOn('prints') || filteringOn('sets') ||
    filteringOn('search');
  // Tells whether a set belongs to a platform the user kept. A digital set the
  // index could not place stays visible: hiding a set on a guess is worse.
  const setPlatformsOf = (categories, platforms, code) => {
    const key = String(code || '').toLowerCase();
    // Paper is every set Scryfall does not mark digital.
    if (!(categories?.digital || []).includes(key)) return ['paper'];
    const games = (platforms || {})[key];
    return Array.isArray(games) ? games : [];
  };
  // Whether a set is shown, for a surface. The answer is per set and per surface, so the
  // surface is an argument rather than a captured value: one caller filters the sets index and
  // another filters the search dropdown, and they are not always the same reader's choice.
  const platformSetVisible = (categories, platforms, kept = chosenForSets) => code => {
    const games = setPlatformsOf(categories, platforms, code);
    return !games.length || games.some(game => kept.has(game));
  };
  const platformSetRequests = async (withPlatforms = platformFilterOn) => {
    const [categories, platforms] = await Promise.all([
      request({type: 'setCategories'}).catch(() => ({ digital: [] })),
      // The set field on /advanced needs the index even when the settings keep
      // every platform, because the Games checkboxes decide the list there.
      withPlatforms ? request({type: 'setPlatforms'}).catch(() => ({})) : Promise.resolve({})
    ]);
    return { categories, platforms, visible: platformSetVisible(categories, platforms) };
  };
  const identity = cardPage ? { set: cardPath[1], number: decodeURIComponent(cardPath[2]) } : null;
  // Shared with the in-table prints expansion: the Finish column header lands
  // asynchronously (so expansions wait for it before counting columns) and the
  // throttled CardTrader queue is reused for rows that are created later.
  function request(message) {
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage(message, response => {
        if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message));
        if (!response?.ok) return reject(new Error(response?.error || "Request failed"));
        resolve(response.data);
      });
    });
  }
  function button(label, click) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    b.addEventListener("click", click);
    return b;
  }
  function iconButton(name, label, onClick) {
    const control = button('', onClick);
    control.className = `stk-icon-button stk-icon-${name}`;
    control.title = label;
    control.setAttribute('aria-label', label);
    const icon = document.createElement('img');
    icon.alt = '';
    icon.src = chrome.runtime.getURL(`assets/icons/${name}.svg`);
    control.append(icon);
    return control;
  }

  function hidePreview(immediate = false) {
    clearTimeout(previewTimer);
    clearTimeout(previewHideTimer);
    if (immediate) { activePreview = null; if (previewBox) previewBox.hidden = true; return; }
    previewHideTimer = setTimeout(() => {
      if (previewBox?.matches(':hover')) return;
      activePreview = null;
      if (previewBox) previewBox.hidden = true;
    }, 450);
  }
  function positionPreview(link) {
    const rect = link.getBoundingClientRect();
    const width = 240, height = 340;
    const left = rect.left > width + 24 ? rect.left - width - 12 : rect.right + 12;
    previewBox.style.left = `${Math.max(8, Math.min(left, window.innerWidth - width - 8))}px`;
    previewBox.style.top = `${Math.max(8, Math.min(rect.top, window.innerHeight - height - 8))}px`;
  }
  // `resolve` returns the card to show, so a print row can answer from the print
  // list it already has while a tag row asks the background for it.
  function enablePreview(link, resolve) {
    const show = () => {
      hidePreview(true);
      activePreview = link;
      previewTimer = setTimeout(async () => {
        try {
          if (!previewBox) {
            previewBox = document.createElement('div');
            previewBox.id = 'stk-card-preview';
            previewBox.addEventListener('mouseenter', () => clearTimeout(previewHideTimer));
            previewBox.addEventListener('mouseleave', () => hidePreview());
            document.body.append(previewBox);
            window.addEventListener('scroll', () => hidePreview(true), { passive: true });
          }
          previewBox.textContent = 'Loading card…';
          previewBox.classList.add('stk-card-preview-loading');
          positionPreview(link);
          previewBox.hidden = false;
          const card = await resolve();
          if (activePreview !== link || !card?.image) return;
          if (card.uri) link.href = card.uri;
          const img = document.createElement('img');
          img.src = card.image;
          img.alt = card.name || '';
          previewBox.setAttribute('aria-label', card.name || '');
          previewBox.replaceChildren(img);
          previewBox.classList.remove('stk-card-preview-loading');
          positionPreview(link);
          previewBox.hidden = false;
        } catch { if (activePreview === link) hidePreview(true); }
      }, 160);
    };
    link.addEventListener('mouseenter', show);
    link.addEventListener('focus', show);
    link.addEventListener('mouseleave', () => hidePreview());
    link.addEventListener('blur', () => hidePreview());
  }

  // Defined once, in src/core/clipboard-format.js, and taken from there. It used to be
  // written out here as well, which made three copies of one rule: two of them
  // reachable from the Tagger page, which does not load this file, so those two could
  // only ever agree by coincidence.
  const printKey = window.STK_CLIPBOARD_FORMAT.printKey;
  function refreshPrintButtons() { for (const sync of printButtonRefreshers) sync(); }
  function attachPrintButton(cell, key, payload, addTitle) {
    if (!settings.clipboard || !settings.printAddButtons || cell.querySelector('.stk-native-print-add')) return null;
    const add = button('+', async () => {
      add.disabled = true;
      // The clipboard defines this once it has read its lists, which can be after the button is
      // drawn; a click in between waits a moment for it instead of throwing.
      try {
        for (let tries = 0; typeof window.STK_ADD_PRINT !== 'function' && tries < 20; tries++) {
          await new Promise(resolve => setTimeout(resolve, 100));
        }
        if (typeof window.STK_ADD_PRINT === 'function') await window.STK_ADD_PRINT(payload);
        else add.title = 'The clipboard is not ready; reload the page';
      }
      finally { add.disabled = false; refreshPrintButtons(); }
    });
    add.className = 'stk-native-print-add';
    add.title = addTitle;
    add.setAttribute('aria-label', addTitle);
    cell.append(add);
    const removeTitle = 'Remove this printing from the clipboard';
    const sync = () => {
      const selected = shared.clipboardCards.some(card => printKey(card.set, card.number) === key);
      // A selected printing keeps its check mark on screen at all times; an
      // unselected one only shows up while its row is hovered.
      add.textContent = selected ? '✓' : '+';
      add.classList.toggle('stk-print-selected', selected);
      add.title = selected ? removeTitle : addTitle;
      add.setAttribute('aria-label', add.title);
    };
    printButtonRefreshers.add(sync);
    sync();
    return add;
  }
  // Copy feedback: a repeat copy has to restart the pop, and the timer left over
  // from the previous copy must not cut the new one short.
  const copiedTimers = new WeakMap();
  function flashCopied(control, restTitle) {
    clearTimeout(copiedTimers.get(control));
    control.classList.remove('stk-copied');
    void control.offsetWidth;
    control.classList.add('stk-copied');
    control.title = 'Copied';
    copiedTimers.set(control, setTimeout(() => {
      control.classList.remove('stk-copied');
      control.title = restTitle;
      copiedTimers.delete(control);
    }, 1000));
  }
  // Set by the stats panel so a re-arranged legality block can realign it.
  //   // Three things are written to after they are made, by different files. They live on
  // one object so a write in one file is a read in another; a destructured name would
  // not be, which is the only reason this is an object and not three plain lets.
  const shared = {
    clipboardCards: Array.isArray(settings.cards) ? settings.cards : [],
    enqueueCardTraderPrint: null,
    realignStatsPanel: null
  };


  // One hover preview shared by the tag panel and the expanded print rows.
  let previewBox, previewTimer, previewHideTimer, activePreview;
  const ctQueuedCells = new WeakSet();
  // Print-row buttons follow the clipboard: a printing counts as selected when
  // a buffered card points at the same set and number, and every button
  // refreshes whenever the clipboard changes here or in another tab.
  const printButtonRefreshers = new Set();

  // What the feature files read. Published only once it is complete, so a feature
  // cannot see a half-built core.
  context = {
    settings,
    cardPath,
    cardPage,
    advancedPage,
    identity,
    PLATFORM_NAMES,
    platformsOn,
    chosenPlatforms,
    chosenForSets,
    chosenForSearch,
    platformFilterOn,
    setsFilterOn,
    searchFilterOn,
    printsFilterOn,
    setPlatformsOf,
    platformSetVisible,
    platformSetRequests,
    // The hiding rules as they are actually in force, gate applied. Anything that hides a
    // set or a printing reads these rather than the settings, so the gate cannot be
    // honoured in one place and forgotten in another.
    setFilters,
    hiding,
    SET_FILTER_RULES: window.STK_SET_FILTERS,
    request,
    button,
    iconButton,
    attachPrintButton,
    printKey,
    refreshPrintButtons,
    flashCopied,
    hidePreview,
    positionPreview,
    enablePreview,
    ctQueuedCells,
    printButtonRefreshers,
    shared
  };
  Object.assign(self.STK_CONTENT, context);
  releaseContext(context);

  // The boot, in one place: which feature, whether it runs, and whether the next
  // one waits for it.
  //
  // Read out of the `if (condition) initX();` lines that were at the foot of
  // content.js by tools/content-core-run.cjs, rather than written out again here.
  // A condition typed from memory is how a feature ends up running on a page it
  // has no business on, and nothing in the feature file would say so.
  //
  // The conditions are functions rather than strings. A Manifest V3 content script
  // runs under a policy that forbids eval, so a condition kept as text would break
  // the extension rather than the test.
  // Whether anything in the hiding group is in force for a surface, which is what decides
  // if the set filter runs at all. The mode rules are asked per surface rather than
  // collapsed to a boolean, because this one line is the third of the three places that
  // read the mode and it is where 1.1.0 went wrong: `settings.hideForeignBlackBorder`
  // there was the collapsed alias, so with 'prints' chosen it was false and the whole
  // feature did not run — on either surface, including the one it had been asked for.
  const setFilterNeeded = (() => {
    // Anything hidden anywhere. There is one rule now and it is the platform rule, so the
    // question is whether it is hiding something on any of the three surfaces — which is what
    // decides whether the set index is fetched at all.
    //
    // It used to be a longer answer with two rules in it, and each half named a different
    // surface, which is how the boot decision came to disagree with the two feature files
    // about where a rule was wanted. One rule, asked once, cannot do that.
    return filteringOn('prints') || filteringOn('sets') || filteringOn('search');
  })();
  const setFilterPage = /^\/sets\/?$/.test(location.pathname) || cardPage;
  const BOOT = [
    ["clipboard", () => settings.clipboard, true],
    ["setFilter", () => setFilterNeeded && setFilterPage, false],
    ["tags", () => cardPage && settings.tags, false],
    ["legalities", () => cardPage, false],
    ["printFinishes", () => cardPage && settings.finishBadges, false],
    ["nativePrintButtons", () => cardPage && settings.clipboard && settings.printAddButtons, false],
    ["edhrecStats", () => cardPage && (settings.edhrecUsage || settings.edhrecSalt), false],
    ["priceFilter", () => settings.onlyCardmarket || settings.showStores === false, false],
    ["advancedPriceFilter", () => advancedPage, false],
    ["advancedSetFilter", () => advancedPage, false],
    ["cardTrader", () => cardPage && (settings.cardtraderPrices || settings.cardtraderColumn), false],
    ["shopLinks", () => cardPage && settings.extraShopLinks, false],
    ["cardSearchLinks", () => cardPage && settings.cardSearchLinks, false],
    ["searchTaggerLinks", () => settings.taggerSearchLinks, false],
    ["searchAssist", () => settings.searchAutocomplete || settings.savedSearches, false],
    ["queryBuilder", () => settings.queryBuilder && ['/', '/search'].includes(location.pathname), false],
    ["defaultSearchFilter", () => Boolean(String(settings.defaultSearchFilter || '').trim()), false],
    ["deckPriceOption", () => settings.deckNoPrices, false],
    ["stackedDeckCards", () => settings.stackedDeckCards, false],
    ["deckTokens", () => settings.deckTokens, false],
    ["deckLegality", () => settings.deckLegality && /^\/@[^/]+\/decks\//.test(location.pathname), false],
    ["ownedCounts", () => settings.showOwned, false],
    ["deckTags", () => settings.deckTagSummary && /^\/@[^/]+\/decks\//.test(location.pathname), false],
  ];

  // On a macrotask, not a microtask. Every feature file is waiting on `arrived`
  // and registers in the microtask that follows it; this runs after all of them.
  // A boot that started here would find the register empty for whichever feature
  // file had not been given its turn, and that feature would simply never run —
  // which is the quietest possible failure and the one this comment is about.
  setTimeout(() => {
    booted = true;
    for (const [step, when, awaited] of BOOT) {
      // The feature's own test, moved here from the list this replaced. A step
      // that should not run is not even looked up.
      if (!when()) continue;
      for (const run of pending[step] || []) {
        if (awaited) {
          run(context).catch(error => reportFeature(step, error));
        } else {
          start(step, run);
        }
      }
    }
  }, 0);
})();
