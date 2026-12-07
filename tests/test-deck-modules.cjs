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

// The clean up improver runs against window.Scryfall and window.ScryfallAPI,
// which are Scryfall's application internals. They cannot be reached from a
// test, so this stands in for them. That is also why the module is written to
// fail soft: what is being tested here is that it works when the internals are
// as Shambleshark found them, and that it does nothing at all when they are not.

'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { parseHTML } = require('linkedom');
const { assert, assertEqual, summary, ROOT } = require('./testlib.cjs');

function tick(ms = 0) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// A stand-in for a Scryfall deck editor page.
function makeWorld({ withScryfall = true, html = '', deck = null, opts = {} } = {}) {
  const { document, window } = parseHTML(`<html><body>${html}</body></html>`);
  const calls = { updateEntry: [], get: 0, cleanUp: 0, forceUpdate: 0 };
  const target = deck || {
    id: 'deck-1',
    sections: { primary: ['commanders', 'nonlands'], secondary: ['lands', 'maybeboard'] },
    entries: {
      commanders: [],
      nonlands: [
        { id: 'e1', count: 1, section: 'nonlands', card_digest: { name: 'Forest', type_line: 'Basic Land — Forest' } },
        { id: 'e2', count: 1, section: 'nonlands', card_digest: { name: 'Grizzly Bears', type_line: 'Creature — Bear' } }
      ],
      lands: [
        { id: 'e3', count: 1, section: 'lands', card_digest: { name: 'Lightning Bolt', type_line: 'Instant' } }
      ],
      maybeboard: []
    }
  };

  const self = {
    location: { pathname: '/decks/deck-1/build' },
    listeners: [],
    posted: [],
    addEventListener(type, fn) { if (type === 'message') this.listeners.push(fn); },
    postMessage(data) { this.posted.push(data); },
    setTimeout,
    console
  };

  if (withScryfall) {
    self.ScryfallAPI = {
      grantSecret: 'secret',
      decks: {
        active(cb) { cb({ id: target.id }); },
        get(id, cb) { calls.get++; cb(target); },
        updateEntry(id, card, cb) { calls.updateEntry.push({ id, card }); cb(card); },
        addCard() {}, replaceEntry() {}, createEntry() {}, destroyEntry() {}
      }
    };
    self.Scryfall = {
      pushNotification() {},
      deckbuilder: {
        deckId: target.id,
        cleanUp() { calls.cleanUp++; },
        entries: target.entries,
        flatSections: ['commanders', 'nonlands', 'lands', 'maybeboard'],
        totalCount: () => Object.values(target.entries).reduce((n, list) => n + list.length, 0),
        $forceUpdate() { calls.forceUpdate++; },
        $nextTick(fn) { fn(); }
      }
    };
    if (opts.vue) {
      // What scryfall.com really has (Vue 2.6): `entries` is an accessor into the component's
      // store, and `$watch` is how a change is seen. The watcher runs when the list is
      // replaced, as Clean Up does, not when it is reordered in place.
      const db = self.Scryfall.deckbuilder;
      const store = { entries: db.entries };
      const watchers = [];
      delete db.entries;
      Object.defineProperty(db, 'entries', {
        configurable: true, enumerable: true,
        get() { return store.entries; },
        set(value) { store.entries = value; watchers.forEach(fn => fn(value)); }
      });
      // A watched function is re-read when the test says Vue would have (`$flush`), and its
      // callback runs only if the value changed, as Vue's does.
      const computed = [];
      db.$watch = (what, fn) => {
        calls.watch = (calls.watch || 0) + 1;
        if (what === 'entries') watchers.push(fn);
        else if (typeof what === 'function') computed.push({ what, fn, last: what() });
      };
      db.$flush = () => computed.forEach(w => {
        const next = w.what();
        if (next !== w.last) { w.last = next; w.fn(next); }
      });
    }
    if (opts.entriesSetter === false) {
      // A future Scryfall could make entries a computed property instead of a
      // plain one; the hook must then give up quietly.
      const db = self.Scryfall.deckbuilder;
      const backing = db.entries;
      delete db.entries;
      Object.defineProperty(db, 'entries', {
        configurable: true,
        get() { return backing; }
      });
    }
  }

  const context = vm.createContext(Object.assign(self, {
    self, document, window: self, Event: window.Event, CustomEvent: window.CustomEvent,
    Promise, Object, Array, String, Boolean, Number, Math, JSON, RegExp, Error
  }));
  const run = file => vm.runInContext(
    fs.readFileSync(path.join(ROOT, file), 'utf8'), context, { filename: file }
  );
  // The deck modules load in a fixed order: pure deck data first, then the one
  // file that touches Scryfall, then the features on top of it, then the bridge.
  const boot = () => {
    for (const file of ['src/deck-page/tools.js', 'src/deck-page/scryfall.js', 'src/deck-page/results.js', 'src/deck-page/clean-up.js', 'src/deck-page/edhrec.js', 'src/deck-page/search.js']) run(file);
  };
  // Dispatching to the page side means handing over the identity that side sees
  // as its own window. Across a vm boundary that is not the same object as the
  // one this file holds; in a real page both are the window.
  const fromPage = data => {
    const identity = vm.runInContext('self', context);
    self.listeners.slice().forEach(fn => fn({ source: identity, data }));
  };
  return { self, document, calls, target, run, boot, context, fromPage };
}

const card = (name, typeLine, id) => ({
  id: id || name.toLowerCase().replace(/\W+/g, '-'),
  count: 1, section: 'nonlands', card_digest: { name, type_line: typeLine }
});

(async () => {
  try {
    console.log('deck-clean-up: with nothing switched on it does nothing');
    {
      const w = makeWorld();
      w.boot();
      const result = w.self.STK_DECK_CLEANUP.apply({ cleanUpLandsInSingleton: false, sortEntriesPrimary: 'none' });
      assertEqual(result.applied, false, 'nothing is wired');
      assertEqual(w.calls.cleanUp, 0, 'the clean up button is left alone');
      assertEqual(w.self.Scryfall.deckbuilder.totalCount.__stkWrapped, undefined,
        'no hook is installed on Scryfall while everything is off');
      const descriptor = Object.getOwnPropertyDescriptor(w.self.Scryfall.deckbuilder, 'entries');
      assert(!descriptor || !descriptor.get, 'and the entries property is not touched either');
    }

    console.log('deck-clean-up: without Scryfall it fails soft');
    {
      const w = makeWorld({ withScryfall: false });
      w.boot();
      const result = w.self.STK_DECK_CLEANUP.apply({ cleanUpLandsInSingleton: true });
      assertEqual(result.applied, false, 'it reports that it did nothing');
      assert(result.problems.length > 0, 'and says why');
      const status = w.self.STK_DECK_SCRYFALL.status();
      assertEqual(status.hasScryfall, false, 'the status says Scryfall is missing');
    }

    console.log('deck-clean-up: lands in the wrong column are put back');
    {
      const w = makeWorld();
      w.boot();
      w.self.STK_DECK_CLEANUP.apply({ cleanUpLandsInSingleton: true, sortEntriesPrimary: 'none' });
      w.self.Scryfall.deckbuilder.cleanUp();
      await tick();
      assertEqual(w.calls.cleanUp, 1, 'the original clean up still ran');
      assertEqual(w.calls.updateEntry.length, 2, 'both misplaced cards were sent back');
      const moved = w.calls.updateEntry.map(c => [c.card.card_digest.name, c.card.section]).sort();
      assertEqual(moved, [['Forest', 'lands'], ['Lightning Bolt', 'nonlands']],
        'the forest went to lands and the bolt to nonlands');
    }

    console.log('deck-clean-up: a deck with no land section is left alone');
    {
      const w = makeWorld({ deck: {
        id: 'deck-2',
        sections: { primary: ['nonlands'], secondary: [] },
        entries: {
          nonlands: [card('Forest', 'Basic Land — Forest'), card('Bolt', 'Instant')]
        }
      } });
      w.boot();
      w.self.STK_DECK_CLEANUP.apply({ cleanUpLandsInSingleton: true, sortEntriesPrimary: 'none' });
      w.self.Scryfall.deckbuilder.cleanUp();
      await tick();
      assertEqual(w.calls.updateEntry.length, 0,
        'a deck with one column has nothing to move between');
    }

    console.log('deck-clean-up: sorting reorders every section');
    {
      const w = makeWorld({ deck: {
        id: 'deck-3',
        sections: { primary: ['nonlands'], secondary: [] },
        entries: {
          nonlands: [
            card('Zz', 'Land — Plains'), card('Aa', 'Creature — Bear'),
            card('Mm', 'Instant'), card('Bb', 'Sorcery')
          ]
        }
      } });
      w.boot();
      w.self.STK_DECK_CLEANUP.apply({ cleanUpLandsInSingleton: false, sortEntriesPrimary: 'name' });
      // Sorting runs when Scryfall reports the entries changed.
      w.self.Scryfall.deckbuilder.entries = w.self.Scryfall.deckbuilder.entries;
      const names = w.target.entries.nonlands.map(c => c.card_digest.name);
      assertEqual(names, ['Aa', 'Bb', 'Mm', 'Zz'], 'by name');
      assertEqual(w.calls.forceUpdate, 1, 'and Scryfall was asked to redraw');
    }

    console.log('deck-clean-up: sorting by card type reads the way a deck does');
    {
      const w = makeWorld({ deck: {
        id: 'deck-4',
        sections: { primary: ['nonlands'], secondary: [] },
        entries: {
          nonlands: [
            card('Zz', 'Land — Plains'), card('Aa', 'Creature — Bear'),
            card('Mm', 'Instant'), card('Cc', 'Legendary Planeswalker'),
            card('Dd', 'Artifact — Equipment'), card('Ee', 'Enchantment'),
            card('Ff', 'Sorcery')
          ]
        }
      } });
      w.boot();
      w.self.STK_DECK_CLEANUP.apply({ cleanUpLandsInSingleton: false, sortEntriesPrimary: 'card-type' });
      w.self.Scryfall.deckbuilder.entries = w.self.Scryfall.deckbuilder.entries;
      assertEqual(w.target.entries.nonlands.map(c => c.card_digest.name),
        ['Aa', 'Cc', 'Dd', 'Ee', 'Mm', 'Ff', 'Zz'],
        'creature, planeswalker, artifact, enchantment, instant, sorcery, land');
    }

    console.log('deck-clean-up: headings are inserted and then removed');
    {
      const w = makeWorld({
        deck: {
          id: 'deck-5',
          sections: { primary: ['nonlands'], secondary: [] },
          entries: {
            nonlands: [
              card('Aetherling', 'Creature — Shapeshifter', 'e1'),
              card('Bident', 'Enchantment', 'e2'),
              card('Zz', 'Land — Plains', 'e3')
            ]
          }
        },
        html: `
          <div class="deckbuilder-section">
            <h6 class="deckbuilder-section-title-bar"><span class="deckbuilder-section-title">nonlands</span></h6>
            <ul>
              <li data-entry="e1"></li>
              <li data-entry="e2"></li>
              <li data-entry="e3"></li>
            </ul>
          </div>`
      });
      w.boot();
      w.self.STK_DECK_CLEANUP.apply({
        cleanUpLandsInSingleton: false, sortEntriesPrimary: 'card-type', insertSortingHeadings: true
      });
      w.self.Scryfall.deckbuilder.entries = w.self.Scryfall.deckbuilder.entries;

      const headings = w.document.querySelectorAll('.cleanup-improver__deck-section-heading');
      assertEqual(headings.length, 3, 'one heading per type present');
      assertEqual([...headings].map(h => h.getAttribute('data-heading-section-id')),
        ['creature', 'enchantment', 'land'], 'in the order a deck reads in');
      assertEqual(w.document.querySelector('[data-heading-section-id="creature"] .modify-cleanup-subtotal-count').textContent,
        '1', 'each heading counts what is under it');
      assertEqual(w.document.querySelector('.modify-cleanup-total-count').textContent,
        '3', 'and the total is shown');
      assertEqual(
        [...w.document.querySelector('ul').children].map(el =>
          el.hasAttribute('data-entry')
            ? 'card:' + el.getAttribute('data-entry')
            : 'heading:' + el.getAttribute('data-heading-section-id')),
        ['heading:creature', 'card:e1', 'heading:enchantment', 'card:e2', 'heading:land', 'card:e3'],
        'each heading sits directly above the first card of its group');

      // Scryfall's own section title is hidden while ours are in place.
      const original = w.document.querySelector('h6.deckbuilder-section-title-bar');
      assert(original.classList.contains('is-hidden'), 'the stock section title steps aside');

      // And a second pass replaces rather than stacks them.
      w.self.Scryfall.deckbuilder.entries = w.self.Scryfall.deckbuilder.entries;
      assertEqual(w.document.querySelectorAll('.cleanup-improver__deck-section-heading').length, 3,
        'running again leaves three headings, not six');
    }

    console.log('deck-clean-up: totals track the deck count');
    {
      const w = makeWorld({
        deck: {
          id: 'deck-6',
          sections: { primary: ['nonlands'], secondary: [] },
          entries: { nonlands: [card('Aetherling', 'Creature — Shapeshifter', 'e1')] }
        },
        html: `
          <div class="deckbuilder-section">
            <h6 class="deckbuilder-section-title-bar"></h6>
            <ul><li data-entry="e1"></li></ul>
          </div>`
      });
      w.boot();
      w.self.STK_DECK_CLEANUP.apply({
        cleanUpLandsInSingleton: false, sortEntriesPrimary: 'card-type', insertSortingHeadings: true
      });
      w.self.Scryfall.deckbuilder.entries = w.self.Scryfall.deckbuilder.entries;
      assertEqual(w.document.querySelector('.modify-cleanup-total-count').textContent, '1', 'starts at one card');
      // The wrapped totalCount reports a change the next time it is read.
      w.target.entries.nonlands.push(card('Bident', 'Enchantment', 'e2'));
      assertEqual(w.self.Scryfall.deckbuilder.totalCount(), 2, 'the total moved to two');
      assertEqual(w.document.querySelector('.modify-cleanup-total-count').textContent, '2',
        'and the heading followed');
    }

    console.log('deck-clean-up: the bridge passes settings across the window');
    {
      const w = makeWorld();
      w.boot();
      w.run('src/deck-page/bridge.js');
      assertEqual(w.self.posted.length, 1, 'the page side announces itself');
      assertEqual(w.self.posted[0].type, 'ready', 'with a ready message');
      assertEqual(w.self.posted[0].source, 'page', 'marked as coming from the page');

      // What the content script would send.
      w.fromPage({
        channel: 'scryfall-toolkit', version: 1, source: 'content', type: 'settings',
        value: { cleanUpLandsInSingleton: true, sortEntriesPrimary: 'none', insertSortingHeadings: false }
      });
      await tick();
      assertEqual(w.self.posted.length, 2, 'and answers with a status');
      assertEqual(w.self.posted[1].type, 'status', 'the answer is a status report');
      assertEqual(w.self.posted[1].value.cleanUp, true, 'saying the clean up is wired');

      // A message from anywhere else is ignored.
      const before = w.self.posted.length;
      w.self.listeners.forEach(fn => fn({ source: {}, data: { channel: 'scryfall-toolkit', version: 1, source: 'content', type: 'settings', value: {} } }));
      w.fromPage({ channel: 'other', source: 'content', type: 'settings', value: {} });
      w.fromPage({ channel: 'scryfall-toolkit', version: 2, source: 'content', type: 'settings', value: {} });
      w.fromPage({ channel: 'scryfall-toolkit', version: 1, source: 'not-the-content-script', type: 'settings', value: {} });
      assertEqual(w.self.posted.length, before,
        'messages from another window, another channel, another version or another sender are ignored');
    }

    console.log('deck modules: turning a feature off takes its effect off the page');
    {
      const w = makeWorld({
        deck: {
          id: 'deck-off',
          sections: { primary: ['commanders', 'nonlands'], secondary: [] },
          entries: {
            commanders: [{ id: 'c1', count: 1, section: 'commanders',
              card_digest: { name: 'Atraxa, Praetors Voice', type_line: 'Legendary Creature — Phyrexian Angel' } }],
            nonlands: []
          }
        },
        html: `
          <div class="deckbuilder-toolbar"><div class="deckbuilder-toolbar-items-right"></div></div>
          <div class="deckbuilder-section"><h6 class="deckbuilder-section-title">Commanders</h6></div>
          <div id="deckbuilder"></div>`
      });
      w.boot();
      w.self.STK_BRIDGE = { request: () => Promise.resolve([]) };
      w.run('src/deck-page/bridge.js');
      w.fromPage({
        channel: 'scryfall-toolkit', version: 1, source: 'content', type: 'settings',
        value: { cleanUpLandsInSingleton: true, sortEntriesPrimary: 'none', insertSortingHeadings: false,
          edhrecSuggestions: true, deckSearch: true }
      });
      await tick();
      assert(w.document.getElementById('stk-edhrec-button'), 'the EDHREC button is placed while its feature is on');
      assert(w.document.getElementById('stk-search-button'), 'and so is the Search button');

      w.fromPage({ channel: 'scryfall-toolkit', version: 1, source: 'content', type: 'settings', value: {} });
      await tick();
      assertEqual(w.document.getElementById('stk-edhrec-button'), null,
        'turning the feature off takes the EDHREC button away');
      assertEqual(w.document.getElementById('stk-search-button'), null, 'and the Search button');
      const last = w.self.posted[w.self.posted.length - 1].value;
      assertEqual([last.off, last.cleanUp, last.edhrecSuggestions, last.deckSearch],
        [true, false, false, false],
        'and the report says nothing is on, which is now true of the page as well');
    }

    console.log('deck-clean-up: on the real editor (Vue, entries an accessor) sorting still runs');
    {
      const w = makeWorld({ deck: {
        id: 'deck-vue',
        sections: { primary: ['nonlands'], secondary: [] },
        entries: { nonlands: [card('Zz', 'Instant'), card('Aa', 'Creature — Bear'), card('Mm', 'Sorcery')] }
      }, opts: { vue: true } });
      w.boot();
      w.self.STK_DECK_CLEANUP.apply({ cleanUpLandsInSingleton: false, sortEntriesPrimary: 'name' });
      assertEqual(w.calls.watch, 2, 'the hook goes in through $watch: the list, and how many cards each section holds');
      assertEqual(w.self.STK_DECK_SCRYFALL.status().problems, [], 'and reports no problem');
      const db = w.self.Scryfall.deckbuilder;
      // Clean Up hands the component a new list.
      db.entries = { nonlands: w.target.entries.nonlands.slice() };
      db.$flush();
      const names = () => db.entries.nonlands.map(c => c.card_digest.name);
      assertEqual(names(), ['Aa', 'Mm', 'Zz'], 'and the replaced list is sorted');
      assert(w.calls.forceUpdate >= 1, 'and Scryfall was asked to redraw');
      // A card added in place: the list is the same object, one section grew.
      const redraws = w.calls.forceUpdate;
      db.entries.nonlands.push(card('Bb', 'Sorcery'));
      db.$flush();
      assertEqual(names(), ['Aa', 'Bb', 'Mm', 'Zz'], 'a card added in place is sorted in too');
      assertEqual(w.calls.forceUpdate, redraws + 1, 'with one redraw');
      // The sort itself changes no count, so it does not set the watch off again.
      db.$flush();
      assertEqual(w.calls.forceUpdate, redraws + 1, 'and reordering alone does not run it again');
    }

    console.log('deck-clean-up: a future Scryfall with no entries setter does not break');
    {
      const w = makeWorld({ opts: { entriesSetter: false } });
      w.boot();
      const result = w.self.STK_DECK_CLEANUP.apply({ cleanUpLandsInSingleton: true, sortEntriesPrimary: 'name' });
      assertEqual(result.applied, true, 'the clean up button is still wrapped');
      w.self.Scryfall.deckbuilder.cleanUp();
      await tick();
      assertEqual(w.calls.cleanUp, 1, 'and clean up still works');
    }

    console.log('deck-edhrec: a commander deck gets an EDHREC button and real suggestions');
    {
      const w = makeWorld({
        deck: {
          id: 'deck-8',
          sections: { primary: ['commanders', 'nonlands'], secondary: [] },
          entries: {
            commanders: [{ id: 'c1', count: 1, section: 'commanders', raw_text: true,
              card_digest: { name: 'Atraxa, Praetors Voice', type_line: 'Legendary Creature — Phyrexian Angel' } }],
            nonlands: []
          }
        },
        html: `
          <div class="deckbuilder-toolbar"><div class="deckbuilder-toolbar-items-right"></div></div>
          <div class="deckbuilder-section"><h6 class="deckbuilder-section-title">Commanders</h6></div>
          <div class="deckbuilder-section"><h6 class="deckbuilder-section-title">Column A</h6></div>
          <div id="deckbuilder"></div>`
      });
      w.boot();
      const asked = [];
      w.self.STK_BRIDGE = {
        request: (name, value) => {
          asked.push({ name, value });
          if (name === 'cardImages') return Promise.resolve({ ok: true, data: [
            { oracleId: 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', id: 'scry-evo',
              image: 'https://cards.scryfall.io/normal/front/1/1/aaa.jpg', typeLine: 'Creature — Sage',
              oracleText: 'Whenever a land you control enters, proliferate.', cmc: 3, colors: 'g', colorIdentity: 'g',
              power: '2', toughness: '2', rarity: 'common' },
            { oracleId: 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb', id: 'scry-tek',
              image: 'https://cards.scryfall.io/normal/front/2/2/bbb.jpg', typeLine: 'Creature — Phyrexian Praetox',
              oracleText: 'Flying', cmc: 5, colors: 'b', colorIdentity: 'b', power: '7', toughness: '5', rarity: 'mythic' }
            // Cankerbloom is deliberately absent, so the "could not look up" count
            // has something to count.
          ] });
          if (name === 'cardBySet') return Promise.resolve({ id: 'scry-' + value.set + '-' + value.number });
          // What EDHREC makes of this deck, in the shape their endpoint really
          // returns: a name, its printed names, the oracle id, the type, the salt
          // and a score that is ALREADY a whole number out of 100. There is no
          // art and no printing — that is why cardImages is asked for above.
          return Promise.resolve({ ok: true, data: {
            inRecs: [
              { name: 'Evolution Sage', names: ['Evolution Sage'], primary_type: 'Creature',
                oracle_id: 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', salt: 1.1, score: 90 },
              { name: 'Tekuthal', names: ['Tekuthal', 'Tekuthal, Necropolis Hacker'],
                primary_type: 'Creature', oracle_id: 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb', salt: 0.9, score: 0 },
              { name: 'Cankerbloom', names: ['Cankerbloom'], primary_type: 'Instant',
                oracle_id: 'cccccccc-3333-4333-8333-cccccccccccc', salt: 0.4, score: 25 }
            ]
          } });
        }
      };

      const result = w.self.STK_DECK_EDHREC.apply({ edhrecSuggestions: true });
      assertEqual(result.applied, true, 'the feature is wired');
      const button = w.document.getElementById('stk-edhrec-button');
      assert(button, 'a commander deck gets the button');
      assertEqual(button.parentNode.className, 'deckbuilder-toolbar-items-right',
        'in the toolbar where the other deck buttons are');

      button.dispatchEvent(new w.self.Event('click'));
      await tick();
      const commanderAsks = asked.filter(a => a.name === 'edhrecRecs');
      assertEqual(commanderAsks.length, 1, 'clicking asks EDHREC what it makes of this deck');
      assertEqual(commanderAsks[0].value.commanders, ['Atraxa, Praetors Voice'], 'naming the commander');
      assertEqual(commanderAsks[0].value.cards.length, 0, 'and the cards in it');

      // Images is the default; the names and scores are on the list side.
      const views = [...w.document.querySelectorAll('.stk-results-view')];
      assertEqual(views.map(v => v.textContent), ['Images', 'List'], 'the reader picks how results are shown');
      views[1].dispatchEvent(new w.self.Event('click'));

      const titles = [...w.document.querySelectorAll('.stk-results-group-title')].map(t => t.textContent);
      // EDHREC says "Creature", not "Creatures". Pluralising here would put
      // "Sorcerys" on the screen.
      assertEqual(titles, ['Creature', 'Instant'], 'EDHREC\'s own grouping is kept, in their words');
      assertEqual([...w.document.querySelectorAll('.stk-results-row-name')].map(n => n.textContent),
        ['Evolution Sage', 'Tekuthal', 'Cankerbloom'], 'with its cards in its order');
      // The score arrives as a whole number out of 100. Treating it as a
      // fraction and multiplying showed "9000%".
      assertEqual([...w.document.querySelectorAll('.stk-results-row-meta')].map(n => n.textContent),
        ['90%', '0%', '25%'], 'and how strongly EDHREC recommends each, not a hundred times over');
      assertEqual(w.document.querySelector('.stk-results-row-meta').title,
        'EDHREC scores this card 90 out of 100 for this commander and this deck',
        'and the number says what it is a number out of');

      // EDHREC sends no art and nothing to add a card by, so both come from
      // Scryfall in one batched call rather than one request per suggestion.
      const art = asked.filter(a => a.name === 'cardImages');
      assertEqual(art.length, 1, 'the art and the ids are asked for in one call');
      assertEqual(art[0].value.oracleIds, [
        'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa',
        'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb',
        'cccccccc-3333-4333-8333-cccccccccccc'
      ], 'by the oracle ids EDHREC gave, which is the only identity it gives');
      // Back to Images: this is the view the art is for.
      w.document.querySelectorAll('.stk-results-view')[0].dispatchEvent(new w.self.Event('click'));
      const imgs = [...w.document.querySelectorAll('.stk-results-art img')].map(i => i.getAttribute('src'));
      assert(imgs.includes('https://cards.scryfall.io/normal/front/1/1/aaa.jpg'),
        'and the art that comes back is shown');
      assertEqual(w.document.querySelectorAll('.stk-results-noart').length, 1,
        'while the one Scryfall could not resolve says so instead of showing a blank');
      w.document.querySelectorAll('.stk-results-view')[1].dispatchEvent(new w.self.Event('click'));

      // The filter reads what Scryfall told us about each card, not only its art and type.
      const filter = w.document.querySelector('.stk-results-filter');
      const shown = () => [...w.document.querySelectorAll('.stk-results-row-name')].map(n => n.textContent);
      for (const [query, want] of [['cmc<4', ['Evolution Sage']], ['o:proliferate', ['Evolution Sage']],
        ['pow>5', ['Tekuthal']], ['ci:b', ['Tekuthal']], ['r:m', ['Tekuthal']]]) {
        filter.value = query;
        filter.dispatchEvent(new w.self.Event('input'));
        assertEqual(shown(), want, 'the filter answers ' + query + ' from Scryfall\'s details');
      }
      // What the filter cannot read goes beside the panel's own line, not in place of it.
      filter.value = 'frame:2015';
      filter.dispatchEvent(new w.self.Event('input'));
      assertEqual(w.document.querySelector('.stk-results-aside').textContent,
        'for this deck · 1 Scryfall could not look up · not understood here: frame:',
        'a term the filter does not know is named beside which list this is');
      filter.value = '';
      filter.dispatchEvent(new w.self.Event('input'));

      const added = [];
      const removed = [];
      w.self.ScryfallAPI.decks.addCard = (id, cardId, cb) => { added.push(cardId); cb({ id: 'entry-' + cardId }); };
      w.self.ScryfallAPI.decks.destroyEntry = (id, entryId, cb) => { removed.push(entryId); cb({ id: entryId }); };
      const buttons = w.document.querySelectorAll('.stk-results-add');
      buttons[0].dispatchEvent(new w.self.Event('click'));
      await tick();
      // The oracle id was resolved to a Scryfall id, so adding needs no second
      // lookup for a printing EDHREC never named.
      assertEqual(added, ['scry-evo'], 'a suggestion is added by the Scryfall id its art came with');
      assertEqual(buttons[0].textContent, 'Remove',
        'and the button turns into the way to take it back');
      buttons[0].dispatchEvent(new w.self.Event('click'));
      await tick();
      assertEqual(removed, ['entry-scry-evo'], 'so a card added by mistake goes again');
      assertEqual(buttons[0].textContent, 'Add', 'and the button returns to Add');

      assertEqual(w.document.querySelector('.stk-results-aside').textContent,
        'for this deck · 1 Scryfall could not look up',
        'and says the suggestions answer to this deck, and how many Scryfall could not resolve');

      w.document.querySelector('.modal-dialog-close').dispatchEvent(new w.self.Event('click'));
      assertEqual(w.document.querySelector('.stk-edhrec-panel'), null, 'and the panel closes');
    }

    console.log('deck-results: the reader can narrow a long list');
    {
      const w = makeWorld({
        deck: {
          id: 'deck-8d',
          sections: { primary: ['commanders', 'nonlands'], secondary: [] },
          entries: {
            commanders: [{ id: 'c1', count: 1, section: 'commanders', raw_text: true,
              card_digest: { name: 'Atraxa, Praetors Voice', type_line: 'Legendary Creature — Phyrexian Angel' } }],
            nonlands: []
          }
        },
        html: `
          <div class="deckbuilder-toolbar"><div class="deckbuilder-toolbar-items-right"></div></div>
          <div class="deckbuilder-section"><h6 class="deckbuilder-section-title">Commanders</h6></div>
          <div id="deckbuilder"></div>`
      });
      w.boot();
      w.self.STK_BRIDGE = {
        request: name => name === 'edhrecCommander'
          ? Promise.resolve([{ header: 'Creatures', cards: [
              { id: 'a1', name: 'Evolution Sage', numDecks: 9, potentialDecks: 10 },
              { id: 'a2', name: 'Cankerbloom', numDecks: 5, potentialDecks: 10 },
              { id: 'a3', name: 'Ohran Frostfang', numDecks: 4, potentialDecks: 10 }
            ] }])
          // Colours come with the art, as the worker hands them over: lower case, and the
          // identity apart from the colours.
          : name === 'cardImages'
            ? Promise.resolve([{ id: 'a3', name: 'Ohran Frostfang', manaCost: '{3}{G}{G}', colors: 'g', colorIdentity: 'gr' }])
            : Promise.resolve([])
      };
      w.self.STK_DECK_EDHREC.apply({ edhrecSuggestions: true });
      w.document.getElementById('stk-edhrec-button').dispatchEvent(new w.self.Event('click'));
      await tick();

      const filter = w.document.querySelector('.stk-results-filter');
      assert(filter, 'both panels get a way to narrow what is on screen');
      filter.value = 'sage';
      filter.dispatchEvent(new w.self.Event('input'));
      assertEqual([...w.document.querySelectorAll('.stk-results-name')].map(n => n.textContent),
        ['Evolution Sage'], 'and it leaves only what matches');

      // `c:` is a card's colours, `ci:` its identity: a green card with a red ability is not red.
      filter.value = 'c:r';
      filter.dispatchEvent(new w.self.Event('input'));
      assertEqual([...w.document.querySelectorAll('.stk-results-name')].map(n => n.textContent),
        [], 'c: reads the colours, not the identity');
      filter.value = 'ci:r';
      filter.dispatchEvent(new w.self.Event('input'));
      assertEqual([...w.document.querySelectorAll('.stk-results-name')].map(n => n.textContent),
        ['Ohran Frostfang'], 'ci: reads the identity');
      filter.value = 'c:g';
      filter.dispatchEvent(new w.self.Event('input'));
      assertEqual([...w.document.querySelectorAll('.stk-results-name')].map(n => n.textContent),
        ['Ohran Frostfang'], 'and c: finds the colour a card has');

      filter.value = 'nothing at all';
      filter.dispatchEvent(new w.self.Event('input'));
      assert(w.document.querySelector('.stk-results-note') !== null,
        'saying so when nothing does, rather than showing an empty box');
    }

    console.log('deck-edhrec: a deck with no commander gets no button');
    {
      const w = makeWorld({
        html: `
          <div class="deckbuilder-toolbar"><div class="deckbuilder-toolbar-items-right"></div></div>
          <div class="deckbuilder-section"><h6 class="deckbuilder-section-title">Column A</h6></div>`
      });
      w.boot();
      w.self.STK_BRIDGE = { request: () => Promise.resolve([]) };
      w.self.STK_DECK_EDHREC.apply({ edhrecSuggestions: true });
      assertEqual(w.document.getElementById('stk-edhrec-button'), null,
        'a deck with no commanders is left alone');
    }

    console.log('deck-search: the deck editor can search Scryfall and add what it finds');
    {
      const w = makeWorld({
        deck: {
          id: 'deck-8b',
          sections: { primary: ['commanders', 'nonlands'], secondary: [] },
          entries: {
            commanders: [{ id: 'c1', count: 1, section: 'commanders', raw_text: true,
              card_digest: { name: 'Atraxa, Praetors Voice', type_line: 'Legendary Creature — Phyrexian Angel' } }],
            nonlands: []
          }
        },
        html: `
          <div class="deckbuilder-toolbar"><div class="deckbuilder-toolbar-items-right"></div></div>
          <div id="deckbuilder"></div>`
      });
      w.boot();
      const asked = [];
      w.self.STK_BRIDGE = {
        request: (name, value) => {
          asked.push({ name, value });
          if (name === 'cardIdentity') return Promise.resolve({ colorIdentity: 'wub' });
          if (name === 'cardImages') return Promise.resolve([]);
          // What EDHREC knows about these cards for this commander, which is
          // where "share of the commander's decks" comes from.
          if (name === 'edhrecCommander') {
            return Promise.resolve([
              { header: 'Top Cards', cards: [
                { id: 'e1', name: 'Sol Ring', numDecks: 900, potentialDecks: 1000 },
                { id: 'e2', name: 'Swords to Plowshares', numDecks: 250, potentialDecks: 1000 }
              ] }
            ]);
          }
          return Promise.resolve({
            cards: [
              { id: 's1', name: 'Sol Ring', typeLine: 'Artifact', manaCost: '{1}' },
              { id: 's2', name: 'Swords to Plowshares', typeLine: 'Instant', manaCost: '{W}' }
            ],
            hasMore: true
          });
        }
      };
      w.self.STK_DECK_SEARCH.apply({ deckSearch: true, edhrecSuggestions: true });
      const button = w.document.getElementById('stk-search-button');
      assert(button, 'the deck editor gets the button');

      button.dispatchEvent(new w.self.Event('click'));
      await tick();
      assertEqual(w.document.querySelector('.stk-search-input') !== null, true,
        'and it opens a search panel');

      w.document.querySelector('.stk-search-input').value = 't:creature';
      w.document.querySelector('.stk-search-identity').checked = true;
      w.document.querySelector('.stk-search-no-funny').checked = true;
      w.document.querySelector('.stk-search-form').dispatchEvent(new w.self.Event('submit'));
      await tick();

      const searches = asked.filter(a => a.name === 'scryfallSearch');
      assertEqual(searches.length, 1, 'the query goes to the background worker');
      assertEqual(searches[0].value.query, 't:creature id<=wub not:funny',
        'with the two checkboxes turned into Scryfall qualifiers');

      assertEqual([...w.document.querySelectorAll('.stk-results-name')].map(n => n.textContent),
        ['Sol Ring', 'Swords to Plowshares'], 'results come back as a grid of cards');
      assertEqual(w.document.querySelector('.stk-results-aside').textContent,
        'ran: t:creature id<=wub not:funny',
        'and shows the query it actually ran, so the checkboxes are on the screen');
      assertEqual([...w.document.querySelectorAll('.stk-results-meta')].map(n => n.textContent),
        ['90%', '25%'], 'each carrying what EDHREC knows about it for this commander');
      assertEqual(w.document.querySelector('.stk-results-more') !== null, true,
        'and Scryfall saying there is more gives a way to ask for it');

      const added = [];
      w.self.ScryfallAPI.decks.addCard = (id, cardId, cb) => { added.push(cardId); cb({ id: cardId }); };
      w.document.querySelector('.stk-results-add').dispatchEvent(new w.self.Event('click'));
      await tick();
      assertEqual(added, ['s1'], 'adding a result goes through Scryfall with its own id');

      w.document.querySelector('.modal-dialog-close').dispatchEvent(new w.self.Event('click'));
      assertEqual(w.document.querySelector('.stk-search-panel'), null, 'and the panel closes');
    }

    console.log('deck-search: partners, and a query with "or" in it');
    {
      const w = makeWorld({
        deck: {
          id: 'deck-p', sections: { primary: ['commanders', 'nonlands'], secondary: [] },
          entries: {
            commanders: [
              { id: 'c1', count: 1, section: 'commanders', raw_text: true, card_digest: { name: 'Thrasios, Triton Hero', type_line: 'Legendary Creature' } },
              { id: 'c2', count: 1, section: 'commanders', raw_text: true, card_digest: { name: 'Tymna the Weaver', type_line: 'Legendary Creature' } }
            ],
            nonlands: []
          }
        },
        html: '<div class="deckbuilder-toolbar"></div><div id="deckbuilder"></div>'
      });
      w.boot();
      const asked = [];
      const colours = { 'Thrasios, Triton Hero': 'gu', 'Tymna the Weaver': 'wb' };
      w.self.STK_BRIDGE = {
        request: (name, value) => {
          asked.push({ name, value });
          if (name === 'cardIdentity') return Promise.resolve({ colorIdentity: colours[value.name] });
          return Promise.resolve({ cards: [], hasMore: false });
        }
      };
      w.self.STK_DECK_SEARCH.apply({ deckSearch: true });
      w.document.getElementById('stk-search-button').dispatchEvent(new w.self.Event('click'));
      await tick();
      await tick();
      w.document.querySelector('.stk-search-input').value = 't:goblin or t:elf';
      w.document.querySelector('.stk-search-identity').checked = true;
      w.document.querySelector('.stk-search-form').dispatchEvent(new w.self.Event('submit'));
      await tick();
      const ran = asked.filter(a => a.name === 'scryfallSearch').pop();
      assertEqual(ran && ran.value.query, '(t:goblin or t:elf) id<=wubg not:funny',
        'both partners\' colours make the identity, and an "or" is bracketed so the qualifiers cover both sides');
    }

    console.log('deck-search: saved searches are kept per deck');
    {
      const DECK = '11111111-2222-4333-8444-555555555555';
      const w = makeWorld({
        deck: { id: DECK, sections: { primary: ['nonlands'], secondary: [] }, entries: { nonlands: [] } },
        html: '<div class="deckbuilder-toolbar"></div><div id="deckbuilder"></div>'
      });
      w.boot();
      // The deck's id is read off the address, as it is on Scryfall.
      w.self.location.pathname = '/@someone/decks/' + DECK + '/build';
      const asked = [];
      let stored = ['t:goblin'];
      w.self.STK_BRIDGE = {
        request: (name, value) => {
          asked.push({ name, value });
          if (name === 'deckSearchesGet') return Promise.resolve(stored.slice());
          if (name === 'deckSearchesSet') { stored = value.list.slice(); return Promise.resolve(stored.slice()); }
          return Promise.resolve({ cards: [], hasMore: false });
        }
      };
      w.self.STK_DECK_SEARCH.apply({ deckSearch: true });
      w.document.getElementById('stk-search-button').dispatchEvent(new w.self.Event('click'));
      await tick();
      await tick();
      const get = asked.find(a => a.name === 'deckSearchesGet');
      assertEqual(get && get.value.deck, DECK, 'the panel asks for this deck\'s saved searches by its id');
      const chips = () => [...w.document.querySelectorAll('.stk-search-chip > button:first-child')].map(b => b.textContent);
      assertEqual(chips(), ['t:goblin'], 'and shows each as a button under the form');

      w.document.querySelector('.stk-search-chip > button').dispatchEvent(new w.self.Event('click'));
      await tick();
      const ran = asked.filter(a => a.name === 'scryfallSearch').pop();
      assertEqual(ran && ran.value.query, 't:goblin not:funny', 'pressing one runs it');

      w.document.querySelector('.stk-search-input').value = 'o:"draw a card"';
      w.document.querySelector('.stk-search-save').dispatchEvent(new w.self.Event('click'));
      await tick();
      assertEqual(stored, ['o:"draw a card"', 't:goblin'], 'the star saves the query in the box for this deck, newest first');
      assertEqual(chips(), ['o:"draw a card"', 't:goblin'], 'and it appears among the buttons');
      w.document.querySelectorAll('.stk-search-forget')[1].dispatchEvent(new w.self.Event('click'));
      await tick();
      assertEqual(stored, ['o:"draw a card"'], 'and × forgets one');
    }

    console.log('deck-search: with no commander known, the colour filter steps aside');
    {
      const w = makeWorld({
        deck: { id: 'deck-9', sections: { primary: ['nonlands'], secondary: [] }, entries: { nonlands: [] } },
        html: '<div class="deckbuilder-toolbar"></div><div id="deckbuilder"></div>'
      });
      w.boot();
      w.self.STK_BRIDGE = { request: () => Promise.resolve({ cards: [], hasMore: false }) };
      w.self.STK_DECK_SEARCH.apply({ deckSearch: true });
      w.document.getElementById('stk-search-button').dispatchEvent(new w.self.Event('click'));
      await tick();
      assertEqual(w.document.querySelector('.stk-search-identity').closest('label').style.display, 'none',
        'the checkbox hides rather than silently doing nothing');
    }

    console.log('deck-edhrec: the button waits for the toolbar instead of giving up on it');
    {
      // A commander section and a toolbar do not arrive together. Whichever
      // comes first has to leave the button for the other to place.
      const w = makeWorld({
        deck: {
          id: 'deck-8c',
          sections: { primary: ['commanders', 'nonlands'], secondary: [] },
          entries: {
            commanders: [{ id: 'c1', count: 1, section: 'commanders', raw_text: true,
              card_digest: { name: 'Atraxa, Praetors Voice', type_line: 'Legendary Creature — Phyrexian Angel' } }],
            nonlands: []
          }
        },
        html: '<div class="deckbuilder-section"><h6 class="deckbuilder-section-title">Commanders</h6></div>'
      });
      w.boot();
      w.self.STK_BRIDGE = { request: () => Promise.resolve([]) };
      w.self.STK_DECK_EDHREC.apply({ edhrecSuggestions: true });
      assertEqual(w.document.getElementById('stk-edhrec-button'), null,
        'with no toolbar yet there is nowhere to put it');

      const host = w.document.createElement('div');
      host.className = 'deckbuilder-toolbar-items-right';
      const toolbar = w.document.createElement('div');
      toolbar.className = 'deckbuilder-toolbar';
      toolbar.appendChild(host);
      w.document.body.appendChild(toolbar);
      w.self.STK_DECK_SCRYFALL.rescanElements();
      assert(w.document.getElementById('stk-edhrec-button'),
        'and the button lands once the toolbar shows up');

      w.self.STK_DECK_SCRYFALL.rescanElements();
      assertEqual(w.document.querySelectorAll('#stk-edhrec-button').length, 1,
        'without a second button appearing on the next sweep');
    }

    console.log('deck-search: a search does not go near EDHREC unless EDHREC is on');
    {
      const w = makeWorld({
        html: '<div class="deckbuilder-toolbar"></div><div id="deckbuilder"></div>'
      });
      w.boot();
      const asked = [];
      w.self.STK_BRIDGE = {
        request: (name, value) => {
          asked.push(name);
          return Promise.resolve({ cards: [{ id: 's1', name: 'Sol Ring' }], hasMore: false });
        }
      };
      w.self.STK_DECK_SEARCH.apply({ deckSearch: true, edhrecSuggestions: false });
      w.document.getElementById('stk-search-button').dispatchEvent(new w.self.Event('click'));
      await tick();
      w.document.querySelector('.stk-search-input').value = 't:artifact';
      w.document.querySelector('.stk-search-form').dispatchEvent(new w.self.Event('submit'));
      await tick();
      assert(!asked.includes('edhrecCommander'),
        'the privacy policy says names go to EDHREC only when that feature is on');
      assertEqual([...w.document.querySelectorAll('.stk-results-meta')].length, 0,
        'and a card without that data simply has no number');
    }

    console.log('deck-edhrec: a card already in the deck is not a suggestion');
    {
      const w = makeWorld({
        deck: {
          id: 'deck-8e',
          sections: { primary: ['commanders', 'nonlands'], secondary: [] },
          entries: {
            commanders: [{ id: 'c1', count: 1, section: 'commanders', raw_text: true,
              card_digest: { name: 'Atraxa, Praetors Voice', type_line: 'Legendary Creature — Phyrexian Angel' } }],
            nonlands: [{ id: 'n1', count: 1, section: 'nonlands', raw_text: true,
              card_digest: { name: 'Evolution Sage', type_line: 'Creature — Human Druid' } }]
          }
        },
        html: `
          <div class="deckbuilder-toolbar"><div class="deckbuilder-toolbar-items-right"></div></div>
          <div class="deckbuilder-section"><h6 class="deckbuilder-section-title">Commanders</h6></div>
          <div id="deckbuilder"></div>`
      });
      w.boot();
      w.self.STK_BRIDGE = {
        request: name => name === 'edhrecCommander'
          ? Promise.resolve([{ header: 'Creatures', cards: [
              { id: 'a1', name: 'Evolution Sage', numDecks: 9, potentialDecks: 10 },
              { id: 'a2', name: 'Cankerbloom', numDecks: 5, potentialDecks: 10 }
            ] }])
          : Promise.resolve([])
      };
      w.self.STK_DECK_EDHREC.apply({ edhrecSuggestions: true });
      w.document.getElementById('stk-edhrec-button').dispatchEvent(new w.self.Event('click'));
      await tick();
      assertEqual([...w.document.querySelectorAll('.stk-results-name')].map(n => n.textContent),
        ['Cankerbloom'], 'the deck\'s own cards are not offered back to it');
      assertEqual(w.document.querySelector('.stk-results-aside').textContent,
        'EDHREC\'s commander page — not deck specific · 1 already in it',
        'and the reader is told how much was left out, and which of the two is showing');
    }

    console.log('deck-results: the filter speaks Scryfall\'s words');
    {
      const q = makeWorld({});
      q.boot();
      const results = q.self.STK_DECK_RESULTS;
      const card = {
        name: 'Sol Ring', typeLine: 'Artifact', manaCost: '{1}', oracleText: 'Add {C}{C}.',
        cmc: 1, colors: '', colorIdentity: '', power: '', toughness: '', rarity: 'common'
      };
      assertEqual(results.matches(card, 't:artifact').ok, true, 't: matches the type line');
      assertEqual(results.matches(card, 't:creature').ok, false, 'and a wrong type does not');
      assertEqual(results.matches(card, '-t:creature').ok, true, 'a leading dash excludes');
      assertEqual(results.matches(card, 'cmc<2').ok, true, 'cmc takes a comparison');
      assertEqual(results.matches(card, 'cmc>2').ok, false, 'and it is read either way');
      assertEqual(results.matches(card, 'o:"add {c}"').ok, true, 'o: searches the text in quotes');
      assertEqual(results.matches(card, 'sol').ok, true, 'a bare word matches the name');
      assertEqual(results.matches(card, 't:artifact sol').ok, true, 'and words combine');
      const unknown = results.matches(card, 'zone:hand');
      assertEqual(unknown.ok, true, 'a term this does not know is not a filter');
      assertEqual(unknown.unknown, 'zone', 'and it is named so the reader knows why');
    }

    summary('test-deck-modules');
    process.exit(0);
  } catch (error) {
    console.error(error);
    process.exit(1);
  }
})();
