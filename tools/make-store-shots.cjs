// Re-takes the five store screenshots and the README's picture of the settings page.
//
// Slots 3 to 5 are three tabs of the settings page, each photographed at the store's own
// 1280x800 from the real page with the real stylesheet and the real script. They used to be
// cut from one tall capture of the whole page; since the page became tabs there is no whole
// page to capture, and a tab at window size is what a reader actually sees.
//
// The capture is in English, and it has to be. The settings page picks its language from
// storage or from the browser, so a machine set to Russian produced Russian screenshots
// for an English listing and an English README — a page in a language nobody chose. The
// language is stored rather than guessed, because there is no other way to ask for it.
//
// The first two store slots are not the settings page: they are scryfall.com as the reader
// sees it with the extension loaded — a card page, and a search page with the clipboard
// open — taken in Chrome for Testing, which still loads an unpacked extension (`npm run cft`).
// They are viewport captures at the store's own 1280x800, so nothing is cropped, scaled or
// drawn over: the page as the browser drew it, card and copyright line included.
//
//   node tools/make-store-shots.cjs
const fs = require('node:fs');
const path = require('node:path');
const { ROOT, copyPage, Session, sizeOf } = require('./shots/render.cjs');

const STORE = path.join(ROOT, 'store-assets');
const WORK = path.join(ROOT, 'dist', 'store-shots');
const LANGUAGE = 'en';
const STORE_W = 1280;
const STORE_H = 800;

// The three settings slots: which tab, and what is pressed on it first. Everything is pressed
// rather than set by hand, because `checked = false` on its own draws the box empty and leaves
// the stored value and the row's dimming as they were — a state the page cannot be in.
const SETTINGS_SHOTS = [
  // The card page tab with the tag kinds opened under their arrow: the expander rows, the "?"
  // beside each name, and one opened panel.
  { file: '03-settings-01-of-03.png', tab: 'tabbtn-card', press: ['tagsToggle'] },
  // Prices and platforms with Arena switched off and Magic Online's Prints table place off:
  // a capture of the defaults shows neither of the two states the table has to cope with.
  { file: '04-settings-02-of-03.png', tab: 'tabbtn-visibility', untick: ['showArena', 'showMtgo-prints'] },
  // The deck editor tab with the module on (stored, below), so its three tools are on show.
  { file: '05-settings-03-of-03.png', tab: 'tabbtn-deck-editor' }
];

async function main() {
  fs.mkdirSync(STORE, { recursive: true });
  const page = copyPage(
    path.join(ROOT, 'src', 'ui', 'options.html'),
    path.join(WORK, 'options.html'),
    { storage: { settingsLanguage: LANGUAGE, deckEditorTools: true } }
  );

  const session = new Session();
  try {
    await session.open();
    for (const shot of SETTINGS_SHOTS) {
      await session.open_(page, { width: STORE_W, height: STORE_H });
      await session.evaluate(`(() => {
        const click = id => {
          const el = document.getElementById(id);
          if (!el) throw new Error('no such control on the page: ' + id);
          el.click();
        };
        click(${JSON.stringify(shot.tab)});
        for (const id of ${JSON.stringify(shot.untick || [])}) {
          const box = document.getElementById(id);
          if (!box) throw new Error('no such box on the page: ' + id);
          box.checked = false;
          box.dispatchEvent(new Event('change', { bubbles: true }));
        }
        ${JSON.stringify(shot.press || [])}.forEach(click);
        scrollTo(0, 0);
        return true;
      })()`);
      // Every box transitions its background over 150ms; a capture on the next round trip
      // catches them mid-fade, a picture of neither state.
      await new Promise(resolve => setTimeout(resolve, 500));
      const out = path.join(STORE, shot.file);
      await session.shoot(out, { width: STORE_W, height: STORE_H });
      const size = sizeOf(out);
      if (size.width !== STORE_W || size.height !== STORE_H) throw new Error(shot.file + ' is ' + size.width + 'x' + size.height);
      console.log('settings: ' + shot.file + '  ' + size.width + ' x ' + size.height);
    }

    // And one picture for the project page, at the height a window is: the card page tab, the
    // one a reader opens first. A new filename was chosen for it once because a repository page
    // caches an image by its path; it stays the same file now.
    await session.open_(page, { width: STORE_W, height: 1080 });
    await session.evaluate("(() => { document.getElementById('tabbtn-card').click(); scrollTo(0, 0); return true; })()");
    await new Promise(resolve => setTimeout(resolve, 500));
    const readme = path.join(STORE, 'readme-settings.png');
    await session.shoot(readme, { clip: { x: 0, y: 0, width: STORE_W, height: 1080, scale: 1 } });
    console.log('readme: ' + sizeOf(readme).width + ' x ' + sizeOf(readme).height +
      '  (' + Math.round(fs.statSync(readme).size / 1024) + ' KB)');
  } finally {
    session.close();
  }

  await liveShots();
}

const CARD = 'https://scryfall.com/card/dsc/114/counterspell';
const SEARCH = 'https://scryfall.com/search?q=' + encodeURIComponent('!"Counterspell" or !"Brainstorm" or !"Ponder"') + '&unique=cards';

async function waitFor(session, expression, what) {
  for (let attempt = 0; attempt < 150; attempt++) {
    // A page that is still replacing its own document throws "context destroyed" for a
    // moment; that is a page not ready yet, not a failure.
    if (await session.evaluate(expression).catch(() => false)) return;
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  throw new Error('waited 30 s for ' + what + ' on the live page');
}

async function liveShots() {
  const session = new Session({ extension: path.resolve(ROOT) });
  try {
    await session.open();
    await session.go('https://scryfall.com/', { width: STORE_W, height: STORE_H, settle: 1500 });
    await session.inExtension('chrome.storage.local.clear().then(() => chrome.storage.local.set(' +
      JSON.stringify({ settingsLanguage: LANGUAGE, clipboard: true }) + ')).then(() => true)');

    // 1. A card page: the prints with their finishes, the tag tables, the extra formats.
    await session.go(CARD, { width: STORE_W, height: STORE_H, settle: 2000 });
    await waitFor(session, "document.querySelectorAll('#stk-tags .prints-table tbody tr').length >= 3", 'the tag tables');
    await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1, y: 1 });
    await new Promise(resolve => setTimeout(resolve, 500));
    await session.shoot(path.join(STORE, '01-card-page.png'), { width: STORE_W, height: STORE_H });

    // 2. A search page of three cards — one row, so the clipboard list in the corner sits on
    // the page and over no card (section 7 of the store listing) — the three put into the clipboard with their own add buttons and
    // the list opened with its own button.
    await session.go(SEARCH, { width: STORE_W, height: STORE_H, settle: 2000 });
    await waitFor(session, "document.querySelectorAll('.card-grid-item .stk-add').length >= 3", 'the add buttons');
    await session.evaluate("(() => { [...document.querySelectorAll('.card-grid-item .stk-add')].slice(0, 3).forEach(b => b.click()); return true; })()");
    await waitFor(session, "document.querySelectorAll('#scryfall-toolkit-clipboard .stk-list-row').length >= 3", 'three clipboard rows');
    await session.evaluate("(() => { const list = document.querySelector('#scryfall-toolkit-clipboard .stk-list');" +
      " if (list.hidden) document.querySelector('#scryfall-toolkit-clipboard .stk-icon-clip').click(); return true; })()");
    await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1, y: 1 });
    await new Promise(resolve => setTimeout(resolve, 600));
    await session.shoot(path.join(STORE, '02-search-clipboard.png'), { width: STORE_W, height: STORE_H });

    for (const file of ['01-card-page.png', '02-search-clipboard.png']) {
      const size = sizeOf(path.join(STORE, file));
      if (size.width !== STORE_W || size.height !== STORE_H) throw new Error(file + ' is ' + size.width + 'x' + size.height);
      console.log('live: ' + file + '  ' + size.width + ' x ' + size.height);
    }
  } finally {
    session.close();
  }
}

main().catch(error => { console.error(error.message || error); process.exit(1); });