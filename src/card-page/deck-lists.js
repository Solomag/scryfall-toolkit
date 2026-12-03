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

// The deck page: token list, stacked cards, and the No Prices switch.
// Loaded after content-core.js: everything this file needs is on self.STK_CONTENT, and
// nothing here is needed by the files around it. What runs, and in which order, is
// decided in content-core.js — where this file sits in the manifest does not decide it.
(async () => {
  // The settings have not been read yet when this file is injected, so the context is
  // waited for rather than read. Destructuring at load time would give every name
  // below as undefined, and nothing would say so until a feature asked for a card page
  // that was not there.
  const {
    settings,
    cardPath,
    cardPage,
    advancedPage,
    identity,
    PLATFORM_NAMES,
    chosenPlatforms,
    platformFilterOn,
    setPlatformsOf,
    platformSetVisible,
    platformSetRequests,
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
  } = await self.STK_CONTENT.context;

  // The deck's own cards, by set and collector number.
  //
  // One reader for the token lookup and the legality check alike. They were separate
  // readings of the same list a moment ago, and two readers of one list is two things
  // that can disagree about which cards are in the deck.
  function deckEntries() {
    if (!/^\/@[^/]+\/decks\//.test(location.pathname)) return [];
    const anchors = [...document.querySelectorAll('.deck-list-entry .deck-list-entry-name a, a.card-grid-item-card[href]')];
    const all = [...new Map(anchors.map(a => {
      const path = new URL(a.href, location.href).pathname.match(/^\/card\/([^/]+)\/([^/]+)/);
      return path && [path[1] + '/' + path[2], { set: path[1], collector_number: decodeURIComponent(path[2]) }];
    }).filter(Boolean)).values()];
    // The worker takes 150 printings; how many were left out is carried along, so the
    // legality panel can count them as unchecked rather than as legal.
    return Object.assign(all.slice(0, 150), { skipped: Math.max(0, all.length - 150) });
  }

  // Where a deck page's buttons go, which is not always the same place.
  //
  // Scryfall's stylesheet shows `.sidebar` only from 800px up and keeps one on a narrow
  // screen with the class `always-visible`, so below that the sidebar is `display:none` —
  // present in the markup, zero pixels on the screen. A button prepended into it is a button
  // nobody can press, which is how both these features were unreachable on a phone.
  //
  // It is Scryfall's layout and this does not change it. The fix is to stop putting a control
  // into a box that is not on the page: the sidebar is used when it is actually visible and
  // the deck list's own container is used when it is not, which is also where the second
  // placement already pointed — it was simply never reached, because the test was whether
  // the sidebar was *absent* rather than whether it was *shown*.
  //
  // `getClientRects()` is the browser's own answer and the reason this works: an element
  // with `display:none` produces no boxes, so a button in one measures 0x0 rather than
  // merely looking wrong. `offsetParent` is null for the same reason and is not used, since
  // it is also null for anything with `position:fixed`.
  function deckButtonPlace() {
    const shown = element => {
      if (!element) return false;
      if (typeof element.getClientRects === 'function') return element.getClientRects().length > 0;
      // A browser without layout cannot answer this, and neither can the test harness, which
      // runs on linkedom. Guessing "hidden" there would move the buttons to a place the tests
      // never look and fail for a reason that is not a defect; guessing "shown" is what this
      // code did before there was a question to answer. So the answer is: ask who can say.
      return true;
    };
    const sidebar = document.querySelector('#main .sidebar');
    if (shown(sidebar)) return sidebar;
    const besideDeckList = document.querySelector('#main .deck-list')?.parentElement;
    return besideDeckList || sidebar;
  }

  // Put a button where a reader can see it, and ask again once the page has been laid out.
  //
  // The first attempt is made immediately because in a browser the stylesheet is already
  // applied by the time a content script runs, so the answer is right the first time and the
  // repeat is a no-op. It is asked again because the one place this code runs where layout
  // does not exist is the harness, and a decision made without layout is a decision made
  // without the question's answer — `npm run render` loads the result into Chrome, and a
  // button placed by a script that could not see the page is exactly the defect this exists
  // to fix. Asking twice costs one frame and is the difference between the check being able
  // to see the fix and not being able to.
  function placeDeckButton(button) {
    const put = () => {
      const place = deckButtonPlace();
      // The parent, not the ancestor: the fallback is `#main` and the sidebar is inside it,
      // so `contains` is true while the button is in exactly the wrong place — which is how
      // the first version of this left it in a hidden box and reported success.
      if (place && button.parentElement !== place) place.prepend(button);
    };
    put();
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(put);
    return put;
  }

  function initDeckTokens() {
    const entries = deckEntries();
    // Where the button goes is `deckButtonPlace`'s question; this only asks whether there is
    // anywhere at all, since a deck page with no deck list and no sidebar has neither.
    if (!entries.length || !document.querySelector('#main .sidebar, #main .deck-list')) return;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'button-n stk-token-button';
    button.textContent = 'Show Tokens';
    const dialog = document.createElement('dialog');
    dialog.id = 'stk-deck-tokens';
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'button-n';
    close.textContent = 'Close';
    close.addEventListener('click', () => dialog.close());
    const title = document.createElement('h2');
    title.textContent = 'Deck tokens';
    const content = document.createElement('div');
    content.className = 'stk-token-grid';
    dialog.append(title, close, content);
    document.body.append(dialog);
    let pending;
    button.addEventListener('click', async () => {
      dialog.showModal();
      if (!pending) {
        content.textContent = 'Loading tokens…';
        pending = request({type:'deckTokens',entries}).catch(error => { pending = null; throw error; });
      }
      try {
        const tokens = await pending;
        content.replaceChildren();
        if (!tokens.length) { content.textContent = 'No tokens found.'; return; }
        for (const token of tokens) {
          const link = document.createElement('a');
          link.href = token.uri;
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          const img = document.createElement('img');
          img.src = token.image;
          img.alt = token.name;
          img.loading = 'lazy';
          link.append(img);
          content.append(link);
        }
      } catch { content.textContent = 'Could not load tokens.'; }
    });
    placeDeckButton(button);
  }

  function initStackedDeckCards() {
    if (!document.querySelector('.deck-list')) return;
    const grid = document.querySelector('.card-grid');
    const cards = [...(grid?.querySelectorAll('.card-grid-item[data-card-id]') || [])];
    if (!cards.length) return;
    grid.classList.add('stk-stacked-deck');
    cards.at(-1).classList.add('stk-stacked-last');
  }

  function initDeckPriceOption() {
    const select = document.querySelector('#with');
    if (!select) return;
    if (!select.querySelector('[value="no-prices"]')) {
      const option = document.createElement('option');
      option.value = 'no-prices';
      option.textContent = 'No Prices';
      select.append(option);
    }
    const apply = () => {
      const hidden = select.value === 'no-prices';
      for (const node of document.querySelectorAll('.sidebar-prices,.deck-list-entry-axial-data')) {
        node.classList.toggle('stk-price-hidden', hidden);
      }
    };
    if (new URL(location.href).searchParams.get('with') === 'no-prices') select.value = 'no-prices';
    select.addEventListener('change', apply);
    apply();
  }


  // Which cards Scryfall does not accept in Commander, and the limit of what that is.
  //
  // The panel opens with the answer and closes with what the answer is not. A legality
  // check that reports "your deck is fine" when it has only asked Scryfall about each
  // card in turn is the check that guesses, which is the thing this project has declined
  // to ship three times; so the panel names the rules it did not apply, where it can be
  // read before the reader acts on a list.
  // Scryfall's other verdicts, in the reader's words rather than the API's. Read off
  // live answers: Black Lotus and Ancestral Recall both say `banned` for Commander, and a
  // card restricted in a format says `restricted` - Scryfall uses four words across all of
  // `legalities`, and a panel that called all three of them "not legal" would be
  // paraphrasing a distinction Scryfall took the trouble to make.
  const VERDICT_TEXT = {
    banned: 'banned in %f',
    restricted: 'restricted in %f'
  };
  // The formats on offer. Commander first, because it is what the editor builds; then
  // Scryfall's own, read off the same answer; then the three this extension computes,
  // only when the reader has turned them on for card pages.
  const DECK_FORMATS = [['commander', 'Commander'], ['standard', 'Standard'], ['pioneer', 'Pioneer'],
    ['modern', 'Modern'], ['legacy', 'Legacy'], ['vintage', 'Vintage'], ['pauper', 'Pauper'],
    ['paupercommander', 'Pauper Commander'], ['oathbreaker', 'Oathbreaker'], ['brawl', 'Brawl'],
    ['historic', 'Historic'], ['timeless', 'Timeless'], ['premodern', 'Premodern'],
    ['oldschool', 'Old School'], ['predh', 'PreDH']];
  const EXTRA_DECK_FORMATS = [['heritage', 'Heritage'], ['classic', 'Classic Legacy'], ['peak', 'Peak Legacy']];

  function initDeckLegality() {
    const entries = deckEntries();
    if (!entries.length || !document.querySelector('#main .sidebar, #main .deck-list')) return;

    // The same switch the card page's legality block reads: the settings page writes
    // `formatVisibility`; the old per-format booleans only count where it has no entry.
    const shown = key => Object.prototype.hasOwnProperty.call(settings.formatVisibility || {}, key)
      ? Boolean(settings.formatVisibility[key]) : Boolean(settings[key]);
    const formats = [...DECK_FORMATS, ...EXTRA_DECK_FORMATS.filter(([key]) => shown(key))];
    const nameOf = key => (formats.find(([k]) => k === key) || [key, key])[1];
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'button-n stk-legality-button';
    button.textContent = 'Check cards for Commander';
    const dialog = document.createElement('dialog');
    dialog.id = 'stk-deck-legality';
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'button-n';
    close.textContent = 'Close';
    close.addEventListener('click', () => dialog.close());
    const title = document.createElement('h2');
    title.textContent = 'Card legality in Commander';
    const picker = document.createElement('select');
    picker.className = 'stk-legality-format';
    picker.setAttribute('aria-label', 'Format');
    for (const [key, label] of formats) {
      const option = document.createElement('option');
      option.value = key;
      option.textContent = label;
      picker.append(option);
    }
    const content = document.createElement('div');
    content.className = 'stk-legality-result';
    dialog.append(title, close, picker, content);
    document.body.append(dialog);

    const answers = new Map();
    const line = text => {
      const p = document.createElement('p');
      p.className = 'stk-legality-note';
      p.textContent = text;
      return p;
    };
    let chosen = 'commander';
    picker.value = chosen;
    async function check() {
      const format = chosen;
      const name = nameOf(format);
      title.textContent = 'Card legality in ' + name;
      content.textContent = 'Checking cards…';
      if (!answers.has(format)) {
        answers.set(format, request({ type: 'deckLegality', entries, format })
          .catch(error => { answers.delete(format); throw error; }));
      }
      try {
        const answer = await answers.get(format);
        if (chosen !== format) return;
        content.replaceChildren();
        if (!answer.checked) {
          content.append(line('Scryfall did not answer about a single card.'));
          return;
        }
        const restricted = Array.isArray(answer.restricted) ? answer.restricted : [];
        // Printings past the 150 sent are no answer either, not legal ones.
        const unknown = (answer.unknown || 0) + (entries.skipped || 0);
        const cardList = cards => {
          const list = document.createElement('ul');
          list.className = 'stk-legality-list';
          for (const card of cards) {
            const item = document.createElement('li');
            const link = document.createElement('a');
            link.href = card.uri;
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            link.textContent = card.name;
            item.append(link, document.createTextNode(
              ' — ' + (card.set || '').toUpperCase() + ' #' + card.collector_number));
            // Scryfall's own word for why, when it is not simply "outside this format".
            const why = VERDICT_TEXT[card.verdict];
            if (why) {
              const mark = document.createElement('span');
              mark.className = 'stk-legality-verdict';
              mark.textContent = ' · ' + why.replace('%f', name);
              item.append(mark);
            }
            list.append(item);
          }
          return list;
        };
        if (!answer.notLegal.length && !unknown) {
          content.append(line('Scryfall counts every card in the deck as legal in %f.'.replace('%f', name)));
        } else if (answer.notLegal.length) {
          content.append(line('Scryfall counts these cards as not legal in %f:'.replace('%f', name)));
          content.append(cardList(answer.notLegal));
        }
        // Restricted is legal, as one copy: said apart from the refusals, not among them.
        if (restricted.length) {
          content.append(line('Restricted in %f, legal as a single copy:'.replace('%f', name)));
          content.append(cardList(restricted));
        }
        if (unknown) {
          content.append(line('Scryfall said nothing about %s cards; that is not the same as “legal”.'.replace('%s', String(unknown))));
        }
        // Always last, and never omitted: it is the half of the answer a list of card
        // names cannot give.
        content.append(line(format === 'commander'
          ? 'Only each card’s legality on its own was checked. The commander’s colour identity, the hundred-card limit and the one-copy rule for cards marked “Commander only” were not.'
          : 'Only each card’s legality on its own was checked. Deck size, the number of copies and the sideboard were not.'));
      } catch {
        if (chosen === format) content.replaceChildren(line('Could not check legality.'));
      }
    }
    picker.addEventListener('change', () => { chosen = picker.value || chosen; check(); });
    button.addEventListener('click', () => { dialog.showModal(); check(); });
    placeDeckButton(button);
  }

  // What the deck does, by Tagger oracle tag: how many of its cards ramp, draw, remove,
  // wipe the board… and which ones. The tags are the community's, from Scryfall Tagger;
  // the list of which to count is the reader's, with a short default.
  const DEFAULT_DECK_TAGS = ['ramp', 'draw', 'removal', 'sweeper', 'counterspell', 'tutor',
    'recursion', 'sacrifice-outlet', 'graveyard-hate', 'lifegain', 'burn', 'discard', 'mill'];
  const deckTagList = () => {
    const own = String(settings.deckTagList || '').toLowerCase().split(/[\s,]+/)
      .filter(tag => /^[a-z0-9-]{1,60}$/.test(tag));
    return [...new Set(own.length ? own : DEFAULT_DECK_TAGS)].slice(0, 40);
  };

  function initDeckTags() {
    const entries = deckEntries();
    if (!entries.length || !document.querySelector('#main .sidebar, #main .deck-list')) return;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'button-n stk-deck-tags-button';
    button.textContent = 'Tags in this deck';
    const dialog = document.createElement('dialog');
    dialog.id = 'stk-deck-tags';
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'button-n';
    close.textContent = 'Close';
    close.addEventListener('click', () => dialog.close());
    const title = document.createElement('h2');
    title.textContent = 'What this deck does, by tag';
    const content = document.createElement('div');
    content.className = 'stk-deck-tags-result';
    dialog.append(title, close, content);
    document.body.append(dialog);
    let pending;
    button.addEventListener('click', async () => {
      dialog.showModal();
      if (!pending) {
        content.textContent = 'Reading tags…';
        pending = request({ type: 'deckTags', entries, tags: deckTagList() })
          .catch(error => { pending = null; throw error; });
      }
      try {
        const answer = await pending;
        content.replaceChildren();
        const list = document.createElement('ul');
        list.className = 'stk-deck-tags-list';
        for (const row of answer.tags) {
          if (!row.known) continue;
          const item = document.createElement('li');
          const details = document.createElement('details');
          const summary = document.createElement('summary');
          const count = document.createElement('span');
          count.className = 'stk-deck-tags-count';
          count.textContent = String(row.cards.length);
          const tag = document.createElement('a');
          tag.href = 'https://scryfall.com/search?q=' + encodeURIComponent('otag:' + row.tag);
          tag.target = '_blank';
          tag.rel = 'noopener noreferrer';
          tag.textContent = row.tag;
          tag.title = 'Every card Tagger marks ' + row.tag;
          summary.append(count, ' ', tag);
          details.append(summary);
          if (row.cards.length) {
            const cards = document.createElement('ul');
            for (const card of row.cards) {
              const li = document.createElement('li');
              const link = document.createElement('a');
              link.href = card.uri;
              link.target = '_blank';
              link.rel = 'noopener noreferrer';
              link.textContent = card.name;
              li.append(link);
              cards.append(li);
            }
            details.append(cards);
          } else {
            item.classList.add('stk-deck-tags-none');
          }
          item.append(details);
          list.append(item);
        }
        content.append(list);
        const note = document.createElement('p');
        note.className = 'stk-legality-note';
        const unknown = answer.tags.filter(row => !row.known).map(row => row.tag);
        note.textContent = `${answer.checked} different cards read. Tags are Scryfall Tagger's, from the copy this extension keeps; a card can carry several, so the counts overlap.` +
          (unknown.length ? ` Not Tagger tags, so not counted: ${unknown.join(', ')}.` : '');
        content.append(note);
      } catch {
        content.replaceChildren(document.createTextNode('Could not read the tags.'));
      }
    });
    placeDeckButton(button);
  }

  self.STK_CONTENT.on("deckTags", () => initDeckTags());
  self.STK_CONTENT.on("deckTokens", () => initDeckTokens());
  self.STK_CONTENT.on("deckLegality", () => initDeckLegality());
  self.STK_CONTENT.on("stackedDeckCards", () => initStackedDeckCards());
  self.STK_CONTENT.on("deckPriceOption", () => initDeckPriceOption());
})();
