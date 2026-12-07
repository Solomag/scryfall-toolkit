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

// The one place that reaches into Scryfall's application state.
//
// Everything the deck modules know about Scryfall they learn here:
// window.Scryfall and window.ScryfallAPI, which are the site's own internals and
// not an interface anyone published. Behaviour follows Shambleshark's
// scryfall-globals.ts (MIT, https://github.com/crookedneighbor/shambleshark),
// rewritten in plain JavaScript with a local emitter in place of framebus.
//
// The difference from upstream is the posture. Upstream assumes these globals
// keep their shape. This assumes they might not: every hook is optional, every
// call is wrapped, and a missing method is reported rather than thrown. If
// Scryfall rewrites its internals, the deck features stop working and the deck
// editor does not.

(function () {
  'use strict';

  // --- a local emitter ------------------------------------------------------

  const handlers = Object.create(null);

  function on(event, fn) {
    (handlers[event] = handlers[event] || []).push(fn);
  }

  function emit(event, data) {
    (handlers[event] || []).slice().forEach(fn => {
      try {
        fn(data);
      } catch (error) {
        report('listener for ' + event + ' threw', error);
      }
    });
  }

  // --- what this tells the outside world ------------------------------------

  const problems = [];

  function report(message, error) {
    problems.push(message + (error ? ': ' + (error && error.message ? error.message : String(error)) : ''));
    if (self.STK_DECK_CLEANUP_DEBUG) {
      console.warn('[scryfall-toolkit] ' + message, error || '');
    }
  }

  // --- the globals ----------------------------------------------------------

  function scryfallGlobal() { return self.Scryfall || null; }
  function scryfallApi() { return self.ScryfallAPI || null; }
  function deckbuilder() {
    const s = scryfallGlobal();
    return s && s.deckbuilder ? s.deckbuilder : null;
  }
  function decksApi() {
    const api = scryfallApi();
    return api && api.decks ? api.decks : null;
  }

  function delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  // --- which deck -----------------------------------------------------------

  function deckIdFromUrl() {
    const match = /\/decks\/([a-z0-9-]+)/i.exec(self.location ? self.location.pathname : '');
    return match ? match[1] : '';
  }

  // Upstream waits for ScryfallAPI.grantSecret to appear first, then prefers the
  // URL, then the deckbuilder's own id, then whatever deck is active.
  function lookupDeckId(waitTime) {
    if (!scryfallApi()) {
      // Doubling from 300 ms, about 38 s in all; after that the page is not going to grow
      // one, and the answer is "no deck" rather than a promise that never settles and
      // timers that run as long as the tab is open.
      if ((waitTime || 300) > 20000) {
        report('ScryfallAPI never appeared; no deck id');
        return Promise.resolve(deckIdFromUrl());
      }
      return delay(waitTime || 300).then(() => lookupDeckId((waitTime || 300) * 2));
    }
    const fromUrl = deckIdFromUrl();
    if (fromUrl) return Promise.resolve(fromUrl);
    const db = deckbuilder();
    if (db && db.deckId) return Promise.resolve(db.deckId);
    return new Promise(resolve => {
      const decks = decksApi();
      if (!decks || typeof decks.active !== 'function') return resolve('');
      try {
        decks.active(deck => resolve(deck && deck.id ? deck.id : ''));
      } catch (error) {
        report('ScryfallAPI.decks.active threw', error);
        resolve('');
      }
    });
  }

  let deckIdPromise = null;
  function activeDeckId() {
    if (!deckIdPromise) deckIdPromise = lookupDeckId();
    return deckIdPromise;
  }

  // --- the two calls the deck modules need ----------------------------------

  // A read that never calls back must not hold up whatever waits on it (Scryfall's own clean up
  // among them). Writes are not timed out: answering "failed" while the write still lands would
  // invite the reader to do it twice.
  const READ_TIMEOUT_MS = 10000;
  function callDeck(method, buildArgs) {
    return activeDeckId().then(id => new Promise(resolve => {
      const decks = decksApi();
      if (!decks || typeof decks[method] !== 'function') {
        report('ScryfallAPI.decks.' + method + ' is not available');
        return resolve(null);
      }
      let settled = false;
      const done = value => { if (!settled) { settled = true; resolve(value); } };
      if (method === 'get') {
        setTimeout(() => {
          if (!settled) report('ScryfallAPI.decks.' + method + ' did not answer');
          done(null);
        }, READ_TIMEOUT_MS);
      }
      try {
        decks[method].apply(decks, buildArgs(id).concat(done));
      } catch (error) {
        report('ScryfallAPI.decks.' + method + ' threw', error);
        done(null);
      }
    }));
  }

  function getDeck() {
    return callDeck('get', id => [id]).then(deck => deck || {
      id: '', entries: {}, sections: { primary: [], secondary: [] }
    });
  }

  function updateEntry(card) {
    return callDeck('updateEntry', id => [id, card]);
  }

  function addCard(cardId) {
    return callDeck('addCard', id => [id, cardId]);
  }

  function removeEntry(entryId) {
    return callDeck('destroyEntry', id => [id, entryId]);
  }

  function pushNotification(header, message, color, type) {
    const s = scryfallGlobal();
    if (!s || typeof s.pushNotification !== 'function') return;
    try {
      s.pushNotification(header, message, color, type);
    } catch (error) {
      report('Scryfall.pushNotification threw', error);
    }
  }

  // --- the hooks ------------------------------------------------------------
  //
  // Each hook is how the deck modules learn that something changed. Each is
  // optional: if Scryfall has reshaped the thing it attaches to, that hook is
  // simply not installed and the feature stops reacting.

  let hooksInstalled = false;

  // Two halves, installed separately. The API's methods can be wrapped as soon as the API
  // is there; the deckbuilder is a Vue instance that may mount later. Marking the whole
  // install done before the second half had a deckbuilder to hook meant it never ran, and
  // the diagnostics said "hooks ✓" over a sort that did nothing.
  let decksHooked = false;
  let hookRetries = 0;
  function addHooks() {
    if (hooksInstalled) return true;

    const decks = decksApi();
    if (decks && !decksHooked) {
      decksHooked = true;
      ['addCard', 'updateEntry', 'replaceEntry', 'createEntry', 'destroyEntry'].forEach(method => {
        const original = decks[method];
        if (typeof original !== 'function') return;
        decks[method] = function () {
          const args = arguments;
          const result = original.apply(decks, args);
          emit('deck-method-called', { method: method, deckId: args[0], payload: args[1] });
          return result;
        };
      });
    } else if (!decks) {
      report('ScryfallAPI.decks is not available');
    }

    const db = deckbuilder();
    if (!db) {
      // Tried again for about half a minute, while the editor mounts; then reported once.
      if (hookRetries < 30) {
        hookRetries += 1;
        setTimeout(addHooks, 1000);
      } else {
        report('Scryfall.deckbuilder is not available');
      }
      return false;
    }
    hooksInstalled = true;

    // totalCount is a method on the Vue instance. Wrapping it is how upstream
    // learns the total changed. Priming it can throw (the deck not loaded yet); that loses
    // the first comparison, not the hooks below it.
    if (typeof db.totalCount === 'function' && !db.totalCount.__stkWrapped) {
      const originalTotal = db.totalCount;
      let cached;
      try {
        cached = originalTotal.call(db);
      } catch (error) {
        report('deckbuilder.totalCount threw', error);
      }
      const wrapped = function () {
        const next = originalTotal.call(db);
        if (next !== cached) {
          cached = next;
          emit('deck-total-count-updated', { totalCount: next });
        }
        return next;
      };
      wrapped.__stkWrapped = true;
      db.totalCount = wrapped;
    }

    // Replacing the entries property is how upstream learns the deck was
    // edited. This is the most fragile line in the project: it assumes entries
    // is a plain own property of the deckbuilder object. If it is not, the
    // hook gives up and says so instead of breaking the editor.
    //
    // The deck editor is a Vue 2 component, and Vue makes every data field an accessor that
    // reads through to its own store, so `entries` never was a plain property there and the
    // hook below never went in: the sort and headings after Clean Up did nothing. Vue's own
    // `$watch` sees the same thing the setter was for - the list replaced, as Clean Up and a
    // reload do - so it comes first. Shallow on purpose: the sort reorders the lists in place,
    // and a deep watch would be told about its own work.
    try {
      const descriptor = Object.getOwnPropertyDescriptor(db, 'entries');
      const current = db.entries;
      if (typeof db.$watch === 'function') {
        const changed = () => emit('deck-entries-updated', { entries: db.entries });
        db.$watch('entries', changed);
        // A card added, removed or moved between columns changes one section in place, which
        // the shallow watch above does not see. How many cards each section holds does change,
        // and the sort never changes it, so watching that cannot loop on our own reordering.
        db.$watch(() => {
          const entries = db.entries || {};
          return (Array.isArray(db.flatSections) ? db.flatSections : Object.keys(entries))
            .map(section => section + ':' + (Array.isArray(entries[section]) ? entries[section].length : 0)).join(',');
        }, changed);
      } else if (current && (!descriptor || !descriptor.get)) {
        Object.defineProperty(db, 'entries', {
          configurable: true,
          get() { return this._stkEntries; },
          set(entries) {
            this._stkEntries = entries;
            emit('deck-entries-updated', { entries: entries });
          }
        });
        db._stkEntries = current;
      } else if (descriptor && descriptor.get) {
        report('deckbuilder.entries is a computed property and there is no $watch; the deck edits hook is not installed');
      }
    } catch (error) {
      report('could not hook deckbuilder.entries', error);
    }

    return true;
  }

  // --- waiting for elements that arrive later -------------------------------

  // The deck editor builds its rows, columns and toolbar as the deck loads, so
  // almost everything has to wait for markup rather than look for it once.
  const waiting = [];
  let observer = null;

  function checkWaiting() {
    waiting.forEach(entry => {
      document.querySelectorAll(entry.selector).forEach(element => {
        if (entry.seen.indexOf(element) > -1) return;
        entry.seen.push(element);
        try {
          entry.fn(element);
        } catch (error) {
          report('element handler for ' + entry.selector + ' threw', error);
        }
      });
    });
  }

  function elementReady(selector, fn) {
    waiting.push({ selector, fn, seen: [] });
    if (!observer && typeof MutationObserver === 'function') {
      observer = new MutationObserver(checkWaiting);
      observer.observe(document.documentElement, { childList: true, subtree: true });
    }
    checkWaiting();
  }

  // --- the outside interface ------------------------------------------------

  self.STK_DECK_SCRYFALL = {
    on: on,
    emit: emit,
    report: report,
    install: addHooks,
    elementReady: elementReady,
    // The deck editor builds itself progressively. A MutationObserver is the
    // normal trigger for that; this is the same sweep by hand, which is what the
    // tests use to stand in for markup that arrives later.
    rescanElements: checkWaiting,
    getDeck: getDeck,
    updateEntry: updateEntry,
    addCard: addCard,
    removeEntry: removeEntry,
    pushNotification: pushNotification,
    activeDeckId: activeDeckId,
    deckIdFromUrl: deckIdFromUrl,
    status() {
      return {
        problems: problems.slice(),
        hooksInstalled: hooksInstalled,
        hasScryfall: Boolean(scryfallGlobal()),
        hasScryfallApi: Boolean(scryfallApi()),
        hasDeckbuilder: Boolean(deckbuilder())
      };
    }
  };
})();
