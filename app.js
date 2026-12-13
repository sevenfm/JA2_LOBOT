const STORAGE_KEY = "ja2_lobot_edits_v1";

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

const SLOT_GROUP_LABELS = {
  "2H_GUN": "2-Handed Weapon Sprite",
  "1H_GUN": "1-Handed Pistol / MP Sprite (auto-mirrors Left Hand)",
  "KNIFE": "Blade / Knife Melee Sprite",
  "BLUNT": "Blunt Melee Sprite (auto-updates HasBluntMeleeWeaponInHand)",
  "HELMET": "Helmet / Headgear Sprite",
  "VEST_ARMOR": "Torso Armour / Vest Layer",
  "VEST_SLEEVES": "Sleeves / Jacket / Coat Layer",
  "LEG_ARMOR": "Leg Armour / Kneepads Layer",
  "LEG_PANTS": "Full Pants / Trousers Layer",
  "FACE": "Face / Ear Gear Layer (HEAD1POS & HEAD2POS)",
  "LBE_3": "Combat Pack / Radio Layer",
  "LBE_1": "Thigh Holster Layer (auto-mirrors LeftHolster)",
  "ATTACH_HELMET": "Helmet Attachment Camo Layer (HELMETPOSATTACHMENT0..3)",
  "ATTACH_VEST": "Vest Attachment Camo Layer (VESTPOSATTACHMENT0..3)",
  "ATTACH_LEGS": "Leg Attachment Camo Layer (LEGPOSATTACHMENT0..3)"
};

// Weapons must always stay in a compatible sprite category; gear/attachments can be removed from a layer
const WEAPON_SLOT_GROUPS = new Set(["2H_GUN", "1H_GUN", "KNIFE", "BLUNT"]);

let manifest = null;
let catalog = null;
let catalogByName = {};
let catalogBySlotGroup = {};
let modCache = {};       // mod -> original JSON from data/<Mod>.json
let xmlCache = {};       // mod -> original Filters.xml text
let allEdits = {};       // mod -> { exported: bool, savedAt: ts, ops: { "SG:id": { itemId, sg, from, to, name, img } } }
let state = { mod: "Data-AFS", cat: "ALL", src: "ALL", q: "" };
let toastTimer = null;

/* ---------------- Persistence (localStorage) ---------------- */

function loadEditsFromStorage() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        allEdits = parsed;
      }
    }
  } catch (e) {
    allEdits = {};
  }
}

function saveEditsToStorage() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(allEdits));
  } catch (e) {
    console.warn("Could not save edits to localStorage:", e);
  }
}

function getModEdits(mod) {
  return allEdits[mod] || { exported: true, savedAt: 0, ops: {} };
}

function getModChangeCount(mod) {
  const e = allEdits[mod];
  return e && e.ops ? Object.keys(e.ops).length : 0;
}

function hasAnyUnexportedEdits() {
  for (const mod of Object.keys(allEdits)) {
    const e = allEdits[mod];
    if (e && e.ops && Object.keys(e.ops).length > 0 && !e.exported) {
      return true;
    }
  }
  return false;
}

function showToast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add("hidden"), 2800);
}

/* ---------------- URL Hash & Escaping ---------------- */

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

/* ---------------- Effective Working View (Original + Local Edits) ---------------- */

function buildOrigIndex(origData) {
  // Maps "sg:itemId" -> { filter, item }
  const origAssign = {};
  const itemMeta = {};
  for (const g of origData.groups) {
    for (const it of g.items) {
      const sg = it.sg || g.slotGroup;
      origAssign[`${sg}:${it.id}`] = { filter: g.filter, item: it };
      if (!itemMeta[it.id]) {
        itemMeta[it.id] = { id: it.id, name: it.name, desc: it.desc, img: it.img };
      }
    }
  }
  return { origAssign, itemMeta };
}

function computeEffectiveView(mod) {
  const origData = modCache[mod];
  if (!origData) return null;
  const edits = getModEdits(mod);
  const ops = edits.ops || {};
  const { origAssign, itemMeta } = buildOrigIndex(origData);

  // Clone groups keyed by filter name (preserving template catalog order for any newly populated filters)
  const groupItemsByFilter = {};
  for (const g of origData.groups) {
    groupItemsByFilter[g.filter] = [];
  }

  // First place all original entries (applying any op for that (sg, id))
  const handledKeys = new Set();
  for (const g of origData.groups) {
    for (const it of g.items) {
      const sg = it.sg || g.slotGroup;
      const key = `${sg}:${it.id}`;
      const op = ops[key];
      if (op) {
        handledKeys.add(key);
        if (op.to && op.to !== "__NONE__") {
          if (!groupItemsByFilter[op.to]) groupItemsByFilter[op.to] = [];
          const targetMeta = catalogByName[op.to];
          const newStance = sg.startsWith("ATTACH_")
            ? "ATT"
            : (sg === "2H_GUN" ? "2H" : (sg === "1H_GUN" ? "1H" : (sg === "KNIFE" || sg === "BLUNT" ? "MELEE" : "GEAR")));
          groupItemsByFilter[op.to].push({
            ...it,
            stance: newStance,
            sg: sg,
            isAtt: sg.startsWith("ATTACH_"),
            isEdited: true,
            origFilter: op.from
          });
        }
      } else {
        groupItemsByFilter[g.filter].push({ ...it, sg, isEdited: false });
      }
    }
  }

  // Also apply any ops whose `from === "__NONE__"` (e.g., adding a second layer like Sleeves to a Vest, or imported XML additions)
  for (const [key, op] of Object.entries(ops)) {
    if (handledKeys.has(key)) continue;
    if (!op.to || op.to === "__NONE__") continue;
    const meta = itemMeta[op.itemId] || { id: op.itemId, name: op.name || `Item #${op.itemId}`, desc: "", img: op.img || "" };
    const sg = op.sg;
    const newStance = sg.startsWith("ATTACH_")
      ? "ATT"
      : (sg === "2H_GUN" ? "2H" : (sg === "1H_GUN" ? "1H" : (sg === "KNIFE" || sg === "BLUNT" ? "MELEE" : "GEAR")));
    if (!groupItemsByFilter[op.to]) groupItemsByFilter[op.to] = [];
    groupItemsByFilter[op.to].push({
      id: meta.id,
      name: meta.name,
      desc: meta.desc || "",
      stance: newStance,
      isAtt: sg.startsWith("ATTACH_"),
      sg: sg,
      src: "Edited",
      img: meta.img || "",
      isEdited: true,
      origFilter: "__NONE__"
    });
  }

  // Assemble ordered groups matching catalog order (fallback to original order)
  const orderedFilterNames = [];
  const seenF = new Set();
  for (const cf of catalog.filters) {
    if (groupItemsByFilter[cf.filter] && groupItemsByFilter[cf.filter].length > 0) {
      orderedFilterNames.push(cf.filter);
      seenF.add(cf.filter);
    }
  }
  for (const g of origData.groups) {
    if (!seenF.has(g.filter) && groupItemsByFilter[g.filter] && groupItemsByFilter[g.filter].length > 0) {
      orderedFilterNames.push(g.filter);
      seenF.add(g.filter);
    }
  }

  const origGroupByName = {};
  for (const g of origData.groups) origGroupByName[g.filter] = g;

  const groups = [];
  const catCounts = {};
  let totalEntries = 0;

  for (const fn of orderedFilterNames) {
    const items = groupItemsByFilter[fn].slice().sort((a, b) => a.id - b.id);
    const cf = catalogByName[fn] || origGroupByName[fn];
    const cat = cf ? cf.cat : "OTHER";
    catCounts[cat] = (catCounts[cat] || 0) + items.length;
    totalEntries += items.length;
    groups.push({
      filter: fn,
      cat: cat,
      slotGroup: cf ? cf.slotGroup : "OTHER",
      layer: cf ? cf.layer : "",
      preview: cf ? cf.preview : "",
      items
    });
  }

  return {
    summary: { ...origData.summary, mapped_entries: totalEntries, cat_counts: catCounts },
    groups,
    origAssign,
    itemMeta
  };
}

function setItemAssignment(mod, itemId, sg, newFilter, itemMetaObj) {
  const origData = modCache[mod];
  const { origAssign } = buildOrigIndex(origData);
  const key = `${sg}:${itemId}`;
  const origFilter = origAssign[key] ? origAssign[key].filter : "__NONE__";

  if (!allEdits[mod]) {
    allEdits[mod] = { exported: false, savedAt: Date.now(), ops: {} };
  }
  if (newFilter === origFilter) {
    delete allEdits[mod].ops[key];
  } else {
    allEdits[mod].ops[key] = {
      itemId,
      sg,
      from: origFilter,
      to: newFilter,
      name: itemMetaObj ? itemMetaObj.name : `Item #${itemId}`,
      img: itemMetaObj ? (itemMetaObj.img || "") : ""
    };
  }
  if (Object.keys(allEdits[mod].ops).length === 0) {
    delete allEdits[mod];
  } else {
    allEdits[mod].savedAt = Date.now();
    allEdits[mod].exported = false;
  }
  saveEditsToStorage();
}

function resetModEdits(mod) {
  delete allEdits[mod];
  saveEditsToStorage();
  renderCurrentMod();
  showToast(`Reset ${mod} back to original repository Filters.xml`);
}

/* ---------------- Strict Engine-Valid Filters.xml Exporter ---------------- */

async function fetchOriginalXml(mod) {
  if (xmlCache[mod]) return xmlCache[mod];
  const summary = modCache[mod].summary;
  const resp = await fetch(summary.filters_local_url);
  if (!resp.ok) throw new Error(`Failed to fetch ${summary.filters_local_url} (HTTP ${resp.status})`);
  const txt = await resp.text();
  xmlCache[mod] = txt;
  return txt;
}

function parseIdsList(str) {
  const nums = (str || "").match(/-?\d+/g) || [];
  return nums.map(Number).filter(n => n > 0);
}

function formatIdsSingleLine(setOrArr) {
  const clean = Array.from(new Set(Array.from(setOrArr).filter(n => n > 0))).sort((a, b) => a - b);
  return clean.length > 0 ? clean.join(", ") : "-1";
}

function replaceTagInFilterBlock(xmlText, filterName, tagName, newListStr) {
  const fStart = xmlText.indexOf(`<Filter name="${filterName}">`);
  if (fStart === -1) return xmlText;
  const fEnd = xmlText.indexOf("</Filter>", fStart);
  if (fEnd === -1) return xmlText;
  const block = xmlText.slice(fStart, fEnd);
  const tagRe = new RegExp(`(<${tagName}\\b[^>]*op="in"[^>]*>)([^<]*)(</${tagName}>)`);
  if (!tagRe.test(block)) return xmlText;
  const updatedBlock = block.replace(tagRe, `$1${newListStr}$3`);
  return xmlText.slice(0, fStart) + updatedBlock + xmlText.slice(fEnd);
}

function extractTagIdsInFilterBlock(xmlText, filterName, tagName) {
  const fStart = xmlText.indexOf(`<Filter name="${filterName}">`);
  if (fStart === -1) return new Set();
  const fEnd = xmlText.indexOf("</Filter>", fStart);
  if (fEnd === -1) return new Set();
  const block = xmlText.slice(fStart, fEnd);
  const tagRe = new RegExp(`<${tagName}\\b[^>]*op="in"[^>]*>([^<]*)</${tagName}>`);
  const m = block.match(tagRe);
  return new Set(m ? parseIdsList(m[1]) : []);
}

function buildModifiedFiltersXml(origXml, mod) {
  const edits = getModEdits(mod);
  const ops = Object.values(edits.ops || {});
  if (ops.length === 0) return origXml;

  // Read current base & attachment ID sets for all affected filters directly from origXml
  const baseSets = {};
  const attSets = {};
  const touchedFilters = new Set();

  function ensureLoaded(fn) {
    if (baseSets[fn]) return;
    const cf = catalogByName[fn];
    if (!cf) return;
    baseSets[fn] = extractTagIdsInFilterBlock(origXml, fn, cf.baseTag);
    if (cf.attSlot) {
      attSets[fn] = extractTagIdsInFilterBlock(origXml, fn, `${cf.attSlot}ATTACHMENT0`);
    }
  }

  for (const op of ops) {
    const isAtt = op.sg.startsWith("ATTACH_");
    if (op.from && op.from !== "__NONE__") {
      ensureLoaded(op.from);
      if (op.from === "Kneepads") {
        if (baseSets[op.from]) baseSets[op.from].delete(op.itemId);
        if (attSets[op.from]) attSets[op.from].delete(op.itemId);
      } else if (isAtt && attSets[op.from]) attSets[op.from].delete(op.itemId);
      else if (baseSets[op.from]) baseSets[op.from].delete(op.itemId);
      touchedFilters.add(op.from);
    }
    if (op.to && op.to !== "__NONE__") {
      ensureLoaded(op.to);
      if (op.to === "Kneepads") {
        if (baseSets[op.to]) baseSets[op.to].add(op.itemId);
        if (attSets[op.to]) attSets[op.to].add(op.itemId);
      } else if (isAtt && attSets[op.to]) attSets[op.to].add(op.itemId);
      else if (baseSets[op.to]) baseSets[op.to].add(op.itemId);
      touchedFilters.add(op.to);
    }
  }

  let outXml = origXml;
  let needBluntUnion = false;

  for (const fn of touchedFilters) {
    const cf = catalogByName[fn];
    if (!cf) continue;
    const baseStr = formatIdsSingleLine(baseSets[fn] || []);

    // Update base slot tag(s)
    if (cf.slotGroup === "FACE") {
      outXml = replaceTagInFilterBlock(outXml, fn, "HEAD1POS", baseStr);
      outXml = replaceTagInFilterBlock(outXml, fn, "HEAD2POS", baseStr);
    } else if (fn === "Kneepads") {
      // Kneepads items are both wearable in LEGPOS and attachable in LEGPOSATTACHMENT0..3
      const mergedKnees = new Set([...(baseSets[fn] || []), ...(attSets[fn] || [])]);
      const kStr = formatIdsSingleLine(mergedKnees);
      outXml = replaceTagInFilterBlock(outXml, fn, "LEGPOS", kStr);
      for (let i = 0; i < 4; i++) {
        outXml = replaceTagInFilterBlock(outXml, fn, `LEGPOSATTACHMENT${i}`, kStr);
      }
    } else {
      outXml = replaceTagInFilterBlock(outXml, fn, cf.baseTag, baseStr);
      if (cf.attSlot && attSets[fn]) {
        const attStr = formatIdsSingleLine(attSets[fn]);
        for (let i = 0; i < 4; i++) {
          outXml = replaceTagInFilterBlock(outXml, fn, `${cf.attSlot}ATTACHMENT${i}`, attStr);
        }
      }
    }

    // Automatic Engine Mirror 1: 1H Right Hand -> Left Hand & Holster -> LeftHolster
    if (cf.leftMirror) {
      const mirrorTag = cf.slotGroup === "1H_GUN" ? "SECONDHANDPOS" : "LTHIGHPOCKPOS";
      outXml = replaceTagInFilterBlock(outXml, cf.leftMirror, mirrorTag, baseStr);
    }

    // Automatic Engine Mirror 2: DressUniformVest -> DressUniformPants <VESTPOS>
    if (fn === "DressUniformVest") {
      outXml = replaceTagInFilterBlock(outXml, "DressUniformPants", "VESTPOS", baseStr);
    }

    if (cf.isBlunt) needBluntUnion = true;
  }

  // Automatic Engine Mirror 3: Recompute HasBluntMeleeWeaponInHand union across all 8 blunt filters
  if (needBluntUnion) {
    const unionBlunt = new Set();
    for (const bfn of catalog.bluntFilters) {
      const ids = baseSets[bfn] || extractTagIdsInFilterBlock(outXml, bfn, "HANDPOS");
      for (const id of ids) unionBlunt.add(id);
    }
    outXml = replaceTagInFilterBlock(outXml, "HasBluntMeleeWeaponInHand", "HANDPOS", formatIdsSingleLine(unionBlunt));
  }

  // Final XML well-formedness check before returning
  const doc = new DOMParser().parseFromString(outXml, "application/xml");
  if (doc.querySelector("parsererror")) {
    throw new Error("Generated XML failed well-formedness verification!");
  }
  return outXml;
}

async function downloadCurrentModXml() {
  try {
    const origXml = await fetchOriginalXml(state.mod);
    const cnt = getModChangeCount(state.mod);
    const finalXml = cnt > 0 ? buildModifiedFiltersXml(origXml, state.mod) : origXml;

    const blob = new Blob([finalXml], { type: "application/xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "Filters.xml";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);

    if (cnt > 0 && allEdits[state.mod]) {
      allEdits[state.mod].exported = true;
      saveEditsToStorage();
      showToast(`Downloaded modified ${state.mod} Filters.xml (${cnt} change${cnt === 1 ? "" : "s"})`);
    } else {
      showToast(`Downloaded original ${state.mod} Filters.xml`);
    }
  } catch (err) {
    alert(`Export failed: ${err.message}`);
  }
}

/* ---------------- Import Local Filters.xml ---------------- */

async function importLocalFiltersXml(file) {
  try {
    const text = await file.text();
    const doc = new DOMParser().parseFromString(text, "application/xml");
    if (doc.querySelector("parsererror") || doc.documentElement.tagName !== "Filters") {
      throw new Error("Selected file is not a valid LOBOT Filters.xml.");
    }

    const origData = modCache[state.mod];
    const { origAssign, itemMeta } = buildOrigIndex(origData);

    // Parse imported assignments per (sg, itemId)
    const importedAssign = {};
    for (const fEl of doc.querySelectorAll("Filters > Filter")) {
      const fn = fEl.getAttribute("name");
      const cf = catalogByName[fn];
      if (!cf) continue;
      // Base slot IDs
      const baseIds = new Set();
      const attIds = new Set();
      for (const el of fEl.querySelectorAll("*")) {
        const tag = el.tagName;
        if (fn === "DressUniformPants" && tag === "VESTPOS") continue;
        if (["HANDPOS", "HELMETPOS", "VESTPOS", "LEGPOS", "HEAD1POS", "HEAD2POS", "RTHIGHPOCKPOS", "CPACKPOCKPOS"].includes(tag)) {
          for (const id of parseIdsList(el.textContent)) baseIds.add(id);
        } else if (tag.includes("ATTACHMENT0")) {
          for (const id of parseIdsList(el.textContent)) attIds.add(id);
        }
      }
      for (const id of baseIds) {
        importedAssign[`${cf.slotGroup}:${id}`] = fn;
      }
      if (cf.attSlot) {
        const attSg = cf.attSlot === "HELMETPOS" ? "ATTACH_HELMET" : (cf.attSlot === "VESTPOS" ? "ATTACH_VEST" : "ATTACH_LEGS");
        for (const id of attIds) {
          if (!baseIds.has(id)) {
            importedAssign[`${attSg}:${id}`] = fn;
          }
        }
      }
    }

    // Diff importedAssign against origAssign for known items
    const newOps = {};
    const allKeys = new Set([...Object.keys(origAssign), ...Object.keys(importedAssign)]);
    for (const key of allKeys) {
      const [sg, idStr] = key.split(":");
      const itemId = Number(idStr);
      const fromF = origAssign[key] ? origAssign[key].filter : "__NONE__";
      const toF = importedAssign[key] || "__NONE__";
      if (fromF !== toF && itemMeta[itemId]) {
        newOps[key] = {
          itemId,
          sg,
          from: fromF,
          to: toF,
          name: itemMeta[itemId].name,
          img: itemMeta[itemId].img || ""
        };
      }
    }

    const diffCount = Object.keys(newOps).length;
    if (diffCount === 0) {
      delete allEdits[state.mod];
      saveEditsToStorage();
      renderCurrentMod();
      showToast(`Imported Filters.xml matches original ${state.mod} (0 differences).`);
    } else {
      allEdits[state.mod] = { exported: true, savedAt: Date.now(), ops: newOps };
      saveEditsToStorage();
      renderCurrentMod();
      showToast(`Imported ${diffCount} change${diffCount === 1 ? "" : "s"} into ${state.mod}!`);
    }
  } catch (err) {
    alert(`Import failed: ${err.message}`);
  }
}

/* ---------------- Change Summary Text ---------------- */

function buildChangeSummaryText(mod) {
  const ops = Object.values(getModEdits(mod).ops || {});
  if (ops.length === 0) return `No local changes in ${mod}.`;
  const lines = [`LOBOT Filters.xml Changes for ${mod} (${ops.length}):`];
  for (const op of ops.sort((a, b) => a.itemId - b.itemId)) {
    const fromTxt = op.from === "__NONE__" ? "(none)" : op.from;
    const toTxt = op.to === "__NONE__" ? "(removed)" : op.to;
    lines.push(`- #${op.itemId} ${op.name} [${op.sg}]: ${fromTxt} -> ${toTxt}`);
  }
  return lines.join("\n");
}

/* ---------------- Interactive Modals ---------------- */

function closeModal() {
  const root = document.getElementById("modal-root");
  root.classList.add("hidden");
  root.innerHTML = "";
}

function openItemEditorModal(item, clickedSg) {
  const mod = state.mod;
  const eff = computeEffectiveView(mod);
  if (!eff) return;

  // Determine which layer sections to show:
  // Dual-layer VEST items show BOTH Vest Armour + Sleeves; dual-layer LEGS show BOTH Leg Armour/Kneepads + Pants
  let layerGroups = [clickedSg];
  if (clickedSg === "VEST_ARMOR" || clickedSg === "VEST_SLEEVES") {
    layerGroups = ["VEST_ARMOR", "VEST_SLEEVES"];
  } else if (clickedSg === "LEG_ARMOR" || clickedSg === "LEG_PANTS") {
    layerGroups = ["LEG_ARMOR", "LEG_PANTS"];
  }

  // Find current effective filter for each layerGroup of this item
  function getCurrentFilterFor(sg) {
    const key = `${sg}:${item.id}`;
    const edits = getModEdits(mod);
    if (edits.ops && edits.ops[key]) return edits.ops[key].to;
    return eff.origAssign[key] ? eff.origAssign[key].filter : "__NONE__";
  }

  const root = document.getElementById("modal-root");
  const thumbHtml = item.img
    ? `<div class="thumb-box"><img src="${esc(item.img)}" alt=""></div>`
    : `<div class="thumb-box"><span style="color:#6b7688;font-size:11px;">?</span></div>`;

  const sectionsHtml = layerGroups.map((sg, idx) => {
    const curF = getCurrentFilterFor(sg);
    const canRemove = !WEAPON_SLOT_GROUPS.has(sg);
    const label = SLOT_GROUP_LABELS[sg] || sg;
    return `
      <div class="layer-section" data-sg="${esc(sg)}">
        <div class="layer-section-hdr">
          <div class="layer-label">${esc(label)}</div>
          <div class="layer-current">Current: <strong id="cur-lbl-${idx}">${esc(curF === "__NONE__" ? "None (Not Shown)" : curF)}</strong></div>
        </div>
        <input type="text" class="picker-search" data-idx="${idx}" data-sg="${esc(sg)}" placeholder="Filter compatible categories (${(catalogBySlotGroup[sg] || []).length} options)..." />
        <div class="picker-grid" id="picker-grid-${idx}" data-sg="${esc(sg)}" data-can-remove="${canRemove ? "1" : "0"}"></div>
      </div>
    `;
  }).join("");

  root.innerHTML = `
    <div class="modal" role="dialog" aria-modal="true">
      <div class="modal-hdr">
        <div class="modal-hdr-item">
          ${thumbHtml}
          <div>
            <div class="modal-title">#${item.id} ${esc(item.name)}</div>
            <div class="modal-sub">Mod: ${esc(mod)} &bull; Click any compatible LOBOT sprite below to reassign immediately</div>
          </div>
        </div>
        <button class="modal-close" type="button" id="modal-close-btn">&times;</button>
      </div>
      <div class="modal-body">
        ${item.desc ? `<div class="modal-desc">${esc(item.desc)}</div>` : ""}
        ${sectionsHtml}
      </div>
      <div class="modal-ftr">
        <div style="font-size:12px;color:var(--muted);">Changes auto-save locally in this browser. Original GitHub XML is never modified.</div>
        <button class="btn btn-primary" type="button" id="modal-done-btn">Done</button>
      </div>
    </div>
  `;

  function renderPickerGrid(idx, sg, query) {
    const grid = document.getElementById(`picker-grid-${idx}`);
    const curF = getCurrentFilterFor(sg);
    const canRemove = grid.dataset.canRemove === "1";
    const q = (query || "").trim().toLowerCase();
    const opts = (catalogBySlotGroup[sg] || []).filter(o => !q || o.filter.toLowerCase().includes(q));

    let html = "";
    if (canRemove && (!q || "none remove clear".includes(q))) {
      html += `
        <button type="button" class="pick-opt remove-opt ${curF === "__NONE__" ? "selected" : ""}" data-target="__NONE__">
          <div class="pick-prev" style="font-size:15px;color:#ff9fa8;">&times;</div>
          <div class="pick-name">None (Remove from layer)</div>
        </button>
      `;
    }
    html += opts.map(o => `
      <button type="button" class="pick-opt ${curF === o.filter ? "selected" : ""}" data-target="${esc(o.filter)}">
        <div class="pick-prev">${o.preview ? `<img src="${esc(o.preview)}" alt="" loading="lazy">` : ""}</div>
        <div class="pick-name">${esc(o.filter)}</div>
      </button>
    `).join("");

    grid.innerHTML = html || `<div style="color:var(--muted);font-size:12px;padding:8px;">No matching compatible filters.</div>`;
    grid.querySelectorAll(".pick-opt").forEach(btn => {
      btn.addEventListener("click", () => {
        const target = btn.dataset.target;
        setItemAssignment(mod, item.id, sg, target, item);
        document.getElementById(`cur-lbl-${idx}`).textContent = target === "__NONE__" ? "None (Not Shown)" : target;
        renderPickerGrid(idx, sg, root.querySelector(`.picker-search[data-idx="${idx}"]`).value);
        renderCurrentMod();
        showToast(
          target === "__NONE__"
            ? `Removed #${item.id} ${item.name} from ${sg}`
            : `Moved #${item.id} ${item.name} -> ${target}`
        );
      });
    });
  }

  layerGroups.forEach((sg, idx) => {
    renderPickerGrid(idx, sg, "");
    const inp = root.querySelector(`.picker-search[data-idx="${idx}"]`);
    inp.addEventListener("input", () => renderPickerGrid(idx, sg, inp.value));
  });

  document.getElementById("modal-close-btn").addEventListener("click", closeModal);
  document.getElementById("modal-done-btn").addEventListener("click", closeModal);
  root.classList.remove("hidden");
}

function openChangesModal() {
  const mod = state.mod;
  const ops = Object.values(getModEdits(mod).ops || {}).sort((a, b) => a.itemId - b.itemId);
  const root = document.getElementById("modal-root");

  const rowsHtml = ops.length === 0
    ? `<div class="empty">No local changes in ${esc(mod)}.</div>`
    : `<div class="changes-list">${ops.map(op => {
        const key = `${op.sg}:${op.itemId}`;
        const fromTxt = op.from === "__NONE__" ? "<em>None</em>" : `<code>${esc(op.from)}</code>`;
        const toTxt = op.to === "__NONE__" ? "<em>Removed</em>" : `<code>${esc(op.to)}</code>`;
        return `
          <div class="change-row">
            <div>
              <strong>#${op.itemId} ${esc(op.name)}</strong>
              <span class="b b-src" style="margin-left:6px;">${esc(op.sg)}</span>
              <div style="margin-top:3px;color:var(--muted);">${fromTxt}<span class="change-arrow">&rarr;</span>${toTxt}</div>
            </div>
            <button type="button" class="btn btn-sm" data-undo-key="${esc(key)}">Undo</button>
          </div>
        `;
      }).join("")}</div>`;

  root.innerHTML = `
    <div class="modal" role="dialog" aria-modal="true">
      <div class="modal-hdr">
        <div>
          <div class="modal-title">Local Changes in ${esc(mod)} (${ops.length})</div>
          <div class="modal-sub">Review, undo individual edits, copy summary, or download your modified Filters.xml</div>
        </div>
        <button class="modal-close" type="button" id="modal-close-btn">&times;</button>
      </div>
      <div class="modal-body">${rowsHtml}</div>
      <div class="modal-ftr">
        <button class="btn btn-danger" type="button" id="modal-reset-all">Reset All (${ops.length})</button>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button class="btn" type="button" id="modal-copy-btn">Copy Summary</button>
          <button class="btn btn-amber" type="button" id="modal-dl-btn">Download Modified Filters.xml</button>
          <button class="btn btn-primary" type="button" id="modal-done-btn">Close</button>
        </div>
      </div>
    </div>
  `;

  root.querySelectorAll("[data-undo-key]").forEach(btn => {
    btn.addEventListener("click", () => {
      const k = btn.dataset.undoKey;
      if (allEdits[mod] && allEdits[mod].ops) {
        delete allEdits[mod].ops[k];
        if (Object.keys(allEdits[mod].ops).length === 0) delete allEdits[mod];
        else allEdits[mod].exported = false;
        saveEditsToStorage();
        renderCurrentMod();
        openChangesModal();
      }
    });
  });

  document.getElementById("modal-reset-all").addEventListener("click", () => {
    if (confirm(`Discard all ${ops.length} local change(s) in ${mod} and restore the original repository Filters.xml?`)) {
      closeModal();
      resetModEdits(mod);
    }
  });
  document.getElementById("modal-copy-btn").addEventListener("click", async () => {
    await navigator.clipboard.writeText(buildChangeSummaryText(mod));
    showToast("Copied change summary to clipboard!");
  });
  document.getElementById("modal-dl-btn").addEventListener("click", downloadCurrentModXml);
  document.getElementById("modal-close-btn").addEventListener("click", closeModal);
  document.getElementById("modal-done-btn").addEventListener("click", closeModal);
  root.classList.remove("hidden");
}

/* ---------------- Main Rendering ---------------- */

function renderTabs() {
  const el = document.getElementById("mod-tabs");
  el.innerHTML = manifest.mods.map(m => {
    const ch = getModChangeCount(m.mod);
    const activeCls = m.mod === state.mod ? "active" : "";
    const editedCls = ch > 0 ? "has-edits" : "";
    const dotHtml = ch > 0 ? `<span class="edit-dot" title="${ch} local edit(s)">&bull; ${ch}</span>` : "";
    return `
      <button class="mod-tab ${activeCls} ${editedCls}" data-mod="${esc(m.mod)}">
        <span>${esc(m.mod)}</span>
        <span class="cnt">${m.mapped_entries}</span>
        ${dotHtml}
      </button>
    `;
  }).join("");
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

function renderEditChrome(mod) {
  const cnt = getModChangeCount(mod);
  const banner = document.getElementById("edit-banner");
  const dlBtn = document.getElementById("btn-download-xml");
  const resetHdr = document.getElementById("btn-reset-header");

  if (cnt > 0) {
    banner.classList.remove("hidden");
    resetHdr.classList.remove("hidden");
    const e = getModEdits(mod);
    const statusNote = e.exported ? "Exported — still showing your locally edited version." : "Unsaved changes — download Filters.xml to save to disk.";
    document.getElementById("edit-banner-msg").textContent =
      `Viewing locally edited ${mod} (${cnt} change${cnt === 1 ? "" : "s"}). ${statusNote} Repository XML is untouched.`;
    document.getElementById("btn-view-changes").textContent = `View Changes (${cnt})`;
    dlBtn.textContent = `Download Modified ${mod} Filters.xml`;
    dlBtn.classList.remove("btn-primary");
    dlBtn.classList.add("btn-amber");
  } else {
    banner.classList.add("hidden");
    resetHdr.classList.add("hidden");
    dlBtn.textContent = `Download ${mod} Filters.xml`;
    dlBtn.classList.remove("btn-amber");
    dlBtn.classList.add("btn-primary");
  }
}

function renderCurrentMod() {
  const eff = computeEffectiveView(state.mod);
  if (!eff) return;
  const { summary, groups } = eff;

  renderTabs();
  renderChips(summary);
  renderEditChrome(state.mod);

  const q = state.q.trim().toLowerCase();
  const filteredGroups = [];
  let visibleItems = 0;

  for (const g of groups) {
    if (state.cat !== "ALL" && g.cat !== state.cat) continue;
    const fMatch = q && g.filter.toLowerCase().includes(q);
    const items = g.items.filter(it => {
      if (state.src === "EDITED" && !it.isEdited) return false;
      if (state.src !== "ALL" && state.src !== "EDITED" && it.src !== state.src) return false;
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

  const editCnt = getModChangeCount(state.mod);
  document.getElementById("stats-strip").innerHTML = `
    ${editCnt > 0 ? `<span class="pill pill-edit">Edited: ${editCnt} change${editCnt === 1 ? "" : "s"}</span>` : `<span class="pill pill-ok">Original Repo XML &bull; 0 Errors</span>`}
    <span class="pill">Weapons: ${summary.weapons_specific} specific / ${summary.weapons_generic} generic</span>
    <span class="pill">Armour: ${summary.armour_mapped}</span>
    <span class="pill">Showing ${visibleItems} items in ${filteredGroups.length} filters</span>
  `;

  const main = document.getElementById("main");
  if (filteredGroups.length === 0) {
    main.innerHTML = `<div class="empty">No items match the current search / filter criteria.</div>`;
    return;
  }

  const cardLookup = {};
  let cardSeq = 0;

  main.innerHTML = filteredGroups.map(g => {
    const prevHtml = g.preview
      ? `<div class="prev-box"><img src="${esc(g.preview)}" alt="${esc(g.filter)}" loading="lazy"></div>`
      : `<div class="prev-box" style="color:#556070;font-size:11px;">No prev</div>`;

    const cards = g.items.map(it => {
      const cid = `c${cardSeq++}`;
      cardLookup[cid] = { item: it, sg: it.sg || g.slotGroup };
      const badgeCls = it.stance === "2H" ? "b-2h" : (it.stance === "1H" ? "b-1h" : (it.stance === "ATT" ? "b-att" : "b-src"));
      const imgHtml = it.img
        ? `<img src="${esc(it.img)}" alt="" loading="lazy">`
        : `<span style="color:#6b7688;font-size:11px;">?</span>`;
      const tooltip = (it.desc ? `${it.name}\n\n${it.desc}` : it.name) + "\n\n(Click to move to another compatible LOBOT category)";
      const issueUrl = buildIssueUrl(state.mod, g.filter, it);
      return `
        <div class="item-card ${it.isEdited ? "is-edited" : ""}" data-cid="${cid}" title="${esc(tooltip)}">
          <div class="thumb-box">${imgHtml}</div>
          <div class="item-info">
            <div class="item-name">#${it.id} ${esc(it.name)}</div>
            <div class="item-badges">
              <span class="b ${badgeCls}">${esc(it.stance)}</span>
              ${it.isEdited ? `<span class="b b-edit">EDITED</span>` : `<span class="b b-src">${esc(it.src)}</span>`}
              <span class="edit-hint">Edit</span>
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

  main.querySelectorAll(".item-card").forEach(cardEl => {
    cardEl.addEventListener("click", ev => {
      if (ev.target.closest(".report-link")) return;
      const rec = cardLookup[cardEl.dataset.cid];
      if (rec) openItemEditorModal(rec.item, rec.sg);
    });
  });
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
  loadEditsFromStorage();
  parseHash();

  const [mResp, cResp] = await Promise.all([
    fetch("data/manifest.json"),
    fetch("data/filters_catalog.json")
  ]);
  manifest = await mResp.json();
  catalog = await cResp.json();

  for (const cf of catalog.filters) {
    catalogByName[cf.filter] = cf;
    if (!catalogBySlotGroup[cf.slotGroup]) catalogBySlotGroup[cf.slotGroup] = [];
    catalogBySlotGroup[cf.slotGroup].push(cf);
  }
  for (const [attSg, fnames] of Object.entries(catalog.attachGroups || {})) {
    catalogBySlotGroup[attSg] = fnames.map(fn => catalogByName[fn]).filter(Boolean);
  }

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

  document.getElementById("btn-download-xml").addEventListener("click", downloadCurrentModXml);
  document.getElementById("btn-download-edited").addEventListener("click", downloadCurrentModXml);
  document.getElementById("btn-view-changes").addEventListener("click", openChangesModal);
  document.getElementById("btn-copy-summary").addEventListener("click", async () => {
    await navigator.clipboard.writeText(buildChangeSummaryText(state.mod));
    showToast("Copied change summary to clipboard!");
  });

  const handleReset = () => {
    const cnt = getModChangeCount(state.mod);
    if (cnt === 0) return;
    if (confirm(`Discard all ${cnt} local change(s) in ${state.mod} and restore the original repository Filters.xml?`)) {
      resetModEdits(state.mod);
    }
  };
  document.getElementById("btn-reset-header").addEventListener("click", handleReset);
  document.getElementById("btn-reset-banner").addEventListener("click", handleReset);

  const importInp = document.getElementById("file-import-xml");
  importInp.addEventListener("change", async () => {
    if (importInp.files && importInp.files[0]) {
      await importLocalFiltersXml(importInp.files[0]);
      importInp.value = "";
    }
  });

  // Close modal on backdrop click or Escape
  const modalRoot = document.getElementById("modal-root");
  modalRoot.addEventListener("click", ev => {
    if (ev.target === modalRoot) closeModal();
  });
  document.addEventListener("keydown", ev => {
    if (ev.key === "Escape" && !modalRoot.classList.contains("hidden")) closeModal();
  });

  // Prompt user before closing/leaving browser tab if any unexported changes exist
  window.addEventListener("beforeunload", ev => {
    if (hasAnyUnexportedEdits()) {
      ev.preventDefault();
      ev.returnValue = "";
    }
  });

  await loadAndRenderMod();
}

init();
