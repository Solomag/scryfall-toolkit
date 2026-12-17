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
const defaults = {
  settingsLanguage: 'auto',
  clipboard: true, printAddButtons: true, darkTheme: 'auto', tags: true, cardTags: true, artTags: false, relationships: true,
  finishBadges: true, cardtraderPrices: false, cardtraderToken: '',
  edhrecUsage: false, edhrecSalt: false, showSaltScale: false, edhrecUsageDisplay: 'both',
  usageColorMetric: 'decks', usageMediumDecks: 50000, usageHighDecks: 100000,
  usageMediumPercent: 1, usageHighPercent: 2.6, saltMediumThreshold: 1, saltHighThreshold: 2,
  // Read with no default, for the reason given in src/core/set-filters.js: a default
  // here would make every old key look as though it had a value, and the migration
  // reads those keys to decide what the reader had chosen.
  setFilters: null, setFiltersMigrated: false,
  taggerSearchLinks: false, cardSearchLinks: true, searchAutocomplete: true, savedSearches: true, defaultSearchFilter: '', extraShopLinks: true, queryBuilder: true, deckTagSummary: true, deckTagList: '', showOwned: true, deckNoPrices: true, stackedDeckCards: true, deckLegality: true,
  deckCleanUpImprover: true, cleanUpLandsInSingleton: true, sortEntriesPrimary: 'none', insertSortingHeadings: true,
  edhrecSuggestions: false, deckSearch: true,
  // The deck editor module's own switch, over the three tools above it. The worker writes it on
  // install (off) and on update (on if any of the three was), so this default is only a fallback.
  deckEditorTools: false,
  legalities: true, exportFormat: "moxfield", formatOrder: null, formatVisibility: null,
  discoveredFormats: [], premodern: true, heritage: false, classic: false, peak: false
};
// Two separate things, and one storage key.
//
// `setFilters` holds the whole hiding group; the page saves it as one value, so a
// reader who turns off three prices does not cause three writes and three chances for
// one of them to land without the others. The old code saved each switch under its own
// key, which is how a reader could end up with the master saying one thing and the
// sub-switches saying another — the exact failure the shape was built to prevent.
//
// Nothing under the hiding group is in this list. `basicFields` saves one id per key,
// and the group has controls that do not map to a key at all: the master switch writes
// one flag, the two category rules carry a list under them, and the four price kinds are
// told apart by the model rather than by an id. A key-by-key save would have to be kept
// in step with all three, and there is no test that could tell that it was not.
const basicFields = ["clipboard", "printAddButtons", "tags", "cardTags", "artTags", "relationships", "finishBadges", "cardtraderPrices", "edhrecUsage", "edhrecSalt", "showSaltScale", "edhrecUsageDisplay", "usageColorMetric", "legalities", "exportFormat", "taggerSearchLinks", "cardSearchLinks", "searchAutocomplete", "savedSearches", "defaultSearchFilter", "extraShopLinks", "queryBuilder", "deckTagSummary", "deckTagList", "showOwned", "deckNoPrices", "stackedDeckCards", "deckLegality", "deckCleanUpImprover", "cleanUpLandsInSingleton", "sortEntriesPrimary", "insertSortingHeadings", "edhrecSuggestions", "deckSearch", "deckEditorTools"];
// EDHREC and CardTrader are optional features, and so is the access they need.
// Chrome has a place for exactly this: optional_host_permissions, granted only
// when the user turns one of them on. Turning a switch off and on again is also
// how access is put back after it is revoked or after an update.
const OPTIONAL_HOSTS = {
  edhrecUsage: ['https://json.edhrec.com/*'],
  edhrecSalt: ['https://json.edhrec.com/*'],
  // Suggestions need both: the commander page comes from their public JSON, and
  // the recommendations for a deck come from the endpoint their own site posts
  // to. The deck list is what that request carries.
  edhrecSuggestions: ['https://json.edhrec.com/*', 'https://edhrec.com/*'],
  cardtraderPrices: ['https://api.cardtrader.com/*'],
  // Scryfall is not optional in the manifest, but a reader can still withdraw it (Firefox's site
  // access, Chrome's "on click"). The module's scripts run on scryfall.com, so without it the
  // module is on and does nothing; listing it here gives its row the same chip. Only the bare
  // host: www.scryfall.com redirects to it, so a missing www limits nothing and must not say so.
  deckEditorTools: ['https://scryfall.com/*']
};
// What each of those is called in the interface. Every key is listed, so adding a
// feature with a host cannot leave the message showing a storage key to a reader.
const OPTIONAL_HOST_NAMES = {
  edhrecUsage: 'EDHREC', edhrecSalt: 'EDHREC',
  edhrecSuggestions: 'EDHREC', cardtraderPrices: 'CardTrader', deckEditorTools: 'Scryfall'
};
// The hosts each optional feature needs, and what turns them on. The CardTrader
// column is the one that is easy to miss: it is a price kind inside the hiding
// group rather than a key of its own, and it reaches api.cardtrader.com whether or
// not the buy-block switch is on, so it has to ask for the host too.
// A feature that is already on can still be missing a host it needs: hosts get
// added over time and the grant the user gave covers only what existed then. A
// missing host does not fail loudly — the feature quietly falls back to
// something blander and nobody knows why. So the settings page checks what an
// enabled feature has, and *reports* what is missing.
//
// It does not ask for it. Asking here was what put this error on the reader's screen:
//
//   Unchecked runtime.lastError: This function must be called during a user gesture
//
// Chrome grants an optional permission only from inside a gesture, and this runs while
// the page loads — and one step further out, inside the callback of
// permissions.contains, so by the time it asks there is nothing a gesture could have
// been. The refusal then arrives through the callback rather than as a throw, so the
// try/catch around it catches nothing, and because nobody reads
// chrome.runtime.lastError Chrome prints it as "Unchecked" on every page load.
//
// So the check reports, and the button asks. A reader is told what is missing instead of
// being handed a console line they cannot act on.
// Which of one feature's hosts are missing, by host rather than by feature. `contains`
// answers for a whole list at once, so a feature that needs two hosts would report
// "missing" even when only one of them is — and one of them missing is the difference
// between a feature that works and a feature that quietly falls back to something
// blander. The distinction is the whole of the limited-mode note.
function missingHostsFor(key) {
  const hosts = OPTIONAL_HOSTS[key] || [];
  if (!hosts.length || !chrome.permissions || !chrome.permissions.contains) return Promise.resolve([]);
  return Promise.all(hosts.map(host => new Promise(resolve => {
    chrome.permissions.contains({ origins: [host] }, has => {
      // Reading lastError here matters for the same reason: an unchecked one is
      // printed whether or not anybody looks at it.
      void chrome.runtime.lastError;
      resolve(has ? null : host);
    });
  }))).then(results => results.filter(Boolean));
}
function reconcileHostAccess(values) {
  const checks = [];
  for (const [key, hosts] of Object.entries(OPTIONAL_HOSTS)) {
    if (!values[key] || !hosts.length) continue;
    // Only while the deck editor module that holds it is on: off, it reaches nothing.
    if (key === 'edhrecSuggestions' && values.deckEditorTools !== true) continue;
    checks.push(missingHostsFor(key).then(missing => missing.length ? key : null));
  }
  // The CardTrader column is a price kind inside the hiding group rather than a key of its own, so
  // the loop above cannot see it. Its host is the one its links use, and the name it is reported
  // under is theirs for the same reason: it is one product either way.
  if (values.setFilters?.prices?.cardtrader === true) {
    checks.push(missingHostsFor('cardtraderPrices').then(missing => missing.length ? 'cardtraderPrices' : null));
  }
  return Promise.all(checks).then(results => results.filter(Boolean));
}
function optionalHostsFor(key, value) {
  // The CardTrader column's box is drawn by the price group's loop, so its id is the one the loop
  // gives it rather than a storage key. It needs the same host its links do: either switch turned
  // on is the moment to ask for it, and a refused ask turns that one back off.
  if (key === 'price-cardtrader') {
    return value ? ['https://api.cardtrader.com/*'] : [];
  }
  // A feature that is being turned *off* needs no host. Asking for one there is the interface
  // demanding access in order to stop using the thing the access is for — and if the reader
  // refuses, the switch goes back on, so the feature cannot be turned off at all.
  return value ? (OPTIONAL_HOSTS[key] || []) : [];
}

// Asks for hosts. Only ever from inside a click.
//
// The answer distinguishes "the reader said no" from "the browser would not even ask",
// because they are different problems and a caller that treats them alike reverts a
// switch for no reason the reader can see. Reading chrome.runtime.lastError inside the
// callback is what stops the refusal being printed as an unchecked error.
function requestHostAccess(origins) {
  if (!origins || !origins.length || !chrome.permissions || !chrome.permissions.request) {
    return Promise.resolve({ granted: true, reason: '' });
  }
  return new Promise(resolve => {
    try {
      chrome.permissions.request({ origins }, granted => {
        const refusal = chrome.runtime.lastError;
        resolve({
          granted: Boolean(granted),
          reason: refusal ? refusal.message || String(refusal) : ''
        });
      });
    } catch (error) {
      resolve({ granted: false, reason: (error && error.message) || String(error) });
    }
  });
}

const status = document.getElementById("status");
// The CardTrader box is drawn from two things at once — whether the reader has the token the
// feature needs, and whether the block it adds its links to is on screen — and those two are
// wired in two different storage callbacks, because the token lives with the settings page and
// the block lives with the hiding group. One of them publishes a repaint and the other calls it,
// so there is one place that decides what the box looks like rather than two that disagree.
let repaintCardtrader = null;
// The CardTrader column is drawn from two things too — its own box and whether CardTrader has the
// token its prices need — so the token callbacks publish a repaint the same way. `clear` is the
// other direction: a token that has been removed takes the column with it.
let repaintCardtraderColumn = null;
let clearCardtraderColumn = null;
let cardtraderWanted = false;
chrome.storage.local.get(defaults, values => {
  // What the user chose and what the interface speaks are different things. The
  // choice is stored; the language is derived from it and never stored back.
  let selected = ['auto', 'ru', 'en'].includes(values.settingsLanguage)
    ? values.settingsLanguage : 'auto';
  let language = window.STK_I18N.resolveSettingsLanguage(selected);
  const t = text => window.STK_I18N.t(text, language);
  const settingsLanguage = document.getElementById('settingsLanguage');
  settingsLanguage.value = selected;
  window.STK_I18N.localizeOptions(language);
  // ---- CardTrader ------------------------------------------------------------------
  //
  // The one feature in this section that cannot work without being set up, so it is the one
  // row whose shape depends on whether it has what it needs. Without a token there is nothing
  // to fetch, and a switch that turns on a request that cannot be made is a switch that lies;
  // so the row shows the feature's name, says it is not connected, and offers to connect. With
  // a token the switch appears and the token becomes something to replace or remove.
  //
  // The status says "saved", not "working", and that is deliberate: nothing on this page asks
  // CardTrader anything, so the only honest thing it can report is what is stored. Whether the
  // token works is answered on a card page, by the request that uses it.
  const token = document.getElementById('cardtraderToken');
  const tokenStatus = document.getElementById('tokenStatus');
  const label = document.getElementById('cardtraderTokenLabel');
  const save = document.getElementById('saveToken');
  const replace = document.getElementById('replaceToken');
  const remove = document.getElementById('removeToken');
  const tokenRow = document.getElementById('cardtraderTokenRow');
  const tokenActions = document.getElementById('cardtraderTokenActions');
  const cardtraderMain = document.getElementById('cardtraderMain');
  const cardtraderToggle = document.getElementById('cardtraderToggle');
  const cardtraderPanel = document.getElementById('cardtraderPanel');
  function showTokenState(stored, replacing = false) {
    tokenStatus.dataset.stored = stored ? 'yes' : 'no';
    tokenStatus.textContent = t(stored ? 'Токен сохранён ✓' : 'Не подключено');
    // A checkbox the reader cannot see is not a control, it is a decoration: without a token
    // the switch is hidden rather than disabled, because a disabled switch says "this exists
    // and you may not have it" and this one does not exist yet.
    cardtraderMain.classList.toggle('is-unconnected', !stored);
    cardtraderToggle.textContent = t(stored ? 'Настроить' : 'Подключить');
    label.textContent = t('Личный API-токен CardTrader');
    token.placeholder = t(stored ? 'Введите новый токен для замены сохранённого' : 'Вставьте личный токен');
    save.textContent = t('Сохранить');
    tokenRow.hidden = stored && !replacing;
    tokenActions.hidden = !stored;
    if (!stored || replacing) token.value = '';
    // Whatever the token state is, the boxes are redrawn: with a token they appear, and the links
    // appear disabled if the block they go in is hidden. The column follows the token too.
    repaintCardtrader?.();
    repaintCardtraderColumn?.();
  }
  showTokenState(Boolean(values.cardtraderToken));
  // The reader's own answer for CardTrader, kept here rather than read back from the box: the
  // box is drawn empty while the store block is hidden, and an empty box is not an answer.
  cardtraderWanted = values.cardtraderPrices === true;
  document.getElementById('cardtraderPrices').addEventListener('change', event => {
    cardtraderWanted = event.target.checked;
    repaintCardtrader?.();
  });
  settingsLanguage.addEventListener('change', () => {
    // The raw selection is saved, whatever it resolves to right now.
    selected = ['auto', 'ru', 'en'].includes(settingsLanguage.value) ? settingsLanguage.value : 'auto';
    language = window.STK_I18N.resolveSettingsLanguage(selected);
    window.STK_I18N.localizeOptions(language);
    showTokenState(tokenStatus.dataset.stored === 'yes', !tokenRow.hidden);
    document.querySelectorAll('#formatList .format-item').forEach(row => { row.title = language === 'ru' ? `Перетащите ${formats.get(row.dataset.key)} в нужную колонку` : `Drag ${formats.get(row.dataset.key)} to either column`; });
    status.textContent = t('Сохранено');
    chrome.storage.local.set({ settingsLanguage: selected });
  });
  save.addEventListener('click', () => {
    const value = token.value.trim();
    if (!value || /\s/.test(value)) { status.textContent = t('Вставьте токен без пробелов'); return; }
    chrome.storage.local.set({ cardtraderToken: value }, () => {
      token.value = '';
      // The field is emptied as soon as the token is stored, so a stored token is never on
      // screen — not even in a password field, which is one Tab and one screen-share away
      // from being read out.
      showTokenState(true, false);
      status.textContent = t('Токен сохранён; цены проверятся на странице карты');
    });
  });
  // Replacing is a second step on purpose: the field appears when it is asked for and not
  // before, so a reader who opened the panel to look at something else cannot overwrite a
  // working token by typing into a box that was already there.
  replace.addEventListener('click', () => showTokenState(true, true));
  remove.addEventListener('click', () => {
    chrome.storage.local.remove('cardtraderToken', () => {
      document.getElementById('cardtraderPrices').checked = false;
      // The column cannot fill from an account that is no longer connected, so it goes with the
      // token too — otherwise it would be a switch left on over a box the page has drawn off.
      clearCardtraderColumn?.();
      // The reader's own answer goes with the token: without it, saving a new token later
      // would redraw the box from a "wanted" that outlived the feature it belonged to, and the
      // box would say on while storage said off.
      cardtraderWanted = false;
      chrome.storage.local.set({ cardtraderPrices: false });
      showTokenState(false);
      status.textContent = t('Токен удалён');
    });
  });
  // The popup is a page of its own now, so this page always opens in a tab —
  // which makes "open in a new tab" a button that does nothing. It is shown
  // only in the case where it would actually help.
  const openOptions = document.getElementById('openOptions');
  const offerNewTab = () => {
    if (!chrome.tabs || !chrome.tabs.getCurrent) return;
    chrome.tabs.getCurrent(tab => { if (tab) openOptions.hidden = true; });
  };
  offerNewTab();
  openOptions.addEventListener('click', () => chrome.runtime.openOptionsPage());
  // The "?" beside a section heading opens the picture of that feature. The pictures
  // sit in one dialog rather than in the sections: six large images in the body
  // pushed the settings they explain off the bottom of the page, and the point of
  // the settings page is the settings.
  //
  // Four of the five are a whole column of the card page rather than a panel cut out of it:
  // the right-hand column for the tags, the finishes and the hiding rules, and the left-hand
  // column for the legality block, which is where the added formats land. A crop says what a
  // panel looks like and nothing about where it goes; the column says where the tags sit
  // relative to the prints, what the page looks like once a rule has taken rows out of it,
  // and that the panel is a panel and not part of Scryfall's own page. They are taller than a
  // window, which is why the dialog scrolls.
  //
  // The captions are written in Russian and run through the same translator as the
  // rest of the page, because this text is created after the page is localized.
  const SHOTS = {
    tags: {
      src: '../../assets/shots/tags.png',
      caption: 'Вся правая колонка страницы карты: таблица изданий, под ней таблицы тегов карты и тегов арта.'
    },
    cardclip: {
      src: '../../assets/shots/cardclip.png',
      caption: 'Буфер в углу страницы: собранные карты, каждую можно скопировать отдельно.'
    },
    // The visibility section's picture, and the notes that used to be eleven lines of grey text
    // under the switches.
    //
    // The paragraphs went because they described the rules rather than answering anything: an
    // empty list does not put the platforms back, a legitimate choice, a set whose platform
    // could not be determined. A reader who has not hit one of those cannot act on it, and a
    // reader who has can get the same answer from the switch they are looking at. What is here
    // instead is the one thing that is not visible from the controls: that a platform keeps its
    // places while it is off, and why a card stays when one of two platforms is switched off.
    visibility: {
      src: '../../assets/shots/hide-extra.png',
      caption: 'Та же колонка без цифровых наборов и без цен в долларах и билетах: остались бумажные наборы и цена в евро.',
      notes: [
        'Каждая платформа включается отдельно в каждом из трёх мест: «Издания», «Поиск» и «Список сетов». Снимите галочку «Показывать», чтобы выключить платформу целиком, — её места запомнятся и вернутся вместе с ней.',
        'Издание может быть на нескольких платформах. Если выключена Arena, карты, доступные ещё и на Paper, остаются.',
        'Набор, у которого платформу определить не удалось, остаётся видимым.',
        'Цена в евро — это цена Cardmarket; её можно скрыть так же, как доллары и билеты.'
      ]
    },
    additional: {
      src: '../../assets/shots/additional.png',
      caption: 'В той же колонке у каждого издания появляется свой столбец отделки: Nonfoil, Foil, Etched.'
    },
    legality: {
      src: '../../assets/shots/legality.png',
      caption: 'Колонка страницы карты, у которой добавлены форматы, которых нет у Scryfall.'
    }
  };
  // The help that belongs to one feature rather than to a section: no picture, because what
  // moved here is a paragraph and not a panel. It is the same dialog, so a reader who has used
  // one "?" on this page has used all of them — and it is a button, so it is reachable by Tab
  // and opened by Enter or Space, which a `title` tooltip is not.
  //
  // These paragraphs used to stand in the body under the switches they explain. A settings page
  // that argues with itself about thresholds before the reader has decided to change one is a
  // page that looks like a form to fill in, and every one of these settings works untouched.
  const FEATURE_HELP = {
    darkTheme: {
      caption: 'Тема Scryfall и Tagger',
      notes: ['По умолчанию тема повторяет системную тему компьютера или телефона и переключается вместе с ней.']
    },
    tags: {
      caption: 'Теги',
      notes: ['Таблицы тегов и связанных карт на странице карты. Пока выключено, настройки ниже заблокированы.']
    },
    taggerSearchLinks: {
      caption: 'Ссылка на Tagger поверх карт в результатах поиска',
      notes: ['Ссылка на Tagger работает независимо от переключателя «Теги».']
    },
    clipboard: {
      caption: 'CardClip',
      notes: ['Общий буфер карт на Scryfall и Tagger. Пока выключено, его настройки под стрелкой заблокированы.']
    },
    searchAutocomplete: {
      caption: 'Подсказки синтаксиса в поиске Scryfall',
      notes: ['Подсказывает ключевые слова (t:, otag:, set:…) и их значения: теги из Tagger, сеты, форматы, цвета. Стрелки выбирают, Enter или Tab вставляют, Esc закрывает.']
    },
    savedSearches: {
      caption: 'Сохранённые поиски',
      notes: ['Звёздочка рядом с числом найденных карт сохраняет поиск. Сохранённые поиски появляются, когда пустое поле поиска в фокусе.']
    },
    queryBuilder: {
      caption: 'Конструктор запроса',
      notes: ['Кнопка на главной и рядом с числом найденных карт открывает форму: название, тип, текст, цвета, мановая стоимость, формат, редкость, сет. Перед поиском показывает запрос, который получится.']
    },
    defaultSearchFilter: {
      caption: 'Фильтр для каждого поиска',
      notes: ['Добавляется к каждому поиску на Scryfall, если в запросе ещё нет условия с тем же ключевым словом. Рядом с числом найденных карт видно, что фильтр добавлен, и есть ссылка на тот же поиск без него. Пусто — выключено.']
    },
    showOwned: {
      caption: 'Показывать, сколько у вас копий',
      notes: ['Загрузите CSV-экспорт коллекции из Moxfield, Manabox, Archidekt, Deckbox или похожего сервиса. Нужные колонки (название, количество, сет, номер) находятся по заголовкам. Коллекция хранится только в этом браузере и никуда не отправляется. На страницах карт, в результатах поиска и в колодах появится, сколько у вас копий.']
    },
    deckEditorTools: {
      caption: 'Инструменты редактора колод',
      notes: [
        'Дополнительный модуль для редактора колод Scryfall: улучшенный Clean Up с сортировкой, поиск Scryfall и рекомендации EDHREC.',
        'Пока модуль выключен, его скрипты не загружаются на страницы Scryfall. Включённый модуль начинает работать после перезагрузки открытых вкладок Scryfall; каждый инструмент включается своим переключателем.'
      ]
    },
    finishes: {
      caption: 'Доступная отделка изданий',
      notes: [
        'У издания бывает не вся отделка: только фойл, только нефойл, только etched или особый фойл. Когда это так, в таблице изданий между названием и ценами появляется узкий столбец с тем, что у издания есть.',
        'Обычные звёздочки фойла в названиях изданий при этом не дублируются. Данные приходят из Scryfall и могут появиться после загрузки страницы.'
      ]
    },
    cardSearchLinks: {
      caption: 'Поиск по клику на тип и мановую стоимость',
      notes: ['На странице карты каждое слово строки типа и мановая стоимость становятся ссылками: клик ищет карты с тем же типом или с той же стоимостью.']
    },
    legalities: {
      caption: 'Дополнительные форматы',
      notes: ['Добавляет в блок легальности на странице карты форматы, которых нет у Scryfall: Heritage, Classic Legacy, Peak Legacy и Premodern. Ниже любой формат можно скрыть или перетащить на другое место.']
    },
    usage: {
      caption: 'Популярность в Commander',
      notes: [
        'Показатели встраиваются под форматы. Дробь показывает количество колод с картой среди подходящих по цветовой идентичности.',
        'По умолчанию популярность окрашивается по абсолютному количеству колод: зелёный ниже 50 000, жёлтый от 50 000, красный от 100 000. При выборе доли — зелёный до 1% включительно, жёлтый выше 1%, красный от 2,6%.'
      ]
    },
    salt: {
      caption: 'Salt Meter',
      notes: [
        'Salt Score — оценка сообщества от 0 до 4, не сила карты. По умолчанию зелёный до 1, жёлтый от 1, красный от 2.',
        'Шкала «/4» показывает рядом с показателем, какому значению соответствует цвет.'
      ]
    },
    cardtrader: {
      caption: 'Предложения CardTrader',
      notes: [
        'Для цен CardTrader нужен токен. Он хранится локально в расширении и передаётся только в API CardTrader.',
        'Цены в таблице появляются постепенно; столбец подписывается валютой вашего аккаунта. Состояние и язык могут отличаться.',
        'Выбрать другую валюту нельзя: у API CardTrader нет параметра валюты, он всегда отвечает в валюте аккаунта. Это и есть валюта столбца CardTrader в таблице изданий, а не евро.',
        'Галочка «Предложения CardTrader» добавляет ссылки CardTrader в блок покупки; галочка CardTrader в группе «Цены» — отдельный столбец, и он работает и без ссылок.',
        'Сохранённый токен не проверяется этой страницей: она не делает запросов к CardTrader. Работает он или нет, видно на странице карты.'
      ]
    },
    deckNoPrices: {
      caption: 'Режим без цен в меню колоды',
      notes: [
        'Добавляет в меню «Показывать» на странице колоды вариант «Без цен». Он скрывает цены и данные о ценах рядом с картами в списке колоды.'
      ]
    },
    deckTokens: {
      caption: 'Показывать создаваемые картами токены',
      notes: [
        'Добавляет на страницу колоды кнопку «Показать токены»: она собирает токены, которые создают карты этой колоды, и показывает их списком.',
        'Кнопка появляется только там, где Scryfall уже показывает список карт колоды, — на странице колоды в Deckbuilder.'
      ]
    },
    stackedDeckCards: {
      caption: 'Отображать карты стопками',
      notes: [
        'Показывает карты колоды стопкой вместо развёрнутой сетки. Компактнее при большой колоде; видны имена и количества.'
      ]
    },
    deckLegality: {
      caption: 'Проверять допустимость карт в Commander',
      notes: [
        'Проверяет допустимость отдельных карт в Commander. Не проверяет цветовую идентичность колоды, её размер и ограничения на число копий.',
        'Кнопка появляется на странице колоды. Сначала проверяется Commander; в окне можно выбрать другой формат.'
      ]
    },
    deckTagSummary: {
      caption: 'Сводка тегов колоды',
      notes: [
        'Кнопка на странице колоды показывает, сколько карт колоды отмечены в Scryfall Tagger как ramp, draw, removal, sweeper и другие, и какие именно. Теги берутся из копии, которую расширение уже хранит, поэтому запрос к Scryfall один на всю колоду.',
        'Список тегов можно задать своим: через пробел или запятую. Пустое поле — стандартный список.'
      ]
    },
    edhrecSuggestions: {
      caption: 'Рекомендации EDHREC в редакторе колод',
      notes: [
        'Добавляет в редактор колоды кнопку со списком карт, которые EDHREC советует для вашего командира, и с долей колод, где они встречаются.',
        'Для полного списка нужен доступ к данным EDHREC. Без него показывается только страница командира, а не советы по вашей колоде.'
      ]
    },
    deckSearch: {
      caption: 'Поиск карт в редакторе',
      notes: [
        'Добавляет в редактор колоды поиск по синтаксису Scryfall: результаты и кнопку добавления карты в колоду.',
        'Поиск можно ограничить цветами командира и скрыть шуточные карты.'
      ]
    },
    deckCleanUp: {
      caption: 'Улучшенная уборка колоды',
      notes: [
        'Дополняет кнопку Clean Up в редакторе колоды: переносит земли и не-земли в нужные колонки, сортирует карты и вставляет заголовки групп.',
        'Сортировка и заголовки работают, если выбраны в настройках. Содержимое колоды не меняется — только порядок и колонки.'
      ]
    }
  };
  const shotDialog = document.getElementById('shotDialog');
  const shotImage = document.getElementById('shotImage');
  const shotCaption = document.getElementById('shotCaption');
  const shotNotes = document.getElementById('shotNotes');
  // One dialog, two kinds of entry: a section's illustration with its caption, and a feature's
  // help with no picture at all. `replaceChildren` on the notes and `hidden` on the image, both
  // every time, because the dialog is reused and a picture must not keep the last entry's notes
  // or the other way round.
  const openDialog = entry => {
    shotCaption.textContent = t(entry.caption);
    shotNotes.replaceChildren(...(entry.notes || []).map(note => {
      const line = document.createElement('p');
      line.textContent = t(note);
      return line;
    }));
    shotNotes.hidden = !(entry.notes || []).length;
    if (entry.src) {
      shotImage.src = entry.src;
      shotImage.alt = t(entry.caption);
      shotImage.hidden = false;
    } else {
      shotImage.removeAttribute('src');
      shotImage.alt = '';
      shotImage.hidden = true;
    }
    shotDialog.showModal();
  };
  // A "?" with nothing behind it is worse than no "?" at all, so a name the page does not know
  // fails loudly here rather than opening an empty frame.
  const wireDialogButton = (button, table, key) => {
    const entry = table[key];
    if (!entry) {
      console.error('no help named ' + key + '; the button will do nothing');
      button.disabled = true;
      return;
    }
    button.addEventListener('click', () => openDialog(entry));
  };
  document.querySelectorAll('.shot-button').forEach(button => {
    window.STK_I18N.setAttribute(button, 'aria-label', 'Показать, как это выглядит', language);
    wireDialogButton(button, SHOTS, button.dataset.shot);
  });
  document.querySelectorAll('.feature-help').forEach(button => {
    window.STK_I18N.setAttribute(button, 'aria-label', 'Что это', language);
    wireDialogButton(button, FEATURE_HELP, button.dataset.help);
  });
  // Clicking the dimmed page behind the dialog closes it, the way a dialog is
  // expected to behave; Escape already does, through the form's dialog method.
  shotDialog.addEventListener('click', event => {
    if (event.target === shotDialog) shotDialog.close();
  });
  // The theme choice follows the operating system unless it is set by hand.
  // Installations that predate the choice stored a boolean: true is a dark
  // theme the user asked for, false is the light page they were seeing.
  const darkTheme = document.getElementById('darkTheme');
  const storedTheme = values.darkTheme === true ? 'dark' : values.darkTheme === false ? 'light' : values.darkTheme;
  darkTheme.value = ['auto', 'light', 'dark'].includes(storedTheme) ? storedTheme : 'auto';
  // This page wears the same theme: light when the setting says light, or says auto while the
  // system is light. The page's own colours are variables, and the light palette is one block of
  // them under data-theme="light" in options.css.
  const systemLight = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-color-scheme: light)') : null;
  const applyPageTheme = () => {
    const light = darkTheme.value === 'light' || (darkTheme.value === 'auto' && Boolean(systemLight && systemLight.matches));
    document.documentElement.dataset.theme = light ? 'light' : 'dark';
  };
  applyPageTheme();
  if (systemLight && systemLight.addEventListener) systemLight.addEventListener('change', applyPageTheme);
  darkTheme.addEventListener('change', applyPageTheme);
  darkTheme.addEventListener('change', () => {
    chrome.storage.local.set({ darkTheme: darkTheme.value }, () => { status.textContent = t('Сохранено'); });
  });
  // An enabled feature may be missing a host it needs, if the host was added after the
  // user granted access, or revoked in Chrome's own settings. Chrome answers a permission
  // request only from a click, so the page never asks on its own — a request made while
  // loading is refused and printed as an unchecked error, which is the bug this page
  // already fixed once.
  //
  // Every feature that takes an optional host carries a chip on its own row, and the chip
  // is the click: it appears only while that feature is on without the access it needs, and
  // the button in it asks for that feature's hosts and no others. The chip says which of two
  // cases it is: no access at all, or the partial access where the feature falls back to
  // something blander (EDHREC suggestions show the commander's page; the price sources show
  // the native column). One row per feature, because the alternative — a single button for
  // everything — either asks for hosts the reader never turned on or makes them hunt for it.
  const PERMISSION_ROWS = [
    { key: 'edhrecUsage', chip: 'edhrecUsagePermission', text: 'edhrecUsagePermissionText', grant: 'grantEdhrecUsage' },
    { key: 'edhrecSalt', chip: 'edhrecSaltPermission', text: 'edhrecSaltPermissionText', grant: 'grantEdhrecSalt' },
    { key: 'edhrecSuggestions', chip: 'edhrecSuggestPermission', text: 'edhrecPermissionText', grant: 'grantEdhrecSuggest' },
    { key: 'cardtraderPrices', chip: 'cardtraderPermission', text: 'cardtraderPermissionText', grant: 'grantCardtrader' },
    { key: 'deckEditorTools', chip: 'deckEditorPermission', text: 'deckEditorPermissionText', grant: 'grantDeckEditor' }
  ].map(row => ({
    ...row,
    box: document.getElementById(row.key),
    chipEl: document.getElementById(row.chip),
    textEl: document.getElementById(row.text),
    grantEl: document.getElementById(row.grant)
  })).filter(row => row.box && row.chipEl && row.textEl);
  // EDHREC suggestions sit under the deck editor module: with the module off they cannot run, and
  // asking for their host then would send the reader to a switch that is locked.
  const deckModuleBox = document.getElementById('deckEditorTools');
  const runs = row => row.box.checked && (row.key !== 'edhrecSuggestions' || !deckModuleBox || deckModuleBox.checked);
  const refreshPermission = row => {
    if (!runs(row)) { row.chipEl.hidden = true; return; }
    missingHostsFor(row.key).then(missing => {
      if (!missing.length) { row.chipEl.hidden = true; return; }
      const hosts = OPTIONAL_HOSTS[row.key] || [];
      const limited = hosts.length > 1 && missing.length < hosts.length;
      row.textEl.textContent = t(limited ? 'Ограниченный режим' : 'Требуется разрешение');
      row.chipEl.hidden = false;
    });
  };
  const refreshPermissions = () => PERMISSION_ROWS.forEach(refreshPermission);
  for (const row of PERMISSION_ROWS) {
    row.grantEl?.addEventListener('click', () => {
      // Only this feature's hosts: asking for everything the extension might ever need
      // is how a permission dialog comes to look like a demand.
      requestHostAccess(OPTIONAL_HOSTS[row.key]).then(answer => {
        if (!answer.granted) {
          // The browser refusing to ask at all is not the reader saying no, and
          // saying "не выдан" for it would be a message about the wrong thing.
          status.textContent = answer.reason
            ? t('Браузер не дал спросить: ') + answer.reason
            : t('Доступ не выдан.');
          return;
        }
        status.textContent = t('Доступ к хосту выдан — перезагрузите открытые страницы.');
        refreshPermission(row);
      });
    });
  }
  reconcileHostAccess(values).then(missing => {
    // Named, not merely counted, and named by the product rather than by the storage key:
    // a reader who has EDHREC switched on and CardTrader switched off is missing one
    // host, and telling them that two are missing sends them looking for a switch that
    // is deliberately off. A storage key in the message would be worse than either.
    if (missing.length) {
      const named = [...new Set(missing.map(key => (OPTIONAL_HOST_NAMES[key] || key)))];
      status.textContent = t('Не выдан доступ к хостам для: ') + named.join(', ') +
        t('. Выключите и включите нужную функцию, чтобы запросить доступ.');
    }
    refreshPermissions();
  });
  // What this page last actually stored for a key. A refused permission rolls a control back
  // to that, not to whatever it held when the page opened: a reader who went cm → both and was
  // then refused ct should find both, which is what storage holds, rather than the cm the page
  // started with.
  const accepted = {};
  const saveField = (key, wanted) => {
    chrome.storage.local.set({ [key]: wanted }, () => {
      accepted[key] = wanted;
      status.textContent = t('Сохранено');
      if (OPTIONAL_HOSTS[key] || key === 'deckEditorTools') refreshPermissions();
    });
  };
  for (const key of basicFields) {
    const element = document.getElementById(key);
    if (element.type === "checkbox") element.checked = Boolean(values[key]);
    else element.value = values[key];
    element.addEventListener("change", () => {
      const wanted = element.type === "checkbox" ? element.checked : element.value;
      // Turning an optional feature on is the moment the browser is asked for
      // its host. Refusing leaves the switch off rather than saving a feature
      // that cannot reach anything.
      const needs = optionalHostsFor(key, wanted);
      if (needs.length) {
        requestHostAccess(needs).then(answer => {
          if (!answer.granted) {
            // Without its host the feature reaches nothing, so the control goes
            // back to what storage holds rather than saving a switch that only
            // looks like it works. The browser refusing to ask is reported, because
            // a switch that quietly reverts looks like a broken checkbox.
            const back = key in accepted ? accepted[key] : values[key];
            if (element.type === 'checkbox') element.checked = Boolean(back);
            else if (back !== undefined) element.value = back;
            // CardTrader keeps its own copy of the reader's answer, because the box is emptied
            // while the store block is hidden; the revert has to reach that copy too, or a
            // later repaint would draw the box from the answer the permission was refused for.
            if (key === 'cardtraderPrices') { cardtraderWanted = element.checked; repaintCardtrader?.(); }
            // Setting `checked` fires no change event, so what follows the switch is redrawn by
            // hand: a refused module would otherwise stay off with its tools unlocked under it.
            if (key === 'deckEditorTools') { applyLocks(); showDeckStatus(); }
            status.textContent = answer.reason
              ? t('Браузер не дал спросить: ') + answer.reason
              : t('Доступ не выдан.');
            return;
          }
          saveField(key, wanted);
        });
        return;
      }
      saveField(key, wanted);
    });
  }
  // Master switches lock the settings that only mean something while they are
  // on, so a disabled control can never look active. The groups nest: the deck editor module
  // locks its three tools, and Clean Up locks its own settings, so those are locked when either
  // switch above them is off. A master that is itself locked counts as off.
  const lockGroups = [
    { master: 'clipboard', inside: ['exportFormat', 'printAddButtons'] },
    { master: 'tags', inside: ['cardTags', 'artTags', 'relationships'] },
    { master: 'deckEditorTools', inside: ['edhrecSuggestions', 'deckSearch', 'deckCleanUpImprover'], body: 'deckEditorList', off: 'deckEditorOff' },
    { master: 'deckCleanUpImprover', inside: ['cleanUpLandsInSingleton', 'sortEntriesPrimary', 'insertSortingHeadings'] }
  ];
  const applyLocks = () => {
    const locked = new Set();
    for (const group of lockGroups) {
      const master = document.getElementById(group.master);
      if (!master.checked || locked.has(group.master)) group.inside.forEach(id => locked.add(id));
    }
    for (const group of lockGroups) {
      for (const id of group.inside) document.getElementById(id).disabled = locked.has(id);
      // The deck editor module hides its tools while it is off, and one line under its switch
      // says so.
      if (group.body) {
        const on = document.getElementById(group.master).checked;
        document.getElementById(group.body).hidden = !on;
        document.getElementById(group.off).hidden = on;
      }
    }
  };

  for (const group of lockGroups) document.getElementById(group.master).addEventListener('change', applyLocks);
  applyLocks();
  // The deck modules run against Scryfall's application internals, and every hook they need is
  // optional. When one does not take, the module says so — and that report is the only way to
  // tell "the feature is off" from "the feature could not attach". It lives in the diagnostics
  // section, behind a disclosure, because it is a place to read and not a step: nothing asks for
  // anything to fill it, and opening it changes no setting.
  //
  // The state is named rather than left for the reader to infer, and the four are the four that
  // matter: no editor page open (which is not an error — the modules do not run anywhere else),
  // nothing checked yet, a module that works, and a real error on an editor page. A report is
  // always about a page visited before this one, so it says which page that was.
  const DECK_EDITOR_PATH = /^\/(?:@[^/]+\/decks\/|decks\/)/;
  const deckStatus = document.getElementById('deckModuleStatus');
  const moduleBox = document.getElementById('deckEditorTools');
  // Drawn again when the module's switch flips: a report kept from before it went off describes
  // scripts that no longer load, so with the module off it is not shown at all.
  const showDeckStatus = () => chrome.storage.local.get({ deckModuleStatus: null }).then(({ deckModuleStatus }) => {
      const s = deckModuleStatus;
      const lines = [];
      const add = (text, className) => {
        const p = document.createElement('p');
        if (className) p.className = className;
        p.textContent = text;
        lines.push(p);
      };
      if (moduleBox && !moduleBox.checked) {
        add(t('Модуль редактора колод выключен: его скрипты не загружаются, проверять нечего.'), 'diagnostic-state');
        deckStatus.replaceChildren(...lines);
        return;
      }
      if (!s) {
        add(t('Проверка ещё не выполнена: откройте редактор колоды Scryfall с включённым модулем.'), 'diagnostic-state');
        deckStatus.replaceChildren(...lines);
        return;
      }
      const problems = [...(s.problems || []), ...((s.scryfall && s.scryfall.problems) || [])];
      const onEditorPage = DECK_EDITOR_PATH.test(s.page || '');
      // `wired` is false only when the page-world adapter did not load at all — the deck
      // scripts failed, which is a real fault on any page. That is a different thing from
      // "there is no editor here", which is what any page without a deckbuilder is.
      const wired = s.wired !== false;
      const applied = [s.cleanUp, s.edhrecSuggestions, s.deckSearch].filter(Boolean).length;
      if (s.off) {
        add(t('Проверка ещё не выполнена: ни один модуль редактора не включён.'), 'diagnostic-state');
      } else if (!wired) {
        add(t('Обнаружена ошибка: модули редактора не загрузились.'), 'diagnostic-state diagnostic-state-error');
      } else if (!onEditorPage) {
        add(t('Подходящая страница редактора не открыта. Это не ошибка: на других страницах Scryfall модули и не должны работать.'), 'diagnostic-state');
      } else if (problems.length) {
        add(t('Обнаружена ошибка на странице редактора.'), 'diagnostic-state diagnostic-state-error');
      } else if (applied) {
        add(t('Модуль работает.'), 'diagnostic-state diagnostic-state-ok');
      } else {
        add(t('Проверка ещё не выполнена.'), 'diagnostic-state');
      }
      add(t('Данные последней проверки, страница') + ': ' + (s.page || '—'), 'diagnostic-where');
      const flags = [
        ['cleanUp', t('Очистка колоды')],
        ['edhrecSuggestions', t('Подсказки EDHREC')],
        ['deckSearch', t('Поиск Scryfall')]
      ];
      // "Modules", not "Wired": the flags say a module is set up, and on a page that is not
      // an editor that means armed and waiting, not attached. The state line above already
      // says which page this is, so the list does not have to overstate what it means.
      add(t('Модули') + ': ' + (flags.filter(([key]) => s[key]).map(([, label]) => label).join(', ') || '—'));
      const inner = s.scryfall || {};
      add(t('Внутренности Scryfall') + ': ' + [
        inner.hasScryfall ? 'window.Scryfall ✓' : 'window.Scryfall ✗',
        inner.hasScryfallApi ? 'ScryfallAPI ✓' : 'ScryfallAPI ✗',
        inner.hooksInstalled ? 'hooks ✓' : 'hooks ✗'
      ].join(' · '));
      // The adapter's own complaints, but only where they mean something. On a page that
      // is not an editor the module cannot attach and says so — "Scryfall.deckbuilder is
      // not available" is the module reporting the page, not a fault, and a list headed
      // "What is wrong" under a line that has just said this is not an error is the page
      // arguing with itself. On an editor page the same lines are real, and so is a page
      // where the adapter never loaded: that is the deck scripts failing, not the page.
      if (problems.length && (onEditorPage || !wired)) {
        add(t('Что не так') + ':');
        for (const problem of problems) add('— ' + problem, 'diagnostic-problem');
      }
      deckStatus.replaceChildren(...lines);
    }).catch(() => {});
  if (deckStatus) {
    showDeckStatus();
    moduleBox?.addEventListener('change', showDeckStatus);
  }
  // --- the hiding group, drawn from the model -----------------------------------
  //
  // Everything in this block is one storage key, and the block is a function because
  // it needs a second read: the migration has to see the old keys, and a read that asked
  // only for `setFilters` would hand it an object holding nothing else — quietly showing
  // a reader who had chosen to hide four kinds of price the defaults instead. The list
  // of keys to read comes from the model, so the card page and this page cannot be
  // looking at different sets of them.
  function drawHidingGroup(stored) {
  // Everything below is one storage key. The shape is src/core/set-filters.js, and it
  // is read from there rather than repeated here: the card page reads the same object
  // to decide what to hide, and a second copy of the shape in this file is a copy that
  // can be changed on one side only. So this block asks the model what exists and draws
  // that.
  //
  // The migration runs here too, not only on the card page.
  const FILTERS = window.STK_SET_FILTERS;
  const filtersRead = FILTERS.read(stored);
  const filters = filtersRead.filters;
  if (filtersRead.migrated) {
    chrome.storage.local.set({ setFilters: filters, setFiltersMigrated: true });
  }
  const saveFilters = () => chrome.storage.local.set(
    { setFilters: filters, setFiltersMigrated: true }, () => { status.textContent = t('Сохранено'); });

// The platforms table: one row per platform, a column per place, and every control a checkbox.
//
// Written rather than typed, so a fourth platform is one entry in the model's PLATFORM_NAMES and
// a fourth place one entry in its AREAS. A column of sliders and a row of boxes do not read as
// one thing, so the "Show" column is a checkbox like the other three.
//
// A platform's own box writes `show` and its three place boxes write their own keys, and neither
// writes the other's. That is the whole of "turning a platform off keeps its settings", and it
// is achieved by neither control being able to rewrite the other rather than by saving and
// restoring.
const head = document.getElementById('platformHead');
const body = document.getElementById('platformBody');

// The header, from the model: the platform's name column, the Show column, then one per place.
// `scope` on each so a screen reader says the column when a box is reached, and the boxes carry
// their own name — "Paper: показывать в поиске" rather than the column header alone, which is
// what a table of twelve checkboxes otherwise gets you.
const headCell = (text, scope) => {
  const cell = document.createElement('th');
  // `setAttribute`, not the `scope` property: a browser reflects one into the other and a
  // stand-in DOM does not, so the property form is the kind that looks right here and is
  // absent under test. The attribute is what the browser reads anyway.
  cell.setAttribute('scope', scope);
  cell.textContent = text;
  return cell;
};
head.append(headCell(t(FILTERS.PLATFORM_COLUMN.label), 'col'));
head.append(headCell(t(FILTERS.SHOW_COLUMN.label), 'col'));
for (const area of FILTERS.AREA_NAMES) head.append(headCell(t(FILTERS.AREAS[area].label), 'col'));

for (const name of FILTERS.PLATFORM_NAMES) {
  const row = document.createElement('tr');
  const label = FILTERS.PLATFORM_LABELS[name];

  const nameCell = document.createElement('th');
  nameCell.setAttribute('scope', 'row');
  nameCell.textContent = label;
  row.append(nameCell);

  // A checkbox in a cell, with the label wrapping it so the whole cell is the hit area. That is
  // what makes a 18px box comfortable to press: the target is the cell, not the glyph.
  const cellWith = (box, aria) => {
    const cell = document.createElement('td');
    const wrap = document.createElement('label');
    wrap.className = 'stk-cell-check';
    window.STK_I18N.setAttribute(box, 'aria-label', `${label}: ${aria}`, language);
    wrap.append(box);
    cell.append(wrap);
    return cell;
  };

  const show = document.createElement('input');
  show.type = 'checkbox';
  show.className = 'stk-check';
  show.id = 'show' + name[0].toUpperCase() + name.slice(1);
  show.dataset.platform = name;
  show.dataset.kind = 'show';
  // In the header's order: the name, then the platform's own box, then its three places. The
  // row was once assembled by appending the places and then prepending the box, which put the
  // Show box in the *name* column and shifted every heading one column to the left of the box
  // it named — a table that looks right in its markup and draws every control under the wrong
  // heading. Nothing could see it: the ids were right and the assertions read the boxes by id.
  row.append(cellWith(show, FILTERS.SHOW_COLUMN.aria));
  const places = {};
  for (const area of FILTERS.AREA_NAMES) {
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.className = 'stk-check';
    box.id = show.id + '-' + area;
    box.dataset.which = area;
    box.dataset.platform = name;
    places[area] = box;
    row.append(cellWith(box, FILTERS.AREAS[area].aria));
  }

  // One place where the row's state is written to the page, because a platform off means two
  // things at once — three boxes emptied and disabled — and doing that in two listeners is how
  // one of them ends up disagreeing with the other.
  //
  // Nothing here touches the stored value. A platform switched off keeps its three places
  // exactly as they were, and switching it back on brings them out again; the dimming is the
  // page saying what is in force, not the page throwing the answer away. Nothing corrects an
  // empty row either: a reader who unticks all three places on a platform that is on has said
  // so, and neither the places nor the platform's own box is moved on their behalf.
  const paint = () => {
    const on = filters.platforms[name].show !== false;
    row.classList.toggle('is-off', !on);
    for (const area of FILTERS.AREA_NAMES) {
      const box = places[area];
      box.checked = on && filters.platforms[name].areas[area] !== false;
      box.disabled = !on;
    }
    // The platform's own box stays operable whatever else is true of the row: it is the only
    // way back, and a disabled control that is the only way out of a state is a trap.
    show.checked = on;
  };
  show.addEventListener('change', () => {
    filters.platforms[name].show = show.checked;
    paint();
    saveFilters();
  });
  for (const area of FILTERS.AREA_NAMES) {
    places[area].addEventListener('change', () => {
      filters.platforms[name].areas[area] = places[area].checked;
      paint();
      saveFilters();
    });
  }
  paint();
  body.append(row);
}

// The prices in two groups: a currency is a column of numbers, a shop is a link, and the grouping
// says so without a paragraph saying so.
//
// The blocks are in the markup and this fills them, because the general switch over the shop block
// is markup too and belongs above the shops it governs: a master drawn after them would read as a
// summary. Filling rather than creating keeps the model the only list of shops — a fourth shop is
// one entry in PRICE_KINDS and nothing here — and a group the markup does not have a block for is
// reported rather than silently dropped.
//
// Each caption sits directly above the boxes it names. Beside them it needed a column as wide as
// the longest caption, and that column is empty on every other row.
//
// Positive — ticked means shown — like everything else in this section. These were the last
// negative switches on the page, and the group above them needed a legend reading "which prices to
// hide" to make unticked boxes mean "everything is on".
const priceBoxes = {};
for (const group of FILTERS.PRICE_GROUP_NAMES) {
  const block = document.getElementById('priceGroup-' + group);
  if (!block) {
    console.error('no block for the price group ' + group + '; its prices cannot be shown');
    continue;
  }
  block.querySelector('.pair-caption').textContent = t(FILTERS.PRICE_GROUPS[group]);
  const items = block.querySelector('.pair-items');
  for (const [kind, entry] of Object.entries(FILTERS.PRICE_KINDS)) {
    if (entry.group !== group) continue;
    const label = document.createElement('label');
    label.className = 'pair-item';
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.className = 'stk-check';
    box.id = 'price-' + kind;
    box.dataset.which = kind;
    box.checked = filters.prices[kind] !== false;
    window.STK_I18N.setAttribute(box, 'aria-label', `${entry.label}: показывать`, language);
    box.addEventListener('change', () => {
      // The CardTrader column is the one price with a host of its own behind it, so its box asks
      // for that host the moment it is ticked and a refusal turns it back off rather than saving a
      // column that can never fill. Turning it off needs no host and asks for none.
      if (kind === 'cardtrader') {
        // A box the page has drawn off — no token to fill the column with — is not an answer
        // either: a script, or a value written back by an older build, can still reach it. The
        // paint puts it back rather than storing a column that cannot fill.
        if (box.disabled) { box.checked = filters.prices.cardtrader !== false; return; }
        requestHostAccess(optionalHostsFor('price-cardtrader', box.checked)).then(answer => {
          if (!answer.granted) {
            box.checked = filters.prices.cardtrader !== false;
            status.textContent = answer.reason
              ? t('Браузер не дал спросить: ') + answer.reason
              : t('Доступ не выдан.');
            return;
          }
          filters.prices.cardtrader = box.checked;
          repaintCardtraderColumn?.();
          saveFilters();
        });
        return;
      }
      filters.prices[kind] = box.checked;
      saveFilters();
    });
    priceBoxes[kind] = box;
    label.append(box, document.createTextNode(' ' + entry.label));
    items.append(label);
  }
}

  // The switches that live outside this section's rules and are not drawn from a table: the
  // Caster marker, the deck tokens and the whole "Buy This Card" block. The tokens sit with the
  // deck tools and the other two here, and this loop does not care which is where — the model
  // does not group them and neither does it.
  for (const [id, key] of [['setCaster', 'showCaster'], ['setTokens', 'tokens']]) {
    const box = document.getElementById(id);
    box.checked = filters[key] !== false;
    box.addEventListener('change', () => {
      filters[key] = box.checked;
      saveFilters();
    });
  }

  // The whole "Buy This Card" block, which is the general switch over the shops.
  //
  // A shop is a link inside that block, so with the block hidden there is nowhere for it to be
  // shown and its box has nothing to say. It is drawn off and out of reach while the block is
  // hidden — the platform pattern, and for the same reason: the reader's per-shop choices are
  // what the boxes are drawn from, not what they write, so turning the block off and on again
  // brings the shops back as they were rather than resetting them.
  //
  // CardTrader is one of those links, and this is where that is visible: its box is governed by
  // the same switch, and the two are drawn together. What the reader wants for it is kept in
  // `cardtraderWanted` rather than read back from the box, because the box is emptied while the
  // block is hidden and an emptied box is not an answer.
  //
  // The block itself is stored on its own key. It is not a price kind, so nothing that walks
  // `prices` can find it, and the card page's boot gate names it separately.
  const setStores = document.getElementById('setStores');
  const cardtraderBox = document.getElementById('cardtraderPrices');
  repaintCardtrader = () => {
    const connected = tokenStatus.dataset.stored === 'yes';
    const block = filters.showStores !== false;
    cardtraderBox.disabled = !connected || !block;
    cardtraderBox.checked = connected && block && cardtraderWanted;
  };
  const paintStores = () => {
    const on = filters.showStores !== false;
    for (const [kind, entry] of Object.entries(FILTERS.PRICE_KINDS)) {
      if (entry.group !== 'links') continue;
      const box = priceBoxes[kind];
      if (!box) continue;
      box.disabled = !on;
      box.checked = on && filters.prices[kind] !== false;
    }
    repaintCardtrader();
    // The extra shops live inside the same block, so the block's switch locks them too.
    document.getElementById('extraShopLinks').disabled = !on;
  };
  setStores.checked = filters.showStores !== false;
  setStores.addEventListener('change', () => {
    filters.showStores = setStores.checked;
    paintStores();
    saveFilters();
  });
  paintStores();

  // The CardTrader column's box is drawn with the other prices, and this is where it is wired: it
  // is the one price that needs a token, so it is out of reach until one is saved.
  //
  // The EUR box above it is a column like USD and TIX and answers only for itself now. It used to
  // share one answer with a source dropdown, and the two were kept in step — which is what left a
  // reader who wanted CardTrader's column unable to have it without Cardmarket's, on a dropdown
  // that was blocked the moment they unticked EUR.
  const cardtraderColumnBox = priceBoxes.cardtrader;
  const paintCardtraderColumn = () => {
    const connected = tokenStatus.dataset.stored === 'yes';
    if (cardtraderColumnBox) {
      cardtraderColumnBox.disabled = !connected;
      cardtraderColumnBox.checked = connected && filters.prices.cardtrader !== false;
    }
  };
  repaintCardtraderColumn = paintCardtraderColumn;
  // A token that has gone cannot fill the column, so the column goes with it rather than staying
  // on over a box the page has drawn off. `cardtraderWanted` is the links' copy of the same
  // answer, and the token's own handler clears it.
  clearCardtraderColumn = () => {
    if (filters.prices.cardtrader === false) return;
    filters.prices.cardtrader = false;
    paintCardtraderColumn();
    saveFilters();
  };
  paintCardtraderColumn();

  // The rows above were written after the page was localized, so the page is localized
  // again over them. Their labels are the model's own Russian strings, so this is the
  // same translation every other label on the page gets — and the language selector
  // reaches them too, because it localizes the whole body rather than a fixed list.
  window.STK_I18N.localizeOptions(language);
  }

  chrome.storage.local.get(
    Object.fromEntries(window.STK_SET_FILTERS.LEGACY_KEYS.map(key => [key, null])),
    drawHidingGroup);

  const usageMetric = document.getElementById('usageColorMetric');
  function showUsageThresholds() {
    document.getElementById('usageCountThresholds').hidden = usageMetric.value === 'percent';
    document.getElementById('usagePercentThresholds').hidden = usageMetric.value !== 'percent';
  }
  usageMetric.addEventListener('change', showUsageThresholds);
  showUsageThresholds();
  for (const [mediumKey,highKey,max] of [['usageMediumDecks','usageHighDecks',Infinity],['usageMediumPercent','usageHighPercent',100]]) {
    const low = document.getElementById(mediumKey);
    const high = document.getElementById(highKey);
    low.value = values[mediumKey];
    high.value = values[highKey];
    function save() {
      const a = Number(low.value), b = Number(high.value);
      if (!low.value || !high.value || !Number.isFinite(a) || !Number.isFinite(b) || a < 0 || b <= a || b > max) {
        status.textContent = t('Пороги популярности: красный должен быть выше жёлтого');
        return;
      }
      chrome.storage.local.set({ [mediumKey]: a, [highKey]: b }, () => { status.textContent = t('Пороги популярности сохранены'); });
    }
    low.addEventListener('change', save);
    high.addEventListener('change', save);
  }
  const saltMedium = document.getElementById('saltMediumThreshold');
  const saltHigh = document.getElementById('saltHighThreshold');
  saltMedium.value = values.saltMediumThreshold;
  saltHigh.value = values.saltHighThreshold;
  function saveSaltThresholds() {
    const medium = Number(saltMedium.value);
    const high = Number(saltHigh.value);
    if (!saltMedium.value || !saltHigh.value || !Number.isFinite(medium) || !Number.isFinite(high) || medium < 0 || high <= medium || high > 4) {
      status.textContent = t('Укажите пороги от 0 до 4; красный должен быть выше жёлтого');
      return;
    }
    chrome.storage.local.set({ saltMediumThreshold: medium, saltHighThreshold: high }, () => {
      status.textContent = t('Пороги Salt сохранены');
    });
  }
  saltMedium.addEventListener('change', saveSaltThresholds);
  saltHigh.addEventListener('change', saveSaltThresholds);

  // ---- the feature rows and their panels -------------------------------------------
  //
  // One rule for every disclosure on the page (the tabs name their panels the same way but are not
  // disclosures; the tab script above owns them): the button carries `aria-controls` and
  // `aria-expanded`, and the panel is the element it names. Nothing here writes to storage,
  // which is the whole of "opening a panel changes nothing": the settings inside it were saved
  // when they were last edited and they keep working while the panel is shut.
  //
  // `aria-expanded` is on the button rather than on the panel because that is what a screen
  // reader reads out when the button is reached — "Настроить, collapsed" — and a state a
  // reader cannot hear is a state that does not exist for them.
  document.querySelectorAll('button[aria-controls]:not([role="tab"])').forEach(button => {
    const panel = document.getElementById(button.getAttribute('aria-controls'));
    if (!panel) {
      console.error('no panel named ' + button.getAttribute('aria-controls') + '; the button will do nothing');
      button.disabled = true;
      return;
    }
    button.setAttribute('aria-expanded', 'false');
    button.addEventListener('click', () => {
      const open = panel.hidden;
      panel.hidden = !open;
      button.setAttribute('aria-expanded', String(open));
      // Most disclosures keep the same word on their button, because "Настроить" is a
      // name for what is behind it rather than a state. Diagnostics is the exception: it
      // is the one a reader opens to look and closes again, so its button says which way
      // it goes. The words are in the markup rather than invented here.
      if (button.dataset.toggleText) {
        const [closed, opened] = button.dataset.toggleText.split('|');
        window.STK_I18N.setText(button, open ? opened : closed, language);
      }
    });
  });
  // A reset is one feature's parameters and nothing else. It writes the same defaults the page
  // starts a new reader with — the numbers live in `defaults` above, which is also what
  // `chrome.storage.local.get` fills a fresh install from, so the two cannot drift — and it
  // does not touch the switch, because "these numbers are wrong" is not "turn this off".
  const resetFeature = (buttonId, keys) => {
    document.getElementById(buttonId).addEventListener('click', () => {
      const restored = {};
      for (const key of keys) restored[key] = defaults[key];
      chrome.storage.local.set(restored, () => {
        for (const key of keys) {
          const element = document.getElementById(key);
          if (!element) continue;
          if (element.type === 'checkbox') element.checked = Boolean(defaults[key]);
          else element.value = defaults[key];
        }
        showUsageThresholds();
        status.textContent = t('Стандартные настройки восстановлены');
      });
    });
  };
  resetFeature('resetUsage', ['edhrecUsageDisplay', 'usageColorMetric',
    'usageMediumDecks', 'usageHighDecks', 'usageMediumPercent', 'usageHighPercent']);
  resetFeature('resetSalt', ['showSaltScale', 'saltMediumThreshold', 'saltHighThreshold']);

  const catalog = [...window.STK_FORMAT_CATALOG, ...values.discoveredFormats.map(({ key, label }) => [key, label])];
  const formats = new Map(catalog);
  const order = [...new Set([...(values.formatOrder || []), ...formats.keys()])].filter(key => formats.has(key));
  const visibility = { ...(values.formatVisibility || {}) };
  const isVisible = key => Object.prototype.hasOwnProperty.call(visibility, key)
    ? visibility[key] : ["premodern", "heritage", "classic", "peak"].includes(key) ? values[key] : true;
  const container = document.getElementById("formatList");
  const persist = () => {
    chrome.storage.local.set({ formatOrder: [...order], formatVisibility: { ...visibility } }, () => {
      status.textContent = t('Порядок и видимость сохранены');
    });
  };
  function render() {
    container.replaceChildren();
    order.forEach(key => {
      const row = document.createElement("div");
      row.className = "format-item";
      row.classList.toggle('is-hidden', !isVisible(key));
      row.draggable = true;
      row.tabIndex = 0;
      row.dataset.key = key;
      row.title = language === 'ru' ? `Перетащите ${formats.get(key)} в нужную колонку` : `Drag ${formats.get(key)} to either column`;
      const handle = document.createElement('span');
      handle.className = 'handle';
      handle.textContent = '⠿';
      handle.setAttribute('aria-hidden', 'true');
      const label = document.createElement("label");
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.checked = isVisible(key);
      checkbox.addEventListener("change", () => { visibility[key] = checkbox.checked; row.classList.toggle('is-hidden', !checkbox.checked); persist(); });
      label.append(checkbox, document.createTextNode(` ${formats.get(key)}`));
      row.addEventListener('dragstart', event => {
        event.dataTransfer.setData('text/plain', key);
        event.dataTransfer.effectAllowed = 'move';
        row.classList.add('dragging');
      });
      row.addEventListener('dragend', () => row.classList.remove('dragging'));
      row.addEventListener('dragover', event => { event.preventDefault(); row.classList.add('drag-over'); });
      row.addEventListener('dragleave', () => row.classList.remove('drag-over'));
      row.addEventListener('drop', event => {
        event.preventDefault();
        row.classList.remove('drag-over');
        const from = event.dataTransfer.getData('text/plain');
        if (!formats.has(from) || from === key) return;
        order.splice(order.indexOf(from), 1);
        order.splice(order.indexOf(key), 0, from);
        render(); persist();
      });
      row.addEventListener('keydown', event => {
        if (!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(event.key) || event.target !== row) return;
        event.preventDefault();
        const index = order.indexOf(key);
        const step = event.key === 'ArrowUp' ? -2 : event.key === 'ArrowDown' ? 2 : event.key === 'ArrowLeft' ? -1 : 1;
        const target = index + step;
        if (target < 0 || target >= order.length) return;
        [order[index], order[target]] = [order[target], order[index]];
        render(); persist();
        container.querySelector(`[data-key="${key}"]`)?.focus();
      });
      row.append(handle, label);
      container.append(row);
    });
  }
  render();
});

// ---- tabs --------------------------------------------------------------------------------
//
// The list is shown and the panels are hidden only here, so without the script every section
// is on the page. The open tab is in the address (#deck-editor opens the deck editor's tab) and
// remembered for the next visit. Arrow keys move along the list, Home and End go to its ends.
(() => {
  const list = document.getElementById('tabs');
  if (!list) return;
  const tabs = [...list.querySelectorAll('[role="tab"]')];
  const nameOf = tab => tab.id.replace(/^tabbtn-/, '');
  const byName = name => tabs.find(tab => nameOf(tab) === name);
  const KEY = 'stkOptionsTab';
  const remembered = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
  const fromAddress = () => byName(String((typeof location !== 'undefined' && location.hash) || '').slice(1));
  const select = (tab, { focus = false, remember = true } = {}) => {
    for (const other of tabs) {
      const on = other === tab;
      other.setAttribute('aria-selected', String(on));
      other.setAttribute('tabindex', on ? '0' : '-1');
      const panel = document.getElementById(other.getAttribute('aria-controls'));
      if (panel) panel.hidden = !on;
    }
    if (focus) tab.focus();
    // On narrow screens the tabs are a scrolling strip: bring the chosen one into it, sideways only.
    if (list.scrollWidth > list.clientWidth && typeof tab.getBoundingClientRect === 'function') {
      const strip = list.getBoundingClientRect(), box = tab.getBoundingClientRect();
      if (box.left < strip.left || box.right > strip.right) list.scrollLeft += box.left - strip.left - (strip.width - box.width) / 2;
    }
    if (!remember) return;
    // A page without storage just forgets the tab.
    try { localStorage.setItem(KEY, nameOf(tab)); } catch { }
    if (typeof history !== 'undefined' && history.replaceState) history.replaceState(null, '', '#' + nameOf(tab));
  };
  list.hidden = false;
  select(fromAddress() || byName(remembered()) || tabs[0], { remember: false });
  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => select(tab));
    tab.addEventListener('keydown', event => {
      const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
      let target = null;
      if (step) target = tabs[(index + step + tabs.length) % tabs.length];
      else if (event.key === 'Home') target = tabs[0];
      else if (event.key === 'End') target = tabs[tabs.length - 1];
      if (!target) return;
      event.preventDefault();
      select(target, { focus: true });
    });
  });
  window.addEventListener('hashchange', () => {
    const tab = fromAddress();
    if (tab) select(tab, { remember: false });
  });
})();

// The collection: a CSV export read here, in the settings page, and kept as two count
// tables in storage. Only the counts are kept, not the file, and nothing leaves the browser.
(() => {
  const file = document.getElementById('collectionFile');
  const status = document.getElementById('collectionStatus');
  const clear = document.getElementById('clearCollection');
  if (!file || !status || !clear || !self.STK_COLLECTION) return;
  const t = text => (window.STK_I18N && window.STK_I18N.t) ? window.STK_I18N.t(text, document.documentElement.lang === 'en' ? 'en' : 'ru') : text;
  // What the line shows now, so a language switch can write the same line in the other language.
  let shown = null;
  let shownSkipped = 0;
  let shownError = null;
  const paint = (collection, skipped = 0) => {
    shown = collection;
    shownSkipped = skipped;
    shownError = null;
    if (collection && collection.byCard) {
      const when = collection.importedAt ? new Date(collection.importedAt).toLocaleDateString() : '';
      status.textContent = `${collection.copies} ${t('копий')}, ${collection.cards} ${t('разных карт')}` +
        (collection.source ? ` · ${collection.source}` : '') + (when ? ` · ${when}` : '');
      if (skipped) status.textContent += ` · ${t('пропущено строк')}: ${skipped}`;
      clear.hidden = false;
    } else {
      status.textContent = t('Коллекция не загружена');
      clear.hidden = true;
    }
  };
  chrome.storage.local.get({ collection: null }).then(({ collection }) => paint(collection));
  const paintError = error => {
    shownError = error;
    status.textContent = t('Не удалось прочитать файл') + ': ' + (error && error.message || error);
  };
  document.addEventListener('stk-language', () => shownError ? paintError(shownError) : paint(shown, shownSkipped));
  file.addEventListener('change', async () => {
    const chosen = file.files && file.files[0];
    if (!chosen) return;
    try {
      const parsed = self.STK_COLLECTION.parseCollection(await chosen.text());
      const collection = { byPrint: parsed.byPrint, byCard: parsed.byCard, copies: parsed.copies,
        cards: parsed.cards, skipped: parsed.skipped, source: chosen.name.slice(0, 80), importedAt: Date.now() };
      await chrome.storage.local.set({ collection });
      paint(collection, parsed.skipped);
    } catch (error) {
      paintError(error);
    }
    file.value = '';
  });
  clear.addEventListener('click', async () => {
    if (!confirm(t('Удалить коллекцию') + '?')) return;
    await chrome.storage.local.remove('collection');
    paint(null);
  });
})();
