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
const fs = require('node:fs');
const path = require('node:path');

// background.js service-worker tests: message protocol, tag pipeline,
// set categorisation, legality queries, previews and index refresh.
const {
  assert, assertEqual, summary, createChrome, createPage
} = require('./testlib.cjs');

const ORACLE_ID = '00000000-0000-4000-8000-000000000001';
const ILLUS_ID = '99999999-9999-4999-8999-999999999999';
const ILLUS_REL_ID = '77777777-7777-4777-8777-777777777777';
const REL_ID = '55555555-5555-4555-8555-555555555555';
const CARD_ID = '11111111-1111-4111-8111-111111111111';
const QUERY_ID = '33333333-3333-4333-8333-333333333333';
const QUERY_404_ID = '44444444-4444-4444-8444-444444444444';
const EVIL_PRINTS_ID = '22222222-2222-4222-8222-222222222222';
const FACES_PRINTS_ID = '44444444-4444-4444-8444-444444444444';
const PREVIEW_ID = '55555555-5555-4555-8555-555555555555';
const PREVIEW_BAD_ID = '66666666-6666-4666-8666-666666666666';
const CLASSIC_OVERRIDE_ID = 'c7c7bffa-442d-4ba5-b778-ad394c192f27';
const FIN_ID_1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const FIN_ID_2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const SCRYFALL_CARD = {
  id: CARD_ID, name: 'Test Card', oracle_id: ORACLE_ID, illustration_id: ILLUS_ID,
  legalities: { legacy: 'banned', modern: 'not_legal' }
};

const REL_FORWARD = {
  __typename: 'Relationship', foreignKey: 'oracleId',
  subjectName: 'Test Card', subjectId: ORACLE_ID,
  relatedName: 'Other Card', relatedId: REL_ID,
  classifier: 'BETTER_THAN', classifierInverse: 'WORSE_THAN'
};

const registryResponse = { data: { card: {
  oracleId: ORACLE_ID,
  illustrationId: ILLUS_ID,
  edges: [
    { __typename: 'Tagging', tag: { type: 'ORACLE_CARD_TAG', name: 'Aggro', slug: 'aggro' } },
    { __typename: 'Tagging', tag: { type: 'ILLUSTRATION_TAG', name: 'Skyline', slug: 'skyline' } },
    { __typename: 'Tagging', tag: { type: 'UNKNOWN_TAG', name: 'Weird', slug: 'weird' } },
    REL_FORWARD,
    { __typename: 'Relationship', foreignKey: 'illustrationId',
      subjectName: 'Ill Subject', subjectId: ILLUS_ID,
      relatedName: 'Ill Related', relatedId: ILLUS_REL_ID,
      classifier: 'DEPICTS', classifierInverse: 'DEPICTED_IN' },
    { __typename: 'Relationship', foreignKey: 'oracleId',
      subjectName: 'Broken', subjectId: ORACLE_ID,
      relatedName: 'Bad Target', relatedId: 'not-a-uuid',
      classifier: 'A', classifierInverse: 'B' }
  ]
} } };

const setsResponse = {
  has_more: false,
  data: [
    { code: 'MH3', set_type: 'expansion', name: 'Modern Horizons 3' },
    { code: 'mtgo', digital: true, set_type: 'online', name: 'MTGO Sets' },
    { code: 'VMA', digital: true, set_type: 'draft_innovation', name: 'Vintage Masters' },
    { code: 'OCMD', set_type: 'memorabilia', name: 'Commander Oversized Deck' },
    { code: 'token', set_type: 'token', name: 'Tokens' },
    // `cei` is a `memorabilia` set on Scryfall, not an expansion. It used to be spelled
    // `expansion` here so that a list of code prefixes would catch it, and the list has
    // gone: on all 1,053 sets Scryfall serves, every code it named was a `memorabilia`
    // set, so it caught nothing the four types did not. The type is the whole rule.
    { code: 'CEI', set_type: 'memorabilia', name: "Intl. Collectors' Edition" },
    { code: '4BB', set_type: 'expansion', name: 'Fourth Edition Foreign Black Border' },
    // Sounds like memorabilia, is not. The rule is the type, so this stays visible.
    { code: 'TRC', set_type: 'commander', name: "Tarkir: Drums of Boom Commander Deck" },
    { code: 'bad code!', name: 'Ignored' }
  ]
};

const deckFormatQueries = [];
const collectionResponse = { data: [
  { id: FIN_ID_1, finishes: ['foil'], promo_types: ['textured'], games: ['paper', 'arena', 'Bad Value'] },
  { id: FIN_ID_2, finishes: ['nonfoil'], promo_types: [] }
] };

const PRINT_A = {
  id: 'card-a', name: 'Test Card', scryfall_uri: 'https://scryfall.com/card/tst/1/test',
  set: 'tst', set_name: 'Test Set', collector_number: '1', lang: 'en',
  digital: false, finishes: ['nonfoil'], prices: { eur: '1.00' },
  released_at: '2024-01-02', image_uris: { normal: 'https://cards.scryfall.io/normal/front/a/aa/test.jpg' },
  // The fields the "only without an English analogue" rule compares, measured on real
  // answers 2026-10-04: a paper printing carries "paper" in `games`, and a single-faced one
  // carries its illustration at the top level.
  games: ['paper', 'mtgo', 'arena'], illustration_id: '99999999-9999-4999-8999-999999999999',
  frame: '2015', frame_effects: [], border_color: 'black', full_art: false
};
const PRINT_B = {
  id: 'card-b', name: 'Test Card', scryfall_uri: 'https://scryfall.com/card/mh3/42/test',
  set: 'mh3', set_name: 'Modern Horizons 3', collector_number: '42', lang: 'jp',
  digital: false, finishes: ['foil'], prices: {},
  games: ['paper', 'mtgo'], illustration_id: null,
  frame_effects: []
};
// A double-faced printing. Scryfall puts `illustration_id` on each face and leaves the
// card's own absent, which is measured on Delver of Secrets: two faces, two different
// illustrations, and no top-level one of either. A reader that took face 0 would call this
// the same picture as any other printing whose front matched.
const PRINT_FACES = {
  id: 'card-d', name: 'Delver of Secrets', scryfall_uri: 'https://scryfall.com/card/mh3/615/delver-of-secrets',
  set: 'mh3', set_name: 'Modern Horizons 3', collector_number: '615', lang: 'en',
  digital: false, finishes: ['nonfoil'], prices: {}, games: ['paper'],
  frame: '2015', frame_effects: [], border_color: 'borderless', full_art: false,
  card_faces: [
    { name: 'Delver of Secrets', illustration_id: '77777777-7777-4777-8777-777777777777' },
    { name: 'Insectile Aberration', illustration_id: '66666666-6666-4666-8666-666666666666' }
  ]
};

const ORACLE_BULK = Array.from({ length: 110 }, (_, i) => ({ slug: `tag-${i}`, oracle_ids: [`00000000-0000-4000-8000-${String(i).padStart(12, '0')}`] }));
const ART_BULK = Array.from({ length: 110 }, (_, i) => ({ slug: `art-${i}`, illustration_ids: [`99999999-9999-4999-8999-${String(i).padStart(12, '0')}`] }));

const fetchLog = [];
// Every page of the oversized walk this run asked for. It was five a day, and it is now
// never: the only list this worker builds is the digital flag, so an empty log is the shape
// of the answer rather than a gap in the fixture.
const oversizedPages = [];
let registryBehavior = 'ok';
let setsBehavior = 'ok';

// The bundled tag snapshot is read as text and parsed, the way upstream ships
// it: a global assignment whose value is JSON.
function textResponse(text, status = 200) {
  return { ok: status >= 200 && status < 300, status, text: async () => text };
}

function jsonResponse(data, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => data };
}

async function fetchMock(url, init) {
  const target = String(url);
  fetchLog.push(target);
  if (target.startsWith('https://tagger.scryfall.com/graphql/registry')) {
    if (registryBehavior === 'fail') throw new Error('Tagger unavailable');
    return jsonResponse(registryResponse);
  }
  // A commander, as Scryfall answers for one: colours in capitals.
  if (target.startsWith('https://api.scryfall.com/cards/named?exact=')) {
    return jsonResponse({ object: 'card', name: 'Tameshi, Reality Architect', color_identity: ['U', 'G'] });
  }
  if (target === 'https://api.scryfall.com/bulk-data/oracle_tags') {
    return jsonResponse({ download_uri: 'https://data.scryfall.io/bulk/oracle-tags.json' });
  }
  if (target === 'https://api.scryfall.com/bulk-data/art_tags') {
    return jsonResponse({ download_uri: 'https://data.scryfall.io/bulk/art-tags.json' });
  }
  if (target === 'https://data.scryfall.io/bulk/oracle-tags.json') return jsonResponse(ORACLE_BULK);
  if (target === 'https://data.scryfall.io/bulk/art-tags.json') return jsonResponse(ART_BULK);
  if (target === 'https://api.scryfall.com/sets') {
    if (setsBehavior === 'fail') return { ok: false, status: 500, json: async () => ({}) };
    return jsonResponse(setsResponse);
  }
  // The oversized walk. It is still routed so that asking for one is a visible failure rather
  // than an unhandled fetch: the worker must not ask, and the test above asserts that it does
  // not, so a walk creeping back in would show up as pages in that log rather than as a hang.
  if (target.startsWith('https://api.scryfall.com/cards/search?q=is%3Aoversized')) {
    const page = Number(new URL(target).searchParams.get('page'));
    oversizedPages.push(page);
    if (page === 1) {
      return jsonResponse({ has_more: true, data: [
        { set: 'opca', name: 'Planechase Anthology Planes', oversized: true },
        { set: 'who', name: 'Doctor Who', oversized: true }
      ] });
    }
    if (page === 2) return jsonResponse({ has_more: false, data: [{ set: 'ocmd', name: 'Commander Oversized Deck', oversized: true }] });
    return jsonResponse({ has_more: false, data: [] });
  }
  if (target === 'https://api.scryfall.com/cards/collection') {
    // One endpoint serves two callers: the finish column, which identifies by
    // printing, and EDHREC's suggestions, which identify by oracle id. Answer
    // each the way Scryfall does — the oracle id is echoed back so the caller
    // can match, and a bad identifier fails the whole batch rather than being
    // quietly dropped.
    let identifiers = [];
    try { identifiers = (JSON.parse((init && init.body) || '{}').identifiers) || []; } catch (e) { identifiers = []; }
    if (identifiers.some(item => item.oracle_id === '00000000-0000-0000-0000-000000000000')) {
      return jsonResponse({ object: 'error', code: 'bad_identifiers' }, 400);
    }
    if (identifiers.length && identifiers.every(item => item.set && item.collector_number)) {
      // The deck features identify by set and collector number: the token lookup and the
      // legality check alike. The verdict is decided by the set code rather than written
      // into a list, so a test says what it is asking for instead of matching on a name.
      const VERDICT = {
        // `penny` inside a set's verdict is the Penny *format*; `penny` as a set code
        // below is the Penny set. The first version of this fixture had only the format
        // and the test caught it, which is the kind of confusion worth leaving a comment
        // about rather than quietly fixing.
        mh3: { commander: 'legal', penny: 'not_legal' },
        dom: { commander: 'legal' },
        penny: { commander: 'not_legal', penny: 'legal' },
        // No `commander` key at all: Scryfall said nothing about this one, which is not
        // the same as it being legal, and the check keeps the two apart.
        por: { penny: 'legal' },
        // Black Lotus and Ancestral Recall are both banned in Commander. Scryfall uses four
        // words across all of `legalities` - legal, not_legal, banned, restricted - and
        // only the first two of them were being acted on, so a banned card was being filed
        // as a silence. The sets are VMA; the numbers are the two banned printings.
        vma: { commander: 'banned' },
        // A verdict outside the four. A value this build has never seen is not one to
        // invent a meaning for, so it is counted as no answer and nothing else.
        odd: { commander: 'perhaps' },
        // Black Lotus in Vintage: restricted, which is legal as one copy, not a refusal.
        lea: { commander: 'banned', vintage: 'restricted', legacy: 'banned' }
      };
      return jsonResponse({ data: identifiers.map(item => ({
        id: 'deck-card-' + item.set + '-' + item.collector_number,
        oracle_id: '00000000-0000-4000-9000-' + String(Object.keys(VERDICT).indexOf(item.set) + 1).padStart(12, '0'),
        name: 'Card of ' + item.set.toUpperCase(),
        set: item.set,
        collector_number: item.collector_number,
        scryfall_uri: 'https://scryfall.com/card/' + item.set + '/' + item.collector_number,
        legalities: VERDICT[item.set] || {}
      })) });
    }
    if (identifiers.length && identifiers.every(item => item.oracle_id)) {
      return jsonResponse({ data: identifiers.map(item => {
        // A real UUID, because the background checks the shape of what comes
        // back and drops a row it cannot trust.
        const id = '00000000-0000-4000-8000-' + item.oracle_id.replace(/-/g, '').slice(0, 12);
        return {
          id,
          oracle_id: item.oracle_id,
          name: 'Oracle Card',
          type_line: 'Creature',
          image_uris: { normal: 'https://cards.scryfall.io/normal/front/a/aa/' + id.slice(-12) + '.jpg' }
        };
      }) });
    }
    return jsonResponse(collectionResponse);
  }
  if (target.startsWith('https://api.scryfall.com/cards/search')) {
    const parsed = new URL(target);
    const q = parsed.searchParams.get('q') || '';
    if (q.startsWith('(oracleid:') && q.endsWith(') AND (st:core OR st:expansion) AND -atag:external-ip')) {
      // Heritage for a deck: one search for many cards. Only mh3's card (…0001) is in it.
      deckFormatQueries.push(q);
      const ids = [...q.matchAll(/oracleid:([0-9a-f-]{36})/g)].map(m => m[1]);
      return jsonResponse({ total_cards: 1, has_more: false, data: ids.filter(id => id.endsWith('0001'))
        .map(id => ({ oracle_id: id, legalities: { legacy: 'legal' } })) });
    }
    if (q.includes(' AND ')) { // legality query
      if (q.includes(QUERY_404_ID)) return jsonResponse({}, 404);
      if (q.includes(QUERY_ID)) return jsonResponse({ total_cards: 1, data: [{ legalities: { legacy: 'legal' } }] });
      return jsonResponse({ total_cards: 0, data: [] });
    }
    if (q === 'stk-all') { // searchAll: two pages, and one card whose page is not on scryfall.com
      const page = Number(parsed.searchParams.get('page') || 1);
      const card = n => ({ name: 'Card ' + n, set: 'tst', collector_number: String(n),
        scryfall_uri: 'https://scryfall.com/card/tst/' + n + '/card-' + n + '?utm_source=api' });
      if (page === 1) return jsonResponse({ total_cards: 4, has_more: true,
        next_page: 'https://api.scryfall.com/cards/search?q=stk-all&page=2',
        data: [card(1), card(2), { ...card(9), scryfall_uri: 'https://evil.example/card/tst/9' }] });
      return jsonResponse({ total_cards: 4, has_more: false, data: [card(3)] });
    }
    if (parsed.searchParams.get('unique') === 'prints') { // allPrints
      if (q.includes(EVIL_PRINTS_ID)) {
        return jsonResponse({ data: [PRINT_A], has_more: true, next_page: 'https://evil.example/steal' });
      }
      if (q.includes(FACES_PRINTS_ID)) {
        return jsonResponse({ data: [PRINT_FACES], has_more: false });
      }
      return jsonResponse({ data: [PRINT_A, PRINT_B], has_more: false });
    }
    // vma is the real case: of Scryfall's 61 digital sets, its printings disagree, and the
    // minority says `arena` as well as `mtgo`. A walk that reads one card reports mtgo and
    // tells the reader Vintage Masters was never on Arena.
    if (q === 'e:vma') {
      // Scryfall honours page_size, and this stub has to or it is not testing the walk: a
      // stub that returns twenty rows to a request for one cannot tell "read a page" apart
      // from "read a card", which is the whole difference the fix turns on.
      const wanted = Number(new URL(target).searchParams.get('page_size') || 175);
      const cards = Array.from({ length: Math.min(20, wanted) }, (_, i) => ({
        name: 'Vintage Card ' + i, games: ['mtgo']
      }));
      if (wanted > 7) {
        cards[7].name = 'Library of Alexandria';
        cards[7].games = ['arena', 'mtgo'];
      }
      return jsonResponse({ data: cards, has_more: false });
    }
    if (q === 'e:mtgo') {
      // The same disagreeing shape as vma, and for the same reason: the walk has to read a
      // page and take the union, and `mtgo` is the set in this fixture that the shipped
      // snapshot does not cover, so it is the one that actually reaches the walk. vma used to
      // be that set — until the harness stopped skipping `assets/data/` imports, at which
      // point the snapshot answered for it and the test was asserting that a lookup happened
      // for a set that needed none.
      const wanted = Number(new URL(target).searchParams.get('page_size') || 175);
      const cards = Array.from({ length: Math.min(20, wanted) }, (_, i) => ({
        name: 'Online Card ' + i, games: ['mtgo']
      }));
      if (wanted > 7) {
        cards[7].name = 'Arena Bonus Card';
        cards[7].games = ['arena', 'mtgo'];
      }
      return jsonResponse({ data: cards, has_more: false });
    }
    if (q.includes(PREVIEW_BAD_ID)) {
      return jsonResponse({ data: [{ name: 'Bad Image', image_uris: { normal: 'https://evil.example/img.jpg' }, scryfall_uri: 'https://scryfall.com/card/bad/1' }] });
    }
    return jsonResponse({ data: [{ name: 'Other Card', image_uris: { normal: 'https://cards.scryfall.io/normal/o.jpg' }, scryfall_uri: 'https://scryfall.com/card/oth/1/other-card' }] });
  }
  if (target.startsWith('chrome-extension://scryfall-toolkit/assets/data/')) {
    const name = target.slice(target.lastIndexOf('/') + 1);
    const fixture = bundledTagFixtures['assets/data/' + name];
    if (!fixture) throw new Error('Unmocked bundled file: ' + name);
    return textResponse('self.__MOXTAGS_FIXTURE = ' + JSON.stringify(fixture) + ';');
  }
  if (/^https:\/\/json\.edhrec\.com\/pages\/(cards|commanders)\//.test(target)) {
    edhrecFetches.push(Date.now());
    if (edhrecNextStatus) { const status = edhrecNextStatus; edhrecNextStatus = null; return jsonResponse({}, status); }
    const slug = target.slice(target.lastIndexOf('/') + 1).replace(/\.json$/, '');
    return jsonResponse({ container: { json_dict: { card: { ...edhrecCard, name: slug.replace(/-/g, ' ') } } } });
  }
  if (target.startsWith('https://api.scryfall.com/cards/')) return jsonResponse(SCRYFALL_CARD);
  throw new Error(`Unmocked fetch: ${target}`);
}

const edhrecFetches = [];
let edhrecNextStatus = null;
const edhrecCard = { name: 'Test Card', num_decks: 1200, potential_decks: 40000, salt: 1.5 };

const mock = createChrome({});
// EDHREC's hosts are optional permissions; the worker sends nothing there without them.
// Granted here as a reader who turned the features on has them; one case takes them away.
mock.permissions.grantedOrigins.push('https://json.edhrec.com/*', 'https://edhrec.com/*');

const page = createPage({
  url: 'chrome-extension://scryfall-toolkit/background.js',
  html: '<!DOCTYPE html><html><body></body></html>',
  mock,
  fetch: fetchMock
});
page.context.importScripts = (...files) => {
  // importScripts resolves against the worker's own URL, and the worker is
  // src/background/worker.js. The test harness is not that directory, so the
  // path is resolved from the worker's rather than from here — which is the
  // whole point, and a harness that resolved it from its own folder would accept
  // a worker that cannot find its own scripts.
  const workerDir = 'src/background';
  for (const file of files) {
    const resolved = file.startsWith('/')
      ? file.slice(1)
      : path.posix.normalize(path.posix.join(workerDir, file));
    // The worker's own two directories, and nothing else. `assets/data/` is outside `src/`
    // and has to be named: the platform snapshot is loaded this way and is the data the
    // worker cannot answer without. This used to skip `assets/data/`
    // outright — the tag bulk used to be imported here and stopped being — and in doing so
    // it silently emptied `bundledSetPlatforms` for every test in this file, so the platform
    // snapshot was never exercised by any of them and nothing said so.
    assert(resolved.startsWith('src/') || resolved.startsWith('assets/data/'),
      `importScripts stays inside the extension: ${resolved}`);
    page.script(resolved);
  }
};
// The worker reads the bundled tag snapshot as text and parses it. The mock
// serves fixtures in the same shape: a global assignment whose value is JSON.
const bundledTagFixtures = {
  'assets/data/oracle-tags.txt': { t: ['aggro', 'combo'], d: { [ORACLE_ID]: [0, 1] } },
  'assets/data/illustration-tags-1.txt': { t: ['sky'], d: { [ILLUS_ID]: [0] } },
  'assets/data/illustration-tags-2.txt': { t: [], d: {} }
};
// The platform snapshot is bundled as data; the fixture keeps a few sets and
// leaves "mtgo" out so the runtime lookup is exercised.
//
// This stub is not the shipped file, and that is why the shipped file needs its own check
// below: the message tests can only exercise a two-entry snapshot, so an entry in the real
// one could be wrong for ever and every test would pass. The walk that reads a page fixed
// that for sets it looks up, and a set already in the snapshot is never looked up — which is
// how vma kept saying mtgo after the walk was fixed.
page.context.__STK_SET_PLATFORMS = { ysos: ['arena'], omb: ['arena', 'mtgo'] };
page.script('src/background/worker.js');

const ctx = page.context;
const listener = mock.messageListeners[0];

// The Scryfall queue spaces requests 130 ms apart on purpose, so a test that
// waits 100 ms for an answer gives up before the answer is allowed to start.
function send(message, senderUrl = 'https://scryfall.com/card/tst/1/test-card', timeoutMs = 2000) {
  return new Promise(resolve => {
    let done = false;
    const respond = response => { if (!done) { done = true; resolve(response); } };
    listener(message, { url: senderUrl }, respond);
    setTimeout(() => { if (!done) { done = true; resolve({ noResponse: true }); } }, timeoutMs);
  });
}

const setsFetches = () => fetchLog.filter(url => url === 'https://api.scryfall.com/sets').length;

// EDHREC's published policy: one request a second at most, at least two seconds
// before trying again after a 429, and no hammering while something is broken.
// Their note says violators may be banned, so this is checked rather than assumed.
async function edhrecThrottleTest() {
  console.log('background.js: EDHREC asks no faster than their policy allows');
  const name = 'Test Card';
  edhrecFetches.length = 0;
  edhrecNextStatus = null;

  await send({ type: 'edhrec', name }, undefined, 4000);
  await send({ type: 'edhrec', name: 'Second Card' }, undefined, 4000);
  const spacing = edhrecFetches[1] - edhrecFetches[0];
  assert(edhrecFetches.length === 2, 'two EDHREC requests were made');
  assert(spacing >= 1000, `requests are at least a second apart (${spacing}ms)`);

  // Three tabs, three cards, all at once. The slot has to be taken before the
  // wait, not after, or these three sleep into the same second and fetch
  // together -- which is what the first version did.
  edhrecFetches.length = 0;
  await Promise.all([
    send({ type: 'edhrec', name: 'Parallel Card A' }, undefined, 8000),
    send({ type: 'edhrec', name: 'Parallel Card B' }, undefined, 8000),
    send({ type: 'edhrec', name: 'Parallel Card C' }, undefined, 8000)
  ]);
  assertEqual(edhrecFetches.length, 3, 'three at once still make three requests');
  const gaps = [edhrecFetches[1] - edhrecFetches[0], edhrecFetches[2] - edhrecFetches[1]];
  assert(gaps.every(gap => gap >= 1000),
    'and each lands at least a second after the one before (' + gaps.join(', ') + 'ms)');
  assert(edhrecFetches[2] - edhrecFetches[0] >= 2000,
    'so the three are spread over at least two seconds');

  // A 429 must hold the next attempt back by at least the two seconds they ask for.
  edhrecNextStatus = 429;
  const rejected = await send({ type: 'edhrec', name: 'Third Card' }, undefined, 4000);
  assert(rejected && rejected.ok === false, 'a 429 is reported to the page');
  const heldFrom = Date.now();
  await send({ type: 'edhrec', name: 'Fourth Card' }, undefined, 8000);
  const held = Date.now() - heldFrom;
  assert(held >= 2000, `a 429 holds the next request back (${held}ms)`);

  // The other race: a request already waiting its turn when the 429 lands. It
  // must see the new hold after it wakes rather than the one it computed before.
  edhrecNextStatus = 429;
  edhrecFetches.length = 0;
  const one = send({ type: 'edhrec', name: 'Queued Victim One' }, undefined, 8000);
  const two = send({ type: 'edhrec', name: 'Queued Victim Two' }, undefined, 8000);
  await Promise.all([one, two]);
  assertEqual(edhrecFetches.length, 2, 'both queued requests are made');
  const spread = edhrecFetches[1] - edhrecFetches[0];
  assert(spread >= 2000, 'the queued request sees the hold the 429 set (' + spread + 'ms)');
}

// A 429 holds every Scryfall queue for thirty seconds, and the call that caused it has to wait
// with them rather than slipping past to fetch again at once — which is what it did, on the one
// request that needed the pause most.
//
// This runs last, on purpose. It leaves the thirty-second hold in the worker's own lexical state
// (a `let` in the vm is not a property of the context, so it cannot be reset from here), and any
// request after it would sit behind a hold that never expires.
async function scryfallHoldTest() {
  console.log('background.js: a 429 holds the retry back with the queue');
  const realFetch = ctx.fetch;
  const realSetTimeout = ctx.setTimeout;
  const delays = [];
  let attempts = 0;
  // A clock the timers move. Each wait advances it by the delay the worker asked for and runs at
  // once, so the retry's wait is measured without sitting for the thirty seconds it is, and the
  // queue the earlier tests left — which may still be a few milliseconds in the future on a busy
  // runner — is reached rather than skipped. A timer that ran without moving the clock would send
  // the retry round the loop for ever; a timer that never ran would leave the first fetch unmade.
  let fakeNow = Date.now();
  ctx.Date = class { static now() { return fakeNow; } };
  ctx.fetch = async url => {
    const target = String(url);
    if (/\/cards\/[0-9a-f-]+$/.test(target)) {
      attempts += 1;
      if (attempts === 1) return { ok: false, status: 429, json: async () => ({}) };
      return jsonResponse(SCRYFALL_CARD);
    }
    return realFetch(url);
  };
  ctx.setTimeout = (fn, ms) => { delays.push(ms); fakeNow += ms; return realSetTimeout(fn, 0); };
  try {
    await send({ type: 'card', id: CARD_ID }, undefined, 3000);
  } finally {
    ctx.setTimeout = realSetTimeout;
    ctx.fetch = realFetch;
    // This runs last, so the clock can be left; taking the override away is tidy and harmless.
    delete ctx.Date;
  }
  assertEqual(attempts, 2, 'a 429 is retried once');
  assert(delays.some(ms => ms >= 30000),
    'and the retry waits out the thirty-second hold instead of fetching again at once (' +
    JSON.stringify(delays) + ')');
}

// Firefox's background is a page, not a worker, and has no importScripts at all. The Firefox
// manifest names the two files the worker would import ahead of it instead, and the worker's own
// guard skips its calls. This loads exactly that shape — a context with no importScripts — which
// is what a run against the shipped Chrome-shaped harness could never do: there the worker threw
// before registering a listener, and every request the card page makes went unanswered.
async function firefoxBackgroundTest() {
  console.log('background.js: the Firefox background shape, with no importScripts');
  const fxMock = createChrome({});
  const fx = createPage({
    url: 'chrome-extension://scryfall-toolkit/background.html',
    html: '<!DOCTYPE html><html><body></body></html>',
    mock: fxMock,
    fetch: fetchMock
  });
  // The Firefox manifest's background.scripts, in order: the shim, then the two data files, then
  // the worker. Nothing here defines importScripts, and the worker must come up without it.
  let loadError = null;
  try {
    for (const file of ['src/core/browser-shim.js', 'assets/data/set-platforms.js',
      'src/core/format-overrides.js', 'src/background/worker.js']) {
      fx.script(file);
    }
  } catch (error) {
    loadError = error;
  }
  assertEqual(loadError && loadError.message, null,
    'the worker loads on a background page with no importScripts, which is what the guard is for');
  assert(typeof fx.context.importScripts !== 'function',
    'the Firefox background page has no importScripts, which is the whole point of the test');
  assert(fx.context.STK_FORMAT_OVERRIDES,
    'the format overrides the manifest names ahead of the worker are in place');
  assertEqual(fxMock.messageListeners.length, 1,
    'the worker registered its listener, which it could not when importScripts threw');
  const answer = await new Promise(resolve => {
    let done = false;
    const respond = response => { if (!done) { done = true; resolve(response); } };
    fxMock.messageListeners[0]({ type: 'card', id: 'nope' },
      { url: 'https://scryfall.com/card/tst/1/test-card' }, respond);
    setTimeout(() => { if (!done) { done = true; resolve({ noResponse: true }); } }, 2000);
  });
  assertEqual(answer, { ok: false, error: 'Invalid Scryfall ID' },
    'and it answers a request, which is what the card page needs for tags and everything else');
}

(async () => {
  try {
    console.log('background.js: registration');
    assert(typeof listener === 'function', 'onMessage listener registered');
    assertEqual(mock.installedListeners.length, 1, 'onInstalled listener registered');
    assertEqual(mock.alarmListeners.length, 1, 'alarm listener registered');
    assertEqual(mock.changeListeners.length, 1, 'storage.onChanged listener registered');
    assert(ctx.STK_FORMAT_OVERRIDES, 'format-overrides.js loaded through importScripts');

    console.log('background.js: the deck editor module — who has it on, and its scripts');
    {
      const vm = require('node:vm');
      const script = vm.runInContext('DECK_EDITOR_SCRIPT', ctx);
      const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'manifest.json'), 'utf8'));
      assertEqual([script.world, script.runAt, script.persistAcrossSessions], ['MAIN', 'document_idle', true],
        'the module\'s scripts run in the page, after it loads, and stay registered across restarts');
      assert(script.js.length === 7 && script.js.every(file => fs.existsSync(path.join(__dirname, '..', file))),
        'every file it registers is there, so a rename cannot leave the editor without a script');
      // Chrome injects a registered script only where the extension has host permission: the
      // manifest's own content scripts on these pages do not count (checked live, 2.5.0).
      assert(script.matches.every(pattern => manifest.host_permissions.includes(pattern)),
        'and the pages it runs on are in host_permissions, without which Chrome registers it and injects nothing');
      assert(script.matches.every(pattern => manifest.content_scripts.some(entry => entry.matches.includes(pattern))),
        'and they are pages the content scripts already run on, so the install prompt asks for nothing new');
      assert(!(manifest.content_scripts || []).some(entry => entry.world === 'MAIN'),
        'the manifest no longer injects them on every Scryfall page');
      // The worker syncs once when it starts; with the module never set, nothing is registered.
      await vm.runInContext('deckEditorStart', ctx);
      await vm.runInContext('deckEditorSync', ctx);
      assertEqual(mock.scripting.registered, [], 'with the module never set, nothing is registered');

      const keys = ['deckEditorTools', 'deckCleanUpImprover', 'deckSearch', 'edhrecSuggestions',
        'deckPollPending', 'deckPollAsked', 'deckPollAnswer'];
      const reset = values => { for (const key of keys) delete mock.state[key]; Object.assign(mock.state, values); };
      const migrate = async (reason, values) => {
        reset(values);
        await ctx.migrateDeckEditorTools(reason);
        await vm.runInContext('deckEditorSync', ctx);
        return mock.state.deckEditorTools;
      };
      assertEqual(await migrate('install', {}), false, 'a new install has the module off');
      assertEqual(mock.scripting.registered, [], 'and registers nothing');
      assertEqual(await migrate('update', {}), true,
        'an update from a version with the tools on by default keeps them on, so nothing a reader used goes away');
      assertEqual(mock.scripting.registered.map(item => item.id), ['stk-deck-editor'], 'and registers the scripts');
      assertEqual(await migrate('update', { deckCleanUpImprover: false, deckSearch: false, edhrecSuggestions: false }), false,
        'a reader who had all three off (the poll\'s "not needed") stays off');
      assertEqual(mock.scripting.registered, [], 'and the scripts go');
      assertEqual(await migrate('update', { deckCleanUpImprover: false, deckSearch: false, edhrecSuggestions: true }), true,
        'one tool on is enough to keep the module on');
      assertEqual(await migrate('update', { deckEditorTools: false }), false,
        'a reader who already has the switch keeps it, whatever the tools say');
      assertEqual(await migrate('install', { deckEditorTools: true }), true,
        'including when the browser calls it an install (a re-sync keeps what was stored)');
      await migrate('update', { deckPollPending: true, deckPollAsked: true, deckPollAnswer: { answer: 'no', at: 1 } });
      assertEqual(['deckPollPending', 'deckPollAsked', 'deckPollAnswer'].filter(key => key in mock.state), [],
        'the poll\'s keys are cleared on the update');

      // An update whose onInstalled never came: the next start of the worker migrates it.
      const start = async values => {
        reset(values);
        delete mock.state.tagIndexes;
        if (values.tagIndexes) mock.state.tagIndexes = values.tagIndexes;
        await ctx.startDeckEditorModule();
        await vm.runInContext('deckEditorSync', ctx);
        const result = mock.state.deckEditorTools;
        delete mock.state.tagIndexes;
        return result;
      };
      assertEqual(await start({ tagIndexes: { card: [] } }), true,
        'a start that finds an older install without the switch gives it what an update would');
      assertEqual(mock.scripting.registered.map(item => item.id), ['stk-deck-editor'], 'and registers the scripts');
      assertEqual(await start({ deckCleanUpImprover: false, deckSearch: false, edhrecSuggestions: false }), false,
        'the same rule as the update: all three off stays off');
      assertEqual(await start({}), undefined, 'a fresh install\'s first start leaves the switch to its onInstalled');
      assertEqual(await start({ deckEditorTools: false, tagIndexes: { card: [] } }), false,
        'and a start never touches a switch that is set');

      // The update re-registers even when the module was already on, so a new file list takes.
      reset({ deckEditorTools: true });
      mock.scripting.registered = [{ id: 'stk-deck-editor', js: ['src/deck-page/old.js'] }];
      mock.scripting.calls.length = 0;
      await ctx.migrateDeckEditorTools('update');
      assertEqual(mock.scripting.calls.map(call => call[0]), ['unregister', 'register'],
        'an update replaces the registered scripts, so the old file list does not outlive it');
      assertEqual(mock.scripting.registered[0].js, script.js, 'with the current files');

      // The switch on the settings page takes effect without a restart.
      mock.scripting.calls.length = 0;
      await mock.chrome.storage.local.set({ deckEditorTools: false });
      await vm.runInContext('deckEditorSync', ctx);
      assertEqual(mock.scripting.registered, [], 'switching the module off unregisters the scripts');
      await mock.chrome.storage.local.set({ deckEditorTools: true });
      await vm.runInContext('deckEditorSync', ctx);
      assertEqual(mock.scripting.registered.map(item => item.id), ['stk-deck-editor'], 'and switching it on registers them');
      await ctx.syncDeckEditorScripts();
      assertEqual(mock.scripting.calls.filter(call => call[0] === 'register').length, 1,
        'a sync with nothing changed does not register twice');
      assert(/onInstalled\.addListener\(details => \{[\s\S]*?migrateDeckEditorTools\(details && details\.reason\)/
        .test(fs.readFileSync(path.join(__dirname, '..', 'src/background/worker.js'), 'utf8')),
        'the migration runs from onInstalled, with the reason');
      reset({});
      await mock.chrome.storage.local.set({ deckEditorTools: false });
      await vm.runInContext('deckEditorSync', ctx);
      delete mock.state.deckEditorTools;
    }

    console.log('background.js: searching Scryfall from the menu and the address bar');
    ctx.ensureSearchMenu();
    assertEqual(mock.menus.map(item => [item.id, item.contexts.join()]), [['stk-search-selection', 'selection']],
      'one item in the right-click menu, for selected text, put there on install and on start');
    mock.menuListeners[0]({ menuItemId: 'stk-search-selection', selectionText: '  Lightning\n Bolt ' }, { index: 4 });
    assertEqual(mock.tabsOpened.pop(), { how: 'create', url: 'https://scryfall.com/search?q=Lightning%20Bolt', index: 5 },
      'which opens a Scryfall search for the selection beside the tab it came from');
    assertEqual(mock.omniboxListeners.suggestion, { description: 'Search Scryfall for %s' }, 'the address bar says what "sf" does');
    mock.omniboxListeners[0]('t:goblin c:r', 'currentTab');
    assertEqual(mock.tabsOpened.pop(), { how: 'update', url: 'https://scryfall.com/search?q=t%3Agoblin%20c%3Ar' },
      'and Enter runs the search in the same tab');
    mock.omniboxListeners[0]('bolt', 'newBackgroundTab');
    assertEqual(mock.tabsOpened.pop(), { how: 'create', url: 'https://scryfall.com/search?q=bolt', active: false },
      'or in a background tab, as the browser asked');

    console.log('background.js: sender guard');
    const fetchesBefore = fetchLog.length;
    const guarded = await send({ type: 'tags', set: 'tst', number: '1' }, 'https://evil.example/page');
    assertEqual(guarded, { noResponse: true }, 'foreign senders get no response at all');
    assertEqual(fetchLog.length, fetchesBefore, 'guarded request performed no network calls');

    console.log('background.js: EDHREC suggestions are resolved through Scryfall');
    // EDHREC names a card by its oracle id and sends no art and no printing, so
    // the panel cannot draw it or add it until Scryfall has been asked. That ask
    // is one batched call, and the oracle id comes back so the caller can match.
    {
      const oracleA = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
      const oracleB = 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb';
      const before = fetchLog.length;
      const rows = (await send({ type: 'cardImages', oracleIds: [oracleA, oracleB] })).data;
      const calls = fetchLog.slice(before).filter(u => u === 'https://api.scryfall.com/cards/collection');
      assertEqual(calls.length, 1, 'both suggestions are asked for in one request');
      assertEqual(rows.length, 2, 'and both come back');
      assertEqual(rows[0].oracleId, oracleA, 'each row carries the oracle id it was asked by');
      assert(/^[0-9a-f-]{36}$/.test(rows[0].id), 'and the Scryfall id needed to add it');
      assert(/^https:\/\/cards\.scryfall\.io\//.test(rows[0].image), 'with its art');
    }
    {
      // Scryfall rejects a whole batch when one identifier is bad, so a
      // malformed one must fail the request rather than slip through and leave
      // the panel showing cards that were never looked up.
      const bad = await send({ type: 'cardImages', oracleIds: ['not-a-uuid'] });
      assertEqual(bad, { ok: false, error: 'Invalid card identifiers' },
        'a malformed oracle id is refused rather than passed on');
      const empty = await send({ type: 'cardImages', ids: [''] });
      assertEqual(empty, { ok: false, error: 'Invalid card identifiers' },
        'an empty id is refused, not read as a set and number of "undefined"');
      mock.state.edhrecSuggestions = false;
      mock.state.deckEditorTools = true;
      assertEqual(await send({ type: 'edhrecRecs', commanders: ['Tameshi'], cards: ['1 Counterspell'] }),
        { ok: false, error: 'EDHREC suggestions are off' }, 'with EDHREC suggestions off, the worker sends nothing to EDHREC');
      delete mock.state.edhrecSuggestions;
      // Off until the reader turns it on (2.4.8): turning it on is what asks for edhrec.com.
      assertEqual(await send({ type: 'edhrecRecs', commanders: ['Tameshi'], cards: ['1 Counterspell'] }),
        { ok: false, error: 'EDHREC suggestions are off' }, 'and never set counts as off, which is the default');
      mock.state.edhrecSuggestions = true;
      mock.state.deckEditorTools = false;
      assertEqual(await send({ type: 'edhrecRecs', commanders: ['Tameshi'], cards: ['1 Counterspell'] }),
        { ok: false, error: 'EDHREC suggestions are off' }, 'and with the deck editor module off, its own switch on is not enough');
      delete mock.state.edhrecSuggestions;
      delete mock.state.deckEditorTools;
    }

    {
      // The deck legality check, which asks the same endpoint the token lookup does.
      const verdict = await send({
        type: 'deckLegality',
        entries: [
          { set: 'mh3', collector_number: '42' },
          { set: 'dom', collector_number: '126' },
          { set: 'por', collector_number: '1' }
        ]
      });
      assertEqual(verdict.data.format, 'commander', 'the format is named in the answer, not left to the caller');
      assertEqual(verdict.data.checked, 3, 'all three cards were looked at');
      // `mh3` is legal in Commander and not legal in Penny, and `por` says nothing
      // about Commander at all. The check must put the middle one nowhere, the first one
      // nowhere, and the last one in `unknown` rather than in `notLegal` — a card Scryfall
      // will not answer about is not a card it calls legal.
      assertEqual(verdict.data.notLegal, [], 'a deck of cards Scryfall calls legal has nothing on the list');
      assertEqual(verdict.data.unknown, 1, 'and the card it said nothing about is counted apart');
    }
    {
      // Prices for the clipboard total, read off the collection answer.
      const prices = await send({ type: 'clipboardPrices', cards: [{ set: 'mh3', number: '42' }] });
      assertEqual(prices.ok, true, 'the clipboard total asks for prices by set and number');
      assertEqual(Object.keys(prices.data[0]).sort(), ['eur', 'number', 'set', 'tix', 'usd'],
        'and gets one row per printing with the three currencies');
      const mixed = await send({ type: 'clipboardPrices', cards: [{ set: 'x', number: '1' }, { set: 'mh3', number: '42' }] });
      assertEqual([mixed.ok, mixed.data.length], [true, 1],
        'a printing Scryfall would refuse is left out, and the rest are still priced');
    }
    {
      // The deck's cards by Tagger oracle tag, read off the cached index.
      const ORACLE = n => '00000000-0000-4000-9000-' + String(n).padStart(12, '0');
      // `tagIndexes` is a `let` in the worker, so it is not a property of the context; it is
      // set from inside it, after the worker has loaded its own copy.
      await require('node:vm').runInContext('loadStoredIndexes()', ctx);
      ctx.STK_TEST_ORACLE = { t: ['ramp', 'draw', 'removal'], d: { [ORACLE(1)]: [0, 1], [ORACLE(3)]: [1] } };
      require('node:vm').runInContext('STK_SAVED_INDEXES = tagIndexes; tagIndexes = { ...tagIndexes, oracle: STK_TEST_ORACLE }', ctx);
      const deck = [{ set: 'mh3', collector_number: '42' }, { set: 'dom', collector_number: '126' }, { set: 'penny', collector_number: '1' }];
      const tags = await send({ type: 'deckTags', entries: deck, tags: ['ramp', 'draw', 'removal', 'not-a-tag'] });
      assertEqual(tags.ok, true, 'the deck tag summary answers');
      assertEqual(tags.data.tags.map(row => [row.tag, row.known, row.cards.map(card => card.name)]), [
        ['ramp', true, ['Card of MH3']],
        ['draw', true, ['Card of MH3', 'Card of PENNY']],
        ['removal', true, []],
        ['not-a-tag', false, []]
      ], 'each tag asked for, with the deck\'s cards that carry it, and a tag Tagger does not have marked as such');
      assertEqual(tags.data.checked, 3, 'and how many different cards were read');
      assertEqual(await send({ type: 'deckTags', entries: deck, tags: ['Bad Tag!'] }),
        { ok: false, error: 'Invalid tags' }, 'a tag that is not a slug is refused');
      require('node:vm').runInContext('tagIndexes = STK_SAVED_INDEXES', ctx);
    }
    {
      // Another format: one Scryfall rules on, and one this extension computes.
      const deck = [{ set: 'mh3', collector_number: '42' }, { set: 'penny', collector_number: '1' }];
      const penny = await send({ type: 'deckLegality', entries: deck, format: 'premodern' });
      assertEqual(penny.data.format, 'premodern', 'a deck can be checked in another of the formats Scryfall rules on');
      const heritage = await send({ type: 'deckLegality', entries: deck, format: 'heritage' });
      assertEqual(heritage.data.notLegal.map(card => card.set), ['penny'],
        'and in one this extension computes, where a card the search leaves out is not legal');
      assertEqual(deckFormatQueries.length, 1, 'asked as one search for the whole deck, not one per card');
      assertEqual(await send({ type: 'deckLegality', entries: deck, format: 'nonsense' }),
        { ok: false, error: 'Invalid format' }, 'and a format it does not know is refused');
    }
    {
      // Scryfall does not have two verdicts, it has four: across every format in
      // `legalities` it uses legal, not_legal, banned and restricted, and for Commander
      // the two that are not "you may play this" are not_legal and banned. Black Lotus
      // and Ancestral Recall are both banned in Commander and both say so.
      //
      // The first version of the branch acted on legal and not_legal and filed everything
      // else under "Scryfall said nothing" - which is the one thing a card Scryfall has an
      // opinion about must never be filed as. A banned card came out as an unknown, and
      // the two most iconic cards in the format were invisible to the check built to
      // catch them.
      const banned = await send({
        type: 'deckLegality',
        entries: [{ set: 'vma', collector_number: '4' }, { set: 'vma', collector_number: '1' }]
      });
      assertEqual(banned.data.notLegal.length, 2, 'a card Scryfall calls banned is on the list');
      assertEqual(banned.data.notLegal.map(card => card.verdict), ['banned', 'banned'],
        'and it keeps the word Scryfall used, which is not "not legal"');
      assertEqual(banned.data.unknown, 0, 'a banned card is an answer, not a silence');
      assert(/vma/.test(banned.data.notLegal[0].set), 'with the printing it was found in');
      // And it comes first: a card you cannot play at all in this format is a harder stop
      // than one that is simply outside it.
      const mixedVerdicts = await send({
        type: 'deckLegality',
        entries: [
          { set: 'penny', collector_number: '1' },
          { set: 'vma', collector_number: '4' },
          { set: 'mh3', collector_number: '42' }
        ]
      });
      assertEqual(mixedVerdicts.data.notLegal.map(card => card.verdict), ['banned', 'not_legal'],
        'banned cards sort above not-legal ones whatever their names are');
      // A verdict this build has never seen is still counted as no answer: a value not
      // named in the API documentation is not one to invent a meaning for.
      const odd = await send({
        type: 'deckLegality',
        entries: [{ set: 'odd', collector_number: '1' }]
      });
      const vintage = await send({
        type: 'deckLegality', format: 'vintage',
        entries: [{ set: 'lea', collector_number: '232' }, { set: 'penny', collector_number: '1' }]
      });
      assertEqual(vintage.data.notLegal, [], 'a restricted card is not filed as not legal');
      assertEqual(vintage.data.restricted.map(card => card.set), ['lea'], 'it is listed as restricted instead');
      assertEqual(vintage.data.unknown, 1, 'and a card with no Vintage verdict is still no answer');
      const legacy = await send({
        type: 'deckLegality', format: 'legacy',
        entries: [{ set: 'lea', collector_number: '232' }]
      });
      assertEqual(legacy.data.notLegal.map(card => card.verdict), ['banned'], 'the same card banned elsewhere is still refused');
      assertEqual(odd.data.notLegal, [], 'a verdict outside Scryfall\'s vocabulary is not acted on');
      assertEqual(odd.data.unknown, 1, 'and is counted as no answer rather than guessed at');
    }
    {
      const mixed = await send({
        type: 'deckLegality',
        entries: [
          { set: 'mh3', collector_number: '42' },
          { set: 'penny', collector_number: '1' }
        ]
      });
      assertEqual(mixed.data.notLegal.length, 1, 'a card Scryfall calls not legal is on the list');
      assertEqual(mixed.data.notLegal[0].set, 'penny', 'with the set it was found in');
      assertEqual(mixed.data.notLegal[0].collector_number, '1', 'and its collector number');
      assertEqual(mixed.data.unknown, 0, 'and nothing is counted as unknown that was answered');
    }
    {
      // The bound and the shape, which are the same ones the token lookup takes: a
      // malformed identifier must fail the request rather than produce a deck that looks
      // checked and is not.
      const bad = await send({ type: 'deckLegality', entries: [{ set: 'mh3', collector_number: 'not a number' }] });
      assertEqual(bad, { ok: false, error: 'Invalid deck cards' },
        'a malformed collector number is refused rather than passed on');
      // Scryfall refuses a set code outside three to six characters, and every one of the
      // 1,053 codes in /sets is inside that, so anything outside it is a malformed entry
      // and not a set. The bound used to be one to sixteen, which let those through to a
      // 400 from the API instead of failing here.
      for (const set of ['mh', 'mh31234']) {
        const short = await send({ type: 'deckLegality', entries: [{ set, collector_number: '1' }] });
        assertEqual(short, { ok: false, error: 'Invalid deck cards' },
          'a set code Scryfall would refuse (' + set + ') is refused here instead');
      }
      for (const set of ['mh3', 'p02', '2xm', 'penn', 'cmr'])
        assertEqual((await send({ type: 'deckLegality', entries: [{ set, collector_number: '1' }] })).ok, true,
          'a set code Scryfall accepts (' + set + ') goes through');
      // The star a card with no printed collector number carries.
      const starred = await send({ type: 'deckLegality', entries: [{ set: 'mh3', collector_number: '★' }] });
      assertEqual(starred.ok, true, 'and a card whose collector number is a star is asked about');
      const tooMany = await send({ type: 'deckLegality', entries: Array.from({ length: 151 }, () => ({ set: 'mh3', collector_number: '1' })) });
      assertEqual(tooMany, { ok: false, error: 'Invalid deck cards' },
        'and a deck longer than a hundred and fifty cards is refused');
    }
    {
      // A list of suggestions is longer than Scryfall's 75 identifiers per call.
      // EDHREC sends a hundred at a time, and the art is the whole point of the
      // panel, so this has to be split rather than refused.
      const many = Array.from({ length: 100 }, (_, i) =>
        '00000000-0000-4000-8000-' + String(i).padStart(12, '0'));
      const before = fetchLog.length;
      const rows = (await send({ type: 'cardImages', oracleIds: many })).data;
      const calls = fetchLog.slice(before).filter(u => u === 'https://api.scryfall.com/cards/collection');
      assertEqual(calls.length, 2, 'a hundred suggestions go as two calls, not one refused call');
      assertEqual(rows.length, 100, 'and every one of them comes back with art');
      assert(rows.every(row => /^https:\/\/cards\.scryfall\.io\//.test(row.image)),
        'each with the art it was asked for');
    }

    console.log('background.js: Scryfall is asked no faster than they publish');
    // https://scryfall.com/docs/api/rate-limits publishes a different ceiling per
    // endpoint class, and the card classes are the tight ones:
    //
    //   /cards/search, /cards/named, /cards/random, /cards/collection  2/second
    //   /cards/manifest                                                 10/minute
    //   everything else                                                 10/second
    //
    // This was one queue with a 130 ms slot for everything, taken from the
    // "ten a second" figure — about four times their limit on exactly the endpoints
    // the extension leans on hardest — and with no hold-back on a 429 at all. What
    // follows checks the numbers still match what they publish, that every call goes
    // through the queue, and that the queue actually holds.
    {
      // The numbers are read out of the source rather than off the context: a const in
      // a vm script is not a property of the context object, and these numbers are the
      // thing being asserted — they have to keep matching the page quoted above.
      const source = require('node:fs')
        .readFileSync(require('node:path').join(__dirname, '..', 'src/background/worker.js'), 'utf8');
      const digitsAfter = marker => {
        const at = source.indexOf(marker);
        if (at < 0) return 0;
        // The number is written after a space, so skip anything that is not a digit
        // first and then take the run of digits.
        const rest = source.slice(at + marker.length).replace(/^\s+/, '');
        let n = '';
        for (const ch of rest) {
          if (ch < '0' || ch > '9') break;
          n += ch;
        }
        return n ? Number(n) : 0;
      };
      assert(digitsAfter('slowCards:') >= 500,
        'the card endpoints are held to at least the 500ms their 2/second limit means');
      assert(digitsAfter('manifest:') >= 6000,
        'the manifest endpoint is held to at least the 6s their 10/minute limit means');
      assert(digitsAfter('other:') >= 100,
        'and the rest to at least the 100ms their 10/second limit means');
      assert(digitsAfter('SCRYFALL_HOLD_MS =') >= 30000,
        'a 429 holds the queue back for the thirty seconds they say access is limited');

      // Which class a URL lands in. This is where the single-queue version went
      // wrong: there was nowhere in the code that knew what the limits were.
      const host = 'https://api.' + 'scryfall.com';
      assertEqual(ctx.scryfallClass(host + '/cards/search?q=x'), 'slowCards',
        'a search is one of the two-a-second class');
      assertEqual(ctx.scryfallClass(host + '/cards/named?exact=x'), 'slowCards',
        'and so is a named lookup');
      assertEqual(ctx.scryfallClass(host + '/cards/collection'), 'slowCards',
        'and so is a collection, which the finish column and the deck art both use');
      assertEqual(ctx.scryfallClass(host + '/cards/manifest'), 'manifest',
        'the manifest endpoint is on its own, much slower one');
      assertEqual(ctx.scryfallClass(host + '/sets'), 'other',
        'set lists are in the ordinary class');

      // And nothing may reach api.scryfall.com except through the queue. An unpaced
      // /cards/search is ten a second against a limit of two, which is the whole bug.
      // A URL built into a variable first is not a call, so those are left alone —
      // the call that uses it is checked on its own.
      const notIdentifier = ch => {
        if (!ch) return true;
        const c = ch.charCodeAt(0);
        const letter = (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
        const digit = c >= 48 && c <= 57;
        return !(letter || digit || ch === '_' || ch === '$');
      };
      const paced = ['scryfallJSON', 'scryfallGet', 'scryfallClass'];
      const unpaced = [];
      for (let at = source.indexOf(host); at >= 0; at = source.indexOf(host, at + 1)) {
        // Walk back over the quote, any space and the opening bracket, then take the
        // identifier being called with this URL. Reading the whole text rather than
        // the line matters: several call sites put the URL on a line of its own and
        // the function name is on the one above — which is exactly how a paced
        // /cards/search stayed unpaced for a while without showing up here.
        let end = at;
        while (end > 0 && (notIdentifier(source[end - 1]) || source[end - 1] === ' ')) end--;
        let start = end;
        while (start > 0 && !notIdentifier(source[start - 1])) start--;
        const name = source.slice(start, end);
        // Only a call is a problem. `let url = \`...\`` is a variable.
        const isCall = source[end] === '(';
        if (name && isCall && !paced.includes(name)) {
          const lineStart = source.lastIndexOf(String.fromCharCode(10), at) + 1;
          unpaced.push(name + '() -> ' + source.slice(lineStart, at).trim().slice(0, 60));
        }
      }
      assertEqual(unpaced, [],
        'nothing reaches api.scryfall.com except through the paced queue');
    }
    {
      // The queue holds, timed for real rather than with a fake clock, so this is the
      // same thing the extension would actually do.
      const started = Date.now();
      await Promise.all([0, 1, 2].map(() => send({
        type: 'cardImages', oracleIds: ['00000000-0000-4000-8000-000000000001']
      }).catch(() => null)));
      const elapsed = Date.now() - started;
      assert(elapsed >= 2 * 500,
        'three card requests are spread across their slots, not fired together (' + elapsed + 'ms)');
    }
    {
      // Two decks of the same size led by the same commander are two decks. The in-flight key
      // used to be the commanders and the *number* of cards, so they coalesced into one request
      // and the second reader got the first deck's suggestions.
      const posted = [];
      mock.state.edhrecSuggestions = true;
      mock.state.deckEditorTools = true;
      const realFetch = ctx.fetch;
      ctx.fetch = async (url, init) => {
        if (String(url) === 'https://edhrec.com/api/recs/') {
          posted.push(JSON.parse((init && init.body) || '{}'));
          return jsonResponse({ inRecs: [], outRecs: [] });
        }
        return realFetch(url, init);
      };
      try {
        await Promise.all([
          send({ type: 'edhrecRecs', commanders: ['Tameshi, Reality Architect'], cards: ['1 Counterspell'] }, undefined, 10000),
          send({ type: 'edhrecRecs', commanders: ['Tameshi, Reality Architect'], cards: ['1 Sol Ring'] }, undefined, 10000)
        ]);
      } finally {
        ctx.fetch = realFetch;
        delete mock.state.edhrecSuggestions;
        delete mock.state.deckEditorTools;
      }
      assertEqual(posted.length, 2,
        'two decks of the same size and commander are two requests, not one');
      assertEqual(posted.map(body => body.cards.join(',')).sort(), ['1 Counterspell', '1 Sol Ring'],
        'and each request carries its own deck list');
    }
    {
      // EDHREC names a double-faced card by its front face, a split card by both halves; its answer
      // for Delver is written as EDHREC writes it (2026-11-17): the front face, and the faces in `names`.
      const realFetch = ctx.fetch;
      const asked = [];
      ctx.fetch = async (url, init) => {
        const text = String(url);
        if (text.startsWith('https://json.edhrec.com/pages/cards/')) {
          asked.push(text.replace('https://json.edhrec.com/pages/cards/', ''));
          if (text.endsWith('/delver-of-secrets.json')) {
            return new Response(JSON.stringify({ container: { json_dict: { card: { name: 'Delver of Secrets', names: ['Delver of Secrets', 'Insectile Aberration'], num_decks: 10, potential_decks: 100 } } } }), { status: 200 });
          }
          if (text.endsWith('/fire-ice.json')) {
            return new Response(JSON.stringify({ container: { json_dict: { card: { name: 'Fire // Ice', names: ['Fire // Ice'], num_decks: 5, potential_decks: 50 } } } }), { status: 200 });
          }
          // The front half of a split card answers 200 with no card in it, as EDHREC does.
          if (text.endsWith('/fire.json')) return new Response(JSON.stringify({ container: { json_dict: {} } }), { status: 200 });
          return new Response('{}', { status: 404 });
        }
        return realFetch(url, init);
      };
      try {
        const delver = await send({ type: 'edhrec', name: 'Delver of Secrets // Insectile Aberration' }, undefined, 15000);
        assertEqual([delver.ok, delver.data && delver.data.url], [true, 'https://edhrec.com/cards/delver-of-secrets'],
          'a double-faced card is found by its front face');
        const fire = await send({ type: 'edhrec', name: 'Fire // Ice' }, undefined, 15000);
        assertEqual([fire.ok, asked.slice(-2)], [true, ['fire.json', 'fire-ice.json']],
          'a split card falls back to both halves when the front half has no card page');
        const before = asked.length;
        const none = await send({ type: 'edhrec', name: 'Nonexistent Card' }, undefined, 15000);
        const again = await send({ type: 'edhrec', name: 'Nonexistent Card' }, undefined, 15000);
        assertEqual([none.ok, again.ok, asked.length - before], [false, false, 1],
          'a card EDHREC has no page for is asked about once and then remembered');
        // A switch turned on from the popup in Firefox, whose prompt closed the popup before the
        // answer was saved: the worker settles it before sending anything.
        mock.state.edhrecUsage = true;
        mock.state.edhrecPermissionPending = 'edhrecUsage';
        mock.permissions.grantedOrigins.length = 0;
        const sentBefore = asked.length;
        const refused = await send({ type: 'edhrec', name: 'Sol Ring' }, undefined, 15000);
        assertEqual([refused.error, mock.state.edhrecUsage, mock.state.edhrecPermissionPending, asked.length - sentBefore],
          ['EDHREC access was not granted', false, undefined, 0],
          'refused in a popup that closed: the switch goes off and nothing reaches EDHREC');
        mock.permissions.grantedOrigins.push('https://json.edhrec.com/*', 'https://edhrec.com/*');
        mock.state.edhrecUsage = true;
        mock.state.edhrecPermissionPending = 'edhrecUsage';
        await send({ type: 'edhrec', name: 'Delver of Secrets // Insectile Aberration' }, undefined, 15000);
        assertEqual([mock.state.edhrecUsage, mock.state.edhrecPermissionPending], [true, undefined],
          'granted: the marker goes and the switch stays on');
        delete mock.state.edhrecUsage;
      } finally {
        ctx.fetch = realFetch;
        mock.permissions.grantedOrigins.push('https://json.edhrec.com/*', 'https://edhrec.com/*');
      }
    }
    {
      // CardTrader's API answers in the account's own currency and has no currency parameter, so
      // there is no currency to ask for: the cheapest offer of each kind is the answer, whichever
      // currency it came in. The old code insisted on EUR, and then on a wanted code the API could
      // not honour, so an account in another currency got an empty column — and a reader who picked
      // a currency their account never lists got one too.
      const realFetch = ctx.fetch;
      ctx.fetch = async (url, init) => {
        const target = String(url);
        if (target.endsWith('/expansions')) return jsonResponse([{ id: 1, game_id: 1, code: 'tst' }]);
        if (target.includes('/blueprints/export')) return jsonResponse([{ id: 10, scryfall_id: CARD_ID }]);
        if (target.includes('/marketplace/products')) return jsonResponse({ 10: [
          { blueprint_id: 10, quantity: 1, price: { cents: 500, currency: 'EUR' }, properties_hash: { mtg_foil: false } },
          { blueprint_id: 10, quantity: 1, price: { cents: 700, currency: 'USD' }, properties_hash: { mtg_foil: false } }
        ] });
        return realFetch(url, init);
      };
      try {
        mock.state.cardtraderToken = 'ct-token-1';
        // The column's switch lives in the hiding group with the other columns now, and either
        // CardTrader feature being on is what lets the request through.
        mock.state.setFilters = { prices: { cardtrader: true } };
        const cheapest = await send({ type: 'cardtrader', id: CARD_ID, set: 'tst' }, undefined, 5000);
        assertEqual(cheapest.data.nonfoil, { cents: 500, currency: 'EUR' },
          'the cheapest offer is the answer, in whichever currency it came in');
        // A leftover `cardtraderCurrency` from a build that had the dropdown is not read: the
        // setting is gone, and nothing filters the offers by it any more.
        mock.state.cardtraderCurrency = 'USD';
        const ignored = await send({ type: 'cardtrader', id: CARD_ID, set: 'tst' }, undefined, 5000);
        assertEqual(ignored.data.nonfoil, { cents: 500, currency: 'EUR' },
          'a leftover currency key from an older build does not filter the offers');
      } finally {
        ctx.fetch = realFetch;
      }
    }


    console.log('background.js: parseTaggerCard classifier direction');
    const forward = ctx.parseTaggerCard({ oracleId: ORACLE_ID, edges: [REL_FORWARD] });
    assertEqual(forward.card[0],
      { name: 'Other Card', targetId: REL_ID, tagType: 'BETTER_THAN', relation: true, targetKind: 'card' },
      'viewing the subject side shows classifier and related name');
    const reverse = ctx.parseTaggerCard({ oracleId: REL_ID, edges: [REL_FORWARD] });
    assertEqual(reverse.card[0],
      { name: 'Test Card', targetId: ORACLE_ID, tagType: 'WORSE_THAN', relation: true, targetKind: 'card' },
      'viewing the related side flips to classifierInverse and subject name');
    const tagging = ctx.parseTaggerCard({ edges: [
      { __typename: 'Tagging', tag: { type: 'ORACLE_CARD_TAG', name: 'Aggro', slug: 'aggro' } },
      { __typename: 'Tagging', tag: { type: 'ILLUSTRATION_TAG', name: 'Skyline', slug: 'skyline' } },
      { __typename: 'Tagging', tag: { type: 'PRINTING_TAG', name: 'P1', slug: 'p1' } },
      { __typename: 'Tagging', tag: { type: 'OTHER_TAG', name: 'X', slug: 'x' } },
      { __typename: 'Tagging', tag: { type: 'ORACLE_CARD_TAG', name: 'NoSlug' } },
      { __typename: 'Relationship', foreignKey: 'somethingElse', subjectName: 'S', subjectId: ORACLE_ID,
        relatedName: 'R', relatedId: REL_ID, classifier: 'C', classifierInverse: 'I' }
    ] });
    assertEqual(tagging.card.map(item => item.slug), ['aggro'], 'oracle tags land on the card list only');
    assertEqual(tagging.art.map(item => item.slug), ['skyline', 'p1'], 'illustration and printing tags land on the art list');
    assertEqual(tagging.fallback, false, 'parse result never claims a fallback');
    const badTarget = ctx.parseTaggerCard({ oracleId: ORACLE_ID, edges: [{
      __typename: 'Relationship', foreignKey: 'oracleId', subjectName: 'S', subjectId: ORACLE_ID,
      relatedName: 'Bad', relatedId: 'not-a-uuid', classifier: 'C', classifierInverse: 'I'
    }] });
    assertEqual(badTarget.card.length, 0, 'relationships with invalid target ids are dropped');
    const artRelation = ctx.parseTaggerCard({ illustrationId: ILLUS_ID, edges: [{
      __typename: 'Relationship', foreignKey: 'illustrationId', subjectName: 'Ill Subject', subjectId: ILLUS_ID,
      relatedName: 'Ill Related', relatedId: ILLUS_REL_ID, classifier: 'DEPICTS', classifierInverse: 'DEPICTED_IN'
    }] });
    assertEqual(artRelation.art[0],
      { name: 'Ill Related', targetId: ILLUS_REL_ID, tagType: 'DEPICTS', relation: true, targetKind: 'art' },
      'illustration relationships stay on the art list');

    console.log('background.js: lookup and compact units');
    const built = ctx.compact([
      { slug: 'dragons', oracle_ids: [ORACLE_ID, CARD_ID] },
      { slug: 'combo', taggings: [{ oracle_id: ORACLE_ID }] },
      { label: 'art-only', illustration_ids: [ILLUS_ID] },
      { nothing: true }
    ], 'oracle_id');
    assertEqual(built, {
      t: ['dragons', 'combo'],
      d: { [ORACLE_ID]: [0, 1], [CARD_ID]: [0] }
    }, 'compact groups ids under shared labels');
    assertEqual(ctx.lookup(built, ORACLE_ID),
      [{ name: 'dragons', slug: 'dragons' }, { name: 'combo', slug: 'combo' }],
      'lookup resolves ids back to tag entries');
    assertEqual(ctx.lookup(built, '99999999-9999-4999-8999-999999999999'), [], 'unknown ids resolve to nothing');
    assertEqual(ctx.lookup(undefined, ORACLE_ID), [], 'missing index resolves to nothing');
    assertEqual(ctx.lookup(built, undefined), [], 'missing id resolves to nothing');

    console.log('background.js: tags message');
    const invalidSet = await send({ type: 'tags', set: 'bad set', number: '1' });
    assertEqual(invalidSet, { ok: false, error: 'Invalid card identity' }, 'invalid set is rejected');
    const invalidNumber = await send({ type: 'tags', set: 'tst', number: 'bad number!' });
    assertEqual(invalidNumber, { ok: false, error: 'Invalid card identity' }, 'invalid collector number is rejected');

    const tags = await send({ type: 'tags', set: 'tst', number: '1' });
    if (!tags.ok) assert(false, 'tags lookup failed: ' + tags.error);
    assertEqual(tags.ok, true, 'valid tags request succeeds');
    assertEqual(tags.data.card.map(item => item.name), ['Aggro', 'Other Card', 'combo'],
      'live card tags merge with bundled tags, deduplicated by slug');
    assertEqual(tags.data.art.map(item => item.name), ['Skyline', 'Ill Related', 'sky'],
      'live art tags merge with bundled art tags');
    assertEqual(tags.data.card[1],
      { name: 'Other Card', targetId: REL_ID, tagType: 'BETTER_THAN', relation: true, targetKind: 'card' },
      'relationship entry keeps classifier direction end to end');
    assertEqual(tags.data.fallback, false, 'successful registry lookup is not a fallback');

    const fetchesAfterTags = fetchLog.length;
    const cached = await send({ type: 'tags', set: 'tst', number: '1' });
    assertEqual(cached.ok, true, 'repeated tags request succeeds');
    assertEqual(fetchLog.length, fetchesAfterTags, 'repeated tags request is served from cache');

    registryBehavior = 'fail';
    const fallback = await send({ type: 'tags', set: 'fb', number: '1' });
    registryBehavior = 'ok';
    assertEqual(fallback.ok, true, 'registry outage still answers from bundled data');
    assertEqual(fallback.data.fallback, true, 'registry outage is marked as fallback');
    assertEqual(fallback.data.card.map(item => item.name), ['aggro', 'combo'], 'fallback returns bundled card tags');
    assertEqual(fallback.data.art.map(item => item.name), ['sky'], 'fallback returns bundled art tags');

console.log('background.js: setCategories caching');
    const categories = await send({ type: 'setCategories' });
    // One list, and the assertion is on the whole object rather than one field, so a list
    // coming back is a failure here rather than a field nobody reads.
    //
    // It used to answer with six: the digital flag, the non-tournament types, the oversized
    // walk, two border categories, two non-English categories, and a dated snapshot of
    // thirty-four codes narrowed against `/sets`. Five of the six belonged to settings that no
    // longer exist, and one of them — the oversized walk — cost five pages of `is:oversized`
    // every time the day turned over to produce an answer the reader could not ask for.
    assertEqual(categories.data, { digital: ['mtgo', 'vma'] },
      'the worker answers with the digital sets and nothing else');
    assertEqual(oversizedPages, [],
      'and it asks for no oversized printings at all, which is five pages it used to ask for');
    assertEqual(setsFetches(), 1, 'first setCategories call fetched /sets once');
    assert(mock.state.digitalSetIndex && mock.state.digitalSetIndex.expires > Date.now(),
      'set index persisted with a future expiry');
    const cachedCategories = await send({ type: 'setCategories' });
    assertEqual(cachedCategories.data, categories.data, 'second call answers from the stored index');
    assertEqual(setsFetches(), 1, 'second setCategories call performed no fetch');
    const digitalOnly = await send({ type: 'digitalSets' });
    assertEqual(digitalOnly.data, ['mtgo', 'vma'], 'digitalSets returns only the digital list');
    assertEqual(setsFetches(), 1, 'digitalSets also answers from cache');

    // The five lists that are gone have to stay gone. A rule that nothing asks for is a rule
    // that still runs, still costs a request and still has to be right, and a reader who had
    // one of them on gets those sets back with the settings that removed it.
    for (const gone of ['nonTournament', 'oversized', 'foreignOnly', 'foreignBlackBorder', 'nonEnglish']) {
      assert(!(gone in categories.data),
        `the worker answers with no ${gone}, because no setting reads it`);
    }

    // A failed `/sets` still fails loudly, and a previous index is still served whole rather
    // than half-rebuilt. The oversized walk used to be the thing that could fail here; the
    // set index itself can fail on its own account, and the two behaviours have to survive
    // the walk's departure rather than being assumed along with it.
    console.log('background.js: a set index that fails');
    setsBehavior = 'fail';
    delete mock.state.digitalSetIndex;
    const indexFailure = await send({ type: 'setCategories' });
    assertEqual(indexFailure.ok, false,
      'with no index to fall back on, a failed set index fails the request');
    assert(indexFailure.error, 'and says so, rather than answering with an empty list');
    assertEqual(mock.state.digitalSetIndex, undefined,
      'and does not store an index with an empty digital list in it');

    // Seeded with the categories themselves, not with the response envelope: send()
    // wraps what the worker returns, so `categories` is { ok, data }, and storing that
    // as the index would nest one envelope inside another and hand the fallback's
    // caller a response where it expected a list.
    mock.state.digitalSetIndex = { categories: categories.data, expires: Date.now() - 1 };
    const indexFailureCached = await send({ type: 'setCategories' });
    assertEqual(indexFailureCached.data, categories.data,
      'a previous index is served whole rather than half-rebuilt');
    setsBehavior = 'ok';
    delete mock.state.digitalSetIndex;

    console.log('background.js: setPlatforms message');
    const gameSearches = () => fetchLog.filter(url => url.includes('q=e%3Amtgo')).length;
    // A longer budget than the default two seconds, for a reason. This call now reads a page of
    // printings per set instead of one card, and it asks about the two sets the snapshot does
    // not already cover — Scryfall's pacing makes the second one land after two seconds, so
    // the default reported "no response" for a call that answers. The test that catches the
    // real defect is the one that says vma is the union of its printings, and it has to run.
    const platforms = await send({ type: 'setPlatforms' }, undefined, 6000);
    assertEqual(platforms.data.ysos, ['arena'], 'the bundled snapshot answers for a known Arena set');
    assertEqual(platforms.data.omb, ['arena', 'mtgo'], 'a set released for both clients keeps both platforms');
    assertEqual(platforms.data.mtgo, ['arena', 'mtgo'],
      'a digital set missing from the snapshot is looked up, and the lookup takes the union');
    assertEqual(gameSearches(), 1, 'only sets missing from the snapshot are searched');
    // The bug this catches: a set whose printings do not all name the same clients. Of
    // Scryfall's 61 digital sets, vma has 320 printings saying mtgo and 5 saying arena and
    // mtgo, and the five look like any other — not a promo, not a border printing. Reading
    // one card reported mtgo and told the reader Vintage Masters was never on Arena.
    assertEqual(platforms.data.vma, ['arena', 'mtgo'],
      'a set whose printings disagree about their clients is the union of them, not the first card');
    // Which the shipped snapshot already records for vma, so it is answered without a request
    // at all. This is the reason the snapshot exists, and until the harness stopped skipping
    // `assets/data/` imports nothing here could see it: the bundled list was empty in every
    // test, so "the snapshot answers" was never asserted by any of them.
    const vmaSearches = () => fetchLog.filter(url => url.includes('q=e%3Avma')).length;
    assertEqual(vmaSearches(), 0, 'and a set the snapshot covers costs no request at all');
    const mtgoCall = fetchLog.find(url => url.includes('q=e%3Amtgo'));
    assert(/[?&]page_size=175/.test(mtgoCall),
      'a set that does need looking up is asked for a page rather than one card, which is the whole fix');
    assert(mock.state.setPlatformIndex && mock.state.setPlatformIndex.expires > Date.now(),
      'platform index persisted with a future expiry');
    const cachedPlatforms = await send({ type: 'setPlatforms' }, undefined, 6000);  // same budget, see above
    assertEqual(cachedPlatforms.data, platforms.data, 'the platform index answers from the stored index');
    assertEqual(gameSearches(), 1, 'a stored platform index performs no further search');

    console.log('background.js: the shipped platform snapshot');
    // The file the extension actually ships, read rather than stubbed. Every answer in it
    // was measured against Scryfall on 2026-10-03; these are the properties of that
    // measurement, and they are what keeps a hand-edited file honest between runs.
    {
      const fs = require('node:fs');
      const path = require('node:path');
      const shipped = { self: {} };
      new Function('self', fs.readFileSync(
        path.join(__dirname, '..', 'assets', 'data', 'set-platforms.js'), 'utf8'))(shipped.self);
      const table = shipped.self.__STK_SET_PLATFORMS;
      const codes = Object.keys(table);
      assert(codes.length > 20, 'the snapshot carries a snapshot\'s worth of sets, not a sample (' + codes.length + ')');
      assertEqual(codes.filter(c => !Array.isArray(table[c]) || !table[c].length), [],
        'and every entry names at least one platform');
      assertEqual(codes.filter(c => new Set(table[c]).size !== table[c].length), [],
        'with no platform listed twice');
      // The entry that was wrong: vma has 320 printings on Magic Online and 5 on Arena as
      // well, and the snapshot said mtgo. A set in the snapshot is never looked up again,
      // so nothing else would have corrected it.
      assertEqual(table.vma, ['arena', 'mtgo'],
        'Vintage Masters lists both clients, which is what its printings say');
      assertEqual(codes.filter(c => JSON.stringify(table[c]) !== JSON.stringify(table[c].slice().sort())), [],
        'every entry is sorted, because the walk now sorts and the two must agree');
      assertEqual([...new Set(codes.flatMap(c => table[c]))].sort(),
        ['arena', 'astral', 'mtgo', 'sega'],
        'and the platform names are exactly the four Scryfall states');
    }

    console.log('background.js: finishes message');
    const finishes = await send({ type: 'finishes', ids: [FIN_ID_1, FIN_ID_2] });
    assertEqual(finishes.data, {
      [FIN_ID_1]: { finishes: ['foil'], promoTypes: ['textured'], games: ['paper', 'arena'] },
      [FIN_ID_2]: { finishes: ['nonfoil'], promoTypes: [], games: [] }
    }, 'finishes are mapped with promo types renamed, and the printing\'s own games (malformed ones dropped)');
    const badFinishes = await send({ type: 'finishes', ids: ['not-a-uuid'] });
    assertEqual(badFinishes, { ok: false, error: 'Invalid printing IDs' }, 'malformed ids are rejected');
    const tooMany = await send({ type: 'finishes', ids: Array.from({ length: 76 }, () => FIN_ID_1) });
    assertEqual(tooMany, { ok: false, error: 'Invalid printing IDs' }, 'more than 75 ids are rejected');

console.log('background.js: searchAll message');
    const all = await send({ type: 'searchAll', query: 'stk-all', unique: 'cards', order: 'name', dir: 'asc' });
    assertEqual(all.ok, true, 'searchAll succeeds');
    assertEqual(all.data.cards.map(card => card.number), ['1', '2', '3'], 'every page is walked, and a card off scryfall.com is dropped');
    assertEqual(all.data.cards[0], { name: 'Card 1', url: 'https://scryfall.com/card/tst/1/card-1', set: 'tst', number: '1' },
      'saved in the clipboard shape, with the tracking query taken off the link');
    assertEqual([all.data.total, all.data.truncated], [4, false], 'with the total, and not cut short');
    assertEqual(await send({ type: 'searchAll', query: '' }), { ok: false, error: 'Invalid search query' }, 'an empty query is refused');
    // `<` and `>` are Scryfall syntax: the deck editor's commander-colours box adds `id<=`,
    // and refusing them made every colour-limited search fail.
    const compared = await send({ type: 'scryfallSearch', query: 't:creature cmc<=3 id<=wubg' });
    assert(compared.error !== 'Invalid search query', 'a deck search with comparison operators is not refused');
    const comparedAll = await send({ type: 'searchAll', query: 'cmc>=7 pow>5' });
    assert(comparedAll.error !== 'Invalid search query', 'nor is "add all" for one');
    assertEqual(await send({ type: 'scryfallSearch', query: 'a\u0000b' }), { ok: false, error: 'Invalid search query' },
      'a control character still is');
    // Scryfall answers ["U", "G"]; reading only lower case gave "" and hid the colours box.
    assertEqual(await send({ type: 'cardIdentity', name: 'Tameshi, Reality Architect' }), { ok: true, data: { colorIdentity: 'ug' } },
      "a commander's colours are read from Scryfall's capitals");

console.log('background.js: allPrints message');
    const badOracle = await send({ type: 'allPrints', oracleId: 'nope' });
    assertEqual(badOracle, { ok: false, error: 'Invalid Oracle ID' }, 'malformed oracle id is rejected');
    const allPrints = await send({ type: 'allPrints', oracleId: CARD_ID });
    assertEqual(allPrints.ok, true, 'allPrints request succeeds');
    assertEqual(allPrints.data.truncated, false, 'single page result is not truncated');
    assertEqual(allPrints.data.prints.length, 2, 'both prints returned');
    assertEqual(allPrints.data.prints[0], {
      id: 'card-a', name: 'Test Card', uri: 'https://scryfall.com/card/tst/1/test',
      set: 'tst', setName: 'Test Set', number: '1', lang: 'en',
      digital: false, finishes: ['nonfoil'], prices: { eur: '1.00' },
      image: 'https://cards.scryfall.io/normal/front/a/aa/test.jpg',
      games: ['arena', 'mtgo', 'paper']
    }, 'scryfall print fields are renamed for the content script');
    assertEqual(allPrints.data.prints[1].image, null, 'a printing without art reports no image');

    // The treatment fields — `art`, `frame`, `frame_effects`, `border_color`, `full_art` — were
    // carried here for one rule: whether a foreign printing has an English counterpart of the
    // same picture. That rule is gone, and so are they.
    //
    // They are checked as *absences* rather than simply not being mentioned, because a field
    // nobody reads is still sent on every card page, still cached, and is the thing a later
    // build reaches for when it needs a comparison nobody has agreed to. The artwork in
    // particular had a comment three paragraphs long explaining how to read it off a
    // multi-faced card, and all of it was for a rule that is not on the page.
    for (const gone of ['art', 'frame', 'frameEffects', 'borderColor', 'fullArt']) {
      assert(!(gone in allPrints.data.prints[0]),
        `and the worker no longer sends ${gone}, which no setting reads`);
    }
    const evilPage = await send({ type: 'allPrints', oracleId: EVIL_PRINTS_ID });
    assertEqual(evilPage, { ok: false, error: 'Invalid next page' }, 'next_page from a foreign host is rejected');

    console.log('background.js: query message');
    const badFormat = await send({ type: 'query', oracleId: CARD_ID, format: 'premodern' });
    assertEqual(badFormat, { ok: false, error: 'Invalid format' }, 'only classic/peak/heritage use the query path');
    const badQueryOracle = await send({ type: 'query', oracleId: 'nope', format: 'classic' });
    assertEqual(badQueryOracle, { ok: false, error: 'Invalid Oracle ID' }, 'malformed oracle id is rejected');
    for (const format of ['classic', 'heritage', 'peak']) {
      const overridden = await send({ type: 'query', oracleId: CLASSIC_OVERRIDE_ID, format });
      assertEqual(overridden, { ok: true, data: { legality: 'legal' } }, `${format} override answers without network`);
      assert(!fetchLog.some(url => url.includes(CLASSIC_OVERRIDE_ID)),
        `${format} override performed no fetch`);
    }
    const queried = await send({ type: 'query', oracleId: QUERY_ID, format: 'classic' });
    assertEqual(queried, { ok: true, data: { legality: 'legal' } }, 'miss falls back to a Scryfall search');
    const notLegal = await send({ type: 'query', oracleId: QUERY_404_ID, format: 'classic' });
    assertEqual(notLegal, { ok: true, data: { legality: 'not_legal' } }, 'empty search result maps to not_legal');

    console.log('background.js: preview message');
    const badKind = await send({ type: 'preview', kind: 'name', id: PREVIEW_ID });
    assertEqual(badKind, { ok: false, error: 'Invalid preview identity' }, 'unsupported preview kind is rejected');
    const badId = await send({ type: 'preview', kind: 'oracleid', id: 'nope' });
    assertEqual(badId, { ok: false, error: 'Invalid preview identity' }, 'malformed preview id is rejected');
    const preview = await send({ type: 'preview', kind: 'oracleid', id: PREVIEW_ID });
    assertEqual(preview, { ok: true, data: {
      name: 'Other Card',
      image: 'https://cards.scryfall.io/normal/o.jpg',
      uri: 'https://scryfall.com/card/oth/1/other-card'
    } }, 'preview returns name, safe image and card page');
    const badImage = await send({ type: 'preview', kind: 'oracleid', id: PREVIEW_BAD_ID });
    assertEqual(badImage, { ok: false, error: 'No preview available' }, 'preview images must come from cards.scryfall.io');

    console.log('background.js: card message and unknown requests');
    const badCard = await send({ type: 'card', id: 'nope' });
    assertEqual(badCard, { ok: false, error: 'Invalid Scryfall ID' }, 'malformed Scryfall id is rejected');
    const card = await send({ type: 'card', id: CARD_ID });
    assertEqual(card, { ok: true, data: SCRYFALL_CARD }, 'card lookup proxies Scryfall');
    const unknown = await send({ type: 'definitely-not-a-request' });
    assertEqual(unknown, { ok: false, error: 'Unknown request' }, 'unknown request types fail explicitly');

    console.log('background.js: refreshIndexes');
    await ctx.refreshIndexes();
    const stored = mock.state.tagIndexes;
    assert(stored && stored.oracle && stored.art1 && stored.art2, 'refresh persists all three index parts');
    assertEqual(stored.oracle.t.length, 110, 'oracle labels stored');
    assertEqual(Object.keys(stored.oracle.d).length, 110, 'oracle index covers every id');
    assertEqual(Object.keys(stored.art1.d).length, 55, 'art index first half');
    assertEqual(Object.keys(stored.art2.d).length, 55, 'art index second half');
    assert(fetchLog.includes('https://data.scryfall.io/bulk/oracle-tags.json'), 'oracle bulk file downloaded');
    assert(fetchLog.includes('https://data.scryfall.io/bulk/art-tags.json'), 'art bulk file downloaded');

    await edhrecThrottleTest();
    await scryfallHoldTest();
    await firefoxBackgroundTest();
    summary('test-background');
    process.exit(0);
  } catch (error) {
    console.error(error);
    process.exit(1);
  }
})();