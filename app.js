const CATEGORIES = [
  { id: "ALL", label: "All Categories" },
  { id: "2H_GUN", label: "2H Weapons" },
  { id: "1H_GUN", label: "1H Pistols & MPs" },
  { id: "MELEE", label: "Melee" },
  { id: "HELMET", label: "Helmets & Headgear" },
  { id: "VEST", label: "Vests & Shirts" },
  { id: "LEGS", label: "Leggings & Pants" },
  { id: "FACE", label: "Face & Ear Gear" },
  { id: "LBE", label: "LBE & Packs" }
];

let manifest = null;
let modCache = {};
let state = { mod: "Data-AFS", cat: "ALL", src: "ALL", q: "" };

function parseHash() {
  const h = location.hash.replace(/^#/, "");
  if (!h) return;
  const params = new URLSearchParams(h);
  if (params.get("mod")) state.mod = params.get("mod");
  if (params.get("cat")) state.cat = params.get("cat");
  if (params.get("src")) state.src = params.get("src");
  if (params.get("q") !== null) state.q = params.get("q");
}

function updateHash() {
  const params = new URLSearchParams();
  params.set("mod", state.mod);
  if (state.cat !== "ALL") params.set("cat", state.cat);
  if (state.src !== "ALL") params.set("src", state.src);
  if (state.q.trim()) params.set("q", state.q.trim());
  history.replaceState(null, "", "#" + params.toString());
}

function esc(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function buildIssueUrl(mod, filterName, item) {
  const title = `[${mod}] #${item.id} ${item.name} -> sprite suggestion`;
  const body = [
    `**Mod:** ${mod}`,
    `**Item ID:** #${item.id}`,
    `**Item Name:** ${item.name}`,
    `**Stance:** ${item.stance}`,
    `**Current LOBOT Filter:** \`${filterName}\``,
    `**Suggested LOBOT Filter:** `,
    `**Reason / Notes:** `
  ].join("\n");
  return `${manifest.repo_url}/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
}

function renderTabs() {
  const el = document.getElementById("mod-tabs");
  el.innerHTML = manifest.mods.map(m => `
    <button class="mod-tab ${m.mod === state.mod ? "active" : ""}" data-mod="${esc(m.mod)}">
      <span>${esc(m.mod)}</span>
      <span class="cnt">${m.mapped_entries}</span>
    </button>
  `).join("");
  el.querySelectorAll(".mod-tab").forEach(btn => {
    btn.addEventListener("click", () => {
      state.mod = btn.dataset.mod;
      updateHash();
      loadAndRenderMod();
    });
  });
}

function renderChips(summary) {
  const el = document.getElementById("cat-chips");
  el.innerHTML = CATEGORIES.map(c => {
    const cnt = c.id === "ALL" ? summary.mapped_entries : (summary.cat_counts[c.id] || 0);
    return `<button class="chip ${c.id === state.cat ? "active" : ""}" data-cat="${c.id}">${esc(c.label)} (${cnt})</button>`;
  }).join("");
  el.querySelectorAll(".chip").forEach(btn => {
    btn.addEventListener("click", () => {
      state.cat = btn.dataset.cat;
      updateHash();
      renderCurrentMod();
    });
  });
}

function renderCurrentMod() {
  const data = modCache[state.mod];
  if (!data) return;
  const { summary, groups } = data;

  renderTabs();
  renderChips(summary);

  const dlBtn = document.getElementById("btn-download-xml");
  dlBtn.href = summary.filters_github_url;
  dlBtn.textContent = `View / Download ${summary.mod} Filters.xml`;

  const q = state.q.trim().toLowerCase();
  const filteredGroups = [];
  let visibleItems = 0;

  for (const g of groups) {
    if (state.cat !== "ALL" && g.cat !== state.cat) continue;
    const fMatch = q && g.filter.toLowerCase().includes(q);
    const items = g.items.filter(it => {
      if (state.src !== "ALL" && it.src !== state.src) return false;
      if (!q || fMatch) return true;
      return (
        String(it.id).includes(q) ||
        it.name.toLowerCase().includes(q) ||
        (it.desc && it.desc.toLowerCase().includes(q))
      );
    });
    if (items.length > 0) {
      visibleItems += items.length;
      filteredGroups.push({ ...g, items });
    }
  }

  document.getElementById("stats-strip").innerHTML = `
    <span class="pill pill-ok">Engine Errors: ${summary.errors}</span>
    <span class="pill">Weapons: ${summary.weapons_specific} specific / ${summary.weapons_generic} generic</span>
    <span class="pill">Armour: ${summary.armour_mapped}</span>
    <span class="pill">LBE: ${summary.lbe_mapped}</span>
    <span class="pill">Showing ${visibleItems} items in ${filteredGroups.length} filters</span>
  `;

  const main = document.getElementById("main");
  if (filteredGroups.length === 0) {
    main.innerHTML = `<div class="empty">No items match the current search / filter criteria.</div>`;
    return;
  }

  main.innerHTML = filteredGroups.map(g => {
    const prevHtml = g.preview
      ? `<div class="prev-box"><img src="${esc(g.preview)}" alt="${esc(g.filter)}" loading="lazy"></div>`
      : `<div class="prev-box" style="color:#556070;font-size:11px;">No prev</div>`;

    const cards = g.items.map(it => {
      const badgeCls = it.stance === "2H" ? "b-2h" : (it.stance === "1H" ? "b-1h" : (it.stance === "ATT" ? "b-att" : "b-src"));
      const imgHtml = it.img
        ? `<img src="${esc(it.img)}" alt="" loading="lazy">`
        : `<span style="color:#6b7688;font-size:11px;">?</span>`;
      const tooltip = it.desc ? `${it.name}\n\n${it.desc}` : it.name;
      const issueUrl = buildIssueUrl(state.mod, g.filter, it);
      return `
        <div class="item-card" title="${esc(tooltip)}">
          <div class="thumb-box">${imgHtml}</div>
          <div class="item-info">
            <div class="item-name">#${it.id} ${esc(it.name)}</div>
            <div class="item-badges">
              <span class="b ${badgeCls}">${esc(it.stance)}</span>
              <span class="b b-src">${esc(it.src)}</span>
              <a class="report-link" href="${esc(issueUrl)}" target="_blank" rel="noopener" title="Report wrong sprite on GitHub">Report</a>
            </div>
          </div>
        </div>
      `;
    }).join("");

    return `
      <section class="group">
        <div class="group-hdr">
          <div class="group-hdr-left">
            ${prevHtml}
            <div>
              <div class="group-title">${esc(g.filter)}</div>
              <div class="group-sub">Category: ${esc(g.cat)} ${g.layer ? "&bull; Layer: " + esc(g.layer) : ""} &bull; ${g.items.length} item${g.items.length === 1 ? "" : "s"}</div>
            </div>
          </div>
        </div>
        <div class="items-grid">${cards}</div>
      </section>
    `;
  }).join("");
}

async function loadAndRenderMod() {
  if (!modCache[state.mod]) {
    document.getElementById("main").innerHTML = `<div class="loading">Loading ${esc(state.mod)}...</div>`;
    const resp = await fetch(`data/${encodeURIComponent(state.mod)}.json`);
    modCache[state.mod] = await resp.json();
  }
  renderCurrentMod();
}

async function init() {
  parseHash();
  const resp = await fetch("data/manifest.json");
  manifest = await resp.json();
  if (!manifest.mods.some(m => m.mod === state.mod)) {
    state.mod = manifest.mods[0].mod;
  }

  const searchEl = document.getElementById("search-input");
  const srcEl = document.getElementById("src-select");
  searchEl.value = state.q;
  srcEl.value = state.src;

  let debounce = null;
  searchEl.addEventListener("input", () => {
    clearTimeout(debounce);
    debounce = setTimeout(() => {
      state.q = searchEl.value;
      updateHash();
      renderCurrentMod();
    }, 120);
  });

  srcEl.addEventListener("change", () => {
    state.src = srcEl.value;
    updateHash();
    renderCurrentMod();
  });

  await loadAndRenderMod();
}

init();
