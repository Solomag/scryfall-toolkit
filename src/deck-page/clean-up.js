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

// The clean up improver.
//
// Behaviour follows Shambleshark's modify-clean-up and add-section-heading
// (MIT, https://github.com/crookedneighbor/shambleshark), rewritten for this
// project in plain JavaScript. It moves lands out of the nonland column and
// nonlands out of the land one when a deck is cleaned up, sorts every column,
// and heads each group with its name and count.
//
// It has to run in Scryfall's own page world; see deck-scryfall.js for why, and
// for the posture towards those internals. Nothing in this file touches them
// directly.

(function () {
  'use strict';

  const tools = self.STK_DECK_TOOLS;
  const scryfall = self.STK_DECK_SCRYFALL;

  // --- correcting the land and nonland columns ------------------------------

  function correctLandNonLandColumns(deck) {
    if (!tools.hasDedicatedLandSection(deck)) return Promise.resolve([]);
    const entries = deck.entries || {};
    const landsInNonLands = (entries.nonlands || []).filter(c => c.card_digest).filter(c => tools.isLandCard(c));
    const nonLandsInLands = (entries.lands || []).filter(c => c.card_digest).filter(c => !tools.isLandCard(c));

    landsInNonLands.forEach(c => { c.section = 'lands'; });
    nonLandsInLands.forEach(c => { c.section = 'nonlands'; });

    // One at a time, in order, rather than thirty at once: a refusal part-way stops there
    // with the rest of the deck as it was, instead of some moved and the clean-up running
    // over the half-moved deck anyway.
    return landsInNonLands.concat(nonLandsInLands).reduce(
      (done, card) => done.then(results => scryfall.updateEntry(card).then(result => results.concat([result]))),
      Promise.resolve([]));
  }

  // --- the headings ---------------------------------------------------------

  // The sections that get headings. Upstream names these four and no others.
  const SECTIONS_WITH_HEADINGS = {
    nonlands: true, mainboard: true, columna: true, columnb: true
  };

  const HEADINGS = {
    'card-type': [
      { id: 'creature', label: 'creatures' },
      { id: 'planeswalker', label: 'planeswalkers' },
      { id: 'artifact', label: 'artifacts' },
      { id: 'enchantment', label: 'enchantments' },
      { id: 'instant', label: 'instants' },
      { id: 'sorcery', label: 'sorceries' },
      { id: 'land', label: 'lands' }
    ],
    name: [
      { id: 'abcd', label: 'a-d' },
      { id: 'efg', label: 'e-g' },
      { id: 'hijk', label: 'h-k' },
      { id: 'lmnop', label: 'l-p' },
      { id: 'qrs', label: 'q-s' },
      { id: 'tuv', label: 't-v' },
      { id: 'wx', label: 'w-x' },
      { id: 'yz', label: 'y-z' }
    ]
  };

  function deckbuilder() {
    const s = self.Scryfall;
    return s && s.deckbuilder ? s.deckbuilder : null;
  }

  function headingFor(sortChoice, entry) {
    const groups = HEADINGS[sortChoice];
    if (!groups) return null;
    if (sortChoice === 'name') {
      const first = (entry.card_digest && entry.card_digest.name || '').charAt(0).toLowerCase();
      return groups.find(group => group.id.indexOf(first) > -1) || null;
    }
    const primary = tools.getPrimaryType(entry);
    return groups.find(group => group.id === primary) || null;
  }

  function totalsFor(section, sortChoice) {
    const db = deckbuilder();
    const entries = (db && db.entries && db.entries[section]) || [];
    if (sortChoice === 'name') return tools.calculateTotalsByName(entries);
    if (sortChoice === 'card-type') return tools.calculateTotalsByCardType(entries);
    return {};
  }

  function createHeadingElement(heading, subtotal) {
    const db = deckbuilder();
    const total = db && typeof db.totalCount === 'function' ? db.totalCount() : 0;
    // The heading is built as nodes rather than parsed from a string: the id and
    // the label are the only dynamic parts, and textContent keeps them text even
    // if a label ever arrives carrying something that looks like markup.
    const row = document.createElement('li');
    row.className = 'cleanup-improver__deck-section-heading';
    row.dataset.headingSectionId = heading.id;
    const bar = document.createElement('h6');
    bar.className = 'deckbuilder-section-title-bar';
    const title = document.createElement('span');
    title.className = 'deckbuilder-section-title';
    title.textContent = heading.label;
    const count = document.createElement('span');
    count.className = 'deckbuilder-section-count';
    const subtotalEl = document.createElement('span');
    subtotalEl.className = 'modify-cleanup-subtotal-count';
    subtotalEl.textContent = subtotal;
    const totalEl = document.createElement('span');
    totalEl.className = 'modify-cleanup-total-count';
    totalEl.textContent = total;
    count.append(subtotalEl, '/', totalEl, ' cards');
    bar.append(title, count);
    row.append(bar);
    return row;
  }

  function resetDefaultHeadings() {
    // Put Scryfall's own section titles back before adding ours, so ours can
    // hide them without leaving them hidden once the feature is turned off.
    document.querySelectorAll('h6.deckbuilder-section-title-bar').forEach(el => el.classList.remove('is-hidden'));
  }

  function resetPreviousHeadings(headings, section) {
    if (headings[section]) {
      Object.keys(headings[section]).forEach(key => {
        const el = headings[section][key];
        if (el && el.parentNode) el.parentNode.removeChild(el);
      });
    }
    headings[section] = {};
  }

  function insertHeadings(sortChoice, headings) {
    const db = deckbuilder();
    if (!db) return;
    const done = () => {
      resetDefaultHeadings();
      db.flatSections.forEach(section => {
        if (!(section in SECTIONS_WITH_HEADINGS)) return;
        const totals = totalsFor(section, sortChoice);
        resetPreviousHeadings(headings, section);
        (db.entries[section] || []).forEach(entry => {
          if (!entry.card_digest) return;
          const heading = headingFor(sortChoice, entry);
          if (!heading || headings[section][heading.id]) return;
          const li = createHeadingElement(heading, totals[heading.id]);
          headings[section][heading.id] = li;

          const entryElement = document.querySelector('[data-entry="' + entry.id + '"]');
          if (!entryElement || !entryElement.parentNode) return;
          const originalTitle = entryElement.parentNode.parentNode
            ? entryElement.parentNode.parentNode.querySelector('h6.deckbuilder-section-title-bar')
            : null;
          if (originalTitle) originalTitle.classList.add('is-hidden');
          entryElement.parentNode.insertBefore(li, entryElement);
        });
      });
    };

    if (typeof db.$nextTick === 'function') {
      try {
        db.$nextTick(done);
        return;
      } catch (error) {
        scryfall.report('deckbuilder.$nextTick threw', error);
      }
    }
    done();
  }

  function updateTotalsInHeadings(totalCount) {
    document.querySelectorAll('.cleanup-improver__deck-section-heading').forEach(el => {
      const total = el.querySelector('.modify-cleanup-total-count');
      if (total) total.textContent = String(totalCount);
    });
  }

  function updateSubTotalsInHeadings(section, sortChoice) {
    const totals = totalsFor(section, sortChoice);
    Object.keys(totals).forEach(area => {
      const el = document.querySelector('[data-heading-section-id="' + area + '"] .modify-cleanup-subtotal-count');
      if (el) el.textContent = String(totals[area]);
    });
  }

  // --- wiring it to the clean up button -------------------------------------

  const SORTERS = {
    'card-type': () => tools.sortByPrimaryCardType(),
    name: () => tools.sortByName()
  };

  // The configuration in force right now. The wrapped button and the two handlers read it on
  // every call rather than capturing it when the module was first applied: capturing it meant a
  // changed sort, or a feature switched off, did not take effect until the page reloaded — while
  // the settings page and the diagnostics both said it had. `null` means the feature is off.
  let liveConfig = null;
  let installed = false;
  const headings = {};

  function sortChoiceOf() {
    const choice = liveConfig && liveConfig.sortEntriesPrimary;
    return choice && SORTERS[choice] ? choice : null;
  }

  // Wrapped once, so turning the setting off and on again does not stack wrappers. The hooks are
  // installed here rather than left to whoever calls this: a module should not depend on its
  // caller having prepared Scryfall for it.
  function install() {
    const db = deckbuilder();
    if (!db || typeof db.cleanUp !== 'function') {
      // Reported once, when the retries below have run out, not on every attempt.
      if (installRetries >= 30) scryfall.report('Scryfall.deckbuilder.cleanUp is not available');
      return false;
    }
    if (installed) return true;
    installed = true;

    scryfall.on('deck-entries-updated', () => {
      const choice = sortChoiceOf();
      if (!choice) return;
      const sorter = SORTERS[choice]();
      const target = deckbuilder();
      if (!target) return;
      target.flatSections.forEach(section => {
        if (Array.isArray(target.entries[section])) target.entries[section].sort(sorter);
      });
      if (typeof target.$forceUpdate === 'function') {
        try {
          target.$forceUpdate();
        } catch (error) {
          scryfall.report('deckbuilder.$forceUpdate threw', error);
        }
      }
      if (liveConfig.insertSortingHeadings) insertHeadings(choice, headings);
    });

    scryfall.on('deck-total-count-updated', data => {
      if (!liveConfig || !liveConfig.insertSortingHeadings) return;
      updateTotalsInHeadings(data.totalCount);
      const choice = sortChoiceOf();
      const target = deckbuilder();
      if (!choice || !target) return;
      target.flatSections.forEach(section => {
        if (!(section in SECTIONS_WITH_HEADINGS)) return;
        updateSubTotalsInHeadings(section, choice);
      });
    });

    const original = db.cleanUp;
    db.cleanUp = function () {
      const args = arguments;
      const scope = this;
      // With nothing of ours to do first, Scryfall's own clean up runs at once. Reading the deck
      // regardless made the button wait on ScryfallAPI even with the feature off, and an API
      // that never called back left Scryfall's own button doing nothing.
      if (!(liveConfig && liveConfig.cleanUpLandsInSingleton)) return original.apply(scope, args);
      return scryfall.getDeck().then(deck => {
        if (liveConfig && liveConfig.cleanUpLandsInSingleton) return correctLandNonLandColumns(deck);
      }).catch(error => {
        scryfall.report('reading the deck before clean up threw', error);
      }).then(() => original.apply(scope, args));
    };
    return true;
  }

  let installRetries = 0;
  let installTimer = null;
  function retryInstall() {
    if (installTimer || installRetries >= 30) return;
    installTimer = setTimeout(() => {
      installTimer = null;
      installRetries += 1;
      if (!liveConfig || !wanted(liveConfig) || installed) return;
      try {
        if (!install()) retryInstall();
      } catch (error) {
        scryfall.report('wiring the clean up button failed', error);
        installed = false;
      }
    }, 1000);
  }

  // --- the outside interface ------------------------------------------------

  function wanted(config) {
    return Boolean(config.cleanUpLandsInSingleton) ||
      Boolean(config.sortEntriesPrimary && config.sortEntriesPrimary !== 'none');
  }

  // Whether the module is actually acting: the button is wrapped, the feature is on, and it has
  // something to do. `wanted` alone is not enough — a page with no Scryfall on it wants the
  // feature and cannot have it, and reporting "applied" there is what the fail-soft posture is
  // meant to avoid.
  const isApplied = () => installed && Boolean(liveConfig && wanted(liveConfig));

  function apply(config) {
    config = config || {};
    if (!tools || !scryfall) {
      return { applied: false, problems: ['the deck modules did not load in order'] };
    }
    liveConfig = config;
    if (wanted(config)) {
      try {
        scryfall.install();
        // The editor can mount after the settings arrive. The adapter retries its own hooks
        // for half a minute for that reason; the clean up button is retried alongside it
        // instead of being given up on for the whole page load.
        if (!install()) retryInstall();
      } catch (error) {
        scryfall.report('wiring the clean up button failed', error);
        installed = false;
      }
    }
    return { applied: isApplied(), problems: scryfall.status().problems };
  }

  // The feature turned off: nothing of ours acts on the deck again. The wrapper and the handlers
  // stay installed — the adapter has no way to remove one — but they read `liveConfig`, and with
  // it null they only call Scryfall's own clean up. The headings this module drew are taken away
  // so the table is Scryfall's again.
  function disable() {
    liveConfig = null;
    Object.keys(headings).forEach(section => resetPreviousHeadings(headings, section));
    resetDefaultHeadings();
  }

  self.STK_DECK_CLEANUP = {
    apply: apply,
    disable: disable,
    status: () => ({ applied: isApplied(), problems: scryfall ? scryfall.status().problems : [] })
  };
})();
