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
// Share the Scryfall clipboard on Tagger without changing Tagger's own tagging UI.
(async () => {
  const settings = await chrome.storage.local.get({ clipboard: true, cards: [], exportFormat: 'moxfield' });
  // The controls this adds to Tagger are English, and only English — see the note in
  // src/card-page/core.js. The settings page keeps its language; the site does not.
  if (!settings.clipboard || document.getElementById('scryfall-toolkit-clipboard')) return;
  let cards = Array.isArray(settings.cards) ? settings.cards : [];
  const root = document.createElement('aside');
  root.id = 'scryfall-toolkit-clipboard';
  root.setAttribute('aria-label', 'Card clipboard');
  const toolbar = document.createElement('div');
  toolbar.className = 'stk-toolbar';
  const list = document.createElement('div');
  list.className = 'stk-list';
  list.hidden = true;
  const iconButton = (icon, label, click) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `stk-icon-button stk-icon-${icon}`;
    button.title = label;
    button.setAttribute('aria-label', label);
    const image = document.createElement('img');
    image.src = chrome.runtime.getURL(`assets/icons/${icon}.svg`);
    image.alt = '';
    button.append(image);
    button.addEventListener('click', click);
    return button;
  };
  const badge = document.createElement('span');
  // The same rules the card page uses, loaded from the same file. These two held one
  // clipboard between them and each had its own copy of the formatting, and they had
  // already drifted: this one ignored `forceSet` and the other honoured it, so a list
  // built on one site and copied on the other came out differently depending on which
  // way round you did it.
  const { entryKey, formatCard, clipboardText, FORMATS, otherFormat } = window.STK_CLIPBOARD_FORMAT;
  const formatLabel = format => {
    const entry = FORMATS[format] || FORMATS.names;
    return entry.en;
  };
  badge.className = 'stk-count';
  badge.setAttribute('aria-hidden', 'true');
  const open = iconButton('clip', 'Show card list', () => { list.hidden = !list.hidden; });
  open.append(badge);
  const writeClipboard = async (format, control, restLabel) => {
    const value = clipboardText(cards, format);
    try {
      await navigator.clipboard.writeText(value);
      control.title = 'Copied';
      control.classList.add('stk-copied');
    } catch { control.title = 'Copy failed'; }
    setTimeout(() => { control.title = restLabel; control.classList.remove('stk-copied'); }, 1000);
  };
  // Same shape as the Scryfall clipboard: the settings' format by default, and the
  // other format in a small menu revealed above the copy button on hover. Whichever one
  // the menu names is decided by the setting, not written into the page, so the two
  // buttons cannot end up doing the same thing.
  const wrap = document.createElement('span');
  wrap.className = 'stk-copy-wrap';
  const menu = document.createElement('span');
  menu.className = 'stk-copy-menu';
  menu.hidden = true;
  const plain = document.createElement('button');
  plain.type = 'button';
  plain.className = 'stk-copy-plain';
  menu.append(plain);
  const copy = iconButton('duplicate', 'Copy cards', async () => {
    const { exportFormat } = await chrome.storage.local.get({ exportFormat: 'moxfield' });
    await writeClipboard(exportFormat, copy, 'Copy cards');
  });
  let shownFormat = null;
  const paintMenu = format => {
    if (shownFormat === format) return;
    shownFormat = format;
    plain.textContent = formatLabel(otherFormat(format));
    plain.title = `Copy in the format ${formatLabel(otherFormat(format))}`;
  };
  paintMenu('moxfield');
  plain.addEventListener('click', async () => {
    const { exportFormat } = await chrome.storage.local.get({ exportFormat: 'moxfield' });
    menu.hidden = true;
    const other = otherFormat(exportFormat);
    await writeClipboard(other, plain, formatLabel(other));
  });
  chrome.storage.onChanged.addListener(changes => {
    if (changes.exportFormat) paintMenu(changes.exportFormat.newValue);
  });
  wrap.append(menu, copy);
  let hideMenuTimer;
  // Repaint from the setting when the menu appears, not only when a change event
  // arrives: the item names the format the main button is not using, and a stale label
  // points the reader at the format they already have.
  const showMenu = () => {
    clearTimeout(hideMenuTimer);
    chrome.storage.local.get({ exportFormat: 'moxfield' }).then(({ exportFormat }) => {
      paintMenu(exportFormat);
      menu.hidden = false;
    });
  };
  const scheduleHideMenu = () => {
    clearTimeout(hideMenuTimer);
    hideMenuTimer = setTimeout(() => { menu.hidden = true; }, 200);
  };
  for (const type of ['mouseenter', 'focusin']) wrap.addEventListener(type, showMenu);
  for (const type of ['mouseleave', 'focusout']) wrap.addEventListener(type, scheduleHideMenu);
  menu.addEventListener('mouseenter', showMenu);
  const clear = iconButton('trash', 'Clear card clipboard', async () => {
    if (!cards.length || !confirm('Clear the card clipboard?')) return;
    cards = [];
    await persist();
  });
  toolbar.append(wrap, clear, open);
  root.append(toolbar, list);
  (document.body || document.documentElement).append(root);

  async function persist() {
    await chrome.storage.local.set({ cards });
    render();
    scan();
  }
  function render() {
    badge.textContent = String(cards.length);
    badge.hidden = !cards.length;
    open.setAttribute('aria-label', `${'Show card list'} (${cards.length})`);
    list.replaceChildren();
    if (!cards.length) {
      const empty = document.createElement('p');
      empty.textContent = 'List is empty';
      list.append(empty);
      return;
    }
    for (const card of cards) {
      const row = document.createElement('div');
      row.className = 'stk-list-row';
      const link = document.createElement('a');
      link.href = /^https:\/\/(?:www\.)?scryfall\.com\/card\//.test(card.url) ? card.url : '#';
      link.textContent = card.name;
      const copyCard = iconButton('duplicate', `${'Copy card'} ${card.name}`, async () => {
        const { exportFormat } = await chrome.storage.local.get({ exportFormat: 'moxfield' });
        try { await navigator.clipboard.writeText(formatCard(card, exportFormat)); copyCard.title = 'Copied'; copyCard.classList.add('stk-copied'); }
        catch { copyCard.title = 'Copy failed'; }
        setTimeout(() => { copyCard.title = `${'Copy card'} ${card.name}`; copyCard.classList.remove('stk-copied'); }, 1000);
      });
      copyCard.classList.add('stk-copy-card');
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = '×';
      remove.setAttribute('aria-label', `${'Remove'} ${card.name}`);
      remove.addEventListener('click', async () => {
        // By printing, as everywhere else: two printings of one card are two entries.
        const key = entryKey(card);
        cards = cards.filter(c => entryKey(c) !== key);
        await persist();
      });
      row.append(link);
      if (card.set && card.number) {
        const set = document.createElement('span');
        set.className = 'stk-list-set';
        set.textContent = `(${card.set.toUpperCase()}) ${card.number}`;
        row.append(set);
      }
      row.append(copyCard, remove);
      list.append(row);
    }
  }
  function scan() {
    const match = location.pathname.match(/^\/card\/([^/]+)\/([^/]+)/);
    const detail = match && document.querySelector('main .card-layout .card-image,main .card-image');
    const targets = detail ? [detail] : [...document.querySelectorAll('main .card-grid-item:has(>a.card[href^="/card/"])')];
    for (const target of targets) {
      const cardLink = detail ? location.href : target.querySelector(':scope > a.card[href^="/card/"]')?.href;
      const parts = new URL(cardLink, location.href).pathname.match(/^\/card\/([^/]+)\/([^/]+)/);
      if (!parts) continue;
      const name = detail
        ? [...(document.querySelector('main h1')?.childNodes || [])].find(node => node.nodeType === 3 && node.textContent.trim())?.textContent.trim()
        : target.querySelector(':scope > a.card img[alt]')?.alt.trim();
      if (!name) continue;
      const canonical = `https://scryfall.com/card/${encodeURIComponent(parts[1])}/${encodeURIComponent(decodeURIComponent(parts[2]))}`;
      const set = parts[1];
      const number = decodeURIComponent(parts[2]);
      // Selection is keyed by printing, not by name, for the same reason as on Scryfall
      // itself: a Tagger list holds printings, and one name can be in it more than once.
      // Matching on the name made one + tick all of them and made a second one remove
      // the first.
      const key = entryKey({ set, number });
      const existing = target.querySelector(':scope > .stk-add');
      if (existing && existing.dataset.url !== canonical) existing.remove();
      let add = target.querySelector(':scope > .stk-add');
      if (!add) {
        add = document.createElement('button');
        add.type = 'button';
        add.className = 'stk-add';
        add.dataset.url = canonical;
        add.addEventListener('click', async () => {
          const index = cards.findIndex(c => entryKey(c) === key);
          if (index >= 0) cards.splice(index, 1);
          else cards.push({ name, url: canonical, set, number });
          await persist();
        });
        target.append(add);
      }
      const selected = cards.some(c => entryKey(c) === key);
      if (add.textContent !== (selected ? '✓' : '+')) add.textContent = selected ? '✓' : '+';
      add.classList.toggle('stk-selected', selected);
      add.setAttribute('aria-label', `${selected ? 'Remove' : 'Add'} ${name}`);
    }
  }
  render();
  scan();
  let scheduled = false;
  new MutationObserver(mutations => {
    // Tagger mounts the card, image and heading in separate Vue updates. A
    // mutation on the heading can be a text-node addition, not characterData.
    if (!mutations.some(m => m.type === 'childList' || m.type === 'characterData' ||
      m.type === 'attributes' && m.target.matches?.('main .card-image img,main a.card'))) return;
    if (scheduled) return;
    scheduled = true;
    setTimeout(() => { scheduled = false; scan(); }, 100);
  }).observe(document.body, {childList: true, characterData: true, attributes: true, attributeFilter: ['href','src'], subtree: true});
  chrome.storage.onChanged.addListener(changes => {
    if (changes.cards && Array.isArray(changes.cards.newValue)) {
      cards = changes.cards.newValue;
      render();
      scan();
    }
  });
})();
