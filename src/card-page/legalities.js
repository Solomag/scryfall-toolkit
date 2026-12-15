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

// Scryfall's own legality block, with the extra formats added to it.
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

  async function initLegalities() {
    const block = document.querySelector("#main .card-legality");
    const id = document.querySelector('meta[name="scryfall:card:id"]')?.content ||
      document.querySelector('#main .prints-table tbody tr.current a[data-card-id]')?.dataset.cardId;
    let oracleId = document.querySelector('meta[name="scryfall:oracle:id"]')?.content;
    if (!block || document.getElementById("stk-legalities")) return;
    const catalog = window.STK_FORMAT_CATALOG;
    const keys = new Map(catalog.map(([key, label]) => [label.toLowerCase(), key]));
    const formatKey = name => keys.get(name.trim().toLowerCase()) || `other:${name.trim().toLowerCase()}`;
    const visible = key => {
      if (Object.prototype.hasOwnProperty.call(settings.formatVisibility || {}, key)) return settings.formatVisibility[key];
      if (["premodern", "heritage", "classic", "peak"].includes(key)) return settings[key];
      return true;
    };
    const order = Array.isArray(settings.formatOrder) ? settings.formatOrder : catalog.map(([key]) => key);
    const statusClass = value => value === "legal" || value === "banned" || value === "restricted" ? value : "not-legal";
    const statusText = value => value === "legal" ? "Legal" : value === "banned" ? "Banned" :
      value === "restricted" ? "Restrict." : value === "not_legal" ? "Not Legal" : "Unavailable";
    let nextOrder = 0;
    // Scryfall lays the formats out in two side-by-side columns, filled one column
    // at a time (the left column holds the first half). Re-sorting means re-filling
    // both, so the sorted list is dealt out left, right, left, right…: the default
    // order then reproduces Scryfall's own arrangement, and a custom order keeps the
    // two-column shape. The EDHREC stats panel, if edhrec.js has added it, is a
    // sibling of the columns that sits below them and is kept at the end.
    function arrange() {
      const stats = block.querySelector(":scope > #stk-edhrec");
      const columns = [...block.querySelectorAll(":scope > .card-legality-column")];
      while (columns.length < 2) {
        const column = document.createElement("span");
        column.className = "card-legality-column";
        block.insertBefore(column, stats);
        columns.push(column);
      }
      const statuses = [...block.querySelectorAll(":scope > .card-legality-column > .card-legality-status")]
        .map(status => ({ status, key: formatKey(status.querySelector(".card-legality-status-detail")?.textContent || ""), index: nextOrder++ }))
        .filter(item => visible(item.key));
      statuses.sort((a,b) => {
        const ai = order.indexOf(a.key), bi = order.indexOf(b.key);
        return (ai < 0 ? order.length + a.index : ai) - (bi < 0 ? order.length + b.index : bi);
      });
      const halves = [[], []];
      statuses.forEach((item, i) => halves[i % 2].push(item.status));
      columns[0].replaceChildren(...halves[0]);
      columns[1].replaceChildren(...halves[1]);
      columns[0].id = "stk-legalities";
      for (const extra of columns.slice(2)) extra.remove();
      if (stats) block.append(stats);
      block.hidden = statuses.length === 0 && !stats;
    }
    const unknown = [...block.querySelectorAll(":scope > .card-legality-column > .card-legality-status > .card-legality-status-detail")]
      .map(el => ({ key: formatKey(el.textContent), label: el.textContent.trim() }))
      .filter(item => item.key.startsWith("other:"));
    if (unknown.length) {
      chrome.storage.local.get({ discoveredFormats: [] }).then(({ discoveredFormats }) => {
        const all = new Map(discoveredFormats.map(item => [item.key, item]));
        for (const item of unknown) all.set(item.key, item);
        if (all.size !== discoveredFormats.length) chrome.storage.local.set({ discoveredFormats: [...all.values()] });
      });
    }
    arrange();
    if (!settings.legalities || !id) return;
    const enabled = ["premodern", "heritage", "classic", "peak"].filter(visible);
    if (!enabled.length) return;
    let card;
    if (!oracleId || enabled.includes('premodern')) {
      try { card = await request({ type: 'card', id }); oracleId ||= card.oracle_id; }
      catch { /* Extra formats may still be available from the page. */ }
    }
    const names = { premodern: "Premodern", heritage: "Heritage", classic: "Classic Legacy", peak: "Peak Legacy" };
    const results = await Promise.all(enabled.map(async key => {
      try {
        if (key === "premodern") {
          return card?.legalities?.premodern;
        }
        if (!oracleId) return 'error';
        const found = await request({ type: "query", oracleId, format: key });
        return found.legality;
      } catch { return "error"; }
    }));
    // Build each extra format as a Scryfall-shaped status so the theme and the
    // re-sort treat it like a native one; arrange() then deals it into a column.
    // A column always exists on a real page, but make sure of one so the statuses
    // sit where arrange() looks for them even if the block ships without one.
    let firstColumn = block.querySelector(":scope > .card-legality-column");
    if (!firstColumn) {
      firstColumn = document.createElement("span");
      firstColumn.className = "card-legality-column";
      block.append(firstColumn);
    }
    for (let i = 0; i < enabled.length; i++) {
      const cls = statusClass(results[i]);
      const status = document.createElement("span");
      status.className = "card-legality-status";
      const badge = document.createElement("a");
      badge.className = `card-legality-status-badge ${cls}`;
      badge.textContent = statusText(results[i]);
      const detail = document.createElement("a");
      detail.className = `card-legality-status-detail ${cls}`;
      detail.textContent = names[enabled[i]];
      status.append(badge, detail);
      firstColumn.append(status);
    }
    block.hidden = false;
    arrange();
    // The stats panel under the block has to follow the new column layout.
    shared.realignStatsPanel?.();
  }


  self.STK_CONTENT.on("legalities", () => initLegalities());
})();
