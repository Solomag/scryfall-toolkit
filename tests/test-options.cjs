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
'use strict';
// options.js tests: format list rendering, visibility, keyboard and drag
// reorder, setting persistence and language switching.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { listZip } = require('../tools/zip.cjs');
const {
  assert, assertEqual, summary, createPage, click, keyDown, fireEvent,
  dataTransferObject, ROOT
} = require('./testlib.cjs');

const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');

const REQUIRED_IDS = [
  'status', 'formatList', 'openOptions', 'cardtraderToken', 'tokenStatus',
  'cardtraderTokenLabel', 'saveToken', 'removeToken', 'settingsLanguage',
  'usageColorMetric', 'usageCountThresholds',
  'usagePercentThresholds', 'usageMediumDecks', 'usageHighDecks',
  'usageMediumPercent', 'usageHighPercent', 'saltMediumThreshold',
  'saltHighThreshold', 'clipboard', 'printAddButtons', 'darkTheme',
  'tags', 'cardTags', 'artTags', 'relationships', 'finishBadges',
  'cardtraderPrices', 'edhrecUsage',
  'edhrecSalt', 'showSaltScale', 'edhrecUsageDisplay',
  'legalities', 'exportFormat', 'taggerSearchLinks', 'cardSearchLinks',
  'deckNoPrices', 'stackedDeckCards', 'deckLegality',
  'deckCleanUpImprover', 'cleanUpLandsInSingleton', 'sortEntriesPrimary',
  'insertSortingHeadings', 'edhrecSuggestions', 'deckSearch',
  'deckModuleStatus', 'deckbuilderGroup', 'diagnosticsGroup', 'diagnosticsToggle',
  'diagnosticsPanel', 'edhrecSuggestPermission', 'edhrecPermissionText',
  'grantEdhrecSuggest', 'deckCleanUpToggle', 'deckCleanUpPanel',
  // The platforms table is written by options.js, so the page holds only its head, its body and
  // the price container. Every control in this section is drawn at run time from
  // STK_SET_FILTERS.PLATFORM_NAMES, its AREAS and its PRICE_GROUPS.
  'visibilityGroup', 'platformHead', 'platformBody', 'priceList', 'shotNotes',
  'setCaster', 'setTokens',
  // Additional info: a row per feature, and one panel per disclosure. The ids are here because
  // the page holds the panels in its own markup — unlike the platforms table, there is nothing
  // in the model that could draw them — and a panel whose id a button names but the page does
  // not have is a button that does nothing.
  'cardtraderRow', 'cardtraderMain', 'cardtraderToggle', 'cardtraderPanel',
  'cardtraderTokenRow', 'cardtraderTokenActions', 'replaceToken',
  'edhrecUsageToggle', 'edhrecUsagePanel', 'edhrecSaltToggle', 'edhrecSaltPanel',
  'resetUsage', 'resetSalt',
  // The permission chips: one per feature that takes an optional host, so a missing host is
  // a click on the feature's own row rather than a status line at the bottom of the page.
  'edhrecUsagePermission', 'edhrecUsagePermissionText', 'grantEdhrecUsage',
  'edhrecSaltPermission', 'edhrecSaltPermissionText', 'grantEdhrecSalt',
  'cardtraderPermission', 'cardtraderPermissionText', 'grantCardtrader'
];

// The old flat keys are gone from the page, and this is what says so.
//
// They are not only gone from the markup: a control that still wrote one of them would
// look identical to the new one and quietly stop hiding anything, because nothing reads
// those keys any more. That is the exact failure of 1.1.1, where a setting was left
// drawing next to code that had stopped asking it anything.
const REMOVED_IDS = [
  'hideCasterIndicator', 'hideDigitalSets', 'hideNonTournamentSets', 'hideOversizedSets',
  'hideForeignBlackBorder', 'hideNonEnglishPrints', 'onlyCardmarket', 'deckTokens',
  'setFiltersEnabled', 'setsGroup', 'setPlatformsAll', 'setPlatformsPaper',
  'setPlatformsArena', 'setPlatformsMtgo', 'setNonTournament', 'setOversized',
  'setForeignOnly', 'setForeignBlackBorder', 'setForeignBlackBorderList',
  'setNonEnglish', 'setNonEnglishList', 'setPlatformsGroup',
  // The containers this section used before the rework, and the legend that told a reader which
  // way round its four switches ran. The prices are two rows of boxes now rather than a
  // vertical list, so the list it was built by is gone with it.
  'setPrices', 'platformList',
  // And the controls the two simplifications removed. They are named here rather than left
  // out of the list: an id that is gone from the page by accident and gone on purpose look
  // the same to a reader, and only one of them is a decision.
  'paperDetails', 'showNonTournament', 'showOversized', 'showNoEnglishSets',
  'showBorderFamilies', 'setBorderFamiliesList', 'showAncillary', 'ancillaryHint',
  'nonEnglishMode', 'nonEnglishHint', 'paperPanel', 'filterAreasGroup',
  // And the two features that were cut, with the container that had nothing left to hold once
  // they were gone. Named here rather than left out of the list: an id that is gone from the
  // page by accident and gone on purpose look the same to a reader, and only one is a decision.
  'cardNicknames', 'edhrecLink', 'extraSettingsToggle', 'extraSettingsPanel',
  // And the experimental card that went as a whole: the grouped prints table, the fold line
  // and the full-page link it configured, the same-tab link, and the second language setting.
  // They are named here rather than left out: a control that is gone by accident and one that
  // is gone by decision look the same to a reader, and only one of them is a decision.
  'printGrouping', 'printFoldGroups', 'printFullPageLink', 'printPageSameTab', 'siteLanguage',
  // The EUR source dropdown and the shield that covered it while the EUR box was clear. CardTrader
  // is a column of its own now, with a box in the price group like USD and TIX, so the dropdown
  // that chose between the two — and the hint that told a reader why it was blocked — are gone.
  'euroPriceSources', 'euroSourceShield', 'euroSourceHint',
  // And the currency dropdown. CardTrader answers in the account's own currency and their API has
  // no parameter for another, so the control promised a choice that could not be honoured.
  'cardtraderCurrency'
];

// What the archive ships is not the same as what the working tree holds, so the
// notices are checked against the file list the extension is actually packaged
function licenceAndPrivacyTest() {
  console.log('licensing: MPL-2.0 covers our code and nothing else');
  const licence = read('LICENSE');
  assert(licence.startsWith('Mozilla Public License Version 2.0'),
    'LICENSE holds the full official MPL-2.0 text');
  for (const clause of [
    '1. Definitions', '3.1. Distribution of Source Form', '3.2. Distribution of Executable Form',
    '10.2. Effect of New Versions', 'Exhibit A', 'Exhibit B',
    'https://mozilla.org/MPL/2.0/'
  ]) assert(licence.includes(clause), `the MPL text keeps "${clause}"`);
  assert(/"as is"/.test(licence) && /merchantable/.test(licence),
    'the MPL warranty disclaimer is present, in the wording Mozilla publishes');

  // Every file the project wrote carries the notice; no file copied from another
  // project does, because re-licensing someone else's MIT work would be wrong.
  const ours = [
    'src/background/worker.js', 'src/card-page/core.js', 'src/card-page/clipboard.js', 'src/card-page/tags.js',
    'src/card-page/legalities.js', 'src/card-page/prints.js', 'src/card-page/edhrec.js', 'src/card-page/prices.js',
    'src/card-page/sets.js', 'src/card-page/card.js', 'src/card-page/deck-lists.js', 'src/styles/content.css',
    'src/core/theme.js',
    'src/styles/theme/01-card-page.css', 'src/styles/theme/02-shared-pages.css', 'src/styles/theme/03-account-and-marketing.css', 'src/styles/theme/04-surfaces.css', 'src/styles/theme/05-tagger.css', 'src/styles/theme/06-shared-surfaces.css', 'src/styles/theme/07-our-own-ui.css',
    'src/ui/options.js', 'src/ui/options.css', 'src/ui/options.html', 'src/core/i18n.js', 'src/core/tag-icons.js',
    'src/card-page/tagger-clipboard.js', 'src/core/format-catalog.js', 'src/core/format-overrides.js',
    'assets/data/set-platforms.js', 'tests/testlib.cjs', 'tests/test-preview.cjs', 'tests/test-background.cjs',
    'tests/test-options.cjs', 'tests/test-theme.cjs', 'tests/test-tagger.cjs', 'package-extension.cjs',
    'tools/render-icons.cjs'
  ];
  for (const file of ours) {
    const text = read(file);
    assert(text.includes('subject to the terms of the Mozilla Public'),
      `${file} carries the MPL-2.0 notice`);
    assert(text.includes('https://mozilla.org/MPL/2.0/'),
      `${file} points at the MPL text`);
    assert(text.includes('Scryfall Toolkit. Copyright (c) 2026 Scryfall Toolkit contributors'),
      `${file} names its copyright holder`);
  }
  const thirdParty = [
    'assets/data/oracle-tags.txt', 'assets/data/illustration-tags-1.txt', 'assets/data/illustration-tags-2.txt'
  ];
  for (const file of thirdParty) {
    assert(!read(file).includes('Mozilla Public License'),
      `${file} keeps its own MIT notice and is not re-licensed`);
  }
  // JSON cannot hold a comment, so those two are covered by the list in the README
  // and must not silently fall out of it.
  const readme = read('README.md');
  for (const file of ['manifest.json', 'package.json']) {
    assert(readme.includes(file), `the README's licence list names ${file}`);
  }
  assert(readme.includes('MPL-2.0'), 'the README states the project licence');
  // The model is ours and ships, so it is named where the other files of ours are.
  // It was missing from this list while it was only read by the card page, and a list
  // that a new file has to be added to by hand is a list that will be missed.
  for (const file of ['src/core/set-filters.js', 'src/core/clipboard-format.js']) {
    assert(read(file).includes('subject to the terms of the Mozilla Public'),
      `${file} carries the MPL-2.0 notice`);
  }

  console.log('licensing: the honest status of the third-party marks');
  const notices = read('THIRD_PARTY_NOTICES.md');
  assert(/MPL-2\.0 notice does \*{0,2}not\*{0,2}\s+cover[\s\S]{0,160}icons\/cardtrader\.svg/.test(notices),
    'the notices say the MPL does not cover the CardTrader mark');
  // EDHREC's logo used to ship for the icon-and-link control. That control is gone and so is the
  // image, so the notices must no longer claim to ship it — a document naming a file that is not
  // in the build is as wrong as one that omits a file that is.
  assert(!/icons\/edhrec\.png/.test(notices) && !fs.existsSync(path.join(ROOT, 'assets/icons/edhrec.png')),
    'and do not name the EDHREC logo, which went with the control that showed it');
// The marks are shipped, on nominative use, by a recorded decision. So what the
  // notices have to say is the basis, and what they must not say is that a permission
  // exists. A notice that says "unresolved" beside a file we ship is a document
  // telling a reader we use something we have no right to use.
  for (const mark of ['assets/icons/cardtrader.svg']) {
    assert(notices.includes(mark), `the notices name ${mark}`);
  }
  assert(/have not asked for permission and\s+(?:have been granted|been given)\s+none/i.test(notices),
    'the notices say plainly that no permission was sought and none was granted');
  assert(!/permission (?:to redistribute it )?has been established\b/.test(notices),
    'and do not leave the old half-claim standing');
  assert(!/(licen[cs]ed|granted|permitted|cleared|approved) by (?:EDHREC|CardTrader)/i.test(notices),
    'and nowhere say a party granted or licensed the mark');
  assert(/to say whose data is (?:on screen|in the numbers)/i.test(notices) ||
         /naming the source of the numbers/i.test(notices) ||
         /to name the source of the numbers/i.test(notices),
    'and state the basis: the mark names whose data is on screen');
  assert(/This extension is independent of Scryfall, EDHREC and CardTrader/.test(notices),
    'the notices state independence from Scryfall, EDHREC and CardTrader');

  console.log('privacy: the policy describes the behaviour the code actually has');
  const privacy = read('PRIVACY.md');
  // The claims have to match the code, so each one is checked against the call sites.
  const background = read('src/background/worker.js');
  assert(background.includes('json.edhrec.com/pages/'),
    'the code really does call EDHREC');
  assert(/json\.edhrec\.com/.test(privacy) &&
    /card name or the commander name, as part of the URL/i.test(privacy),
    'the policy says EDHREC receives the card name');
  // Suggestions are the one feature that sends a deck rather than one card, so
  // the policy names the request and what it carries instead of a general
  // statement that would understate it.
  assert(/edhrec\.com\/api\/recs\//.test(privacy) && /the whole deck list/i.test(privacy),
    'and that EDHREC suggestions send the deck list, and say which request carries it');
  assert(background.includes('api.cardtrader.com'),
    'the code really does call CardTrader');
  assert(/Authorization/.test(background) && /Bearer/.test(background),
    'the token really is sent as a bearer token');
  assert(/Bearer/.test(privacy) && /only\s+to CardTrader/i.test(privacy),
    'the policy says the token goes only to CardTrader');
  assert(background.includes("credentials: 'omit'") || background.includes('credentials:"omit"') ||
    /credentials:\s*'omit'/.test(background),
    'the code omits cookies on API requests, so the policy can say so');
  for (const service of ['api.scryfall.com', 'tagger.scryfall.com']) {
    assert(privacy.includes(service), `the policy names ${service}`);
    assert(background.includes(service), `and the code really calls ${service}`);
  }
  // The bulk-data host is only reached through the URL Scryfall hands back, so the
  // code has no literal for it; the manifest is what grants it.
  const manifest = JSON.parse(read('manifest.json'));
  assert((manifest.host_permissions || []).some(host => host.includes('data.scryfall.io')),
    'the manifest grants the Scryfall bulk-data host the policy names');
  // EDHREC and CardTrader are optional features and so is their access: the
  // host is asked for when the switch goes on, not at install time.
  assert(!(manifest.host_permissions || []).some(host => host.includes('json.edhrec.com')),
    'the EDHREC host is not demanded at install');
  assert((manifest.optional_host_permissions || []).some(host => host.includes('json.edhrec.com')),
    'and is asked for when the EDHREC feature is turned on');
  assert(!(manifest.host_permissions || []).some(host => host.includes('api.cardtrader.com')),
    'the CardTrader host is not demanded at install');
  assert((manifest.optional_host_permissions || []).some(host => host.includes('api.cardtrader.com')),
    'and is asked for when the CardTrader feature is turned on');
  assert(!/analytics|telemetry|gtag|google-analytics|posthog|mixpanel|amplitude|sentry/i.test(
    [background, read('src/card-page/core.js'), read('src/card-page/prices.js'),
   read('src/ui/options.js'), read('src/core/theme.js'), read('src/card-page/tagger-clipboard.js')].join('\n')),
    'the code contains no analytics or telemetry');
  assert(privacy.includes('We have no server'), 'the policy says where data would go if it were collected');
  assert(/cardtraderToken/.test(privacy) || /personal access token/i.test(privacy),
    'the policy covers the user token');
  // The extension must not load code from anywhere but itself.
  const optionsHtml = read('src/ui/options.html');
  for (const tag of optionsHtml.matchAll(/<script[^>]*src="([^"]+)"/g)) {
    assert(!/^https?:/.test(tag[1]), `options.html loads only its own file: ${tag[1]}`);
  }
}

function iconArtworkTest() {
  console.log('artwork: the extension ships its own icons, drawn from source');
  const manifest = JSON.parse(read('manifest.json'));
  for (const size of ['16', '32', '48', '128']) {
    const file = manifest.icons && manifest.icons[size];
    assert(file, `manifest declares a ${size}px icon`);
    assert(fs.existsSync(path.join(ROOT, file)), `${file} exists`);
    const buf = fs.readFileSync(path.join(ROOT, file));
    assert(buf[0] === 0x89 && buf.slice(1, 4).toString('ascii') === 'PNG', `${file} is a PNG`);
    const width = buf.readUInt32BE(16);
    const height = buf.readUInt32BE(20);
    assertEqual([width, height], [Number(size), Number(size)], `${file} is exactly ${size} by ${size}`);
  }
  for (const size of ['16', '32', '48']) {
    const file = manifest.action.default_icon && manifest.action.default_icon[size];
    assert(file && fs.existsSync(path.join(ROOT, file)), `the toolbar button has a ${size}px icon`);
  }
  // The artwork is this project's own: the store requires an icon, and reaching for
  // a service's logo to fill the gap would be exactly the wrong thing.
  for (const size of ['16', '32', '48', '128']) {
    // Under assets/ with everything else that is not code. The pattern is anchored
    // so a renamed folder fails here rather than as a missing file in the archive.
    assert(/^assets\/icons\/icon\d+\.png$/.test(manifest.icons[size]),
      `the ${size}px icon is this project's own file, not a third-party logo`);
    assert(fs.existsSync(path.join(ROOT, manifest.icons[size])),
      `and ${manifest.icons[size]} is there`);
  }
  assert(fs.existsSync(path.join(ROOT, 'icons-src', 'scryfall-toolkit-icon.svg')),
    'the vector source of the artwork ships with the extension');
  const source = read('icons-src/scryfall-toolkit-icon.svg');
  assert(source.includes('<svg') && source.includes('viewBox="0 0 128 128"'),
    'the icon source is a real SVG the rasteriser reads');
  assert(/original artwork|no third-party mark/i.test(source),
    'the icon source states that the artwork is original');
  // The generator must still reproduce what is shipped, so a future edit cannot
  // leave the PNGs out of step with the source.
  const generator = read('tools/render-icons.cjs');
  for (const statement of ['Scryfall Toolkit', 'Mozilla Public', 'SHAPES', 'SUPERSAMPLE']) {
    assert(generator.includes(statement), `the icon generator names ${statement}`);
  }
  assert(/EDHREC|CardTrader|Cardmarket/.test(generator) === true,
    'the generator says out loud which marks it deliberately does not use');

  // Now make the guarantee the comment above claims. Re-run the generator into a
  // scratch folder and compare the bytes with what ships.
  //
  // Checking that the generator mentions some words is not the same thing, and it was
  // the only check there was: the comment promised the PNGs could not drift from the
  // source, and nothing tested it. A hand-touched PNG, or a geometry change committed
  // without re-running the tool, leaves the two describing different artwork while
  // every existing assertion stays green. The icons are the one thing in this project
  // nobody looks at until it is wrong.
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'stk-icons-'));
  try {
    execFileSync(process.execPath, [path.join(ROOT, 'tools', 'render-icons.cjs'), scratch, scratch],
      { stdio: 'ignore' });
    for (const size of ['16', '32', '48', '128']) {
      const shipped = fs.readFileSync(path.join(ROOT, 'assets', 'icons', `icon${size}.png`));
      const rebuilt = fs.readFileSync(path.join(scratch, `icon${size}.png`));
      assert(shipped.equals(rebuilt),
        `icon${size}.png is byte for byte what the generator produces from the source`);
    }
  } finally {
    // A scratch folder left behind is a scratch folder nobody will clean up.
    fs.rmSync(scratch, { recursive: true, force: true });
  }

  // The ground is Scryfall's darkest background, which is a colour value and not any
  // artwork of theirs. Said here so the next person editing the palette has to decide
  // to keep saying it rather than discovering the dependency from this file's palette.
  assert(/#16161d/.test(generator),
    'the generator says where the ground colour came from');

  // The mark has to be readable against its own ground, measured rather than looked at.
  //
  // These values were computed against the ground to clear 3:1 when they were chosen and
  // that promise was never checked.
  //
  // They are read out of the generator rather than written here, and that is the whole
  // trick. The first version of this check named the expected colours as literals in the
  // test, so it compared five constants with five constants, passed, and would have gone
  // on passing through any change to the palette - somebody could darken the bronze to
  // near the ground, regenerate the icons, and this test would still be measuring the
  // colours it had memorised. Six mutations were applied to the generator with the icons
  // regenerated each time and all six went through it.
  //
  // The numbers being asserted are the thing, so they come from the source. The rate
  // limits are read the same way for the same reason.
  const toLinear = value => {
    const channel = value / 255;
    return channel <= 0.03928 ? channel / 12.92 : Math.pow((channel + 0.055) / 1.055, 2.4);
  };
  const luminance = hex => {
    const n = parseInt(hex.slice(1), 16);
    return 0.2126 * toLinear((n >> 16) & 255)
      + 0.7152 * toLinear((n >> 8) & 255)
      + 0.0722 * toLinear(n & 255);
  };
  const contrast = (a, b) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  const named = constant => {
    const found = generator.match(new RegExp(`const ${constant} = '(#[0-9a-f]{6})';`, 'i'));
    assert(found, `the generator names ${constant} as a hex colour, so the palette can be read`);
    return found[1];
  };
  const ground = named('INK_GROUND');
  assert(luminance(ground) < 0.02, 'the ground is dark, which is what the mark was built for');
  // The comment at the top of the generator names the same colour in prose. A comment and
  // the constant beside it can drift apart silently, and a reader who trusts the comment
  // is then misled about where the colour came from - which is the one thing that comment
  // is for. So the two are checked against each other.
  const prose = generator.match(/ground is Scryfall's own darkest background, (#[0-9a-f]{6})/i);
  assert(prose, 'the generator says in prose which colour the ground is');
  assertEqual(prose[1], ground,
    'and the colour it names in prose is the one the artwork uses');

  // 3:1 is the bar, not 4.5: WCAG 1.4.11 asks 3:1 of a non-text part, and this is a
  // shape rather than text. The steel is held to 4.5 anyway because it is small, it is the
  // brightest thing in the mark, and it can afford to be pushed further.
  for (const constant of ['BRONZE', 'COPPER', 'WOOD']) {
    const colour = named(constant);
    const ratio = contrast(colour, ground);
    assert(ratio >= 3,
      `${constant} ${colour} reads against the ground ${ground} — ${ratio.toFixed(2)}:1, needs 3:1`);
  }
  for (const constant of ['STEEL', 'STEEL_DARK']) {
    const colour = named(constant);
    const ratio = contrast(colour, ground);
    assert(ratio >= 4.5,
      `${constant} ${colour} reads clearly against the ground — ${ratio.toFixed(2)}:1, needs 4.5:1`);
  }
}

// The 0.44.0 archive shipped options.html without options.css and options.js: the
// manifest names the page, but only the html itself was packaged, so the settings
// page arrived as bare markup with dead switches. The working tree always had the
// files, which is why checking the tree did not catch it. This builds the archive
function popupTest() {
  console.log('popup: compact controls, and the same settings as the full page');
  const manifest = JSON.parse(read('manifest.json'));
  assertEqual(manifest.action.default_popup, 'src/ui/popup.html',
    'the toolbar button opens the small popup, not the whole settings page');
  assert(!/\(Preview\)/.test(manifest.name),
    'the name does not call a released extension a preview');
  assert(manifest.homepage_url === 'https://github.com/Solomag/scryfall-toolkit',
    'the manifest links the source repository');

  // A page's references are relative to the page, so the page is src/ui/popup.html
  // and says "popup.css" where it is beside it and "../core/i18n.js" where it is
  // one folder up. What matters is where the reference lands, not how it is
  // written — so it is resolved rather than compared as text.
  const html = read('src/ui/popup.html');
  const pageDir = 'src/ui';
  const resolves = reference => path.posix.normalize(path.posix.join(pageDir, reference));
  const referenced = [];
  for (const m of html.matchAll(/(?:src|href)\s*=\s*"([^"]+)"/g)) referenced.push(m[1]);
  for (const file of ['popup.css', 'popup.js', '../core/i18n.js']) {
    assert(referenced.includes(file), `popup.html says ${file} directly`);
    assert(fs.existsSync(path.join(ROOT, resolves(file))), `which is ${resolves(file)}, and it exists`);
  }
  // Two folders up, because the page is src/ui/popup.html.
  assert(referenced.includes('../../assets/icons/icon32.png'),
    'and it points at the toolbar icon, two folders up');
  assert(fs.existsSync(path.join(ROOT, resolves('../../assets/icons/icon32.png'))),
    'which is assets/icons/icon32.png, and it exists');
  for (const id of ['darkTheme', 'tags', 'clipboard', 'edhrecUsage', 'openAll']) {
    assert(html.includes(`id="${id}"`), `the popup has a control for ${id}`);
  }
  assert(/Открыть все настройки/.test(html),
    'the popup offers the full settings page');

  const popup = read('src/ui/popup.js');
  const options = read('src/ui/options.js');
  // Whatever the popup writes, the full page must write too.
  for (const key of ['darkTheme', 'tags', 'clipboard', 'edhrecUsage']) {
    assert(popup.includes(`'${key}'`) || popup.includes(`"${key}"`),
      `the popup handles ${key}`);
    assert(options.includes(key),
      `the full settings page handles ${key} too, so the two cannot disagree`);
  }
  assert(/openOptionsPage\(\)/.test(popup),
    'the popup opens the real settings page rather than growing its own');

  // The settings page used to offer "open in a new tab" even when it was already
  // in one. Now that the popup is separate the page is always in a tab, and the
  // button hides itself instead of sitting there doing nothing.
  const page = read('src/ui/options.js');
  assert(/openOptions.*hidden\s*=\s*true|hidden\s*=\s*true.*openOptions/s.test(page),
    'the redundant "open in a new tab" button hides when the page is already in a tab');
  assert(/chrome\.tabs\.getCurrent/.test(page),
    'and it asks the browser where it is running before deciding');
}

// The popup is a view of the same settings as the full page, so it has to read them the same
// way. It read every missing key as `null`, and `Boolean(null)` is false, so on a fresh profile
// it showed Tags and CardClip switched off while both are on everywhere else — a view that
// invents its own defaults is a second answer to the same question.
async function popupDefaultsTest() {
  console.log('popup.js: the switches read the same defaults as the full page');
  const fresh = createPage({
    url: 'chrome-extension://scryfall-toolkit/popup.html',
    html: read('src/ui/popup.html'),
    state: {}
  });
  fresh.script('src/core/i18n.js');
  fresh.script('src/ui/popup.js');
  await tick();
  const q = id => fresh.document.getElementById(id);
  assertEqual([q('tags').checked, q('clipboard').checked], [true, true],
    'on a fresh profile the popup shows the features that are on by default as on');
  assertEqual(q('edhrecUsage').checked, false,
    'and the optional one as off');
  assertEqual(q('darkTheme').value, 'auto', 'and the theme as Auto');

  // An old boolean theme is read the way the full page reads it, not as Auto; and a feature the
  // reader actually turned off still shows as off.
  const older = createPage({
    url: 'chrome-extension://scryfall-toolkit/popup.html',
    html: read('src/ui/popup.html'),
    state: { darkTheme: true, tags: false }
  });
  older.script('src/core/i18n.js');
  older.script('src/ui/popup.js');
  await tick();
  assertEqual(older.document.getElementById('darkTheme').value, 'dark',
    'a stored boolean dark theme shows as Dark');
  assertEqual(older.document.getElementById('tags').checked, false,
    'and a feature the reader turned off shows as off');
}

// The settings language follows the browser. Russian, Belarusian and Ukrainian
// get the Russian interface; everything else gets English rather than a page
// that is neither.
// The choice and the outcome are different things and were being confused: the
// page showed the resolved language and saved it back, which turned Auto into a
// pinned language the first time anyone touched the select. This walks the whole
// chain rather than the pieces of it.
async function settingsLanguageChainTest() {
  console.log('settings: the language choice survives the round trip');
  const page = await loadOptions({ settingsLanguage: 'auto' });
  const select = page.document.getElementById('settingsLanguage');
  assertEqual(select.value, 'auto', 'storage: auto shows as auto');

  // Choosing Auto again must store Auto, not what it resolves to right now.
  select.value = 'auto';
  fireEvent(select, 'change');
  // The request resolves on the next turn even when it is granted at once.
  await tick();
  assertEqual(page.mock.state.settingsLanguage, 'auto', 'choosing Auto stores Auto');

  // A pinned choice stores the choice and speaks its language.
  select.value = 'ru';
  fireEvent(select, 'change');
  assertEqual(page.mock.state.settingsLanguage, 'ru', 'choosing Russian stores Russian');

  select.value = 'en';
  fireEvent(select, 'change');
  assertEqual(page.mock.state.settingsLanguage, 'en', 'choosing English stores English');

  // And a reload of a pinned choice shows the pin, not its outcome.
  const pinned = await loadOptions({ settingsLanguage: 'en' });
  assertEqual(pinned.document.getElementById('settingsLanguage').value, 'en',
    'a pinned choice is shown as pinned');
}


// Turning the CardTrader column on reaches api.cardtrader.com whether or not the
// buy-block switch is on. It used to save without asking for the host, so a user
// could end up with a setting that looked on and reached nothing. This walks the
// flow rather than checking that the domain appears in the manifest.

// The old test began with every platform checked, so it never reached the case
// that broke: one platform left, and the user takes it away.
//
// It stores `setPlatforms`, which is now read by the migration rather than written by
// the page: a reader whose old switch is in storage has not been to the card page yet,
// and the settings page is the one place they are looking. So the case is set up the
// way such a reader's storage looks, and the answer is checked in the new key.
async function lastPlatformTest() {
  console.log('settings: the old platform whitelist migrates, and turning the last one off is kept');
  const page = await loadOptions({ setPlatforms: ['mtgo'] });
  await groupReady(page);
  const { document, mock } = page;
  const F = page.context.STK_SET_FILTERS;
  const boxes = ['showPaper', 'showArena', 'showMtgo']
    .map(id => document.getElementById(id));

  assertEqual(boxes.map(box => box.checked), [false, false, true],
    'the old stored platform list is migrated into the only one shown');

  // The behaviour this test used to assert has been removed on purpose. There is no master
  // above these switches, so there is nothing to restore them and no state where the page
  // disagrees with storage: three boxes mean what they say.
  boxes[2].checked = false;
  fireEvent(boxes[2], 'change');
  await tick();
  assertEqual(F.PLATFORM_NAMES.filter(name =>
    mock.state.setFilters.platforms[name].show === true), [],
    'turning the last platform off is stored as that');
  assertEqual(F.PLATFORM_NAMES.every(name =>
    mock.state.setFilters.platforms[name].areas.prints === true), true,
    'and each of the three keeps its own places, so switching it back is not a reset');
  assertEqual(boxes.map(box => box.checked), [false, false, false],
    'and the page shows that, rather than drawing all three and keeping one in storage');
  assertEqual(mock.state.setPlatforms, ['mtgo'],
    'and the old key is left alone rather than written over the reader\'s choice');

  const again = await loadOptions({ setFilters: mock.state.setFilters, setFiltersMigrated: true });
  await groupReady(again);
  assertEqual(
    ['showPaper', 'showArena', 'showMtgo']
      .map(id => again.document.getElementById(id).checked),
    [false, false, false], 'and a reload does not bring a platform back on its own');
}

const tick = () => new Promise(resolve => setTimeout(resolve, 0));

async function optionalHostsTest() {
  console.log('settings: optional features ask for their host before saving');
  const page = await loadOptions({
    cardtraderPrices: false, cardtraderToken: 'ct-token-1',
    edhrecUsage: false, edhrecSalt: false
  });
  const { document, mock } = page;
  // The column's box is drawn by the price group's loop, so it is reached by the id that loop
  // gives it rather than by a storage key.
  const column = document.getElementById('price-cardtrader');

  // Turning the column off needs no host at all.
  column.checked = false;
  fireEvent(column, 'change');
  await tick();
  assertEqual(mock.permissions.grantedOrigins.length, 0,
    'turning the CardTrader column off asks for nothing');

  // Turning it on does. It is the same host the buy-block links need, because it is one product.
  column.checked = true;
  fireEvent(column, 'change');
  await tick();
  assertEqual(mock.permissions.grantedOrigins, ['https://api.cardtrader.com/*'],
    'the CardTrader column asks for the CardTrader host');
  assertEqual(mock.state.setFilters.prices.cardtrader, true, 'and the choice is saved once granted');

  // And the EDHREC switches ask for EDHREC.
  const usage = document.getElementById('edhrecUsage');
  usage.checked = true;
  fireEvent(usage, 'change');
  await tick();
  // The request resolves on the next turn even when it is granted at once.
  await tick();
  assert(mock.permissions.grantedOrigins.includes('https://json.edhrec.com/*'),
    'the EDHREC switch asks for the EDHREC host');

  // Refusing the permission must not leave a setting saved that cannot work.
  const second = await loadOptions({
    cardtraderPrices: false, cardtraderToken: 'ct-token-1', edhrecUsage: false
  });
  second.mock.permissions.deny = true;
  const refused = second.document.getElementById('price-cardtrader');
  refused.checked = true;
  fireEvent(refused, 'change');
  await tick();
  // The request resolves on the next turn even when it is granted at once.
  await tick();
  assertEqual(second.mock.state.setFilters?.prices?.cardtrader !== true, true,
    'a refused permission leaves the column off in storage');
  assertEqual(refused.checked, false, 'and the control goes back to it');
}


function settingsLanguageTest() {
  console.log('settings: the language follows the browser');
  const page = createPage({ url: 'https://scryfall.com/', html: '<!doctype html><html><body></body></html>', state: {} });
  page.script('src/core/i18n.js');
  const resolve = page.context.STK_I18N.resolveSettingsLanguage;
  const as = tags => {
    page.context.navigator.languages = tags;
    page.context.navigator.language = tags[0] || '';
    return resolve('auto');
  };

  for (const tag of ['ru', 'ru-RU', 'be', 'be-BY', 'uk', 'uk-UA']) {
    assertEqual(as([tag]), 'ru', `${tag} gets the Russian interface`);
  }
  for (const tag of ['en', 'en-US', 'de', 'de-DE', 'fr', 'ja', 'pt-BR', 'zh-CN', '']) {
    assertEqual(as([tag]), 'en', `${tag || '(empty)'} gets English`);
  }
  // A Russian browser with English pinned still gets English.
  assertEqual(as(['ru-RU']), 'ru', 'the browser language is used when nothing is pinned');
  page.context.navigator.languages = ['ru-RU'];
  assertEqual(resolve('en'), 'en', 'a pinned English stays English');
  assertEqual(resolve('ru'), 'ru', 'a pinned Russian stays Russian');
}

function htmlIdCheck() {
  console.log('options.html: element ids');
  const html = read('src/ui/options.html');
  for (const id of REQUIRED_IDS) {
    assert(html.includes(`id="${id}"`), `options.html has #${id}`);
  }
}

// Every Russian sentence the page shows must be in the dictionary.
//
// The English settings page is what a reviewer and a reader get, and a half-translated
// paragraph is worse than an untranslated one because it reads as a finished page. The
// page is written in Russian and translated by walking its text nodes afterwards, so the
// dictionary is the only thing standing between a new sentence and an English reader —
// and nothing about writing the sentence connects it to the dictionary.
//
// It happened while this was being built: a hint about how platforms are resolved was
// written with one wording and put into the dictionary with another. Every check was
// green, the store screenshots came out with that one paragraph in Russian, and it was
// only found by looking at the picture. A check over the page's own text catches it
// before anything is published.
function untranslatedTextTest() {
  console.log('options.html: every sentence on the page is in the dictionary');
  const html = read('src/ui/options.html');
  const i18n = read('src/core/i18n.js');
  // What a reader sees: the text of the page's own elements, minus the values of
  // attributes and minus anything inside a <script>, which is not shown.
  const visible = html
    .replace(/<script[\s\S]*?<\/script>/g, '')
    .replace(/<[^>]+>/g, '\n')
    .split('\n')
    .map(text => text.trim())
    // A bare option or value is a control's own word, and the ones that are not proper
    // nouns are short and covered by the test below anyway.
    .filter(text => text.length > 3);

  const missing = [];
  for (const text of new Set(visible)) {
    if (i18n.includes("'" + text.replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'")) continue;
    // Not in the dictionary as a whole phrase. Either it is already English — a label
    // that says "Paper" or "CardClip" and needs no translation — or it is a sentence
    // nobody put in, and the difference between those two is the whole question.
    missing.push(/[Ѐ-ӿ]/.test(text) ? text : null);
  }
  const untranslated = missing.filter(Boolean);
  assertEqual(untranslated, [],
    'no Russian sentence on the page is missing from the dictionary (already-English labels are fine)');
}

// The same question for the strings options.js creates at run time rather than the ones
// written into the markup: the labels of the category lists, which come from the model.
//
// These are the worst case of the same defect, because nothing in the markup mentions
// them at all. A model label that is not in the dictionary is a checkbox with an
// untranslatable name beside it.
function modelLabelsTest() {
  console.log('options.js: the labels the model supplies are in the dictionary');
  const i18n = read('src/core/i18n.js');
  const filters = read('src/core/set-filters.js');
  // Read the labels out of the source rather than out of a vm: the same reason the rate
  // limits and the icon colours are read this way. A `const` inside a script run in a
  // context is not reachable from the test, and the strings are the thing being
  // asserted.
  // `AREAS` is in this list because its three switches are written by options.js from the
  // table, so the page cannot be asked for a sentence it would then be found to be missing.
  // The check on the rendered page below would catch it anyway; this catches it earlier and
  // says which table is short.
  const labels = ['PRICE_KINDS', 'AREAS']
    .flatMap(table => {
      const block = new RegExp(`const ${table} = \\{[\\s\\S]*?\\n  \\};`).exec(filters);
      assert(block, `the model still declares ${table}, so the labels can be found in it`);
      return [...block[0].matchAll(/label: '([^']+)'/g)].map(match => match[1]);
    });
  // Seven rather than seventeen. The count is asserted as a floor and not a shape, because the
// number of labels is not the point — what the point is, is that a model label which is not
  // in the dictionary is a checkbox with an untranslatable name beside it, and that is
  // invisible in the markup.
  assert(labels.length >= 7, `the model's tables carry ${labels.length} labels to translate`);
  const untranslated = labels.filter(label => /[Ѐ-ӿ]/.test(label) && !i18n.includes("'" + label + "'"));
  assertEqual(untranslated, [],
    'every Russian label the model supplies is in the dictionary, so an English page is not half Russian');
}

function switchStyleTest() {
  console.log('options.css: checkboxes are drawn as switches');
  // The colours are variables since the light theme; the dark palette's values are read back into the rules.
  const css = read('src/ui/options.css').replace(/var\(--c([0-9a-f]{6})\)/g, '#$1');
  assert(/input\[type=checkbox\]\s*\{[^}]*appearance:\s*none/.test(css), 'the native checkbox look is removed');
  assert(/input\[type=checkbox\]\s*\{[^}]*width:\s*40px[^}]*height:\s*22px/.test(css), 'the control is a pill of a fixed size');
  assert(/input\[type=checkbox\]\s*\{[^}]*background-image:\s*radial-gradient/.test(css),
    'the knob is a background of the input, because a pseudo-element on a form control never paints');
  assert(/input\[type=checkbox\]:checked\s*\{[^}]*background-image/.test(css), 'the checked state moves the knob');
  assert(/label:has\(> input\[type=checkbox\]\)\s*\{[^}]*display:\s*flex/.test(css), 'the label puts the switch in a row with its text');
  assert(/input\[type=checkbox\]:disabled\s*\{[^}]*opacity/.test(css), 'a locked switch is dimmed');
  assert(/fieldset:disabled\s*\{[^}]*opacity/.test(css), 'and so is a locked block');
// The visibility section's layout: a two-column grid, a table in the left of it and the prices
// and the marker in the right.
//
// These are the things a reader would notice if they were wrong — a frame inside a frame, a
// column of sliders beside a row of boxes, a table where the name and its boxes are so far
// apart that the row stops reading as a row, a checkbox that still has a switch's knob in it.
// The colours and the type are the page's own.
assert(/#visibilityGroup\{[^}]*padding:24px/.test(css),
  'the card is inset by 24px, because a table against an 18px edge looks like it is falling ' +
  'out of the card rather than sitting in it');
assert(/#visibilityGroup h3\{[^}]*color:#e4c7ea/.test(css),
  'the sub-headings use the colour this page already used for a sub-heading, not a new one');
assert(/#visibilityGroup h3\{[^}]*margin:0/.test(css),
  'and carry no top margin of their own: each sits at the top of its own column, and a top ' +
  'margin would push the two out of line with each other');
// The grid. Two columns, the left one wider, 32px between them, and every track able to shrink.
assert(/\.visibility-grid\{[^}]*display:grid/.test(css) &&
    /\.visibility-grid\{[^}]*minmax\(0,1\.15fr\)[^}]*minmax\(0,1fr\)/.test(css) &&
    /\.visibility-grid\{[^}]*gap:32px/.test(css),
  'the card is two columns, the table\'s a little wider than the prices\', 32px apart');
assert(/\.visibility-grid\{[^}]*align-items:start/.test(css),
  'and the shorter column is not stretched to the taller one, so the card is as tall as its ' +
  'contents and nothing is distributed down it');
assert(/@media \(max-width:720px\)\{\.visibility-grid\{[^}]*minmax\(0,1fr\)\}\}/.test(css),
  'and below the width where the two stop fitting, one column — not two squeezed ones');
assert(/@media \(max-width:720px\)\{[\s\S]*?\.platform-table th\[scope=row\]\{[^}]*white-space:normal/.test(css),
  'where the platform name is allowed to wrap and the columns come closer together, because ' +
  'five headings of unbreakable words need more than a 420px card can give them');
// And it has to come *after* the rules it overrides. A media query adds no specificity, so a
// narrow-window rule written above the rule it means to replace simply loses — the file still
// contains it, it still reads correctly, and the heading stays clipped. That was a real defect
// here, found by looking at the page after the tests had passed.
assert(css.search(/@media \(max-width:720px\)\{\s*\.platform-table thead th/) >
    css.indexOf('.platform-table thead th{'),
  'the narrow-window rules sit after the table rules they override, because a media query adds ' +
  'no specificity and written above them they lose silently');
assert(!/\.visibility-grid\{[^}]*min-height/.test(css) &&
    !/\.visibility-column\{[^}]*min-height/.test(css),
  'with no minimum height on either the grid or a column, because the card is as tall as what ' +
  'is in it');
// The table. Compact by content, not by width; 40px rows; the name column left in its heading
// as well as in its rows.
assert(/\.platform-table\{[^}]*border-collapse:collapse/.test(css),
  'the platforms table is a real table, collapsed rather than spaced');
assert(!/\.platform-table\{[^}]*[;{]width:100%/.test(css),
  'and is sized by its content rather than stretched: five columns across the card put the ' +
  'boxes so far apart that the row stops reading as a row');
assert(/\.platform-table tbody tr\{[^}]*height:40px/.test(css),
  'a row is 40px tall — the box has the whole of it to be pressed in and none of it is padding');
assert(/\.platform-table tbody tr\{[^}]*padding/.test(css) === false,
  'and a row carries no padding of its own');
assert(/\.platform-table th\[scope=row\]\{[^}]*text-align:left/.test(css),
  'the platform name is named once, down the left');
assert(/\.platform-table th,\.platform-table td\{[^}]*text-align:center/.test(css),
  'and every box is centred in its own column');
assert(/\.platform-table thead th:first-child\{[^}]*text-align:left/.test(css),
  'including the heading over the name column, which sits on the same edge as the names it names');
assert(/\.stk-cell-check\{[^}]*height:40px/.test(css) && /\.stk-cell-check\{[^}]*cursor:pointer/.test(css),
  'the target is the cell rather than the glyph, so the whole row-height of it is pressable');
assert(/\.stk-cell-check\{[^}]*margin:0/.test(css),
  'and it carries no margin of its own, because the page\'s 9px on every label would otherwise ' +
  'add 18px of nothing to a 40px row and put the rows 58px apart');
// A platform that is off. The row is not faded; only the name goes a shade quieter, and the
// three places it governs keep a border rather than fading to nothing.
assert(!/tr\.is-off\{[^}]*opacity/.test(css),
  'a switched-off platform does not fade its whole row: the name and the platform\'s own box ' +
  'are what the reader uses to turn it back on');
assert(/tr\.is-off th\[scope=row\]\{[^}]*color:#b9b2c4/.test(css),
  'the name goes a shade quieter and stays readable, rather than disappearing');
assert(/#visibilityGroup input\[type=checkbox\]\.stk-check:disabled,[^}]*\{[^}]*border-color:#3b3642/.test(css) &&
    !/#visibilityGroup input\[type=checkbox\]\.stk-check:disabled,[^}]*\{[^}]*opacity:\./.test(css),
  'and the disabled places keep a border and a recessed fill instead of an opacity, ' +
  'because a control that has faded to nothing reads as a fault rather than as a state');
// And the difference from a box that is merely unticked has to be visible, because that
// difference is the whole message. An unticked box is #6a6070 on the card's own colour; a
// disabled one is #3b3642 on #232229, which is a grey nobody has to compare two screenshots to
// see. This was reported as too subtle once, which is why it is asserted rather than eyeballed.
assert(/input\[type=checkbox\]\.stk-check\{[^}]*border:1px solid #6a6070/.test(css),
  'an unticked box wears the lighter border');
assert(/#visibilityGroup input\[type=checkbox\]\.stk-check:disabled,[^}]*\{[^}]*background-color:#232229/.test(css),
  'and a disabled one is dark enough to be told apart from it at a glance');
assert(/#visibilityGroup label\.stk-cell-check:has\(> input\[type=checkbox\]\.stk-check:disabled\)\{[^}]*opacity:1/.test(css),
  'while the platform name keeps its colour, because it is what the reader uses to turn the row ' +
  'back on — and every other label around a disabled box goes quiet with it');
// The boxes themselves: 18x18 squares, no switch left in them. One class for every square box
// on the page rather than one set of rules per section, so a reader can tell a checkbox from a
// switch without working out which part of the settings they are looking at.
assert(/input\[type=checkbox\]\.stk-check\{[^}]*appearance:none/.test(css) &&
    /input\[type=checkbox\]\.stk-check\{[^}]*width:18px/.test(css) &&
    /input\[type=checkbox\]\.stk-check\{[^}]*height:18px/.test(css),
  'every square box on the page is an 18x18 control rather than a slider');
assert(/input\[type=checkbox\]\.stk-check\{[^}]*border-radius:4px/.test(css),
  'with the brief\'s 4px corners rather than the switch\'s pill');
assert(/input\[type=checkbox\]\.stk-check\{[^}]*background-image:none/.test(css) &&
    /input\[type=checkbox\]\.stk-check:checked\{[^}]*background-image:none/.test(css),
  'and the switch knob\'s gradient cleared in the base rule *and* in :checked: left in either ' +
  'one, it paints a grey circle in the middle of the box, which is what an unticked box here ' +
  'used to look like');
assert(/input\[type=checkbox\]\.stk-check\{[^}]*background-color:transparent/.test(css) &&
    !/input\[type=checkbox\]\.stk-check\{[^}]*border-radius:1[0-9]px/.test(css),
  'unticked is empty rather than grey: nothing but a thin border on the card\'s own colour');
assert(/input\[type=checkbox\]\.stk-check:checked\{[^}]*background-color:#7b5c8c/.test(css),
  'and ticked is the page\'s own purple');
assert(/input\[type=checkbox\]\.stk-check:checked::after\{/.test(css),
  'with a tick drawn on it, so checked still reads as checked at 18px');
assert(/input\[type=checkbox\]:focus-visible\{outline:2px solid #c9a4d5/.test(css) &&
    /input\[type=checkbox\]\.stk-check:focus-visible\{outline:2px solid #c9a4d5/.test(css),
  'keyboard focus is visible on both the square boxes and the page\'s own switches, and never removed');
// The selector carries the attribute *and* the class, because `.stk-check` alone ties with the
// page-wide `input[type=checkbox]` on specificity and would then depend on where in the file
// this block happens to sit.
assert(/input\[type=checkbox\]\.stk-check\{/.test(css),
  'and the class is written together with the attribute, so the square rules cannot lose to the ' +
  'switch rules by file order');
// The prices: a caption, and under it the boxes it names. No caption column, and no grid any
// more — a caption beside its boxes needs a column as wide as the longest caption, and that
// column is empty on every other row.
assert(/\.pair-caption\{[^}]*margin:0 0 8px/.test(css),
  'each price caption sits 8px above the boxes it names');
assert(/\.pair-group\{[^}]*margin:0 0 16px/.test(css),
  'and the two groups are 16px apart');
assert(/\.pair-items\{[^}]*display:flex/.test(css) && /\.pair-items\{[^}]*flex-wrap:wrap/.test(css),
  'with the boxes able to sit on one line or wrap under each other');
assert(!/\.pair-caption\{[^}]*grid-column/.test(css) && !/\.pair-row\{/.test(css),
  'and no caption column at all, which is the wide grey gap removed rather than restyled');
assert(/\.caster-row\{[^}]*margin:24px/.test(css),
  'the Caster marker is 24px under the prices, with no heading of its own over one box');
// Every feature row: the name and its help on the left, and on the right edge, in one order, a
// state or a permission, the switch and the arrow that opens the settings.
assert(/\.feature-row\{[^}]*min-height:40px/.test(css) && /\.feature-row\{[^}]*display:flex/.test(css),
  'a feature row is 40px tall and lays its label and its buttons out on one line');
assert(/\.feature-end\{[^}]*margin-left:auto/.test(css),
  'the switch and the arrow are pushed to the right edge, the same edge on every row');
assert(/\.feature-name\{[^}]*flex:0 1 auto/.test(css) && /\.feature-main\{display:inline;/.test(css),
  'the name runs inline, so its "?" follows the last word when a long name wraps');
assert((read('src/ui/options.html').match(/<span class="feature-name"><label class="feature-main"/g) || []).length ===
  (read('src/ui/options.html').match(/class="feature-main"/g) || []).length,
  'every row keeps its name and its "?" together on the left');
assert(/\.feature-row \.feature-toggle\{[^}]*font-size:0/.test(css),
  'the disclosure in a row is an arrow, its word kept for a screen reader');
assert(/\.feature-panel>label:has\(> input\[type=checkbox\]\)\{[^}]*flex-direction:row-reverse/.test(css),
  'a switch inside a panel is on the right too');
assert(/\.feature-panel\{[^}]*padding:[^;}]*18px/.test(css) && !/\.feature-panel\{[^}]*border/.test(css) && !/\.feature-panel\{[^}]*background/.test(css),
  'a panel hangs under its row on the card itself, set in from the left, with no box or line around it');
assert(/\.feature-panel\[hidden\]\{display:none\}/.test(css),
  'and hidden really hides it: the page sets `display` on the controls inside, which would beat ' +
  'the browser\'s own rule for the hidden attribute');
assert(/\.feature-panel select\{[^}]*max-width:260px/.test(css),
  'a select in a panel is capped in width rather than stretched across the card');
assert(/#cardtraderRow:has\(\.is-unconnected\) input\[type=checkbox\]\{display:none\}/.test(css),
  'and CardTrader without a token hides its switch rather than disabling it');
assert(/\.shot-notes\{[^}]*border-bottom/.test(css),
  'and the notes that used to sit on the page now have a place in the "?" dialog');
const dialogMarkup = read('src/ui/options.html');
assert(dialogMarkup.indexOf('id="shotCaption"') < dialogMarkup.indexOf('id="shotImage"'),
  'above the picture rather than below it: the pictures are a screen tall, so a dialog that ' +
  'opens on one puts the only explanation this page now has below the fold');
assert(!/\.platform-block\{/.test(css) && !/\.sub-panel\{/.test(css),
  'the two rules that drew a vertical line beside a platform\'s places are gone');
}

// One section's markup, from its opening tag to its own end. The page is in tabs since 2.5.0, so
// the section after a section in the file is not the one after it on screen, and slicing "up to
// the next heading" reads into whatever tab comes next.
function sectionHtml(html, id) {
  const start = html.indexOf(`<section id="${id}"`);
  return start < 0 ? '' : html.slice(start, html.indexOf('</section>', start));
}

function sectionOrderTest() {
  console.log('options.html: section order and grouping');
  const html = read('src/ui/options.html');
  const headings = [...html.matchAll(/<h2>([^<]+)<\/h2>/g)].map(match => match[1]);
  assertEqual(headings, ['Теги', 'CardClip', 'Дополнительная информация', 'Поиск', 'Видимость',
    'Легальность', 'Страница колоды', 'Редактор колод', 'Диагностика', 'Коллекция', 'Авторы и сторонние проекты'],
    'sections follow the tabs they are in: the card page\'s three together, the deck page apart from ' +
    'the deck editor, and diagnostics with the editor modules it reports on');
  // Each tab is a panel named by its button, and every section is in exactly one of them.
  const tabNames = [...html.matchAll(/<button[^>]*id="tabbtn-([a-z-]+)"[^>]*aria-controls="tab-([a-z-]+)"/g)];
  assertEqual(tabNames.map(match => match[1]),
    ['card', 'search', 'visibility', 'legality', 'decks', 'deck-editor', 'collection', 'about'],
    'the tabs, in the order the list shows them');
  assert(tabNames.every(match => match[1] === match[2]), 'and each button names its own panel');
  const panels = [...html.matchAll(/<div class="tab-panel" id="tab-([a-z-]+)" role="tabpanel" aria-labelledby="tabbtn-([a-z-]+)"/g)];
  assertEqual(panels.map(match => match[1]), tabNames.map(match => match[1]),
    'one panel per tab, in the same order, each labelled by its button');
  const tabOf = id => {
    const at = html.indexOf(`id="${id}"`);
    const open = html.lastIndexOf('<div class="tab-panel" id="tab-', at);
    return open < 0 ? null : /id="tab-([a-z-]+)"/.exec(html.slice(open, open + 60))[1];
  };
  assertEqual(['tagsGroup', 'cardclipGroup', 'additionalSection', 'searchGroup', 'visibilityGroup',
    'legalityGroup', 'deckbuilderGroup', 'deckEditorGroup', 'diagnosticsGroup', 'collectionGroup'].map(tabOf),
  ['card', 'card', 'card', 'search', 'visibility', 'legality', 'decks', 'deck-editor', 'deck-editor', 'collection'],
  'every section sits in the tab the reader looks for it in');
  // The installed extension has to say out loud what it is not, and where the
  // full notices are, because a reviewer reads the settings page and not the repo.
  const credits = html.slice(html.indexOf('<section class="credits">'));
  for (const statement of [
    'не создано, не одобрено и не спонсировано',
    'CardClip (Jacob Hearst)',
    'MoxTags v1.8.3 (Nate Finch)',
    'Shambleshark (Samuel Simões, Blade Barringer)',
    'MTG Enhancements (notsonic)',
    'THIRD_PARTY_NOTICES.md',
    'assets/licences/'
  ]) assert(credits.includes(statement), `credits block states: ${statement}`);
  // Every control belongs to the section the user asked for.
  //
  // Two ways of asking, because the page has both shapes. A section may carry its own id, and
  // then "the nearest heading above the id" answers with the *previous* section's heading —
  // the wrong answer rather than a missing one, which reads as though the control had been
  // moved. And one section holds two headings, so "the first heading in the enclosing section"
  // answers with the wrong one of the two. So: when the id is on the section tag itself, read
  // that section's own first heading; otherwise read the last heading above the control.
  const sectionOf = id => {
    const at = html.indexOf(`id="${id}"`);
    if (at < 0) return null;
    const open = html.lastIndexOf('<section', at);
    const openTag = open < 0 ? '' : html.slice(open, html.indexOf('>', open) + 1);
    if (openTag.includes(`id="${id}"`)) {
      const heading = /<h2>([^<]+)<\/h2>/.exec(html.slice(open, html.indexOf('</section>', at)));
      return heading ? heading[1] : null;
    }
    const headings = [...html.slice(0, at).matchAll(/<h2>([^<]+)<\/h2>/g)];
    return headings.length ? headings[headings.length - 1][1] : null;
  };
  // The language and the theme are in the header, over every tab, and not in a tab of their own.
  for (const id of ['settingsLanguage', 'darkTheme']) {
    const at = html.indexOf('id="' + id + '"');
    assert(at > html.indexOf('<header class="hero">') && at < html.indexOf('</header>'), id + ' sits in the header, visible from every tab');
  }
  assertEqual(sectionOf('tags'), 'Теги', 'card page tags got their own category');
  assertEqual(sectionOf('cardTags'), 'Теги', 'the tag kinds stay with the tag switch');
  assertEqual(sectionOf('taggerSearchLinks'), 'Теги', 'the Tagger link on search results stays in Tags');
  assertEqual(sectionOf('clipboard'), 'CardClip', 'the shared buffer moved to CardClip');
  assertEqual(sectionOf('exportFormat'), 'CardClip', 'the copy format stays in CardClip');
  assertEqual(sectionOf('printAddButtons'), 'CardClip', 'the per-printing plus button moved to CardClip');
// The visibility section. Its controls are all written by options.js at run time, so the
  // markup holds the table's head, its body, the price container and one checkbox — and the
  // section is that section, which has to be inside the Visibility category rather than a
  // sibling of it, or the platforms end up in a category of their own with no heading.
  //
  // The ids that are absent are absent on purpose, and the removal list and the runtime block
  // below each say so. A control that is gone from the page by accident and one that is gone by
  // decision look identical to a reader.
  assertEqual(sectionOf('visibilityGroup'), 'Видимость',
    'the section is the visibility one, which is what it is now called');
  assertEqual(sectionOf('platformHead'), 'Видимость', 'and the table head sits inside it');
  assertEqual(sectionOf('platformBody'), 'Видимость', 'as does the table body');
  assertEqual(sectionOf('priceList'), 'Видимость', 'and the two price rows');
  // The visibility section's own markup, for the assertions about its arrangement.
  const group = sectionHtml(html, 'visibilityGroup');
  // The sub-headings are in the markup, not written: they are the section's own structure and a
  // model has nothing to say about them. There are two, one over each column — the Caster row
  // and the CardTrader row have none, because a heading over a row is a level of structure that
  // holds nothing.
  assertEqual([...html.matchAll(/<h3>([^<]+)<\/h3>/g)]
    .filter(match => ['Платформы', 'Цены и ссылки', 'Интерфейс'].includes(match[1]))
    .map(match => match[1]), ['Платформы', 'Цены и ссылки'],
  'the section has exactly the two sub-headings, in that order, and no Interface heading left');
  assertEqual(sectionOf('setCaster'), 'Видимость',
    'and the Caster row is in the section, though not in the prices column any more');
  assertEqual(sectionOf('cardtraderPanel'), 'Видимость',
    'as does CardTrader, with the prices it fills');
  // The two columns are real elements, and each holds the one heading that belongs to it. This
  // is the arrangement the whole rework is about: a wrong nesting here puts the table under the
  // prices, which is a page that still works and reads in the wrong order.
  //
  // Position rather than slicing: the columns hold divs of their own, so a non-greedy match to the
  // next `</div>` stops inside the first column and every assertion about the second reads the
  // first.
  const at = id => group.indexOf(`id="${id}"`);
  const column1 = group.indexOf('<div class="visibility-column">');
  const column2 = group.indexOf('<div class="visibility-column">', column1 + 1);
  const inFirst = id => at(id) > column1 && at(id) < column2;
  const inSecond = id => at(id) > column2;
  assert(column1 >= 0 && column2 > column1 && /<h3>Платформы<\/h3>/.test(group.slice(column1, column2)),
    'the first column is the platforms, under its own heading');
  assert(inFirst('platformBody') && inFirst('setCaster'),
    'and holds the table and the Caster marker, which is not a price and has no heading of its own');
  assert(inSecond('priceList') && inSecond('cardtraderPrices'),
    'the second is the prices: the price groups and CardTrader with the stores it belongs to');
  assert(!inSecond('setCaster'),
    'and the Caster marker is not among them, because it is not about money');
  // The general switch over the shop block sits inside the shop group and above the shops it
  // governs: a master drawn below the things it masters reads as a summary of them.
  const linksGroup = group.slice(at('priceGroup-links'));
  assert(linksGroup.indexOf('id="setStores"') < linksGroup.indexOf('class="pair-items"'),
    'and the whole-block switch is above the shop boxes inside their group');
  // The EUR box is a price and is drawn from the model, so it is not typed into the currencies
  // group — the only thing the markup says about that group is that it exists.
  const pricesGroup = group.slice(at('priceGroup-prices'), at('priceGroup-links'));
  assert(!/id="price-eur"/.test(pricesGroup),
    'the EUR box is drawn from the model rather than typed into the group');
  // The deck tokens moved out of the hiding group and into the Deckbuilder section, which is
  // where they always belonged and were not. The switch adds one button to one page — the deck
  // page, where Scryfall lists the deck's cards — and nowhere else on the site; it was in the
  // hiding group only because that group used to hold the price and token switches together.
  assertEqual(sectionOf('setTokens'), 'Страница колоды',
    'the deck tokens sit with the deck page\'s options, because that is the only page they appear on');
  assert(!html.includes('id="setFiltersEnabled"') && !html.includes('id="setPlatformsAll"'),
    'the master switch and the all-platforms row are both gone from the markup');
  // Nothing in the table is written out, so a fourth platform or a fourth place is one entry in
  // the model and nothing here. The check that the ids are absent is what says so: a literal
  // row would be a second copy of three names with nothing to notice when they differ.
  assert(!html.includes('id="showPaper"') && !html.includes('id="showArena"') &&
    !html.includes('id="showMtgo"'),
    'the three platform switches are not written out, so the model is their only source');
  assert(!html.includes('id="showPaper-prints"') && !html.includes('id="showArena-search"'),
    'and neither are the nine places, which are the same three names three times over');
  assert(!html.includes('id="price-usd"') && !html.includes('id="price-tcg"'),
    'and the four prices, which the model groups into two rows');
  // The section holds no fieldset at all. Three frames inside a frame says "a group of related
  // settings" three times, and by the third the reader is looking at frames rather than at what
  // is in them; headings and space say it once.
  assert(!/<fieldset/.test(group) && !/<legend/.test(group),
    'and no fieldset or legend anywhere in it, so nothing is drawn as a nested frame');
  assert(!/<p class="hint">/.test(group),
    'and no paragraph of explanation on the page: the notes are in the "?" dialog instead');
  // The controls the markup holds, which are the five that are not drawn from a table: the
  // Caster marker, the whole "Buy This Card" block, the extra shops inside it, and
  // CardTrader's switch and token field.
  // Everything else in the section — the platforms table, the nine places and the five prices —
  // is written by options.js from the model.
  assertEqual([...group.matchAll(/<input[^>]*id="([A-Za-z0-9_-]+)"/g)].map(match => match[1]).sort(),
    ['cardtraderPrices', 'cardtraderToken', 'extraShopLinks', 'setCaster', 'setStores'],
    'and exactly the five controls the model cannot draw for it');
  // No platform has a button to open settings, and there is no disclosure over the three
  // places: twelve boxes standing open is the whole shape, and a button over nine of them would
  // be a click for nothing.
  assert(!html.includes('paperDetails') && !html.includes('arenaDetails') &&
    !html.includes('mtgoDetails'),
    'no platform has a settings button, because a button that opens an empty panel is a ' +
    'promise this build cannot keep');
  assertEqual(sectionOf('finishBadges'), 'Дополнительная информация', 'the finish column moved to Additional info');
  assertEqual(sectionOf('cardSearchLinks'), 'Дополнительная информация', 'type and mana search moved to Additional info');
  assertEqual(sectionOf('edhrecUsage'), 'Дополнительная информация', 'EDHREC is a sub-category of Additional info');
  assertEqual(sectionOf('cardtraderPrices'), 'Видимость',
    'CardTrader moved to Visibility, with the prices it fills: it adds a euro column to the ' +
    'prints table and a link to the store block, and it was in Additional info only because that ' +
    'section used to hold every switch that was not about sets');
  assertEqual(sectionOf('setStores'), 'Видимость',
    'and the general switch over the store block sits with the shops it governs');
  assertEqual(sectionOf('deckNoPrices'), 'Страница колоды', 'the other deck page options share one category');
  assertEqual(sectionOf('deckLegality'), 'Страница колоды',
    'the legality check is a deck page tool, not one of the hiding rules');
  // The deck editor's tools are a module of their own (2.5.0), on their own tab, under one switch.
  assertEqual(sectionOf('deckEditorTools'), 'Редактор колод', 'the deck editor module has its own section');
  for (const id of ['edhrecSuggestions', 'deckSearch', 'deckCleanUpImprover']) {
    assertEqual(sectionOf(id), 'Редактор колод', `${id} is one of the deck editor module's tools`);
  }
  assertEqual(sectionOf('sortEntriesPrimary'), 'Редактор колод',
    'and so are the settings that only matter while the cleanup is on');
  assertEqual(sectionOf('deckModuleStatus'), 'Диагностика',
    'and the report the modules give about themselves moved to Diagnostics at the bottom');
  // Additional info is a list of features, not a pair of sub-categories: no fieldset, no legend,
  // one line per feature, and everything a feature needs beyond its switch behind its own button.
  const additional = sectionHtml(html, 'additionalSection');
  assert(!/<fieldset/.test(additional) && !/<legend/.test(additional),
    'Additional info holds no fieldset and no legend, so nothing in it is drawn as a frame');
  const rows = [...additional.matchAll(/<div class="feature-row"[^>]*>[\s\S]*?<\/div>/g)];
  assert(rows.length >= 4,
    'the section is a list of feature rows, one per feature (' + rows.length + ' found)');
  // Every disclosure is a button that names the panel it opens, and the panel is a sibling.
  // A button whose `aria-controls` names nothing is a button that does nothing, and it looks
  // exactly like one that works.
  const toggles = [...additional.matchAll(/id="([A-Za-z]+Toggle)"[^>]*aria-controls="([A-Za-z]+)"/g)];
  assertEqual(toggles.map(match => match[2]), ['edhrecUsagePanel', 'edhrecSaltPanel'],
    'the two disclosures name their panels, in the order the section reads');
  for (const [, , panel] of toggles) {
    assert(additional.includes(`id="${panel}"`), `and the panel ${panel} is in the markup`);
  }
  // Collapsed when the page opens, whatever the feature is set to. A panel that starts open
  // makes the section a form again, which is the thing this shape exists to stop being.
  assertEqual([...additional.matchAll(/<div class="feature-panel[^>]*>/g)]
    .filter(match => !/hidden/.test(match[0])).length, 0,
  'every panel starts hidden, whatever the feature it belongs to is set to');
  // The panels hold the fields that used to stand in the body, and nothing is left standing
  // outside one: a threshold outside a panel is a threshold with no button to explain it.
  //
  // Containment is worked out by counting div tags rather than by looking for the next `</div>`,
  // because a panel holds divs of its own — a threshold row is a div — and the first close tag
  // after a field is the end of the row it is in, not the end of the panel.
  const closeOfDiv = (text, open) => {
    const re = /<div\b|<\/div>/g;
    re.lastIndex = open;
    let depth = 0;
    let match;
    while ((match = re.exec(text))) {
      depth += match[0] === '</div>' ? -1 : 1;
      if (depth === 0) return match.index;
    }
    return -1;
  };
  for (const id of ['edhrecUsageDisplay', 'usageColorMetric', 'usageMediumDecks', 'usageHighDecks',
    'usageMediumPercent', 'usageHighPercent', 'showSaltScale', 'saltMediumThreshold',
    'saltHighThreshold']) {
    const at = additional.indexOf(`id="${id}"`);
    const panel = additional.lastIndexOf('<div class="feature-panel', at);
    assert(panel >= 0 && at < closeOfDiv(additional, panel),
      `${id} sits inside a panel rather than in the list`);
  }
  // And the two that left. CardTrader is a price feature — it adds a euro column and a store
  // link — so it lives with the prices now, and the EUR source with the shops it chooses
  // between. A price setting in a list of things that are not prices is a setting nobody looks
  // for where it is.
  for (const id of ['cardtraderPrices', 'cardtraderToken', 'cardtraderPanel']) {
    assert(!additional.includes(`id="${id}"`), `${id} is not in Additional info at all`);
    assertEqual(sectionOf(id), 'Видимость', `${id} sits in Visibility`);
  }
  // The one help icon the list carries, and the help the panels carry. `data-help` names an
  // entry in the page's own help table, and a name the table does not have disables the button
  // rather than opening an empty dialog. CardTrader's is in Visibility now, with the row it
  // explains, and the section-wide check below still counts it.
  const helps = [...additional.matchAll(/data-help="([A-Za-z]+)"/g)].map(match => match[1]);
  assertEqual(helps, ['finishes', 'cardSearchLinks', 'usage', 'salt'],
    'each feature that has more to say than its name carries a help button');
  // The one that used to be here and is not: the nicknames feature was cut, so its row and its
  // help went with it. A "?" whose feature is gone is a button that explains nothing.
  assert(!additional.includes('data-help="nicknames"'),
    'and the nicknames help is gone with the feature it explained');
  // The long paragraphs are gone from the body. Every one of them is in the help table instead,
  // which is what `untranslatedTextTest` above cannot see: a paragraph moved into the dialog is
  // still a paragraph, and one left behind is a paragraph nobody reads.
  assert(!/<p class="hint">/.test(additional),
    'and no paragraph of explanation stands in the section: the long ones are behind a "?"');
}

function loadOptions(state, extra = {}) {
  const page = createPage({
    url: 'chrome-extension://scryfall-toolkit/options.html',
    html: read('src/ui/options.html'),
    localStorage: extra.localStorage,
    state
  });
  // linkedom does not implement <select>.value; give every select a working
  // value accessor so options.js can read and write selections.
  for (const select of page.document.querySelectorAll('select')) {
    let value = select.querySelector('option')?.value ?? '';
    Object.defineProperty(select, 'value', {
      configurable: true,
      get: () => value,
      set: next => { value = String(next); }
    });
  }
  // The hiding group is drawn from the model, so the model is loaded here. It is the
  // same file the page names in options.html, and the list of scripts a page loads is
  // the list a test has to load: reading them out of the page is what stops a file
  // being added to the page and left out of every test, which is how the shared
  // clipboard module went missing from all of them once.
  page.script('src/core/set-filters.js');
  page.script('src/core/i18n.js');
  page.script('src/core/format-catalog.js');
  page.script('src/ui/options.js');
  return page;
}

// The hiding group is written after a second storage read, so a test that wants to look
// at it has to let that read land first. Without this every assertion about the group
// reads a page that has not drawn itself yet, which passes for the wrong reason.
const groupReady = async page => { await new Promise(resolve => setTimeout(resolve, 0)); return page; };

const settle = () => new Promise(resolve => setTimeout(resolve, 0));

// The deck modules work through Scryfall's internals and every hook they need is
// optional, so "the feature does not work" has two very different causes: it is
// off, or it could not attach. The page world reports which, and settings is
// where that report has to be readable.
async function deckModuleStatusTest() {
  console.log('options.js: the deck modules report what they found, and diagnostics names the state');

  // Closed when the page opens, and opening it changes nothing and asks for nothing. The
  // report is a place to read, not a step: a reader who never opens it has lost nothing.
  const none = loadOptions({ deckEditorTools: true });
  await settle();
  const idle = none.document.getElementById('deckModuleStatus').textContent;
  assert(idle.length > 0, 'with nothing reported yet it says what to do');
  assert(!/decks\//.test(idle), 'and does not invent a page');
  assert(/Проверка ещё не выполнена/.test(idle), 'and names the state rather than showing a blank report');
  const toggle = none.document.getElementById('diagnosticsToggle');
  const panel = none.document.getElementById('diagnosticsPanel');
  assert(panel.hidden === true, 'diagnostics starts closed');
  assertEqual(toggle.getAttribute('aria-expanded'), 'false', 'and says so to a screen reader');
  const before = JSON.stringify(none.mock.state);
  const asked = none.mock.permissions.requestCount;
  toggle.click();
  await settle();
  assertEqual(panel.hidden, false, 'the button opens it');
  assertEqual(toggle.getAttribute('aria-expanded'), 'true', 'and says so');
  assertEqual(toggle.textContent, 'Скрыть', 'and the button says which way it goes');
  toggle.click();
  await settle();
  assertEqual(panel.hidden, true, 'the second press closes it again');
  assertEqual(JSON.stringify(none.mock.state), before, 'and none of that touched a setting');
  assertEqual(none.mock.permissions.requestCount, asked, 'or asked for a permission');

  // A report from a card page. The deck modules do not run there, and the adapter says so in
  // its own words — but that is not an error, and the page must not call it one.
  const card = loadOptions({ deckEditorTools: true,
    settingsLanguage: 'en',
    deckModuleStatus: {
      at: Date.now(),
      page: '/card/tst/1/test-card',
      scryfall: {
        hasScryfall: false, hasScryfallApi: false, hooksInstalled: true,
        problems: ['ScryfallAPI.decks is not available', 'Scryfall.deckbuilder is not available']
      }
    }
  });
  await settle();
  const cardText = card.document.getElementById('deckModuleStatus').textContent;
  assert(/no suitable editor page is open/i.test(cardText),
    'a report from a card page is named as "no editor page open"');
  assert(!/error was found/i.test(cardText), 'and not as an error, because it is not one');
  assert(cardText.includes('/card/tst/1/test-card'),
    'while the page it came from is still named, so the reader knows which check this is');
  assert(!/ScryfallAPI\.decks is not available/.test(cardText),
    'and the expected non-attachment is not listed under "what is wrong", which would make ' +
    'the page argue with itself');
  assert(/modules:/i.test(cardText) && !/wired:/i.test(cardText),
    'and the module list is headed "Modules" rather than "Wired", which would overstate what a ' +
    'module that is only armed on a non-editor page has done');

  // A report from a real editor page with a problem in it. This one is an error, and the
  // adapter's own words are kept — inside diagnostics, where the technical detail belongs.
  const broken = loadOptions({ deckEditorTools: true,
    settingsLanguage: 'en',
    deckModuleStatus: {
      at: Date.now(),
      page: '/decks/abc123/build',
      cleanUp: false,
      edhrecSuggestions: true,
      deckSearch: false,
      scryfall: {
        hasScryfall: true, hasScryfallApi: true, hooksInstalled: true,
        problems: ['deckbuilder.entries is a computed property; the deck edits hook is not installed']
      }
    }
  });
  await settle();
  const brokenText = broken.document.getElementById('deckModuleStatus').textContent;
  assert(/error was found on the editor page/i.test(brokenText),
    'a problem reported on an editor page is an error');
  assert(brokenText.includes('deckbuilder.entries is a computed property'),
    'and the adapter\'s own words are kept');
  assert(brokenText.includes('hooks'), 'whether the hooks into Scryfall took');
  assert(brokenText.indexOf('/decks/abc123/build') < brokenText.indexOf('deckbuilder.entries'),
    'with the page first and the problem after it');

  // And a clean report from an editor page: a module that applied and no problems.
  const works = loadOptions({ deckEditorTools: true,
    settingsLanguage: 'en',
    deckModuleStatus: {
      at: Date.now(), page: '/decks/abc123/build',
      cleanUp: true, edhrecSuggestions: false, deckSearch: false,
      scryfall: { hasScryfall: true, hasScryfallApi: true, hooksInstalled: true, problems: [] }
    }
  });
  await settle();
  assert(/the module is working/i.test(works.document.getElementById('deckModuleStatus').textContent),
    'a clean report from an editor page with a module applied says it works');

  // A report where the page-world adapter never loaded. That is a fault on any page — the
  // deck scripts failing is not the same thing as a page that has no deckbuilder — so it is
  // an error even on a card page, and its reason is shown.
  const unloaded = loadOptions({ deckEditorTools: true,
    settingsLanguage: 'en',
    deckModuleStatus: {
      at: Date.now(), page: '/card/tst/1/test-card',
      wired: false, problems: ['the deck modules did not load']
    }
  });
  await settle();
  const unloadedText = unloaded.document.getElementById('deckModuleStatus').textContent;
  assert(/an error was found: the deck modules did not load/i.test(unloadedText),
    'a report where the adapter never loaded is an error even on a card page');
  assert(/— the deck modules did not load/.test(unloadedText),
    'and its reason is shown, because that one is not the expected non-attachment');

  // A report from an editor page where nothing was enabled says so rather than reading as a
  // failure: the module was never asked to do anything.
  const off = loadOptions({ deckEditorTools: true,
    settingsLanguage: 'en',
    deckModuleStatus: { at: Date.now(), page: '/decks/abc123/build', off: true }
  });
  await settle();
  assert(/no deck module is turned on/i.test(off.document.getElementById('deckModuleStatus').textContent),
    'and a report with nothing enabled says so');

  // With the module itself off its scripts are not loaded, so a report kept from before is about
  // nothing that runs now: it is not shown, and the state says why. Turning the module on shows
  // the report again without a reload.
  const moduleOff = loadOptions({
    settingsLanguage: 'en', deckEditorTools: false,
    deckModuleStatus: {
      at: Date.now(), page: '/decks/abc123/build',
      cleanUp: true, scryfall: { hasScryfall: true, hasScryfallApi: true, hooksInstalled: true, problems: [] }
    }
  });
  await settle();
  const moduleOffText = moduleOff.document.getElementById('deckModuleStatus').textContent;
  assert(/the deck editor module is off/i.test(moduleOffText) && !/working/i.test(moduleOffText),
    'with the module off an old report is not read as a module that works');
  const moduleSwitch = moduleOff.document.getElementById('deckEditorTools');
  moduleSwitch.checked = true;
  moduleSwitch.dispatchEvent(new moduleOff.window.Event('change'));
  await settle();
  assert(/the module is working/i.test(moduleOff.document.getElementById('deckModuleStatus').textContent),
    'and turning the module on brings the report back');
}

// Chrome answers a permission request only from a click, so the way to give access has to be a
// thing the user can press. It is the chip on the feature's own row, it asks only for that
// feature's hosts, and it is there only while the access is actually missing.
async function grantHostsTest() {
  console.log('options.js: the permission chip asks for the feature\'s own hosts');
  const page = loadOptions({ deckEditorTools: true, edhrecSuggestions: true, settingsLanguage: 'en' });
  const { document, mock } = page;
  await settle();
  await settle();
  const chip = document.getElementById('edhrecSuggestPermission');
  assert(chip && chip.hidden === false,
    'the EDHREC suggestions row shows the chip while the access is missing');
  assertEqual(document.getElementById('edhrecPermissionText').textContent, 'Permission needed',
    'and says what it is');
  assertEqual(mock.permissions.grantedOrigins, [], 'the chip has asked for nothing on its own');
  document.getElementById('grantEdhrecSuggest').dispatchEvent(new page.window.Event('click'));
  await settle();
  await settle();
  assertEqual([...mock.permissions.grantedOrigins].sort(),
    ['https://edhrec.com/*', 'https://json.edhrec.com/*'],
    'pressing it asks for both hosts the feature needs, and no others');
  assert(chip.hidden === true, 'and the chip goes away once the access is granted');
  assert(document.getElementById('edhrecUsagePermission').hidden === true,
    'while a feature that is off shows no chip at all');

  // EDHREC suggestions under a deck editor module that is off reach nothing: no chip, and no
  // "access missing" line sending the reader to a switch that is locked. Turning the module on
  // brings the chip.
  const locked = loadOptions({ deckEditorTools: false, edhrecSuggestions: true, settingsLanguage: 'en' });
  await settle();
  await settle();
  assert(locked.document.getElementById('edhrecSuggestPermission').hidden === true,
    'with the module off, EDHREC suggestions show no chip');
  assert(!/EDHREC/.test(locked.document.getElementById('status').textContent),
    'and the page does not say their host is missing');
  const lockedModule = locked.document.getElementById('deckEditorTools');
  lockedModule.checked = true;
  lockedModule.dispatchEvent(new locked.window.Event('change'));
  await settle();
  await settle();
  assert(locked.document.getElementById('edhrecSuggestPermission').hidden === false,
    'and turning the module on shows it');

  // And the other features have chips of their own, not only EDHREC suggestions. Commander
  // popularity needs one host, so its chip asks for that one and no others.
  const usage = loadOptions({ edhrecUsage: true, settingsLanguage: 'en' });
  await settle();
  await settle();
  const usageChip = usage.document.getElementById('edhrecUsagePermission');
  assert(usageChip && usageChip.hidden === false,
    'the Commander popularity row shows its own chip while its host is missing');
  assertEqual(usage.document.getElementById('edhrecUsagePermissionText').textContent, 'Permission needed',
    'and says what it is');
  usage.document.getElementById('grantEdhrecUsage').dispatchEvent(new usage.window.Event('click'));
  await settle();
  await settle();
  assertEqual(usage.mock.permissions.grantedOrigins, ['https://json.edhrec.com/*'],
    'and its button asks for that feature\'s host alone');
  assert(usageChip.hidden === true, 'and the chip goes away once the host is there');

  // The limited mode: only part of the access. The commander page still loads, the advice
  // about the deck does not, and "permission needed" would read as a feature that does not
  // work at all — which is a different thing. The page is built by hand so the grant is in
  // place before the script runs, which is what a reader who granted it earlier looks like.
  const partial = createPage({
    url: 'chrome-extension://scryfall-toolkit/options.html',
    html: read('src/ui/options.html'),
    state: { deckEditorTools: true, edhrecSuggestions: true, settingsLanguage: 'en' }
  });
  partial.mock.permissions.grantedOrigins.push('https://json.edhrec.com/*');
  partial.script('src/core/set-filters.js');
  partial.script('src/core/i18n.js');
  partial.script('src/core/format-catalog.js');
  partial.script('src/ui/options.js');
  await settle();
  await settle();
  const pchip = partial.document.getElementById('edhrecSuggestPermission');
  assert(pchip && pchip.hidden === false, 'a feature with only part of the access still shows the chip');
  assertEqual(partial.document.getElementById('edhrecPermissionText').textContent, 'Limited mode',
    'and names the limited mode rather than a feature that does not work');

  // And with the access already there, no chip and no warning: a warning left standing after
  // the access is granted is a warning a reader learns to ignore.
  const granted = createPage({
    url: 'chrome-extension://scryfall-toolkit/options.html',
    html: read('src/ui/options.html'),
    state: { deckEditorTools: true, edhrecSuggestions: true, settingsLanguage: 'en' }
  });
  granted.mock.permissions.grantedOrigins.push('https://json.edhrec.com/*', 'https://edhrec.com/*');
  granted.script('src/core/set-filters.js');
  granted.script('src/core/i18n.js');
  granted.script('src/core/format-catalog.js');
  granted.script('src/ui/options.js');
  await settle();
  await settle();
  assert(granted.document.getElementById('edhrecSuggestPermission').hidden === true,
    'and with the access already there the chip is not shown');
  assert(!/EDHREC/.test(granted.document.getElementById('status').textContent),
    'nor is anything named in the status line');
  assert(granted.document.getElementById('deckEditorPermission').hidden === true,
    'and Scryfall, granted at install, puts no chip on the module row');

  // Scryfall's own access, taken away in the browser's site settings. The module is on and its
  // scripts are registered, but they run nowhere: its row says so, and the chip asks for
  // Scryfall's two hosts and nothing else.
  const revoked = createPage({
    url: 'chrome-extension://scryfall-toolkit/options.html',
    html: read('src/ui/options.html'),
    state: { deckEditorTools: true, settingsLanguage: 'en' }
  });
  revoked.mock.permissions.siteOrigins.length = 0;
  revoked.script('src/core/set-filters.js');
  revoked.script('src/core/i18n.js');
  revoked.script('src/core/format-catalog.js');
  revoked.script('src/ui/options.js');
  await settle();
  await settle();
  const siteChip = revoked.document.getElementById('deckEditorPermission');
  assert(siteChip.hidden === false, 'with Scryfall access withdrawn the module row shows the chip');
  assert(/Scryfall/.test(revoked.document.getElementById('status').textContent),
    'and the status line names Scryfall');
  revoked.document.getElementById('grantDeckEditor').dispatchEvent(new revoked.window.Event('click'));
  await settle();
  await settle();
  assertEqual([...revoked.mock.permissions.siteOrigins].sort(), ['https://scryfall.com/*'],
    'pressing it asks for Scryfall back');
  assertEqual(revoked.mock.permissions.grantedOrigins, [], 'and for nothing else');
  assert(siteChip.hidden === true, 'and the chip goes once the access is back');

  const revokedOff = createPage({
    url: 'chrome-extension://scryfall-toolkit/options.html',
    html: read('src/ui/options.html'),
    state: { deckEditorTools: false, settingsLanguage: 'en' }
  });
  revokedOff.mock.permissions.siteOrigins.length = 0;
  revokedOff.script('src/core/set-filters.js');
  revokedOff.script('src/core/i18n.js');
  revokedOff.script('src/core/format-catalog.js');
  revokedOff.script('src/ui/options.js');
  await settle();
  await settle();
  assert(revokedOff.document.getElementById('deckEditorPermission').hidden === true,
    'with the module off there is nothing to warn about');

  // www.scryfall.com only redirects to scryfall.com, so with just that one withdrawn the module
  // works and its row says nothing.
  const wwwOnly = createPage({
    url: 'chrome-extension://scryfall-toolkit/options.html',
    html: read('src/ui/options.html'),
    state: { deckEditorTools: true, settingsLanguage: 'en' }
  });
  wwwOnly.mock.permissions.siteOrigins.splice(0, Infinity, 'https://scryfall.com/*');
  wwwOnly.script('src/core/set-filters.js');
  wwwOnly.script('src/core/i18n.js');
  wwwOnly.script('src/core/format-catalog.js');
  wwwOnly.script('src/ui/options.js');
  await settle();
  await settle();
  assert(wwwOnly.document.getElementById('deckEditorPermission').hidden === true,
    'with only www.scryfall.com withdrawn the module row shows no chip');
  assert(!/Scryfall/.test(wwwOnly.document.getElementById('status').textContent),
    'and the status line does not name Scryfall');

  // Refused while turning the module on: the switch goes back off, and so does everything that
  // follows it, because setting `checked` by hand fires no change event of its own.
  const refused = createPage({
    url: 'chrome-extension://scryfall-toolkit/options.html',
    html: read('src/ui/options.html'),
    state: { deckEditorTools: false, settingsLanguage: 'en' }
  });
  refused.mock.permissions.siteOrigins.length = 0;
  refused.mock.permissions.deny = true;
  refused.script('src/core/set-filters.js');
  refused.script('src/core/i18n.js');
  refused.script('src/core/format-catalog.js');
  refused.script('src/ui/options.js');
  await settle();
  const moduleBox = refused.document.getElementById('deckEditorTools');
  moduleBox.checked = true;
  moduleBox.dispatchEvent(new refused.window.Event('change'));
  await settle();
  await settle();
  assertEqual(moduleBox.checked, false, 'a refused module switch goes back off');
  assert(refused.mock.state.deckEditorTools !== true, 'and is not saved on');
  assertEqual(['edhrecSuggestions', 'deckSearch', 'deckCleanUpImprover']
    .map(id => refused.document.getElementById(id).disabled), [true, true, true],
    'and its three tools are locked again under it');
  assertEqual([refused.document.getElementById('deckEditorList').hidden,
    refused.document.getElementById('deckEditorOff').hidden], [true, false],
    'and the section is back to the one line saying the module is off');
}

// The Scryfall Deckbuilder section: one line per feature, the settings that only matter while a
// feature is on behind its own "Настроить", and nothing else. The paragraphs that used to stand
// between the rows are behind each row's "?", and the technical story is in Diagnostics.
//
// Four claims, each a way the shape could be wrong while looking right: a row that is a slider
// rather than a box (which the rework removed), a feature with a paragraph under it (which makes
// the section a form), a disclosure that turns its feature on (which makes looking a decision),
// and technical internals in the user-facing text (which belongs in Diagnostics).
async function deckbuilderSectionTest() {
  console.log('options.js: the deck tools are a list of features, not a form');
  const html = read('src/ui/options.html');
  const deckPage = sectionHtml(html, 'deckbuilderGroup');
  const editor = sectionHtml(html, 'deckEditorGroup');
  assert(deckPage && editor, 'the deck page and the deck editor each have their own container');
  const section = deckPage + editor;

  // The seven features, each a row with a square box and a name. The ids are the settings the
  // modules read; the names say what the feature does rather than what control it adds.
  const rows = [...section.matchAll(/<div class="feature-row"[^>]*>[\s\S]*?<\/div>/g)];
  assert(rows.length >= 7, 'the section is a list of feature rows (' + rows.length + ' found)');
  for (const id of ['deckNoPrices', 'setTokens', 'stackedDeckCards', 'deckLegality',
    'edhrecSuggestions', 'deckSearch', 'deckCleanUpImprover']) {
    const at = section.indexOf(`id="${id}"`);
    assert(at > 0, `${id} is in the section`);
    const input = /<input[^>]*>/.exec(section.slice(section.lastIndexOf('<input', at)))[0];
    assert(/type="checkbox"/.test(input) && !/stk-check/.test(input),
      `${id} is a switch, like every feature switch on the page`);
  }
  // No paragraph of explanation and no nested frame: the explanation is behind the "?" and
  // the frame is what the rework removed.
  assert(!/<p class="hint">/.test(section), 'no paragraph of explanation stands in the section');
  assert(!/<fieldset/.test(section) && !/<legend/.test(section), 'and no fieldset or legend');
  // The technical story is gone from the user-facing text. It lives in Diagnostics, where the
  // URLs, the object names and the adapter's own words belong.
  const optionsSource = read('src/ui/options.js');
  const helpBlock = optionsSource.slice(
    optionsSource.indexOf('const FEATURE_HELP'), optionsSource.indexOf('const shotDialog'));
  for (const forbidden of ['window.Scryfall', 'window.ScryfallAPI', 'hooks', 'JSON', 'очередь',
    'через разметку']) {
    assert(!section.includes(forbidden), `the section does not mention ${forbidden}`);
    assert(!helpBlock.includes(forbidden), `the feature help does not mention ${forbidden}`);
  }
  // The cleanup settings are behind the feature's own disclosure, collapsed when the page
  // opens, and they are the three the module reads.
  const panelAt = section.indexOf('<div class="feature-panel" id="deckCleanUpPanel" hidden>');
  assert(panelAt > 0, 'the cleanup settings are in a panel that starts hidden');
  for (const id of ['cleanUpLandsInSingleton', 'sortEntriesPrimary', 'insertSortingHeadings']) {
    assert(section.indexOf(`id="${id}"`) > panelAt, `${id} is inside the cleanup panel`);
  }
  const toggleAt = section.indexOf('id="deckCleanUpToggle"');
  const toggle = section.slice(toggleAt, toggleAt + 200);
  assert(/aria-controls="deckCleanUpPanel"/.test(toggle) && /aria-expanded="false"/.test(toggle),
    'and the button names the panel and starts collapsed');

  // Runtime: the disclosure opens and closes without touching the feature or its values.
  const page = loadOptions({
    settingsLanguage: 'en',
    deckCleanUpImprover: false,
    cleanUpLandsInSingleton: true, sortEntriesPrimary: 'name', insertSortingHeadings: true
  });
  const { document, mock } = page;
  await settle();
  const q = id => document.getElementById(id);
  assertEqual(q('deckCleanUpPanel').hidden, true, 'the cleanup panel starts closed');
  const before = JSON.stringify(mock.state);
  q('deckCleanUpToggle').click();
  await settle();
  assertEqual(q('deckCleanUpPanel').hidden, false, 'opening it shows the settings');
  assertEqual(q('deckCleanUpToggle').getAttribute('aria-expanded'), 'true', 'and says so');
  assertEqual(mock.state.deckCleanUpImprover, false, 'and opening it does not turn the feature on');
  assertEqual([q('cleanUpLandsInSingleton').checked, q('sortEntriesPrimary').value,
    q('insertSortingHeadings').checked], [true, 'name', true],
    'and the saved values are drawn where the reader left them, whatever the switch says');
  q('deckCleanUpToggle').click();
  await settle();
  assertEqual(q('deckCleanUpPanel').hidden, true, 'closing it hides them again');
  assertEqual(mock.state.deckCleanUpImprover, false, 'and closing does not turn it off');
  assertEqual(JSON.stringify(mock.state), before,
    'and neither direction wrote to storage, so the panel is a disclosure and not a step');

  // The switch is the whole of turning the feature on: it saves on its own, with the panel shut.
  q('deckCleanUpImprover').checked = true;
  fireEvent(q('deckCleanUpImprover'), 'change');
  await settle();
  assertEqual(mock.state.deckCleanUpImprover, true,
    'and the switch saves without the panel ever being opened');

  // Every help button in the section names an entry, and each opens by click — and it is a
  // button, so it is reached by Tab and opened by Enter, which a `title` tooltip is not.
  for (const button of document.querySelectorAll('#deckbuilderGroup .feature-help')) {
    assert(!button.disabled, `the help named ${button.dataset.help} is an entry in the help table`);
  }
  document.querySelector('#deckbuilderGroup [data-help="deckLegality"]').click();
  await settle();
  assertEqual(document.getElementById('shotCaption').textContent, 'Check individual cards for Commander legality',
    'the legality help names the feature it is about');
  assert(/colour identity/.test(document.getElementById('shotNotes').textContent),
    'and carries the limit that used to stand in the body: it does not check the deck as a whole');
  assertEqual(document.getElementById('shotImage').hidden, true,
    'and no picture, because what moved here is a paragraph');

  // Both languages: the same rows, the names translated. A half-translated section is the
  // worst case of a page that reads as finished.
  const ru = loadOptions({ settingsLanguage: 'ru' });
  const en = loadOptions({ settingsLanguage: 'en' });
  assertEqual(ru.document.querySelector('label[for=deckLegality]').textContent.trim(),
    'Проверять допустимость карт в Commander', 'the row reads its Russian name in Russian');
  assertEqual(en.document.querySelector('label[for=deckLegality]').textContent.trim(),
    'Check individual cards for Commander legality', 'and its English name in English');
}

async function formatListTest() {
  console.log('options.js: format list');
  const page = loadOptions({});
  const { document, mock } = page;

  const rows = [...document.querySelectorAll('#formatList .format-item')];
  const { STK_FORMAT_CATALOG } = page.context;
  assertEqual(rows.length, STK_FORMAT_CATALOG.length, 'one row per catalog format');
  assertEqual(rows[0].dataset.key, 'standard', 'first row follows catalog order');
  assert(rows[0].title.includes('Standard'), 'row title names the format');
  assertEqual(rows[0].querySelector('.handle').textContent, '⠿', 'drag handle rendered');
  assertEqual(rows[0].draggable, true, 'row is draggable');
  assertEqual(rows[0].getAttribute('tabindex'), '0', 'row is focusable');

  const standard = rows.find(row => row.dataset.key === 'standard');
  assertEqual(standard.querySelector('input[type="checkbox"]').checked, true,
    'standard is visible by default');
  const premodern = rows.find(row => row.dataset.key === 'premodern');
  assertEqual(premodern.querySelector('input[type="checkbox"]').checked, true,
    'extra formats follow their own setting default');

  // Visibility checkbox persists formatVisibility.
  const standardBox = standard.querySelector('input[type="checkbox"]');
  standardBox.checked = false;
  fireEvent(standardBox, 'change');
  assertEqual(mock.state.formatVisibility, { standard: false },
    'hiding a format persists to formatVisibility');
  assert(standard.classList.contains('is-hidden'), 'hidden row gets is-hidden');
  assertEqual(document.getElementById('status').textContent, 'Порядок и видимость сохранены',
    'status confirms the reorder/visibility save');

  // Re-hide for a deterministic reorder test below.
  standardBox.checked = true;
  fireEvent(standardBox, 'change');
  assert(!standard.classList.contains('is-hidden'), 're-checking shows the row again');

  // ArrowRight swaps with the next row.
  keyDown(standard, 'ArrowRight');
  assertEqual(mock.state.formatOrder.slice(0, 2), ['alchemy', 'standard'],
    'ArrowRight moves the row one slot forward');

  // Drag and drop reorders too.
  const orderAfterKeys = [...mock.state.formatOrder];
  const dt = dataTransferObject();
  const pioneer = document.querySelector('#formatList [data-key="pioneer"]');
  const modern = document.querySelector('#formatList [data-key="modern"]');
  fireEvent(pioneer, 'dragstart', { dataTransfer: dt });
  assertEqual(dt.store['text/plain'], 'pioneer', 'dragstart records the dragged format');
  fireEvent(modern, 'drop', { dataTransfer: dt });
  const expected = [...orderAfterKeys];
  expected.splice(expected.indexOf('pioneer'), 1);
  expected.splice(expected.indexOf('modern'), 0, 'pioneer');
  assertEqual(mock.state.formatOrder, expected, 'drop moves the row next to the target');
  assertEqual(document.getElementById('status').textContent, 'Порядок и видимость сохранены',
    'drop confirms the save');
}

async function settingsTest() {
  console.log('options.js: basic settings');
  const page = loadOptions({});
  const { document, mock } = page;

  const darkTheme = document.getElementById('darkTheme');
  assertEqual(darkTheme.value, 'auto', 'the theme follows the system until it is chosen by hand');
  darkTheme.value = 'dark';
  fireEvent(darkTheme, 'change');
  assertEqual(mock.state.darkTheme, 'dark', 'choosing the dark theme persists the mode as text');
  assertEqual(document.getElementById('status').textContent, 'Сохранено', 'save confirmed in Russian');

  const exportFormat = document.getElementById('exportFormat');
  assertEqual(exportFormat.value, 'moxfield', 'export format defaults to with-sets');
  exportFormat.value = 'names';
  fireEvent(exportFormat, 'change');
  assertEqual(mock.state.exportFormat, 'names', 'export format persists');

  click(document.getElementById('openOptions'));
  assertEqual(mock.openOptionsPageCalls.length, 1, 'openOptions opens the options page');
}

async function setPlatformsTest() {
  console.log('options.js: three platform switches, no master, each with its own three places');
  const page = await groupReady(loadOptions({}));
  const { document, mock } = page;
  const F = page.context.STK_SET_FILTERS;
  const boxes = ['showPaper', 'showArena', 'showMtgo'].map(id => document.getElementById(id));
  const kept = () => F.PLATFORM_NAMES.filter(name =>
    mock.state.setFilters.platforms[name].show === true);
  assertEqual(boxes.map(box => box.checked), [true, true, true],
    'every platform starts shown, which is what a default has to mean');

  // Each change is fired on its own, because a switch that also wrote the other two would
  // pass a test that unticked two and fired once — which is what this test did for years.
  boxes[1].checked = false;
  fireEvent(boxes[1], 'change');
  await tick();
  boxes[2].checked = false;
  fireEvent(boxes[2], 'change');
  await tick();
  assertEqual(kept(), ['paper'], 'leaving Paper alone is stored as the only platform');

  // All three off is a choice, not a state to be rescued. The earlier build put a master
  // above these and quietly restored them, which meant unchecking the last one appeared to
  // do nothing and came back on reload.
  boxes[0].checked = false;
  fireEvent(boxes[0], 'change');
  await tick();
  assertEqual(kept(), [], 'and turning the last one off is stored as that, rather than undone');
  assertEqual(boxes.map(box => box.checked), [false, false, false], 'the boxes show it');

  // The requirement that a platform keeps its own places while it is off. The switch and the
  // three switches under it write different keys, and this is what proves neither rewrites
  // the other: a place changed while Paper is off is still there when it comes back.
  const paperSets = document.getElementById('showPaper-sets');
  paperSets.checked = false;
  fireEvent(paperSets, 'change');
  await tick();
  assertEqual(mock.state.setFilters.platforms.paper.areas.sets, false,
    "Paper's own places are still editable while Paper is off");
  assertEqual(kept(), [], 'and changing one of them did not switch Paper back on');
  boxes[0].checked = true;
  fireEvent(boxes[0], 'change');
  await tick();
  assertEqual(kept(), ['paper'], 'Paper comes back');
  assertEqual(mock.state.setFilters.platforms.paper.areas,
    { prints: true, search: true, sets: false },
    'and its places are exactly as they were left');
  // Nothing dims anything, and there is nothing to dim with: a switch that writes one key and
  // nine switches under it stay operable, because a disabled control is one the reader cannot
  // answer with — and the three places are the only record of what comes back with the switch.
  assert(!document.getElementById('visibilityGroup').disabled,
    'and nothing dims them, because there is no master switch to dim anything with');
  assert(!paperSets.disabled, 'including the place that is switched off itself');

  const stored = await groupReady(loadOptions({
    setFilters: { platforms: { paper: false, arena: false, mtgo: true } },
    setFiltersMigrated: true
  }));
  assertEqual(
    ['showPaper', 'showArena', 'showMtgo'].map(id => stored.document.getElementById(id).checked),
    [false, false, true],
    'a stored single-platform choice is restored'
  );
  assert(!stored.document.getElementById('setPlatformsAll'),
    'and there is no all-platforms row to restore');
}

// The hiding group, drawn from the model. The point of these is that the page cannot
// The visibility section, drawn from the model. The point of these is that the page cannot
// drift away from src/core/set-filters.js: a column the page shows and the model does not
// store is a switch that looks on and does nothing, which is the defect this whole
// section was rebuilt to end.
async function hidingGroupTest() {
  console.log('options.js: the visibility section is the model, drawn and not retyped');
  const page = await groupReady(loadOptions({ settingsLanguage: 'en' }));
  const { document, mock, context } = page;
  const F = context.STK_SET_FILTERS;
  const t = context.STK_I18N.t;
  const q = id => document.getElementById(id);

  // The shape first: a table of platforms, because a reader asking two questions about one
  // platform — "out of the dropdown, but still in the table" — needs a column and a row, and a
  // stack of three blocks with a disclosure under each cannot hold both answers at once.
  const heads = [...document.getElementById('platformHead').querySelectorAll('th')];
  assertEqual(heads.map(cell => cell.textContent),
    ['Platform', 'Show', 'Prints table', 'Search', 'Sets list'],
    'the five column headings are the model\'s own words, in the model\'s order');
  assert(heads.every(cell => cell.getAttribute('scope') === 'col'),
    'and every one of them is a column header, so a screen reader says the column when a box in it ' +
    'is reached rather than leaving the reader to count');

  const rows = [...document.getElementById('platformBody').querySelectorAll('tr')];
  assertEqual(rows.length, F.PLATFORM_NAMES.length, 'one row per platform in the model, and no others');
  for (const [index, name] of F.PLATFORM_NAMES.entries()) {
    const row = rows[index];
    const label = row.querySelector('th');
    assertEqual(label.textContent, F.PLATFORM_LABELS[name],
      `the row for ${name} is named with the platform, not with a setting`);
    assertEqual(label.getAttribute('scope'), 'row',
      `and it is a row header, so it is read out with each box in the row rather than once at the top`);
    // The platform's own box and its three places: four controls, all of them from the model.
    const places = [...row.querySelectorAll('input[data-which]')];
    assertEqual(places.map(box => box.dataset.which), F.AREA_NAMES,
      `${name} has one place per area in the model, in the model's order`);
    assertEqual(row.querySelectorAll('input[data-kind=show]').length, 1,
      `and exactly one box of its own for ${name}`);
    assertEqual(places.every(box => box.checked), true,
      `every place starts in force, like every other switch on a page nobody has touched`);
    // Every cell of the row, against every heading above it — in order, by column.
    //
    // This is the assertion that was missing when the Show box was prepended instead of
    // appended: every id was right, every box behaved, and the table drew each control under
    // the heading for the column to its left. Reading boxes by id cannot see that; reading the
    // row left to right against the header can, and it is the only reading that describes what
    // the page looks like.
    assertEqual([...row.children].map(cell => {
      const box = cell.querySelector('input');
      return box ? box.dataset.which || 'show' : cell.textContent.trim();
    }),
      [F.PLATFORM_LABELS[name], 'show', ...F.AREA_NAMES],
      `the ${name} row has a cell for each heading, in the headings' order, so no box is drawn ` +
      'under the wrong column');
  }

  // Checked means shown, everywhere in the table, with no exception to remember. The columns
  // are not labelled "hide", the boxes are not inverted, and a default is everything ticked —
  // so the page can be read with no knowledge of this file at all.
  assertEqual([q('showPaper').checked, q('showArena').checked, q('showMtgo').checked], [true, true, true],
    'Paper starts shown, and the two digital platforms start shown too');

  // Every box is named by what it does, in words that include the platform. Twelve checkboxes
  // are twelve anonymous targets otherwise, and the row header is not enough: a screen reader
  // announces a row header once, so three of the four boxes in it would go by unsaid.
  for (const name of F.PLATFORM_NAMES) {
    const platform = F.PLATFORM_LABELS[name];
    assertEqual(q('show' + name[0].toUpperCase() + name.slice(1)).getAttribute('aria-label'),
      `${platform}: show`, `${name} is announced by its name and what its own box is for`);
    for (const area of F.AREA_NAMES) {
      const box = q('show' + name[0].toUpperCase() + name.slice(1) + '-' + area);
      // `t` and not the model's own string: the model holds Russian and the page is English, so
      // comparing against the model would pass only if the name were never translated. The
      // language is named rather than left to the default, which is Russian.
      assertEqual(box.getAttribute('aria-label'), `${platform}: ${t(F.AREAS[area].aria, 'en')}`,
        `${name}'s ${area} box is announced by name and purpose, not by its column alone`);
      assert(!/[А-Яа-я]/.test(box.getAttribute('aria-label')),
        'and in the page language rather than the model\'s');
    }
  }

  // The two answers a reader who wants Arena in the table but out of the dropdown has to be
  // able to give, and they are two boxes on one row. With one shared list of places this was
  // impossible: the same three boxes would have moved all three platforms, or answering about
  // one place would have moved the other two.
  const arenaSearch = q('showArena-search');
  const arenaPrints = q('showArena-prints');
  arenaSearch.checked = false;
  fireEvent(arenaSearch, 'change');
  await tick();
  assertEqual(mock.state.setFilters.platforms.arena.areas.search, false,
    'one place of one platform is stored on its own');
  assertEqual(mock.state.setFilters.platforms.arena.areas.prints, true,
    'the same platform keeps its other places');
  assertEqual(mock.state.setFilters.platforms.paper.areas.search, true,
    'and Paper keeps all of its own, which is the whole point of the shape');
  assertEqual(mock.state.setFilters.platforms.mtgo.areas.search, true,
    'as does Magic Online');
  arenaPrints.checked = false;
  fireEvent(arenaPrints, 'change');
  await tick();
  assertEqual(mock.state.setFilters.platforms.arena.areas,
    { prints: false, search: false, sets: true },
    'and the third place is untouched by the two that were changed');
  assertEqual(mock.state.setFilters.platforms.paper.areas,
    { prints: true, search: true, sets: true },
    'while Paper is still entirely in force, so the page can be in two states at once');

  // A platform switched off: its own box is empty, its three place boxes are empty and out of
  // reach, and its row is dimmed. That is the page saying what is in force.
  //
  // None of it is allowed to reach the stored value. The three places are what the reader
  // chose, and a page that empties them because the platform is off would throw the choice
  // away — which is the one thing "turning a platform off keeps its settings" must not mean.
  const arena = q('showArena');
  arena.checked = false;
  fireEvent(arena, 'change');
  await tick();
  assertEqual(mock.state.setFilters.platforms.arena.show, false,
    'the platform box stores its own key');
  assertEqual(mock.state.setFilters.platforms.arena.areas,
    { prints: false, search: false, sets: true },
    'and leaves its three places exactly as they were, while it is off');
  assertEqual(arena.checked, false, 'and its own box is drawn empty');
  assertEqual(arena.disabled, false,
    'while the platform box stays operable, because it is the only way back and a disabled ' +
    'control that is the only way out of a state is a trap');
  assertEqual([...rows[1].querySelectorAll('input[data-which]')]
    .map(box => [box.checked, box.disabled]),
    [[false, true], [false, true], [false, true]],
    'its three place boxes are drawn empty and disabled, and the one that is still on in the ' +
    'stored value is drawn empty too — the boxes say what is in force, not what is stored');

  // Re-enabling brings the places back as they were, rather than as the defaults. This is the
  // case where the two answers above survive: a reader who turns Arena off for a moment and
  // back on has not asked to have Arena's places reset.
  arena.checked = true;
  fireEvent(arena, 'change');
  await tick();
  assertEqual(mock.state.setFilters.platforms.arena.show, true, 'the platform comes back');
  assertEqual(mock.state.setFilters.platforms.arena.areas,
    { prints: false, search: false, sets: true },
    'with all three of its own choices intact, which is what came back with it');
  assertEqual([...rows[1].querySelectorAll('input[data-which]')]
    .map(box => [box.checked, box.disabled]), [[false, false], [false, false], [true, false]],
    'and the boxes show those choices again, editable');

  // A reader who unticks all three places on a platform that is on has said so. Nothing puts
  // them back, and nothing moves the platform's own box either — the page has no opinion about
  // a choice like that, and one that tidied it up would be a setting the reader cannot set.
  for (const id of ['showPaper-prints', 'showPaper-search', 'showPaper-sets']) {
    q(id).checked = false;
    fireEvent(q(id), 'change');
  }
  await tick();
  assertEqual(mock.state.setFilters.platforms.paper.areas,
    { prints: false, search: false, sets: false }, 'all three places of a shown platform can be off');
  assertEqual(q('showPaper').checked, true, 'and the platform box is not moved on the reader\'s behalf');
  for (const id of ['showPaper-prints', 'showPaper-search', 'showPaper-sets']) {
    q(id).checked = true;
    fireEvent(q(id), 'change');
  }
  await tick();

  // And the model hands the page back exactly what the page stored, so the page and the
  // rules cannot disagree about what a reader chose.
  const stored = mock.state.setFilters;
  assertEqual(F.effective(stored).platforms.arena.areas,
    stored.platforms.arena.areas,
    'the model reads the page\'s own value back');
  assertEqual(Object.keys(stored.platforms.arena).sort(), ['areas', 'show'],
    'and a platform holds nothing but a box and its three places');

  // The prices: two groups rather than four switches, because a currency is a column of numbers
  // and a shop is a link. Positive, like everything else here, and the assertion is in the
  // direction that matters — unticking one turns that one off and leaves the other three on.
  //
  // Read as caption-then-boxes, which is the arrangement: a caption beside its boxes needs a
  // column as wide as the longest caption and that column is empty on every other row.
  const priceList = document.getElementById('priceList');
  const priceGroups = [...priceList.querySelectorAll('.pair-group')];
  assertEqual(priceGroups.map(row => row.querySelector('.pair-caption').textContent),
    ['Prices', 'Store links'],
    'the two groups are the model\'s two, in the model\'s order, each with its own caption');
  assertEqual(priceGroups.map(row => [...row.querySelectorAll('.pair-items input[data-which]')]
    .map(box => box.dataset.which)),
    [['usd', 'tix', 'eur', 'cardtrader'], ['tcg', 'cardhoarder', 'cardmarket']],
    'and each holds the kinds the model put in it, so a kind cannot be left out of a group');
  assert(priceGroups.every(group => group.firstElementChild.classList.contains('pair-caption')),
    'with the caption above the boxes rather than beside them, so there is no empty column ' +
    'between a label and the control it labels');
  // The CardTrader column is the one price that starts off. It is not a column Scryfall draws, and
  // without a token there is nothing to put in it, so "on" would draw an empty column for every
  // reader who has never heard of the feature.
  assertEqual([...priceList.querySelectorAll('input[data-which]')].map(box => box.checked),
    [true, true, true, false, true, true, true],
    'every price but the CardTrader column starts shown, which is what a default has to mean');
  assertEqual([...priceList.querySelectorAll('input[data-which]')]
    .map(box => box.getAttribute('aria-label')),
    ['USD: show', 'TIX: show', 'EUR: show', 'CardTrader: show', 'TCGplayer: show', 'Cardhoarder: show', 'Cardmarket: show'],
    'and each is announced by its name and what it is for');
  const priceBox = kind => q('price-' + kind);
  priceBox('tcg').checked = false;
  fireEvent(priceBox('tcg'), 'change');
  await tick();
  assertEqual(mock.state.setFilters.prices,
    { usd: true, tix: true, eur: true, cardtrader: false, tcg: false, cardhoarder: true, cardmarket: true },
    'unticking one kind of price turns that one off alone');
  assertEqual(mock.state.setFilters.platforms.paper.areas.prints, true,
    'and touching a price touches no platform');
  // Cardmarket is a shop and the euro column is a currency, so the two are two switches: one hides
  // a link and the other hides a column. The old build had one button doing both, which meant the
  // answer to "hide the euro price" lived under a shop's name.
  priceBox('cardmarket').checked = false;
  fireEvent(priceBox('cardmarket'), 'change');
  await tick();
  assertEqual(mock.state.setFilters.prices.cardmarket, false,
    'and Cardmarket can be hidden on its own, which is what a reader who does not trade there ' +
    'needs');
  priceBox('cardmarket').checked = true;
  fireEvent(priceBox('cardmarket'), 'change');
  await tick();
  // And the box reads back what it stored, which is the half an inverted group gets wrong: the
  // page writes "shown" and reads "hidden", or the other way round, and the boxes end up showing
  // the opposite of what the page is doing.
  priceBox('tcg').checked = true;
  fireEvent(priceBox('tcg'), 'change');
  await tick();
  assertEqual([...priceList.querySelectorAll('input[data-which]')].map(box => box.checked),
    [true, true, true, false, true, true, true],
    'and ticking it back shows the prices it started with rather than leaving one stuck');

  // The EUR box and the CardTrader column are two columns with two boxes, and this is what the
  // rework is about. They used to be one question — a source dropdown that chose which of the two
  // filled the euro column, blocked while the EUR box was clear — so a reader who wanted
  // CardTrader's prices and not Cardmarket's could not ask for it at all. The two boxes are
  // independent now, and each answers for its own column.
  const euroBox = q('price-eur');
  const columnBox = q('price-cardtrader');
  euroBox.checked = false;
  fireEvent(euroBox, 'change');
  await tick();
  assertEqual(mock.state.setFilters.prices.eur, false, 'unticking EUR stores that the column is off');
  assertEqual([columnBox.disabled, columnBox.checked], [true, false],
    'and leaves the CardTrader column exactly as it was — blocked for want of a token, not by EUR');
  euroBox.checked = true;
  fireEvent(euroBox, 'change');
  await tick();
  assertEqual(mock.state.setFilters.prices.eur, true, 'ticking it back turns the euro column back on');

  // A profile from before the CardTrader column had a box: its answer is in `euroPriceSources`, and
  // the migration translates it once into the two columns it described. `ct` meant a CardTrader
  // column and no Cardmarket one, `both` meant both, `none` meant neither. This is the reader who
  // reported the old behaviour as a bug, and their answer has to come across.
  const legacyColumn = await groupReady(loadOptions({
    settingsLanguage: 'en',
    euroPriceSources: 'ct',
    // A token, because the column's box is drawn off without one and this case is about what the
    // migration did with the reader's answer rather than about the block.
    cardtraderToken: 'ct-token-1',
    setFiltersMigrated: true,
    setFilters: {
      platforms: {
        paper: { show: true, areas: { prints: true, search: true, sets: true } },
        arena: { show: true, areas: { prints: true, search: true, sets: true } },
        mtgo: { show: true, areas: { prints: true, search: true, sets: true } }
      },
      prices: { usd: true, tix: true, tcg: true, cardhoarder: true, cardmarket: true },
      tokens: true, showCaster: true, showStores: true
    }
  }));
  assertEqual([legacyColumn.mock.state.setFilters.prices.eur, legacyColumn.mock.state.setFilters.prices.cardtrader],
    [false, true], 'a stored "ct" becomes CardTrader on and the euro column off, which is what it meant');
  assertEqual(legacyColumn.document.getElementById('price-eur').checked, false,
    'and the EUR box shows the euro column off');
  assertEqual(legacyColumn.document.getElementById('price-cardtrader').checked, true,
    'while the CardTrader box shows its column on');

  // The CardTrader column needs the token, so its box is out of reach until one is saved: a box
  // that could turn on a request that cannot be made is a box that lies.
  const noToken = await groupReady(loadOptions({ settingsLanguage: 'en' }));
  const noTokenColumn = noToken.document.getElementById('price-cardtrader');
  assertEqual([noTokenColumn.disabled, noTokenColumn.checked], [true, false],
    'without a token the CardTrader column is blocked and drawn off');
  noTokenColumn.checked = true;
  fireEvent(noTokenColumn, 'change');
  await tick();
  assertEqual(noTokenColumn.checked, false,
    'and a box the page drew off cannot be turned on by a script');
  assertEqual(noToken.mock.state.setFilters.prices.cardtrader !== true, true,
    'so nothing that cannot work is stored');

  // Saving a token unlocks it.
  const reconnect = await groupReady(loadOptions({ settingsLanguage: 'en', cardtraderToken: 'ct-token-1' }));
  const reconnectColumn = reconnect.document.getElementById('price-cardtrader');
  assertEqual(reconnectColumn.disabled, false, 'with a token the CardTrader column is reachable');
  reconnectColumn.checked = true;
  fireEvent(reconnectColumn, 'change');
  await tick();
  await tick();
  assertEqual(reconnect.mock.state.setFilters.prices.cardtrader, true, 'and turning it on stores it');

  // The Caster marker. Its old switch read "hide" and this one reads "show", so the stored key
  // was renamed rather than inverted in place — the rename is what lets the migration tell the
  // two senses apart, and a rename that were done as a bare inversion would flip the marker for
  // every reader on the first page load after an update.
  assertEqual(q('setCaster').checked, true, 'the Caster marker starts shown');
  assertEqual(q('setCaster').parentElement.textContent.trim(), 'Show Caster ON indicator',
    'and it says what the box does, in the page language');
  q('setCaster').checked = false;
  fireEvent(q('setCaster'), 'change');
  await tick();
  assertEqual(mock.state.setFilters.showCaster, false, 'unticking it stores "not shown"');
  q('setCaster').checked = true;
  fireEvent(q('setCaster'), 'change');
  await tick();
  assertEqual(mock.state.setFilters.showCaster, true, 'and ticking it back stores "shown"');

  // The whole "Buy This Card" block. It is not a price kind — it is the container the three shop
  // links live in — so it is stored on its own key, and the box is the general switch over the
  // shops the group above it lists one by one.
  assertEqual(q('setStores').checked, true, 'the store block starts shown');
  assertEqual(q('setStores').parentElement.textContent.trim(), 'Show the “Buy This Card” block',
    'and it names the block rather than a shop, because that is what it hides');
  q('setStores').checked = false;
  fireEvent(q('setStores'), 'change');
  await tick();
  assertEqual(mock.state.setFilters.showStores, false,
    'unticking it stores that the whole block is hidden');
  assertEqual(mock.state.setFilters.prices,
    { usd: true, tix: true, eur: true, cardtrader: false, tcg: true, cardhoarder: true, cardmarket: true },
    'and it turns no price off in storage: the block is the general switch and the prices are the ' +
    'particular ones, so hiding the block does not lose the reader\'s per-price choices');
  // What the reader sees instead: a shop is a link inside that block, so with the block hidden
  // its box has nowhere to be shown and is drawn off and out of reach. The three currencies are
  // columns and are not in the block, so they are left alone.
  assertEqual([...priceList.querySelectorAll('input[data-which]')].map(box => [box.checked, box.disabled]),
    [[true, false], [true, false], [true, false], [false, true], [false, true], [false, true], [false, true]],
    'and the three shop boxes are drawn empty and disabled while the block is off, and the ' +
    'CardTrader column stays blocked for want of a token rather than by the block');
  q('setStores').checked = true;
  fireEvent(q('setStores'), 'change');
  await tick();
  assertEqual(mock.state.setFilters.showStores, true, 'and ticking it back stores "shown"');
  assertEqual([...priceList.querySelectorAll('input[data-which]')].map(box => [box.checked, box.disabled]),
    [[true, false], [true, false], [true, false], [false, true], [true, false], [true, false], [true, false]],
    'with the prices back as the reader left them, which is what drawing them from the stored ' +
    'values rather than writing to them buys');

  // The old flat keys are gone from the page. A control that still wrote one of them
  // would look exactly like the new one and stop hiding anything, because nothing
  // reads those keys any more.
  const script = read('src/ui/options.js');
  for (const key of ['hideNonTournamentSets', 'hideOversizedSets', 'hideForeignBlackBorder',
    'hideNonEnglishPrints', 'hideDigitalSets', 'onlyCardmarket', 'hideCasterIndicator']) {
    assert(!new RegExp(`storage\\.local\\.set\\(\\{[^}]*${key}`).test(script),
      `options.js never writes ${key} any more`);
  }
  for (const id of REMOVED_IDS) {
    assert(!read('src/ui/options.html').includes(`id="${id}"`), `options.html has no #${id}`);
  }
}

// The one thing that must not go wrong quietly: a reader whose old switches were never
// migrated must see them on the settings page, not the defaults. They are shown the
// card page only if they visit one.
async function hidingMigrationTest() {
  console.log('options.js: the settings page migrates what the card page would have');
  const old = {
    hideNonTournamentSets: true,
    hideForeignBlackBorder: true,
    hideNonEnglishPrints: true,
    hideOversizedSets: true,
    onlyCardmarket: true,
    hideCasterIndicator: true,
    deckTokens: false,
    setPlatforms: ['paper']
  };
  const page = await groupReady(loadOptions(old));
  const { document, mock } = page;
  const F = page.context.STK_SET_FILTERS;

  assertEqual(mock.state.setFilters, F.migrate(old),
    'the same shape the card page would have stored, key for key');
  assertEqual(mock.state.setFiltersMigrated, true, 'and the flag is written, so it is not done twice');

  // What the reader is shown. The platform whitelist was the only one of the old switches
  // with somewhere to go; the four set rules had none, and a page that drew them would be
  // offering a setting nothing reads.
  assertEqual([document.getElementById('showPaper').checked,
    document.getElementById('showArena').checked,
    document.getElementById('showMtgo').checked], [true, false, false],
    'and the platform list is drawn as the whitelist left it');
  assertEqual([...document.getElementById('platformBody').querySelectorAll('input[data-which]')]
    .slice(0, 3).map(box => box.checked), [true, true, true],
    'with all three of its places in force, because that old shape named no place');
  // Arena was off in that old whitelist, and its three places are drawn with it — not kept at
  // their defaults and shown as if they were live. What they hold underneath is not thrown away.
  assertEqual([...document.getElementById('platformBody').querySelectorAll('tr')[1]
    .querySelectorAll('input[data-which]')].map(box => [box.checked, box.disabled]),
    [[false, true], [false, true], [false, true]],
    'and the two platforms that were off are drawn dimmed and out of reach, with their places intact');
  assertEqual(mock.state.setFilters.platforms.arena.areas,
    { prints: true, search: true, sets: true },
    'while the stored places under them are untouched, so the platforms come back as they were');
  assertEqual([...document.getElementById('priceList').querySelectorAll('input[data-which]')]
    .map(box => box.checked),
  [false, false, true, false, false, false, true],
  'and the kinds that one switch used to turn off are all drawn as off — which is what "only ' +
  'Cardmarket" meant — while Cardmarket and the euro column, which is its price, stay ticked, and ' +
  'the CardTrader column stays off, which is its default');
  // The marker used to be stored as "hide". Its box now reads "show", so a reader who had it
  // hidden is drawn with it unticked. Reading the old boolean the new way round would have
  // drawn it ticked — a box that looks like the setting they had, meaning the opposite.
  assertEqual(document.getElementById('setCaster').checked, false,
    'and the Caster marker, which was stored as a hide and is now a "show" box drawn empty');
  assertEqual(mock.state.setFilters.showCaster, false,
    'stored the way the box reads, which is the opposite of what the old key said');
  assert(document.getElementById('setTokens').checked === false,
    'and the deck tokens, whose old switch was positive');
  // The four removed rules are not on the page and nothing of them is in what was stored, so
  // a reader who had every one of them on gets every set back. That is the one part of the
  // migration that cannot be carried across: "hide this set" is not a thing this shape can
  // say, and answering it any other way would be inventing a setting.
  assertEqual(Object.keys(mock.state.setFilters).sort(),
    ['platforms', 'prices', 'showCaster', 'showStores', 'tokens'],
    'and nothing from any of the four removed rules is left in the stored shape');
  assert(!('caster' in mock.state.setFilters),
    'and the key that stored the marker the other way round is gone rather than kept beside it');

  // A reader already migrated to one of the earlier nested shapes must not be migrated twice,
  // and their platform choice must survive the change of words. This is the case the reduction
  // is most likely to lose: a stored block written by 1.1.4–1.3.0 or by 1.4.x–1.5.x is neither
  // the flat booleans of the first migration nor the per-platform shape of this one.
  const stale = await groupReady(loadOptions({
    ...old, setFiltersMigrated: true,
    setFilters: {
      setsEnabled: true,
      platforms: { paper: true, arena: false, mtgo: true },
      areas: { prints: false, search: true, sets: true },
      sets: {
        nonTournament: true,
        oversized: false,
        foreignOnly: true,
        foreignBlackBorder: { surfaces: 'sets-prints', which: ['4bb'] },
        nonEnglish: { surfaces: 'sets-prints', which: ['portal', 'secret-lair', 'other'] }
      }
    }
  }));
  // What is asserted here is what the page drew, because that is what the reader sees: a
  // value already marked migrated is not written back, so storage still holds the old
  // shape and asking `effective()` about it would test the stored value rather than the
  // migration.
  assertEqual(
    ['showPaper', 'showArena', 'showMtgo'].map(id => stale.document.getElementById(id).checked),
    [true, false, true], 'the 1.1.4 platform switches are drawn as stored');
  assertEqual(
    ['showPaper-prints', 'showPaper-search', 'showPaper-sets']
      .map(id => stale.document.getElementById(id).checked),
    [false, true, true],
    'and its one shared list of places is drawn on every platform, unchanged — the reader ' +
    'made one answer, not three');

  // The same reader one shape later, from 1.4.x–1.5.x, where the shared list still existed and
  // Paper carried five rules that are gone.
  const newer = await groupReady(loadOptions({
    ...old, setFiltersMigrated: true,
    setFilters: {
      platforms: { paper: true, arena: true, mtgo: false },
      areas: { prints: true, search: false, sets: true },
      paper: {
        ancillary: false,
        nonEnglish: 'analogue',
        nonTournament: true, oversized: true, noEnglishSets: false,
        foreignBlackBorder: { '4bb': false, fbb: false, bchr: false }
      }
    }
  }));
  assertEqual(
    ['showPaper', 'showArena', 'showMtgo'].map(id => newer.document.getElementById(id).checked),
    [true, true, false], 'and the 1.4.x platform switches are drawn as stored');
  assertEqual(
    ['showArena-search', 'showArena-prints', 'showArena-sets']
      .map(id => newer.document.getElementById(id).checked),
    [false, true, true],
    'with that build\'s single list of places spread over all three platforms, Magic Online ' +
    'included — a platform that is switched off keeps the places it had, so it comes back ' +
    'as it was rather than as the defaults');

  // Storage still holds the old shapes, and that is correct: a value already marked migrated
  // is not written back, because writing a half-translated one back would destroy the very
  // thing that says which of the two older shapes this reader is on. The page drew this
  // shape's answer from it and left the original alone.
  assertEqual(Object.keys(stale.mock.state.setFilters).sort(),
    ['areas', 'platforms', 'sets', 'setsEnabled'],
    'and the 1.1.4 value is left in storage rather than half-rewritten');

  // Both stored values are still in their old shape, so asking the model to read them is
  // asking about the migration, and it has to give the same answer the page drew above. Two
  // readers, two old shapes, one model, and the page and the model agreeing on both.
  const staleStored = F.upgrade(stale.mock.state.setFilters);
  assertEqual([staleStored.platforms.arena.show, staleStored.platforms.paper.areas.prints],
    [false, false], 'and the model reads the 1.1.4 value the same way the page drew it');
  const newerStored = F.upgrade(newer.mock.state.setFilters);
  assertEqual([newerStored.platforms.mtgo.show, newerStored.platforms.arena.areas.search],
    [false, false], 'and the 1.4.x value too');
}

async function lockedDependentsTest() {
  console.log('options.js: master switches lock their own settings');
  const page = await groupReady(loadOptions({}));
  const { document, mock } = page;
  const cardClip = document.getElementById('clipboard');
  const format = document.getElementById('exportFormat');
  const plus = document.getElementById('printAddButtons');
  assertEqual([format.disabled, plus.disabled], [false, false], 'CardClip on leaves its settings usable');

  cardClip.checked = false;
  fireEvent(cardClip, 'change');
  assertEqual([format.disabled, plus.disabled], [true, true], 'turning CardClip off locks the copy format and the plus button');
  assertEqual(document.getElementById('clipboardPanel').hidden, true,
    'the switch does not open or close the settings: the arrow does');
  assert(document.getElementById('clipboard').closest('.feature-end'),
    'CardClip is a row like every other feature, its switch on the right edge');
  assertEqual(mock.state.clipboard, false, 'the CardClip switch persists');
  cardClip.checked = true;
  fireEvent(cardClip, 'change');
  assertEqual([format.disabled, plus.disabled], [false, false], 'and turning it back on releases them');

  const tags = document.getElementById('tags');
  const kinds = document.getElementById('tagKinds');
  const taggerLink = document.getElementById('taggerSearchLinks');
  tags.checked = false;
  fireEvent(tags, 'change');
  assertEqual([document.getElementById('cardTags').disabled, document.getElementById('artTags').disabled,
    document.getElementById('relationships').disabled], [true, true, true], 'turning tags off locks their kinds');
  assertEqual(kinds.hidden, true, 'the kinds are behind the arrow of the Tags row, closed when the page opens');
  document.getElementById('tagsToggle').click();
  assertEqual(kinds.hidden, false, 'and the arrow opens them whatever the switch says');
  assertEqual([...kinds.querySelectorAll('label > input[type=checkbox]')].map(input => input.id),
    ['cardTags', 'artTags', 'relationships'], 'each kind a switch inside its own label');
  assertEqual(kinds.getAttribute('role'), 'group', 'and the panel is a named group for a screen reader');
  assertEqual(taggerLink.disabled, false, 'the Tagger link stays available on its own');
  assertEqual(taggerLink.checked, false, 'and keeps its own value');

  // The deck editor module is a switch over three tools, and one of them (the cleanup) is a switch
  // over its own settings. Locks nest: the module off locks the cleanup's settings too, and turning
  // the module back on gives back exactly what the cleanup's own switch says.
  const q = id => document.getElementById(id);
  const tools = ['edhrecSuggestions', 'deckSearch', 'deckCleanUpImprover'];
  const cleanUp = ['cleanUpLandsInSingleton', 'sortEntriesPrimary', 'insertSortingHeadings'];
  const locked = ids => ids.map(id => q(id).disabled);
  assertEqual(q('deckEditorTools').checked, false, 'the deck editor module is off on a page with nothing stored');
  assert(q('deckEditorTools').closest('.feature-row'), 'the module\'s switch is the first row of its section');
  assertEqual([q('deckEditorList').hidden, q('deckEditorOff').hidden], [true, false],
    'off, the section is one line saying so, and the three tools are not on show');
  assertEqual([...locked(tools), ...locked(cleanUp)], [true, true, true, true, true, true],
    'and its three tools and the cleanup\'s settings are locked under it');
  q('deckEditorTools').checked = true;
  fireEvent(q('deckEditorTools'), 'change');
  await settle(); // turning the module on asks for Scryfall's own hosts first (granted at install)
  assertEqual(mock.state.deckEditorTools, true, 'the module switch persists');
  assertEqual([...locked(tools), ...locked(cleanUp)], [false, false, false, false, false, false],
    'turning the module on releases the tools, and the cleanup\'s settings with the cleanup on');
  assertEqual([q('deckEditorList').hidden, q('deckEditorOff').hidden], [false, true], 'and shows them');

  q('deckCleanUpImprover').checked = false;
  fireEvent(q('deckCleanUpImprover'), 'change');
  assertEqual([...locked(tools), ...locked(cleanUp)], [false, false, false, true, true, true],
    'the cleanup off locks only its own settings');
  q('deckEditorTools').checked = false;
  fireEvent(q('deckEditorTools'), 'change');
  q('deckEditorTools').checked = true;
  fireEvent(q('deckEditorTools'), 'change');
  await settle();
  assertEqual(locked(cleanUp), [true, true, true],
    'and the module going off and on again does not release settings whose own switch is off');
  assertEqual([mock.state.deckSearch, mock.state.deckCleanUpImprover], [undefined, false],
    'the module switch never writes the tools\' own values');
}

// The page is in tabs (2.5.0). The list and the hidden panels are the script's doing, so without
// it every section is still there; the tab is in the address and remembered for the next visit.
async function tabsTest() {
  console.log('options.js: the settings are in tabs');
  const html = read('src/ui/options.html');
  assert(/<nav class="tabs" id="tabs" role="tablist"[^>]*hidden>/.test(html),
    'the tab list starts hidden, so the page without its script is one long page');
  assert(!/class="tab-panel"[^>]*hidden/.test(html), 'and no panel is hidden in the markup');

  const page = loadOptions({});
  const { document } = page;
  await settle();
  const tabs = [...document.querySelectorAll('#tabs [role="tab"]')];
  const panel = name => document.getElementById('tab-' + name);
  const shown = () => tabs.filter(tab => !panel(tab.id.slice(7)).hidden).map(tab => tab.id.slice(7));
  assertEqual(document.getElementById('tabs').hidden, false, 'the script shows the list');
  assertEqual(shown(), ['card'], 'and opens on the first tab when nothing says otherwise');
  assertEqual(tabs.map(tab => tab.getAttribute('aria-selected')).filter(v => v === 'true').length, 1,
    'one tab is selected');
  assertEqual(tabs.filter(tab => tab.getAttribute('tabindex') === '0').map(tab => tab.id), ['tabbtn-card'],
    'and only it is in the Tab order, the rest are reached with the arrows');
  document.getElementById('tabbtn-deck-editor').click();
  assertEqual(shown(), ['deck-editor'], 'a click opens its panel and hides the others');
  assertEqual(page.window.localStorage.getItem('stkOptionsTab'), 'deck-editor', 'and it is remembered');
  // The tab buttons name their panel with aria-controls, as the feature rows' disclosure buttons do,
  // and the disclosure rule once took them too: each click then flipped the panel a second time, so
  // a tab opened its panel and shut it again, and the page showed nothing until it was reloaded.
  for (const name of ['visibility', 'legality', 'visibility', 'visibility']) {
    document.getElementById('tabbtn-' + name).click();
    assertEqual(shown(), [name], 'a click on "' + name + '" leaves its panel shown, however often it is clicked');
    assertEqual(document.getElementById('tabbtn-' + name).hasAttribute('aria-expanded'), false,
      'and the tab is not a disclosure button');
  }
  document.getElementById('tabbtn-deck-editor').click();
  const keyOn = keyDown;
  keyOn(document.getElementById('tabbtn-deck-editor'), 'ArrowDown');
  assertEqual(shown(), ['collection'], 'the arrow moves to the next tab');
  keyOn(document.getElementById('tabbtn-collection'), 'End');
  assertEqual(shown(), ['about'], 'End goes to the last');
  keyOn(document.getElementById('tabbtn-about'), 'ArrowDown');
  assertEqual(shown(), ['card'], 'and past the last, the arrow wraps to the first');
  keyOn(document.getElementById('tabbtn-card'), 'ArrowUp');
  assertEqual(shown(), ['about'], 'and back');

  const again = loadOptions({}, { localStorage: { stkOptionsTab: 'search' } });
  await settle();
  assertEqual(again.document.getElementById('tab-search').hidden, false, 'the next visit opens on the tab left open');
  const unknown = loadOptions({}, { localStorage: { stkOptionsTab: 'gone' } });
  await settle();
  assertEqual(unknown.document.getElementById('tab-card').hidden, false,
    'and a remembered tab that no longer exists falls back to the first');
}

// The settings page wears the Scryfall theme setting: light when it says light, dark when it says dark.
async function pageThemeTest() {
  console.log('options.js: the page follows the theme setting');
  const light = loadOptions({ darkTheme: 'light' });
  await settle();
  assertEqual(light.document.documentElement.dataset.theme, 'light', 'a stored light theme lights the page');
  const select = light.document.getElementById('darkTheme');
  select.value = 'dark';
  fireEvent(select, 'change');
  assertEqual(light.document.documentElement.dataset.theme, 'dark', 'and choosing dark darkens it at once');
  const dark = loadOptions({ darkTheme: 'dark' });
  await settle();
  assertEqual(dark.document.documentElement.dataset.theme, 'dark', 'a stored dark theme keeps it dark');
  const css = read('src/ui/options.css');
  assert(/html\[data-theme="light"\]\{[^}]*--c211f28/.test(css), 'and the light palette is a block of variables in the stylesheet');
  assert(!/#[0-9a-fA-F]{6}\b/.test(css.replace(/(:root|html\[data-theme="light"\][^{]*)\{[^}]*\}/g, '')),
    'with no colour written outside the two palettes and the light theme's own rules, so no rule can stay dark in the light theme');
}

async function themeModeTest() {
  console.log('options.js: theme mode');
  // Installations from before the three-way choice stored a boolean, so the
  // page has to show what that boolean meant.
  const legacy = loadOptions({ darkTheme: true });
  assertEqual(legacy.document.getElementById('darkTheme').value, 'dark', 'a stored true opens on the dark theme');
  const legacyLight = loadOptions({ darkTheme: false });
  assertEqual(legacyLight.document.getElementById('darkTheme').value, 'light', 'a stored false opens on the light theme');
  const stored = loadOptions({ darkTheme: 'light' });
  assertEqual(stored.document.getElementById('darkTheme').value, 'light', 'a stored mode is shown as it is');
}

async function languageTest() {
  console.log('options.js: settings language');
  const page = loadOptions({});
  const { document, mock } = page;
  assertEqual(document.documentElement.lang, 'ru', 'document language starts Russian');

  const settingsLanguage = document.getElementById('settingsLanguage');
  assertEqual(settingsLanguage.value, 'auto', 'the language select starts on the browser-following choice');
  settingsLanguage.value = 'en';
  fireEvent(settingsLanguage, 'change');
  assertEqual(mock.state.settingsLanguage, 'en', 'language choice persists');
  assertEqual(document.documentElement.lang, 'en', 'document language switches to English');
  assertEqual(document.getElementById('status').textContent, 'Saved', 'status is translated on the fly');
}

// What a reader hears or sees on hover is in attributes, and those were left in Russian on
// the English page — and the ones written at load were not touched by a switch at all.
async function attributeLanguageTest() {
  console.log('options.js: titles, accessible names and placeholders follow the language');
  const page = loadOptions({});
  await groupReady(page);
  const { document } = page;
  const help = document.querySelector('.feature-help');
  const shot = document.querySelector('.shot-button');
  const close = document.querySelector('[aria-label="Закрыть"]');
  const token = document.getElementById('cardtraderToken');
  const price = document.getElementById('price-usd');
  const toggle = document.getElementById('diagnosticsToggle');
  assertEqual(document.getElementById('diagnosticsPanel').hidden, true,
    'diagnostics starts closed, so the first click below opens it');
  const cyrillic = /[Ѐ-ӿ]/;
  assert(cyrillic.test(help.getAttribute('aria-label')) && cyrillic.test(shot.title),
    'the Russian page starts with Russian names');
  fireEvent(toggle, 'click');
  assertEqual(toggle.textContent, 'Скрыть', 'the diagnostics button says it will hide');

  const settingsLanguage = document.getElementById('settingsLanguage');
  settingsLanguage.value = 'en';
  fireEvent(settingsLanguage, 'change');
  const leftovers = [...document.querySelectorAll('body *')].flatMap(node =>
    ['title', 'aria-label', 'placeholder'].map(name => node.getAttribute(name))
      .filter(value => value && cyrillic.test(value)));
  assertEqual(leftovers, [], 'no Russian title, accessible name or placeholder is left on the English page');
  assertEqual(help.title, 'What this does', 'a help button\'s tooltip is English');
  assertEqual(help.getAttribute('aria-label'), 'What this does', 'and so is its accessible name');
  assertEqual(shot.getAttribute('aria-label'), 'Show what it looks like', 'a picture button is English');
  assertEqual(close.getAttribute('aria-label'), 'Close', 'the dialog\'s close button is English');
  assertEqual(token.placeholder, 'Paste your personal token', 'the token placeholder is English');
  assertEqual(price.getAttribute('aria-label'), 'USD: show', 'a price box keeps its name and translates the rest');
  assertEqual(toggle.textContent, 'Hide', 'the open diagnostics button is English');
  // A line the page writes itself, after the switch, in English.
  const report = document.getElementById('deckModuleStatus');
  report.textContent = page.context.STK_I18N.t('Проверка ещё не выполнена.', 'en');

  settingsLanguage.value = 'ru';
  fireEvent(settingsLanguage, 'change');
  assertEqual(help.title, 'Что это', 'switching back brings the Russian tooltip back');
  assertEqual(close.getAttribute('aria-label'), 'Закрыть', 'and the Russian close button');
  assertEqual(token.placeholder, 'Вставьте личный токен', 'and the Russian placeholder');
  assertEqual(price.getAttribute('aria-label'), 'USD: показывать', 'and the Russian price box name');
  assertEqual(toggle.textContent, 'Скрыть', 'and the Russian diagnostics button');
  assertEqual(report.textContent, 'Проверка ещё не выполнена.',
    'and a line the page wrote in English comes back in Russian');

  // The visibility table drawn on an English page: its "Show" column must come back as
  // «Показывать», not as the diagnostics button's «Показать», which is also "Show".
  const english = loadOptions({ settingsLanguage: 'en' });
  await groupReady(english);
  const heads = () => [...english.document.querySelectorAll('#platformHead th')].map(cell => cell.textContent);
  assert(heads().includes('Show'), 'the table drawn in English has a "Show" column');
  const select = english.document.getElementById('settingsLanguage');
  select.value = 'ru';
  fireEvent(select, 'change');
  assert(heads().includes('Показывать') && !heads().includes('Показать'),
    'and switching to Russian names it «Показывать» (' + heads().join(', ') + ')');
  fireEvent(toggle, 'click');
  assertEqual(toggle.textContent, 'Показать', 'which still turns back to "show" when closed');
}

async function discoveredFormatsTest() {
  console.log('options.js: discovered formats');
  const page = loadOptions({ discoveredFormats: [{ key: 'myformat', label: 'My Format' }] });
  const { document } = page;
  const rows = [...document.querySelectorAll('#formatList .format-item')];
  const { STK_FORMAT_CATALOG } = page.context;
  assertEqual(rows.length, STK_FORMAT_CATALOG.length + 1, 'discovered formats add a row');
  const extra = rows.find(row => row.dataset.key === 'myformat');
  assert(extra, 'discovered format row rendered');
  assert(extra.textContent.includes('My Format'), 'discovered format shows its label');
}

// The illustrations behind the "?" beside each section heading. Photographs of the
// real panels, and the ways they can fall out of step with the page.
function featureShotsTest() {
  console.log('settings: the illustrations match the page, the folder and the tool');
  const html = read('src/ui/options.html');
  const script = read('src/ui/options.js');
  const dir = path.join(ROOT, 'assets', 'shots');
  assert(fs.existsSync(dir), 'there is a folder of illustrations');
  const onDisk = fs.readdirSync(dir).filter(name => name.endsWith('.png')).sort();
  assert(onDisk.length >= 5, 'and it holds one per illustrated section (' + onDisk.length + ')');

  // The pictures are opened from a dialog rather than shown in the sections, so the
  // page carries only the buttons and the script carries the pictures. Named by
  // the script, because the script is what a reader's click reaches.
  assert(/<dialog id="shotDialog"/.test(html), 'the page has a dialog to show a picture in');
  assert(/id="shotImage"/.test(html) && /id="shotCaption"/.test(html), 'with somewhere for the picture and its caption');
  // The dialog scrolls, because a picture can be taller than the window and there was
  // nothing to reach the rest of it with. Five of the six are a card page's right-hand
  // column and are over a thousand pixels tall at the size they are shown, so this is
  // not a precaution: without it the bottom of every one of them — the tag tables, the
  // end of the grouped prints — is simply not on the screen.
  assert(/\.shot-dialog\s*\{[^}]*overflow:\s*auto/.test(read('src/ui/options.css')),
    'the dialog scrolls, so a picture taller than the window can be read to the end');
  assert(!/<figure/.test(html) && !/assets\/shots\//.test(html),
    'and no picture is laid out in the body of the page any more');

  // Read out of the `SHOTS` object only. `FEATURE_HELP` below it has the same shape — a name, a
  // brace, a caption — and a regex that walked the whole file would count the help entries as
  // pictures and then look for a PNG named "salt".
  const shotsBlock = script.slice(script.indexOf('const SHOTS = {'), script.indexOf('const FEATURE_HELP'));
  const shots = [...shotsBlock.matchAll(/^\s{4}'?([a-z-]+)'?:\s*\{\s*$/gm)].map(match => match[1]);
  const named = [...script.matchAll(/src: '\.\.\/\.\.\/assets\/shots\/([a-z-]+\.png)'/g)]
    .map(match => match[1]).sort();
  assertEqual(named.length, shots.length, 'every entry in the list of pictures names a file');
  const missing = named.filter(name => !onDisk.includes(name));
  assertEqual(missing, [], 'every illustration the page can open is on disk');
  const unseen = onDisk.filter(name => !named.includes(name));
  assertEqual(unseen, [], 'and no illustration is made and then never shown');

  // Every button has something to open. A "?" with no picture behind it looks like
  // a feature that does not work.
  const buttons = [...html.matchAll(/class="shot-button" data-shot="([a-z-]+)"/g)].map(match => match[1]).sort();
  assertEqual(buttons, shots.slice().sort(), 'every "?" opens a picture that exists');

  // The tool has to agree with the page too, or regenerating quietly swaps one set
  // of illustrations for another.
  const tool = read('tools/make-feature-shots.cjs');
  const fromTool = [...tool.matchAll(/file: '([a-z-]+\.png)'/g)].map(match => match[1]).sort();
  assertEqual(fromTool, named,
    'the tool makes exactly the illustrations the page can open');

  // Four of the five are a whole column of the card page — three the right-hand one and one
  // the left-hand one — and the fifth is the clipboard, which is not in any column. A check
  // over the pictures alone cannot tell which is which, so the tool's own declaration is what
  // is checked — and the things that make each a column are named, because all of them were
  // got wrong first:
  //
  //   `.prints-current` hangs 20px above its own parent on Scryfall's page (a negative
  //   margin), so a union that leaves it out slices the printing's name across the top.
  //   `.card-text` is the card's rules and its legality, which is the *other* column — and
  //   it is the column the legality picture is cut from, because that is where the added
  //   formats land.
  const shotTool2 = read('tools/make-feature-shots.cjs');
  const columnBlock = /const RIGHT_COLUMN = (\[[\s\S]*?\]);/.exec(shotTool2);
  assert(columnBlock, 'the tool names the right-hand column it crops');
  assert(/\.card-profile \.prints'/.test(columnBlock[1]),
    'and the column is the prints table, which is where Scryfall puts it');
  assert(/\.prints-current'/.test(columnBlock[1]),
    'together with the printing banner, which hangs above its own box and would be sliced otherwise');
  assert(!/card-text/.test(columnBlock[1]),
    'and not the card text, which is the other column and was the first guess');
  const leftBlock = /const LEFT_COLUMN = (\[[\s\S]*?\]);/.exec(shotTool2);
  assert(leftBlock, 'the tool names the left-hand column it crops');
  assert(/\.card-profile \.card-text'/.test(leftBlock[1]),
    'and that column is the card text, which is where the legality block and the added formats are');
  // Per shot, not per line: some carry a comment between the file name and the flag, and a
  // check written to the shape of the file rather than to what it says is a check that fails
  // on a comment and passes on a missing flag.
  const declaredColumn = shotTool2
    .split(/file: '/).slice(1)
    .filter(block => /\n\s*column: true,/.test(block.split(/\n\s*};/)[0]))
    .map(block => block.slice(0, block.indexOf("'")).trim())
    .sort();
  assertEqual(declaredColumn, ['additional.png', 'hide-extra.png', 'tags.png'],
    'every picture that lives in the right-hand column is cropped as the whole column');
  const declaredLeft = shotTool2
    .split(/file: '/).slice(1)
    .filter(block => /\n\s*column: 'left',/.test(block.split(/\n\s*};/)[0]))
    .map(block => block.slice(0, block.indexOf("'")).trim())
    .sort();
  assertEqual(declaredLeft, ['legality.png'],
    'and the legality picture is the left-hand column, which is where the added formats are');
  assert(!declaredColumn.includes('cardclip.png') && !declaredLeft.includes('cardclip.png'),
    'and the clipboard is not one of them, because it is a panel floating over the page rather than a part of the column');
  // A column picture is a picture of an arrangement, so it has to show more than one
  // panel. A tool that silently went back to cropping would still make a valid PNG of a
  // plausible size, and this is the only thing here that would notice. The right-hand
  // column is the tall one, because it is a prints table; the left-hand column is the
  // card's rules and its legality, which is shorter.
  for (const name of declaredColumn) {
    const height = fs.readFileSync(path.join(dir, name)).readUInt32BE(20);
    assert(height > 1100,
      name + ' is the whole column and not a panel inside it (' + height + ' px)');
  }
  for (const name of declaredLeft) {
    const height = fs.readFileSync(path.join(dir, name)).readUInt32BE(20);
    assert(height > 500,
      name + ' is the whole left-hand column and not a panel inside it (' + height + ' px)');
  }

  // Each one is a real PNG and none of them is a blank rectangle.
  for (const name of onDisk) {
    const buffer = fs.readFileSync(path.join(dir, name));
    assertEqual(buffer.readUInt32BE(0), 0x89504e47, name + ' is a PNG');
    const width = buffer.readUInt32BE(16);
    const height = buffer.readUInt32BE(20);
    assert(width > 200 && height > 80,
      name + ' is a panel and not a sliver (' + width + 'x' + height + ')');
    // The ceiling is the tool's own bound for the whole column, not an arbitrary one:
    // four of the five pictures are a whole column of the card page rather than a panel
    // inside it, and the right-hand column is between one and two thousand pixels tall
    // depending on how many printings the card has. The bound still means something — a
    // picture that passes it is a column or a panel, and not a page — but it is the bound
    // the tool refuses to exceed, so the two cannot drift apart silently.
    const ceiling = Number(read('tools/make-feature-shots.cjs')
      .match(/const bound = wholeColumn \? (\d+) : \d+;/)[1]);
    assert(height <= ceiling,
      name + ' is not a page (' + height + ' pixels tall, ceiling ' + ceiling + ')');
    assert(buffer.length > 2000, name + ' carries something');
  }

  // Nothing in a picture is written by hand. The tool fills them from Scryfall and
  // from Tagger, and a caption that promises EDHREC's numbers cannot be shown
  // because their API refuses this machine — the pictures must not claim otherwise.
  assert(/live\.cjs|heroCard/.test(read('tools/shots/cardpage.cjs')),
    'the pictures are filled with fetched data, not typed');
  // The stage is Scryfall's own page, fetched whole, with their stylesheet inlined.
  //
  // It used to be a container of ours, and the panels came out looking like a
  // different program — oversized serif links, purple underlined tag names, a light
  // page where the product is dark. Nothing in the panels was wrong; the picture was
  // taken somewhere the extension never runs. This is the check that says so.
  const stage = read('tools/shots/cardpage.cjs');
  assert(/realpage|realPage/.test(stage), 'the pictures are cut out of a real Scryfall page');
  assert(/card-legality-row|prints-table/.test(read('tools/shots/realpage.cjs')) ||
    /realPage/.test(stage), 'and the page is Scryfall\'s own document, not a stand-in');
  assert(/stk-dark/.test(stage), 'in the extension\'s own dark theme');
  const shotTool = read('tools/make-feature-shots.cjs');
  assert(/\.card-profile|\.prints/.test(shotTool),
    'and the crops are Scryfall\'s own elements, where the extension puts them');
  // Comments are stripped first: the fixture explains what it used to contain, and
  // naming that in a check would fail on its own explanation.
  const code = read('tools/shots/cardpage.cjs')
    .replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/^\s*\/\/.*$/gm, ' ');
  assert(!/Test Card|Memory Jar|4,823|Core Set 2019 #6/.test(code),
    'and none of the invented text from the first version is left in the fixture');
  assert(!/numDecks:\s*\d+|potentialDecks:\s*\d+/.test(code),
    'and no deck counts are written down, which are the numbers we cannot fetch');

  // The caption of each picture is translated like every other string on the page, and so is
  // every help entry — a caption is read by the same reader, and an English page with a Russian
  // paragraph behind one "?" is half in one language for exactly the thing that was moved there
  // to be read carefully.
  const captions = [...shotsBlock.matchAll(/caption: '([^']+)'/g)].map(match => match[1]);
  assertEqual(captions.length, named.length,
    'every illustration has a caption, and every caption has an illustration');
  const helpBlock = script.slice(script.indexOf('const FEATURE_HELP'), script.indexOf('const shotDialog'));
  const helpText = [...helpBlock.matchAll(/'([^'\n]{1,})'/g)].map(match => match[1]);
  assert(helpText.length >= 10,
    'the help table carries a caption and its paragraphs (' + helpText.length + ' strings)');
  const i18n = read('src/core/i18n.js');
  // The notes under a picture are read by the same reader; one of them was once left out.
  const shotNotes = [...shotsBlock.matchAll(/'([^']{5,})'/g)].map(match => match[1])
    .filter(text => /[Ѐ-ӿ]/.test(text));
  const untranslated = [...captions, ...shotNotes, ...helpText].filter(text => !i18n.includes(text));
  assertEqual(untranslated, [], 'and every caption and every help paragraph is in the dictionary, ' +
    'so an English page is not half Russian');
}

// The bug a reader reported, and the two things it was made of.
//
// Opening the settings page printed:
//
//   Unchecked runtime.lastError: This function must be called during a user gesture
//
// twice over. The page asked for an optional host while it was loading, from inside the
// callback of permissions.contains — so there was no gesture left to ask with, and
// Chrome refused. A refusal arrives through the callback rather than as a throw, so the
// try/catch around the call caught nothing; and because nobody read
// chrome.runtime.lastError, Chrome printed it as "Unchecked" on every load.
async function hostAccessTest() {
  console.log('options.js: host access is asked for from a click, and every refusal is read');

  // Loading the page must ask for nothing. Not "ask and fail quietly" — ask nothing.
  const page = loadOptions({ edhrecUsage: true, edhrecSalt: true, cardtraderPrices: false });
  const { document, mock } = page;
  await tick();
  await tick();
  assertEqual(mock.permissions.grantedOrigins, [],
    'loading the settings page asks for no host at all');
  assertEqual(mock.permissions.requestCount, 0,
    'and makes no request to be refused');

  // What it does instead is name what is missing, so a reader has something to act on.
  const status = document.getElementById('status');
  assert(/EDHREC/.test(status.textContent),
    'a feature that is on without its host is named in the status line (' +
      status.textContent.slice(0, 60) + ')');
  assert(!document.getElementById('grantDeckHosts'),
    'and there is no separate "grant host access" button: the row is where it is asked for');

  // Turning a feature *off* asks for nothing. It used to ask for the host on the way out, so a
  // reader who wanted to stop using an integration was asked to grant it access first — and a
  // refusal put the switch back on, which meant the feature could not be turned off at all.
  mock.permissions.requestCount = 0;
  const usageBox = document.getElementById('edhrecUsage');
  assert(usageBox.checked === true, 'the feature under test starts switched on');
  usageBox.checked = false;
  fireEvent(usageBox, 'change');
  await tick();
  await tick();
  assertEqual(mock.permissions.requestCount, 0,
    'turning a feature off asks for no host at all');
  assertEqual(mock.state.edhrecUsage, false, 'and the switch is saved off');

  // A refusal must be read, or Chrome prints it as unchecked. A feature that is off and is
  // turned on asks for its host; the refusal goes back and the switch reverts.
  mock.permissions.unchecked.length = 0;
  mock.permissions.refuseWith = 'This function must be called during a user gesture';
  usageBox.checked = true;
  fireEvent(usageBox, 'change');
  await tick();
  await tick();
  assertEqual(mock.permissions.unchecked, [],
    'a refused request is read through chrome.runtime.lastError, so nothing is printed');
  assert(usageBox.checked === false, 'and the switch goes back rather than looking switched on');
  assert(mock.state.edhrecUsage !== true, 'and nothing was saved as if it had worked');
  assert(/не дал спросить|would not let/.test(status.textContent),
    'saying the browser would not ask, which is not the reader saying no (' +
      status.textContent.slice(0, 60) + ')');
  mock.permissions.refuseWith = null;
}

// Additional info is a list of features, each with its own settings behind a button, and the
// settings work whether or not the button has ever been pressed.
//
// Three claims, and each of them is a way this shape could be wrong while looking right: a
// panel that starts open (which makes the section a form again), a disclosure that writes to
// storage (which would make opening a panel a decision), and a reset that takes the whole
// section with it instead of its own feature's numbers.
async function featureRowsTest() {
  console.log('options.js: Additional info is a list of features, each with its own panel');
  const page = await groupReady(loadOptions({
    finishBadges: true,
    edhrecUsage: true, edhrecSalt: false,
    edhrecUsageDisplay: 'percent', usageColorMetric: 'percent',
    usageMediumPercent: 3, usageHighPercent: 9,
    showSaltScale: true, saltMediumThreshold: 1.5, saltHighThreshold: 3
  }));
  const { document, mock } = page;
  const q = id => document.getElementById(id);
  // The two disclosures this section has left. CardTrader's moved to Visibility with the prices
  // it fills, and the "Дополнительные настройки" button went with the last setting it held.
  const panels = ['edhrecUsagePanel', 'edhrecSaltPanel'];
  const toggles = ['edhrecUsageToggle', 'edhrecSaltToggle'];

  // Collapsed when the page opens, whatever the feature is set to. One of these two is on and
  // has been configured, and its panel is still shut: the panel is about changing the numbers,
  // and a reader who has already chosen them does not need it.
  for (const panel of panels) assert(q(panel).hidden === true, `${panel} starts collapsed`);
  for (const toggle of toggles) {
    assertEqual(q(toggle).getAttribute('aria-expanded'), 'false',
      `${toggle} tells a screen reader it is collapsed, and the panel is what says otherwise`);
    assertEqual(q(toggle).getAttribute('aria-controls'), panels[toggles.indexOf(toggle)],
      'and names the panel it opens, so the two cannot come apart');
  }

  // The switch on the row is the whole of turning a feature on: it saves on its own, with no
  // panel opened and nothing else visited.
  q('finishBadges').checked = false;
  fireEvent(q('finishBadges'), 'change');
  await tick();
  assertEqual(mock.state.finishBadges, false,
    'a feature switch saves without its panel ever being opened');

  // Opening and closing writes nothing at all. This is the assertion that keeps "Настроить" a
  // disclosure rather than a step: a reader who opens a panel to look at it has changed nothing,
  // and one who never opens it has lost nothing.
  const before = JSON.stringify(mock.state);
  q('edhrecUsageToggle').click();
  await tick();
  assertEqual(q('edhrecUsagePanel').hidden, false, 'the button opens its own panel');
  assertEqual(q('edhrecUsageToggle').getAttribute('aria-expanded'), 'true', 'and says so');
  assertEqual(q('edhrecSaltPanel').hidden, true, 'and only its own panel');
  q('edhrecUsageToggle').click();
  await tick();
  assertEqual(q('edhrecUsagePanel').hidden, true, 'the second press closes it again');
  assertEqual(q('edhrecUsageToggle').getAttribute('aria-expanded'), 'false', 'and says so');
  assertEqual(JSON.stringify(mock.state), before,
    'and none of that touched a setting, which is what makes the panel optional');

  // What is stored is what the panel shows, so a reader who set these numbers once finds them
  // where they left them rather than at the defaults.
  assertEqual(q('edhrecUsageDisplay').value, 'percent', 'the panel shows the saved display format');
  assertEqual(q('usageColorMetric').value, 'percent', 'and the saved colouring metric');
  assertEqual([q('usageMediumPercent').value, q('usageHighPercent').value], ['3', '9'],
    'and the saved thresholds, not the defaults');
  assertEqual([q('saltMediumThreshold').value, q('saltHighThreshold').value], ['1.5', '3'],
    'and the Salt ones, in the panel that is shut');

  // A reset is that feature's numbers and nothing else. The popularity reset must not touch the
  // Salt ones, must not touch the switches, and must not touch the other feature's block.
  q('resetUsage').click();
  await tick();
  assertEqual([mock.state.edhrecUsageDisplay, mock.state.usageColorMetric], ['both', 'decks'],
    'the popularity reset restores the display format and the metric');
  assertEqual([mock.state.usageMediumPercent, mock.state.usageHighPercent], [1, 2.6],
    'and the percentage thresholds');
  assertEqual(mock.state.usageMediumDecks, 50000, 'and the deck-count ones, which it did not show');
  assertEqual([mock.state.saltMediumThreshold, mock.state.saltHighThreshold], [1.5, 3],
    'while the Salt thresholds are exactly where the reader left them');
  assertEqual(mock.state.edhrecUsage, true,
    'and the switch is not moved: "these numbers are wrong" is not "turn this off"');
  q('resetSalt').click();
  await tick();
  assertEqual([mock.state.showSaltScale, mock.state.saltMediumThreshold, mock.state.saltHighThreshold],
    [false, 1, 2], 'and the Salt reset restores its own three');
  assertEqual([mock.state.edhrecUsageDisplay, mock.state.usageColorMetric], ['both', 'decks'],
    'without reaching into the popularity settings the other reset had just put back');

  // The help. It is the same dialog the section "?" uses, so a reader who has opened one has
  // opened them all — and it is a button, so it is reached by Tab and opened by Enter, which a
  // `title` tooltip is not. Every one of them is checked as wired, because a `data-help` that
  // names nothing leaves the button disabled and looking exactly like one that works — and
  // CardTrader's moved sections this round, which is when a name gets typed wrong.
  for (const button of document.querySelectorAll('.feature-help')) {
    assert(!button.disabled,
      `the help named ${button.dataset.help} is an entry in the page's help table`);
  }
  document.querySelector('[data-help="finishes"]').click();
  await tick();
  assertEqual(document.getElementById('shotCaption').textContent, 'Доступная отделка изданий',
    'the feature help names the feature it is about');
  assertEqual(document.getElementById('shotImage').hidden, true,
    'and carries no picture, because what moved here is a paragraph');
  assert(/фойл/.test(document.getElementById('shotNotes').textContent),
    'with the explanation that used to stand in the body of the page');
  document.querySelector('.shot-button[data-shot="additional"]').click();
  await tick();
  assertEqual(document.getElementById('shotImage').hidden, false,
    'while a section "?" still shows its picture, in the same dialog');
}

// CardTrader is the one feature that cannot work without being set up, so its row has a second
// shape. Without a token the switch is not offered at all — a switch that turns on a request
// that cannot be made is a switch that lies — and with one it appears, and the token becomes
// something to replace or remove rather than something still to find.
async function cardtraderRowTest() {
  console.log('options.js: CardTrader asks for what it needs before it offers a switch');
  const page = await groupReady(loadOptions({ cardtraderPrices: false }));
  const { document, mock } = page;
  const q = id => document.getElementById(id);

  assertEqual(q('tokenStatus').textContent, 'Не подключено',
    'with no token the row says so rather than showing a switch that would do nothing');
  assertEqual(q('cardtraderToggle').textContent, 'Подключить', 'and the button offers to connect');
  assert(q('cardtraderMain').classList.contains('is-unconnected'),
    'and the switch is hidden, not merely disabled: it is not a control the reader may not have');
  assertEqual(q('cardtraderTokenRow').hidden, false, 'the field is what the row is asking for');

  q('cardtraderToggle').click();
  await tick();
  assertEqual(q('cardtraderPanel').hidden, false, 'and the panel opens on it');
  q('cardtraderToken').value = 'ct-token-1';
  q('saveToken').click();
  await tick();
  assertEqual(mock.state.cardtraderToken, 'ct-token-1', 'saving stores the token');
  assertEqual(q('tokenStatus').textContent, 'Токен сохранён ✓',
    'and the row says the token is saved — saved, not verified, because this page asks ' +
    'CardTrader nothing and cannot know more than that');
  assert(!q('cardtraderMain').classList.contains('is-unconnected'),
    'the switch appears once there is something for it to turn on');
  assertEqual(q('cardtraderToggle').textContent, 'Настроить', 'and the button becomes a disclosure');
  assertEqual(q('cardtraderToken').value, '',
    'the field is emptied, so a stored token is never on screen');
  assertEqual(q('cardtraderTokenRow').hidden, true, 'and put away');
  assertEqual(q('cardtraderTokenActions').hidden, false, 'with replace and remove in its place');

  // Replacing is a second step, and the two ways to lose a token by accident are both closed:
  // closing the panel while the field is open, and pressing save with it empty.
  q('replaceToken').click();
  assertEqual(q('cardtraderTokenRow').hidden, false, 'replacing shows the field again');
  q('cardtraderToggle').click();
  await tick();
  assertEqual(mock.state.cardtraderToken, 'ct-token-1',
    'closing the panel with the field open does not delete the token');
  q('cardtraderToggle').click();
  await tick();
  q('saveToken').click();
  await tick();
  assertEqual(mock.state.cardtraderToken, 'ct-token-1',
    'and an empty field saved does not delete it either');

  q('removeToken').click();
  await tick();
  assert(!('cardtraderToken' in mock.state), 'removing deletes the stored token');
  assertEqual(q('tokenStatus').textContent, 'Не подключено', 'and the row goes back to asking');
  assertEqual(mock.state.cardtraderPrices, false,
    'and the switch is put back off, because a feature that cannot reach anything is not on');

  // A profile that had the feature on, loses its token, and gets a new one. The reader's answer
  // went with the token: the box is drawn from that answer, and it used to outlive the removal,
  // so a fresh token redrew the box ticked against a stored off.
  const reconnect = await groupReady(loadOptions({ cardtraderToken: 'ct-old', cardtraderPrices: true }));
  const rd = reconnect.document;
  const rq = id => rd.getElementById(id);
  assertEqual(rq('cardtraderPrices').checked, true, 'with a token and the feature on, the box is on');
  rq('removeToken').click();
  await tick();
  rq('cardtraderToken').value = 'ct-new';
  rq('saveToken').click();
  await tick();
  assertEqual(reconnect.mock.state.cardtraderPrices, false,
    'a new token does not bring back a switch the reader turned off');
  assertEqual(rq('cardtraderPrices').checked, false,
    'and the box is not drawn ticked against a stored off');

  // And the second thing the box is drawn from: the block its links go in. CardTrader adds a
  // link to the "Buy This Card" block, so with that block hidden there is nowhere for the link
  // to be — the box is emptied and taken out of reach like the three shops beside it, and what
  // the reader chose is kept rather than written off.
  const hidden = await groupReady(loadOptions({ cardtraderToken: 'ct-token-1', cardtraderPrices: true }));
  const d = hidden.document;
  const box = d.getElementById('cardtraderPrices');
  assertEqual(box.checked, true, 'with a token and the block shown, the box is on');
  const block = d.getElementById('setStores');
  block.checked = false;
  fireEvent(block, 'change');
  await tick();
  assertEqual(box.checked, false, 'hiding the store block empties the CardTrader box');
  assertEqual(box.disabled, true, 'and takes it out of reach, because its link has nowhere to go');
  assertEqual(hidden.mock.state.setFilters.cardtraderPrices, undefined,
    'while the reader\'s own answer for it is not written off: storage is not touched');
  assertEqual(d.getElementById('tokenStatus').textContent, 'Токен сохранён ✓',
    'and the token is still there, so the row still says so');
  block.checked = true;
  fireEvent(block, 'change');
  await tick();
  assertEqual([box.checked, box.disabled], [true, false],
    'and the block coming back brings the box back as the reader had it');
}


// The deck editor's tools are on out of the box (EDHREC suggestions aside, see below), and the
// two defaults objects — the content scripts' and the settings page's — have to agree about that:
// a page showing a switch on while the script that switch configures boots nothing is the
// quietest kind of wrong.
async function deckDefaultsTest() {
  console.log('settings: the deck editor tools are on by default');
  const ids = ['deckNoPrices', 'stackedDeckCards', 'deckLegality', 'deckCleanUpImprover', 'deckSearch'];
  const page = await loadOptions({ settingsLanguage: 'en' });
  for (const id of ids) {
    assertEqual(page.document.getElementById(id).checked, true, `${id} is on out of the box`);
  }
  const content = read('src/card-page/core.js');
  for (const key of ids) {
    assert(new RegExp(key + ':\\s*true').test(content),
      `and the content defaults turn ${key} on too, so the switch and the script agree`);
  }
  // EDHREC suggestions are the exception (2.4.8): they need edhrec.com, which the browser
  // grants only when the switch is turned on, so on by default meant a panel that could
  // never answer for the deck. Off in all three defaults.
  assertEqual(page.document.getElementById('edhrecSuggestions').checked, false,
    'edhrecSuggestions is off out of the box');
  assert(/edhrecSuggestions:\s*false/.test(content),
    'and the content defaults agree');
  assert(/get\(\{ edhrecSuggestions: false, deckEditorTools: false \}\)/.test(read('src/background/worker.js')),
    'and so does the worker, which reads it before anything goes to EDHREC');
  // The module over the editor's tools is off for a new reader (2.5.0); an update keeps what the
  // reader had, which the worker's migration decides and test-background checks.
  assertEqual(page.document.getElementById('deckEditorTools').checked, false, 'the deck editor module is off out of the box');
  assert(/deckEditorTools:\s*false/.test(content), 'and the content defaults agree, so no page asks for the tools');
}

(async () => {
  try {
    htmlIdCheck();
    untranslatedTextTest();
    modelLabelsTest();
    switchStyleTest();
    sectionOrderTest();
    popupTest();
    await popupDefaultsTest();
    await optionalHostsTest();
    await hostAccessTest();
    await lastPlatformTest();
    settingsLanguageTest();
    await settingsLanguageChainTest();
    licenceAndPrivacyTest();
    iconArtworkTest();
    await formatListTest();
    await settingsTest();
    await setPlatformsTest();
    await hidingGroupTest();
    await hidingMigrationTest();
    await themeModeTest();
    await lockedDependentsTest();
    await tabsTest();
    await pageThemeTest();
    await languageTest();
    await attributeLanguageTest();
    await discoveredFormatsTest();
    await deckModuleStatusTest();
    await grantHostsTest();
    await deckbuilderSectionTest();
    await deckDefaultsTest();
    featureShotsTest();
    await featureRowsTest();
    await cardtraderRowTest();
    summary('test-options');
    process.exit(0);
  } catch (error) {
    console.error(error);
    process.exit(1);
  }
})();