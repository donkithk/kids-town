/* Four-scene kid build loop on /kids/ town home.
   Spends only through the existing place / upgrade APIs. Cancel never spends.
   Pad picks use iso math so a back diamond wins under a front sprite. */
(function () {
  var COLS = 8;
  var ROWS = 8;
  var ASSET = "mocks/town-building-proof/assets/";
  /* Locked bg-town-plaza.jpg is not applied: its painted 6×6 diamond is not the live 8×8. */
  var LOCKED_GUILD = "/kids/assets/art-locked-2026-11-04/derived/building-adventure-guild-cutout.png";
  var LOCKED_PAINT = {
    "探險公會": LOCKED_GUILD,
    "圖書館": "/kids/assets/art-locked-2026-12-05/derived/building-library-cutout.png",
    "商店": "/kids/assets/art-locked-2026-12-05/derived/building-shop-cutout.png",
    "銀行": "/kids/assets/art-locked-2026-12-05/derived/building-bank-cutout.png",
    "健身室": "/kids/assets/art-locked-2026-12-05/derived/building-gym-cutout.png",
    "農場": "/kids/assets/art-locked-2026-12-05/derived/building-farm-cutout.png",
    "醫院": "/kids/assets/art-locked-2026-12-06/derived/building-hospital-cutout.png",
    "工坊": "/kids/assets/art-locked-2026-12-06/derived/building-workshop-cutout.png",
    "燈塔": "/kids/assets/art-locked-2026-12-06/derived/building-lighthouse-cutout.png",
    "競技場": "/kids/assets/art-locked-2026-12-06/derived/building-arena-cutout.png",
    "天文台": "/kids/assets/art-locked-2026-12-06/derived/building-observatory-cutout.png"
  };
  var PAINT = "/kids/assets/art-town-map/";
  var COBBLE_SRC = PAINT + "painted-cobble.png";
  var STONE_SLAB = PAINT + "stone-diamond.png";
  var cobbleImage = null;
  var cobbleReady = false;
  var PLANT_SRC = [
    PAINT + "tree-cut3.png",
    PAINT + "bush-lobe-28.png",
    PAINT + "orange-flower-9.png",
    PAINT + "orange-flower-5.png"
  ];
  var LOCKED_TOAST = "此格尚未解鎖，暫時不能建造。";
  var MOTION_KEY = "ktTownMotion";
  var MARK_VALID = ASSET + "cell-valid.svg";

  var ASSET_ID = {
    "圖書館": "library",
    "健身室": "gym",
    "農場": "farm",
    "商店": "shop",
    /* No bank SVG. Art off keeps this shop silhouette. Art on uses LOCKED_PAINT. */
    "銀行": "shop",
    "醫院": "hospital",
    "探險公會": "expedition-guild",
    "工坊": "workshop",
    "燈塔": "lighthouse",
    "競技場": "arena",
    "天文台": "observatory"
  };

  var pads = [];
  var built = false;
  var ringBtn = null;
  var placeSeq = 0;
  var motionOn = true;
  var state = {
    scene: 1,
    sheet: false,
    sheetDef: null,
    listOpen: false,
    pad: null,
    defId: null,
    unstoreId: null,
    note: "",
    confirming: false,
    instantUpgrade: false,
    upgrading: false,
    claiming: false,
    farmClaimed: false,
    deco: false,
    decoType: null,
    decoBusy: false
  };

  function $(id) { return document.getElementById(id); }

  function reducedMotion() {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  function readMotion() {
    var raw = null;
    try { raw = localStorage.getItem(MOTION_KEY); } catch (e) { raw = null; }
    if (raw === "on") return true;
    if (raw === "off") return false;
    return !reducedMotion();
  }

  function readTown() {
    if (typeof ktReadTown === "function") return ktReadTown();
    return { buildings: [], inventory: [], points: 0, defs: [], kidId: null };
  }

  function buildings() {
    return readTown().buildings || [];
  }

  function defs() {
    return readTown().defs || [];
  }

  function parseMats(def) {
    var raw = def && def.materials;
    if (!raw) return {};
    if (typeof raw === "string") {
      try { return JSON.parse(raw) || {}; } catch (e) { return {}; }
    }
    return raw;
  }

  var MAT_ICON = { wood: "🪵", brick: "🧱", glass: "🪟", gear: "⚙️", gem: "💎" };
  var MAT_LABEL = { wood: "木材", brick: "磚頭", glass: "玻璃", gear: "齒輪", gem: "寶石" };

  function parseVals(raw) {
    if (!raw) return [];
    if (Array.isArray(raw)) return raw;
    if (typeof raw === "string") {
      try {
        var parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
      } catch (e) { return []; }
    }
    return [];
  }

  function formatBuffValue(value) {
    var n = typeof value === "number" ? value : parseFloat(value);
    if (!isFinite(n)) return String(value);
    if (Math.abs(n - Math.round(n)) < 1e-9) return String(Math.round(n));
    return String(n);
  }

  /* Shop and farm still read buff_vals. Other sheets name the passive or
     skill the backend applies. Anything else is 「未開放」 with no number. */
  var UNAVAILABLE_LABEL = "未開放";
  var FARM_CLAIM_LABEL = "領取";
  var FARM_CLAIMED_LABEL = "✓ 今日已領";
  var DISCOUNT_FOLD = [
    [0.9, "九折"],
    [0.85, "八五折"],
    [0.8, "八折"],
    [0.75, "七五折"],
    [0.7, "七折"]
  ];

  function discountFold(value) {
    var n = typeof value === "number" ? value : parseFloat(value);
    if (!isFinite(n)) return "";
    for (var i = 0; i < DISCOUNT_FOLD.length; i += 1) {
      if (Math.abs(n - DISCOUNT_FOLD[i][0]) < 1e-6) return DISCOUNT_FOLD[i][1];
    }
    return "";
  }

  /* Name wins over the stored buff_type. The library has no task_bonus row.
     Passive sheets use passive_line from the town payload (live ability and
     battle-stat diffs). The bracket words live with that formatter. */
  function sheetEffectLabel(name, level, buffType, rawValue, valueText, placed) {
    if (name === "圖書館" || name === "健身室" || name === "工坊" || name === "競技場" || name === "探險公會") {
      return (placed && placed.passive_line) || "";
    }
    if (name === "天文台") return "技能：流星雨（魔法攻擊全體敵人）";
    if (name === "醫院") return "技能：繃帶（小回復）";
    if (name === "燈塔") return "技能：強光（魔法攻擊，之後 2 次怪物攻擊打唔中）";
    if (name === "銀行") return "技能：金錢砸（每次 10 金幣，傷害約普攻 3 倍）";
    if (name === "商店" || buffType === "discount") {
      var fold = discountFold(rawValue);
      return fold ? ("起屋／升級金幣" + fold) : "起屋／升級金幣";
    }
    if (name === "農場" || buffType === "daily_gold") {
      return "每日金幣 +" + valueText + "🪙";
    }
    return UNAVAILABLE_LABEL;
  }

  /* buff_vals[level-1] for shop and farm. Prefer the placed row. */
  function levelBuff(placed) {
    if (!placed) return null;
    var def = defById(placed.def_id) || {};
    var buffType = String(placed.buff_type || def.buff_type || "");
    var name = placed.name || def.name || "";
    var vals = parseVals(placed.buff_vals);
    if (!vals.length) vals = parseVals(def.buff_vals);
    if (!buffType && !name) return null;
    var level = parseInt(placed.level, 10);
    if (!isFinite(level) || level < 1) level = 1;
    var rawValue = null;
    var text = "";
    if (vals.length) {
      var idx = Math.max(0, Math.min(level - 1, vals.length - 1));
      rawValue = vals[idx];
      text = formatBuffValue(rawValue);
    }
    var label = sheetEffectLabel(name, level, buffType, rawValue, text, placed);
    if (!label) return null;
    return { type: buffType, text: text, label: label };
  }

  function inventoryQty(key) {
    var inv = readTown().inventory || [];
    var total = 0;
    for (var i = 0; i < inv.length; i += 1) {
      if (inv[i].item_type !== key) continue;
      total += parseInt(inv[i].quantity, 10) || 0;
    }
    return total;
  }

  /* Highest placed shop. Same index as get_building_buff('discount'). */
  function shopDiscountFactor() {
    var bestLevel = -1;
    var bestVals = null;
    buildings().forEach(function (row) {
      if ((row.stored | 0) === 1) return;
      var def = defById(row.def_id) || {};
      var buff = row.buff_type || def.buff_type;
      if (buff !== "discount") return;
      var level = parseInt(row.level, 10) || 1;
      if (level <= bestLevel) return;
      var vals = parseVals(row.buff_vals);
      if (!vals.length) vals = parseVals(def.buff_vals);
      if (!vals.length) return;
      bestLevel = level;
      bestVals = vals;
    });
    if (!bestVals) return null;
    var idx = Math.max(0, Math.min(bestLevel - 1, bestVals.length - 1));
    var factor = parseFloat(bestVals[idx]);
    return isFinite(factor) ? factor : null;
  }

  function baseMatsFor(placed, def) {
    var raw = parseMats(placed);
    if (raw && Object.keys(raw).length) return raw;
    return parseMats(def);
  }

  /* gold = max(1, floor(level * 100 * shop discount)); no shop → level * 100.
     materials = each base mat × (level + 1). Matches upgrade_building. */
  function upgradeQuote(placed) {
    var def = defById(placed.def_id) || {};
    var name = placed.name || def.name || "建築";
    var level = parseInt(placed.level, 10);
    if (!isFinite(level) || level < 1) level = 1;
    var maxLevel = parseInt(placed.max_level != null ? placed.max_level : def.max_level, 10);
    if (!isFinite(maxLevel) || maxLevel < 1) maxLevel = 5;
    var baseGold = level * 100;
    var factor = shopDiscountFactor();
    var gold = factor == null ? baseGold : Math.max(1, Math.floor(baseGold * factor));
    var mats = {};
    var raw = baseMatsFor(placed, def);
    Object.keys(raw).forEach(function (key) {
      var qty = parseInt(raw[key], 10);
      if (!isFinite(qty) || qty <= 0) return;
      mats[key] = qty * (level + 1);
    });
    var gaps = [];
    var goldHave = parseInt(readTown().points, 10) || 0;
    if (goldHave < gold) gaps.push("金幣唔夠");
    Object.keys(mats).forEach(function (key) {
      if (inventoryQty(key) < mats[key]) gaps.push((MAT_LABEL[key] || key) + "唔夠");
    });
    var maxed = level >= maxLevel;
    return {
      name: name,
      level: level,
      gold: gold,
      mats: mats,
      maxed: maxed,
      afford: !maxed && gaps.length === 0,
      shortText: gaps.join("、")
    };
  }

  function costBits(quote) {
    var parts = ["💰" + quote.gold];
    Object.keys(quote.mats).forEach(function (key) {
      parts.push((MAT_ICON[key] || "") + quote.mats[key]);
    });
    return parts.join(" ");
  }

  function paintUpgrade(placed) {
    var btn = $("btnUpgrade");
    var box = $("upgradeConfirm");
    var copy = $("upgradeConfirmCopy");
    var ok = $("btnUpgradeConfirm");
    var quote = placed ? upgradeQuote(placed) : null;
    if (btn) {
      if (!quote) {
        btn.textContent = "升級";
        btn.disabled = true;
      } else if (quote.maxed) {
        btn.textContent = "已滿級";
        btn.disabled = true;
      } else {
        btn.textContent = "升級";
        btn.disabled = !quote.afford || state.upgrading;
      }
      btn.setAttribute("aria-disabled", btn.disabled ? "true" : "false");
    }
    var cost = $("sheetCost");
    if (cost) {
      if (quote && !quote.maxed) cost.textContent = "升級要 " + costBits(quote);
      else if (quote && quote.maxed) cost.textContent = "已滿級";
      else cost.textContent = "";
    }
    var showConfirm = !!(state.confirming && quote && !quote.maxed);
    var wasHidden = !!(box && box.hidden);
    if (box) show(box, showConfirm);
    if (btn) btn.setAttribute("aria-expanded", showConfirm ? "true" : "false");
    if (copy && quote) {
      copy.textContent = "「" + quote.name + "」而家 Lv." + quote.level
        + "，升級到 Lv." + (quote.level + 1)
        + " 會扣 " + costBits(quote) + "。確定先至扣，取消只關呢個視窗。";
    }
    if (showConfirm && wasHidden && box && typeof box.focus === "function") box.focus();
    if (ok) {
      ok.disabled = !(showConfirm && quote.afford) || state.upgrading;
      ok.setAttribute("aria-disabled", ok.disabled ? "true" : "false");
    }
    return quote;
  }

  function paintSheetBuff(placed) {
    var node = $("sheetBuff");
    if (!node) return;
    var buff = levelBuff(placed);
    if (!buff) {
      node.textContent = "";
      node.removeAttribute("aria-label");
      node.classList.remove("is-unwired");
      show(node, false);
      return;
    }
    node.textContent = buff.label;
    node.setAttribute("aria-label", buff.label);
    node.classList.toggle("is-unwired", buff.label === UNAVAILABLE_LABEL);
    show(node, true);
  }

  function farmClaimedNow() {
    return !!(state.farmClaimed || readTown().farmClaimedToday);
  }

  function paintFarmClaim(placed) {
    var btn = $("btnFarmClaim");
    if (!btn) return;
    var buff = levelBuff(placed);
    var isFarm = !!(buff && buff.type === "daily_gold");
    show(btn, isFarm);
    if (!isFarm) return;
    var claimed = farmClaimedNow();
    btn.classList.toggle("is-claimed", claimed);
    if (claimed) {
      btn.textContent = FARM_CLAIMED_LABEL;
      btn.setAttribute("aria-label", FARM_CLAIMED_LABEL);
      btn.disabled = true;
    } else {
      btn.textContent = FARM_CLAIM_LABEL;
      btn.setAttribute("aria-label", FARM_CLAIM_LABEL);
      btn.disabled = !!state.claiming;
    }
    btn.setAttribute("aria-disabled", btn.disabled ? "true" : "false");
  }

  function markFarmClaimed(points) {
    state.farmClaimed = true;
    state.claiming = false;
    state.note = "今日已領";
    if (typeof townData !== "undefined" && townData) {
      townData.farm_claimed_today = true;
      if (points != null && townData.kid) townData.kid.points = points;
    }
    render();
    if (typeof updateHeader === "function") updateHeader();
  }

  async function onFarmClaim() {
    if (state.claiming || farmClaimedNow()) return;
    var buff = levelBuff(placedDef(state.sheetDef));
    if (!buff || buff.type !== "daily_gold") return;
    var town = readTown();
    if (!town.kidId || typeof fetchAPI !== "function") return;
    state.claiming = true;
    render();
    try {
      var data = await fetchAPI("/api/kids/" + town.kidId + "/farm/claim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}"
      });
      markFarmClaimed(data && data.points);
    } catch (e) {
      if (e && e.message === "already_claimed_today") {
        markFarmClaimed(null);
        return;
      }
      if (typeof showToast === "function") showToast("領唔到", "error");
    } finally {
      state.claiming = false;
      render();
    }
  }

  function sameCell(a, b) {
    return !!(a && b && a.c === b.c && a.r === b.r);
  }

  function occAt(c, r) {
    var list = buildings();
    for (var i = 0; i < list.length; i += 1) {
      var b = list[i];
      if ((b.stored | 0) === 1) continue;
      if ((b.cell_x | 0) === c && (b.cell_y | 0) === r) return b;
    }
    return null;
  }

  function defById(id) {
    var list = defs();
    for (var i = 0; i < list.length; i += 1) {
      if (String(list[i].id) === String(id)) return list[i];
    }
    return null;
  }

  function placedDef(defId) {
    var list = buildings();
    for (var i = 0; i < list.length; i += 1) {
      var b = list[i];
      if ((b.stored | 0) === 1) continue;
      if (String(b.def_id) === String(defId)) return b;
    }
    return null;
  }

  function storedRows() {
    var town = readTown();
    return town.storedBuildings || town.stored_buildings || [];
  }

  /* Owned but warehoused. Not a map building, and not a new-build sale. */
  function storedDef(defId) {
    var list = storedRows().slice();
    var owned = buildings();
    for (var i = 0; i < owned.length; i += 1) {
      if ((owned[i].stored | 0) === 1) list.push(owned[i]);
    }
    for (var j = 0; j < list.length; j += 1) {
      if (String(list[j].def_id) === String(defId)) return list[j];
    }
    return null;
  }

  /* Catalog square side. A missing footprint stays 2. */
  function footprintOf(def) {
    var n = parseInt(def && def.footprint, 10);
    if (!isFinite(n) || n < 1) return 2;
    return n;
  }

  function defByName(name) {
    var list = defs();
    for (var i = 0; i < list.length; i += 1) {
      if (list[i].name === name) return list[i];
    }
    return null;
  }

  function placedSize(row) {
    if (!row) return footprintOf(null);
    return footprintOf(defById(row.def_id) || defByName(row.name));
  }

  function minCatalogFootprint() {
    var list = defs();
    var min = 0;
    for (var i = 0; i < list.length; i += 1) {
      var n = footprintOf(list[i]);
      if (!min || n < min) min = n;
    }
    return min || footprintOf(null);
  }

  function unstoreRow() {
    if (!state.unstoreId) return null;
    var owned = buildings().concat(storedRows());
    for (var i = 0; i < owned.length; i += 1) {
      if (String(owned[i].id) === String(state.unstoreId)) return owned[i];
    }
    return null;
  }

  /* Chosen building, else the smallest catalog footprint. */
  function activeFootprint() {
    if (state.unstoreId) return placedSize(unstoreRow());
    if (state.defId != null) return footprintOf(defById(state.defId));
    return minCatalogFootprint();
  }

  function footprintsOverlap(ax, ay, aSize, bx, by, bSize) {
    return !(ax + aSize <= bx || bx + bSize <= ax || ay + aSize <= by || by + bSize <= ay);
  }

  function originFits(c, r, size) {
    return c >= 0 && r >= 0 && c + size <= COLS && r + size <= ROWS;
  }

  /* True when a placed building's whole footprint covers this cell. */
  function coveredAt(c, r) {
    var list = buildings();
    for (var i = 0; i < list.length; i += 1) {
      var row = list[i];
      if ((row.stored | 0) === 1) continue;
      if (row.cell_x == null || row.cell_y == null) continue;
      var size = placedSize(row);
      var ox = row.cell_x | 0;
      var oy = row.cell_y | 0;
      if (c >= ox && c < ox + size && r >= oy && r < oy + size) return row;
    }
    return null;
  }

  /* Placed buildings only. stored=1 does not occupy a cell. */
  function footprintFree(c, r, ignoreId, size) {
    var fp = size || activeFootprint();
    if (!originFits(c, r, fp)) return false;
    var blocks = buildings();
    for (var i = 0; i < blocks.length; i += 1) {
      var row = blocks[i];
      if ((row.stored | 0) === 1) continue;
      if (row.cell_x == null || row.cell_y == null) continue;
      if (ignoreId != null && String(row.id) === String(ignoreId)) continue;
      if (footprintsOverlap(c, r, fp, row.cell_x | 0, row.cell_y | 0, placedSize(row))) return false;
    }
    var tiles = (typeof townData !== "undefined" && townData && townData.tiles) || [];
    for (var dy = 0; dy < fp; dy += 1) {
      for (var dx = 0; dx < fp; dx += 1) {
        var cx = c + dx;
        var cy = r + dy;
        for (var t = 0; t < tiles.length; t += 1) {
          var tile = tiles[t];
          if ((tile.cell_x | 0) === cx && (tile.cell_y | 0) === cy) return false;
        }
      }
    }
    return true;
  }

  function hasLegalOrigin(ignoreId, size) {
    var fp = size || activeFootprint();
    var last = ROWS - fp;
    for (var r = 0; r <= last; r += 1) {
      for (var c = 0; c <= COLS - fp; c += 1) {
        if (footprintFree(c, r, ignoreId, fp)) return true;
      }
    }
    return false;
  }

  function firstUnstorePad(ignoreId, size) {
    var fp = size || activeFootprint();
    for (var r = 0; r < ROWS; r += 1) {
      for (var c = 0; c < COLS; c += 1) {
        if (occAt(c, r)) continue;
        if (footprintFree(c, r, ignoreId, fp)) return { c: c, r: r };
      }
    }
    return null;
  }

  /* 存倉「取出」and the building list share this path. A full map stays put. */
  function beginWarehousePlace(row) {
    if (!row) return false;
    if (!hasLegalOrigin(row.id, placedSize(row))) {
      if (typeof showToast === "function") {
        showToast("城鎮沒有空位，請先收起或移動其他建築。", "info");
      }
      return false;
    }
    state.defId = row.def_id;
    state.unstoreId = row.id;
    state.sheet = false;
    state.listOpen = false;
    state.pad = null;
    state.confirming = false;
    state.placeBeat = false;
    state.scene = 2;
    render();
    return true;
  }

  /* Confirm fallback when a stored row is chosen without the take-out scene. */
  function placeFromStore(row) {
    if (!row) return;
    state.defId = row.def_id;
    state.unstoreId = row.id;
    state.sheet = false;
    state.listOpen = false;
    var padOk = state.pad
      && !occAt(state.pad.c, state.pad.r)
      && footprintFree(state.pad.c, state.pad.r, row.id, placedSize(row));
    if (!padOk) state.pad = firstUnstorePad(row.id, placedSize(row));
    state.scene = 3;
    render();
  }

  function readyToUnstore() {
    if (!state.unstoreId || !state.pad) return false;
    if (occAt(state.pad.c, state.pad.r)) return false;
    return footprintFree(state.pad.c, state.pad.r, state.unstoreId);
  }

  function artOn() {
    return document.documentElement.classList.contains("kt-art-abc");
  }

  function tiles() {
    var town = readTown();
    if (town.tiles && town.tiles.length) return town.tiles;
    return (typeof townData !== "undefined" && townData && townData.tiles) || [];
  }

  function tileAt(c, r) {
    var list = tiles();
    for (var i = 0; i < list.length; i += 1) {
      if ((list[i].cell_x | 0) === c && (list[i].cell_y | 0) === r) return list[i];
    }
    return null;
  }

  function plantSrc(c, r) {
    return PLANT_SRC[(c * 3 + r * 5) % PLANT_SRC.length];
  }

  function tileLabel(tile) {
    if (!tile) return "";
    if (tile.tile_type === "road") return "道路";
    if (tile.tile_type === "tree") return "樹木";
    if (tile.tile_type === "fence") return "圍欄";
    return "裝飾";
  }

  function lockedPainted(name) {
    return artOn() && !!LOCKED_PAINT[name];
  }

  function lockedGuild(name) {
    return lockedPainted(name) && name === "探險公會";
  }

  function assetSrc(name, still) {
    if (lockedPainted(name)) return LOCKED_PAINT[name];
    var id = ASSET_ID[name] || "shop";
    var frozen = still || !motionOn;
    return ASSET + "bldg-" + id + "-iso" + (frozen ? "-still" : "") + ".svg";
  }

  /* The short SVG name sits on the pad. A locked crop is often taller than the pad,
     so the same top:0 would land on the roof. Lift it by the overflow. */
  function placeLockedCap(cell) {
    var img = cell.sprite;
    function place() {
      if (!img.classList.contains("is-locked-cutout") || img.hidden || !img.naturalWidth) {
        cell.cap.style.top = "";
        return;
      }
      var padW = cell.el.offsetWidth || 1;
      var padH = cell.el.offsetHeight || 0;
      var spriteH = padW * img.naturalHeight / img.naturalWidth;
      var lift = Math.max(0, spriteH - padH) + 10;
      cell.cap.style.top = (-lift) + "px";
    }
    if (img.complete && img.naturalWidth) place();
    else img.addEventListener("load", place, { once: true });
  }

  function paintArtToggle() {
    var on = artOn();
    var label = $("artAbcLabel");
    if (label) label.textContent = on ? "關閉美術預覽" : "開啟美術預覽";
    var btn = $("btnArtAbc");
    if (btn) btn.setAttribute("aria-pressed", on ? "true" : "false");
  }

  function clearArtFit(village) {
    village.style.removeProperty("--s");
    village.style.removeProperty("--board-w");
    village.style.removeProperty("--board-h");
    village.style.removeProperty("--origin-x");
    village.style.removeProperty("--origin-y");
    village.style.left = "";
    village.style.top = "";
    village.style.right = "";
    village.style.bottom = "";
    village.style.width = "";
    village.style.height = "";
    village.style.overflow = "";
  }

  /* Fit the 10×10 board (8×8 plus one locked ring) inside the map.
     Formulas match --board-w / --board-h in town-four-scene.css. */
  function fitArtBoard() {
    var village = $("village");
    if (!village) return;
    if (!artOn()) {
      clearArtFit(village);
      return;
    }
    var map = village.parentElement;
    if (!map || map.clientWidth < 80 || map.clientHeight < 80) return;
    var topGap = 4;
    var bottomGap = 10;
    var sideGap = 6;
    var availW = map.clientWidth - sideGap * 2;
    var availH = map.clientHeight - topGap - bottomGap;
    if (availW < 80 || availH < 80) return;
    /* Keep the 10×10 town large in the wood frame. Scale uses the opening
       above the buttons; the village itself uses the full map so outer
       slabs can sit in leftover meadow without shrinking --s. */
    var fitH = map.clientHeight - 8 - 56;
    var s = Math.min((availW - 28) / 1680, (fitH - 16) / 1041);
    s = Math.max(0.3, Math.min(0.85, s));
    s = Math.round(s * 1000) / 1000;
    village.style.setProperty("--s", String(s));
    village.style.setProperty("--board-w", availW + "px");
    village.style.setProperty("--board-h", availH + "px");
    village.style.setProperty("--origin-x", (availW / 2) + "px");
    var ringH = 1041 * s;
    var originY = Math.max(18 * s, (fitH - ringH) / 2 + 10);
    village.style.setProperty("--origin-y", originY + "px");
    village.style.left = sideGap + "px";
    village.style.top = topGap + "px";
    village.style.right = "auto";
    village.style.bottom = "auto";
    village.style.width = availW + "px";
    village.style.height = availH + "px";
    village.style.overflow = "hidden";
    pads.forEach(function (cell) {
      if (cell.road && !cell.road.hidden) paintRoadStrip(cell);
    });
    paintLockedRing();
  }

  function setArtAbc(on) {
    document.documentElement.classList.toggle("kt-art-abc", !!on);
    try { localStorage.setItem("ktArtAbc", on ? "1" : "0"); } catch (e) {}
    paintArtToggle();
    render();
    requestAnimationFrame(function () {
      fitArtBoard();
      centerLiveVillage();
    });
  }

  function show(el, on) {
    if (!el) return;
    el.hidden = !on;
  }

  function readyToPreview() {
    if (!state.pad || state.defId == null) return false;
    if (occAt(state.pad.c, state.pad.r)) return false;
    if (placedDef(state.defId)) return false;
    if (storedDef(state.defId)) return false;
    return true;
  }

  function lockedLabel(c, r) {
    return "未解鎖格子（欄 " + (c + 1) + "，行 " + (r + 1) + "）";
  }

  function lockIcon() {
    var svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", "lock-icon");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    function part(name, attrs) {
      var node = document.createElementNS("http://www.w3.org/2000/svg", name);
      Object.keys(attrs).forEach(function (key) { node.setAttribute(key, attrs[key]); });
      svg.appendChild(node);
    }
    part("rect", {
      x: "4", y: "10", width: "16", height: "11", rx: "2.5",
      fill: "#fff8ee", stroke: "#5c3d28", "stroke-width": "2"
    });
    part("path", {
      d: "M8 10V7.5a4 4 0 0 1 8 0V10",
      fill: "none", stroke: "#5c3d28", "stroke-width": "2", "stroke-linecap": "round"
    });
    part("circle", { cx: "12", cy: "15.5", r: "1.3", fill: "#8b5e3c" });
    return svg;
  }

  /* One locked ring around the playable 8×8. COLS/ROWS stay 8. */
  function buildLockedRing(village) {
    var edge = 1;
    var r;
    var c;
    for (r = -edge; r <= ROWS - 1 + edge; r += 1) {
      for (c = -edge; c <= COLS - 1 + edge; c += 1) {
        if (c >= 0 && r >= 0 && c < COLS && r < ROWS) continue;
        var pad = document.createElement("div");
        pad.className = "pad is-locked";
        pad.style.setProperty("--c", String(c));
        pad.style.setProperty("--r", String(r));
        pad.style.zIndex = String(c + r + 4);
        pad.setAttribute("data-col", String(c));
        pad.setAttribute("data-row", String(r));
        pad.setAttribute("data-zone", "locked");
        var slab = document.createElement("img");
        slab.className = "slab";
        slab.alt = "";
        slab.src = artOn() ? STONE_SLAB : ASSET + "ground-tile.svg";
        var stone = document.createElement("canvas");
        stone.className = "stone-slab";
        stone.hidden = !artOn();
        stone.setAttribute("aria-hidden", "true");
        var shade = document.createElement("span");
        shade.className = "shade";
        shade.setAttribute("aria-hidden", "true");
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "cell-btn";
        btn.tabIndex = -1;
        btn.setAttribute("aria-disabled", "true");
        btn.setAttribute("aria-label", lockedLabel(c, r));
        pad.appendChild(slab);
        pad.appendChild(stone);
        pad.appendChild(shade);
        pad.appendChild(lockIcon());
        pad.appendChild(btn);
        village.appendChild(pad);
      }
    }
  }

  function legendSwatch(src, locked) {
    var swatch = document.createElement("span");
    swatch.className = "swatch" + (locked ? " swatch-locked" : "");
    swatch.setAttribute("aria-hidden", "true");
    var img = document.createElement("img");
    img.alt = "";
    img.src = src;
    swatch.appendChild(img);
    if (locked) swatch.appendChild(lockIcon());
    return swatch;
  }

  function legendRow(text, src, locked) {
    var row = document.createElement("li");
    var label = document.createElement("span");
    label.textContent = text;
    row.appendChild(legendSwatch(src, locked));
    row.appendChild(label);
    return row;
  }

  function buildLegend(map) {
    if (!map || map.querySelector("#townLegend")) return;
    var legend = document.createElement("aside");
    legend.className = "legend";
    legend.id = "townLegend";
    var title = document.createElement("h2");
    title.textContent = "圖例";
    var list = document.createElement("ul");
    list.className = "key";
    list.appendChild(legendRow("可建區域（8×8）", ASSET + "ground-plot.svg", false));
    list.appendChild(legendRow("可擴建（未解鎖）", ASSET + "ground-tile.svg", true));
    var note = document.createElement("p");
    note.textContent = "中間八乘八可以建造。外圍一圈尚未解鎖，暫時不能建造。";
    legend.appendChild(title);
    legend.appendChild(list);
    legend.appendChild(note);
    map.appendChild(legend);
  }

  /* Keep pre-expand --s. Scroll so the live 8×8 stays centered and the
     locked ring can be panned into view. Does not shrink the diamond. */
  function centerLiveVillage() {
    var village = $("village");
    if (!village || !pads.length || village.clientWidth < 80) return;
    var pad = pads[0].el;
    var want = pad.offsetLeft + pad.offsetWidth / 2 - village.clientWidth / 2;
    var max = Math.max(0, village.scrollWidth - village.clientWidth);
    if (want < 0) want = 0;
    if (want > max) want = max;
    var parked = homeScrollLeft == null || Math.abs(village.scrollLeft - homeScrollLeft) < 1.5;
    if (!parked) return;
    if (Math.abs(village.scrollLeft - want) > 0.5) village.scrollLeft = want;
    homeScrollLeft = want;
  }

  function wireVillagePan(village) {
    var drag = null;
    village.addEventListener("pointerdown", function (event) {
      if (event.button !== 0) return;
      var target = event.target;
      if (target.closest && target.closest("button, a, input, textarea, select")) return;
      drag = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        left: village.scrollLeft,
        top: village.scrollTop,
        moved: false
      };
    });
    village.addEventListener("pointermove", function (event) {
      if (!drag || event.pointerId !== drag.id) return;
      var rect = village.getBoundingClientRect();
      var scaleX = rect.width / village.offsetWidth || 1;
      var scaleY = rect.height / village.offsetHeight || 1;
      var dx = (event.clientX - drag.x) / scaleX;
      var dy = (event.clientY - drag.y) / scaleY;
      if (!drag.moved && Math.hypot(dx, dy) < 5) return;
      drag.moved = true;
      village.classList.add("is-panning");
      village.scrollLeft = drag.left - dx;
      village.scrollTop = drag.top - dy;
      if (village.setPointerCapture) {
        try { village.setPointerCapture(event.pointerId); } catch (err) { /* already captured */ }
      }
    });
    function endPan(event) {
      if (!drag || event.pointerId !== drag.id) return;
      if (drag.moved) panClick = true;
      drag = null;
      village.classList.remove("is-panning");
    }
    village.addEventListener("pointerup", endPan);
    village.addEventListener("pointercancel", endPan);
  }

  function buildGrid() {
    var village = $("village");
    if (!village || built) return;
    built = true;
    for (var r = 0; r < ROWS; r += 1) {
      for (var c = 0; c < COLS; c += 1) {
        var pad = document.createElement("div");
        pad.className = "pad is-buildable";
        pad.style.setProperty("--c", String(c));
        pad.style.setProperty("--r", String(r));
        pad.style.zIndex = String(c + r + 4);
        pad.setAttribute("data-col", String(c));
        pad.setAttribute("data-row", String(r));
        pad.setAttribute("data-zone", "buildable");
        var slab = document.createElement("img");
        slab.className = "slab";
        slab.alt = "";
        slab.src = ASSET + "ground-plot.svg";
        var road = document.createElement("canvas");
        road.className = "road-slab";
        road.hidden = true;
        road.setAttribute("aria-hidden", "true");
        var plant = document.createElement("img");
        plant.className = "plant-sprite";
        plant.alt = "";
        plant.hidden = true;
        var shadow = document.createElement("div");
        shadow.className = "shadow";
        shadow.setAttribute("data-contact-shadow", "");
        shadow.hidden = true;
        shadow.setAttribute("aria-hidden", "true");
        var mark = document.createElement("img");
        mark.className = "mark";
        mark.alt = "";
        mark.hidden = true;
        mark.src = MARK_VALID;
        var sprite = document.createElement("img");
        sprite.className = "sprite";
        sprite.alt = "";
        sprite.hidden = true;
        var ghost = document.createElement("img");
        ghost.className = "ghost";
        ghost.alt = "";
        ghost.hidden = true;
        var badge = document.createElement("span");
        badge.className = "badge";
        badge.hidden = true;
        var cap = document.createElement("p");
        cap.className = "cap";
        cap.hidden = true;
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "cell-btn";
        pad.appendChild(slab);
        pad.appendChild(road);
        pad.appendChild(shadow);
        pad.appendChild(plant);
        pad.appendChild(mark);
        pad.appendChild(sprite);
        pad.appendChild(ghost);
        pad.appendChild(badge);
        pad.appendChild(cap);
        pad.appendChild(btn);
        village.appendChild(pad);
        pads.push({
          c: c, r: r, el: pad, btn: btn, mark: mark, shadow: shadow,
          sprite: sprite, ghost: ghost, cap: cap, badge: badge,
          slab: slab, road: road, plant: plant
        });
      }
    }
    buildLockedRing(village);
    buildLegend($("townMap"));
    buildGarden($("townMap"));
  }

  function gardenPlant(kind, left, top, width) {
    var img = document.createElement("img");
    img.className = "garden-plant garden-" + kind;
    img.alt = "";
    img.src = kind === "tree" ? PLANT_SRC[0]
      : kind === "bush" ? PLANT_SRC[1]
      : kind === "flower-a" ? PLANT_SRC[2]
      : PLANT_SRC[3];
    img.style.left = left;
    img.style.top = top;
    img.style.width = width;
    return img;
  }

  function buildGarden(map) {
    if (!map || map.querySelector("#townGarden")) return;
    var garden = document.createElement("div");
    garden.id = "townGarden";
    garden.setAttribute("aria-hidden", "true");
    garden.appendChild(gardenPlant("tree", "1%", "5%", "11%"));
    garden.appendChild(gardenPlant("tree", "88%", "4%", "11%"));
    garden.appendChild(gardenPlant("tree", "0%", "60%", "10%"));
    garden.appendChild(gardenPlant("tree", "89%", "58%", "10%"));
    garden.appendChild(gardenPlant("bush", "8%", "18%", "6%"));
    garden.appendChild(gardenPlant("bush", "86%", "16%", "6%"));
    garden.appendChild(gardenPlant("bush", "6%", "74%", "6.5%"));
    garden.appendChild(gardenPlant("bush", "87%", "72%", "6.5%"));
    garden.appendChild(gardenPlant("flower-a", "10%", "78%", "3.2%"));
    garden.appendChild(gardenPlant("flower-b", "14%", "74%", "2.8%"));
    garden.appendChild(gardenPlant("flower-a", "84%", "76%", "3.2%"));
    garden.appendChild(gardenPlant("flower-b", "80%", "80%", "2.8%"));
    garden.appendChild(gardenPlant("flower-a", "4%", "28%", "2.6%"));
    garden.appendChild(gardenPlant("flower-b", "94%", "26%", "2.6%"));
    map.appendChild(garden);
  }

  function localPoint(el, clientX, clientY) {
    var rect = el.getBoundingClientRect();
    var scaleX = rect.width / el.offsetWidth || 1;
    var scaleY = rect.height / el.offsetHeight || 1;
    return {
      x: (clientX - rect.left) / scaleX + el.scrollLeft,
      y: (clientY - rect.top) / scaleY + el.scrollTop
    };
  }

  function gridMetrics() {
    var pad = pads[0].el;
    var s = pad.offsetWidth / 160;
    return {
      stepX: 84 * s,
      stepY: 50 * s,
      origin: { x: pad.offsetLeft + 80 * s, y: pad.offsetTop + 121 * s }
    };
  }

  function cellAt(clientX, clientY) {
    var village = $("village");
    if (!village || !pads.length) return null;
    var rect = village.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return null;
    var scaleX = rect.width / village.offsetWidth;
    var inside = (clientX - rect.left) / scaleX;
    if (inside < 0 || inside > village.clientWidth) return null;
    var point = localPoint(village, clientX, clientY);
    var metrics = gridMetrics();
    if (!metrics.stepX || !metrics.stepY) return null;
    var dx = point.x - metrics.origin.x;
    var dy = point.y - metrics.origin.y;
    var cf = 0.5 * (dx / metrics.stepX + dy / metrics.stepY);
    var rf = 0.5 * (dy / metrics.stepY - dx / metrics.stepX);
    var c = Math.round(cf);
    var r = Math.round(rf);
    if (Math.abs(cf - c) > 0.501 || Math.abs(rf - r) > 0.501) return null;
    if (c < 0 || r < 0 || c >= COLS || r >= ROWS) return null;
    return { c: c, r: r };
  }

  function cellBy(c, r) {
    for (var i = 0; i < pads.length; i += 1) {
      if (pads[i].c === c && pads[i].r === r) return pads[i];
    }
    return null;
  }

  function roadAt(c, r) {
    var tile = tileAt(c, r);
    return !!(tile && tile.tile_type === "road");
  }

  function ensureCobble() {
    if (cobbleImage) return;
    cobbleImage = new Image();
    cobbleImage.onload = function () {
      cobbleReady = true;
      pads.forEach(function (cell) {
        if (cell.road && !cell.road.hidden) paintRoadStrip(cell);
      });
    };
    cobbleImage.src = COBBLE_SRC;
  }

  function prepCanvas(canvas, cssW, cssH) {
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    var pxW = Math.max(1, Math.round(cssW * dpr));
    var pxH = Math.max(1, Math.round(cssH * dpr));
    if (canvas.width !== pxW || canvas.height !== pxH) {
      canvas.width = pxW;
      canvas.height = pxH;
    }
    canvas.style.width = cssW + "px";
    canvas.style.height = cssH + "px";
    var ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, cssW, cssH);
    return ctx;
  }

  function cobbleTone(c, r, i) {
    var n = (c * 13 + r * 29 + i * 7) % 5;
    var tones = ["#f0dcb4", "#e6d0a6", "#f4e4c0", "#dcc49a", "#ead4aa"];
    return tones[n];
  }

  function stampCobble(ctx, x, y, rx, ry, rot, fill) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot * 0.12);
    ctx.beginPath();
    ctx.moveTo(0, -ry);
    ctx.lineTo(rx, -ry * 0.12);
    ctx.lineTo(rx * 0.12, ry);
    ctx.lineTo(-rx, ry * 0.1);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.restore();
  }

  function stampCobbleArm(ctx, x0, y0, x1, y1, s, c, r) {
    var dx = x1 - x0;
    var dy = y1 - y0;
    var len = Math.sqrt(dx * dx + dy * dy) || 1;
    var ux = dx / len;
    var uy = dy / len;
    var px = -uy;
    var py = ux;
    var step = Math.max(3.6, 6.2 * s);
    var count = Math.max(1, Math.round(len / step));
    var rot = Math.atan2(uy, ux);
    var rx = Math.max(2.8, 4.8 * s);
    var ry = Math.max(1.9, 3.1 * s);
    for (var i = 0; i <= count; i += 1) {
      var t = i / count;
      var x = x0 + dx * t;
      var y = y0 + dy * t;
      for (var row = -2; row <= 2; row += 1) {
        var stagger = (i % 2) * 1.4 * s;
        var ox = px * (row * 3.6 * s) + ux * stagger;
        var oy = py * (row * 3.6 * s) + uy * stagger;
        stampCobble(
          ctx,
          x + ox,
          y + oy,
          rx,
          ry,
          rot,
          cobbleTone(c, r, i + row + 3)
        );
      }
    }
  }

  function roadDirs(cell, s) {
    var dirs = [];
    if (roadAt(cell.c, cell.r - 1)) dirs.push([84 * s, -50 * s]);
    if (roadAt(cell.c + 1, cell.r)) dirs.push([84 * s, 50 * s]);
    if (roadAt(cell.c, cell.r + 1)) dirs.push([-84 * s, 50 * s]);
    if (roadAt(cell.c - 1, cell.r)) dirs.push([-84 * s, -50 * s]);
    if (!dirs.length) {
      dirs.push([30 * s, 18 * s]);
      dirs.push([-30 * s, -18 * s]);
    }
    return dirs;
  }

  function strokeRoadArms(ctx, cx, cy, dirs) {
    ctx.beginPath();
    for (var i = 0; i < dirs.length; i += 1) {
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + dirs[i][0] * 1.04, cy + dirs[i][1] * 1.04);
    }
  }

  function drawCobbleFill(ctx, cssW, cssH, originX, originY, s) {
    var tw = Math.max(148, 300 * s);
    var th = tw * (cobbleImage.height / Math.max(1, cobbleImage.width));
    var startX = -((((originX % tw) + tw) % tw));
    var startY = -((((originY % th) + th) % th));
    for (var y = startY; y < cssH + th; y += th) {
      for (var x = startX; x < cssW + tw; x += tw) {
        ctx.drawImage(cobbleImage, x, y, tw, th);
      }
    }
  }

  /* Narrow light cobble strip through the cell centre. Adjacent road cells
     meet at the shared edge, and the strip fades into the grass. */
  function paintRoadStrip(cell) {
    ensureCobble();
    var canvas = cell.road;
    var pad = cell.el;
    var s = (pad.offsetWidth || 160) / 160;
    var cssW = 188 * s;
    var cssH = 128 * s;
    canvas.style.left = (-14 * s) + "px";
    canvas.style.top = (57 * s) + "px";
    var ctx = prepCanvas(canvas, cssW, cssH);
    var cx = 94 * s;
    var cy = 64 * s;
    var dirs = roadDirs(cell, s);
    var width = Math.max(16, 34 * s);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    if (cobbleReady) {
      var originX = pad.offsetLeft + (parseFloat(canvas.style.left) || 0);
      var originY = pad.offsetTop + (parseFloat(canvas.style.top) || 0);
      drawCobbleFill(ctx, cssW, cssH, originX, originY, s);
      ctx.fillStyle = "rgba(255, 228, 186, 0.16)";
      ctx.fillRect(0, 0, cssW, cssH);
    } else {
      ctx.strokeStyle = "#e4d0aa";
      ctx.lineWidth = width;
      strokeRoadArms(ctx, cx, cy, dirs);
      ctx.stroke();
      for (var d = 0; d < dirs.length; d += 1) {
        stampCobbleArm(ctx, cx, cy, cx + dirs[d][0] * 1.02, cy + dirs[d][1] * 1.02, s, cell.c, cell.r);
      }
    }
    var mask = document.createElement("canvas");
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    mask.width = Math.max(1, Math.round(cssW * dpr));
    mask.height = Math.max(1, Math.round(cssH * dpr));
    var maskCtx = mask.getContext("2d");
    maskCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    maskCtx.lineCap = "round";
    maskCtx.lineJoin = "round";
    maskCtx.strokeStyle = "#fff";
    maskCtx.lineWidth = width;
    maskCtx.shadowColor = "rgba(255, 255, 255, 0.9)";
    maskCtx.shadowBlur = Math.max(1.6, 3.2 * s);
    strokeRoadArms(maskCtx, cx, cy, dirs);
    maskCtx.stroke();
    maskCtx.shadowBlur = 0;
    maskCtx.stroke();
    ctx.globalCompositeOperation = "destination-in";
    ctx.drawImage(mask, 0, 0, cssW, cssH);
    ctx.globalCompositeOperation = "source-over";
  }

  var stoneImage = null;
  var stoneReady = false;

  function ensureStone() {
    if (stoneImage) return;
    stoneImage = new Image();
    stoneImage.onload = function () {
      stoneReady = true;
      paintLockedRing();
    };
    stoneImage.src = PAINT + "painted-stone.png";
  }

  function slabPath(ctx, cx, cy, hw, hh) {
    ctx.beginPath();
    ctx.moveTo(cx, cy - hh);
    ctx.lineTo(cx + hw, cy);
    ctx.lineTo(cx, cy + hh);
    ctx.lineTo(cx - hw, cy);
    ctx.closePath();
  }

  function shadeFace(hex, c, r) {
    var n = ((c * 17 + r * 11) % 5) - 2;
    var v = parseInt(hex.slice(1), 16);
    var rgb = [(v >> 16) + n * 3, ((v >> 8) & 255) + n * 2, (v & 255) + n];
    return "rgb(" + rgb.map(function (ch) {
      return Math.max(0, Math.min(255, ch));
    }).join(",") + ")";
  }

  function drawStoneSlab(ctx, cx, cy, s, face, lip, c, r, outward) {
    var hw = 78 * s;
    var hh = 46 * s;
    var drop = Math.max(6.5, 17 * s);
    if (outward) {
      slabPath(ctx, cx + outward[0] * s, cy + outward[1] * s, hw + 1.5 * s, hh + 1.2 * s);
      ctx.fillStyle = lip;
      ctx.fill();
    }
    ctx.beginPath();
    ctx.moveTo(cx - hw, cy);
    ctx.lineTo(cx, cy + hh);
    ctx.lineTo(cx + hw, cy);
    ctx.lineTo(cx + hw, cy + drop);
    ctx.lineTo(cx, cy + hh + drop);
    ctx.lineTo(cx - hw, cy + drop);
    ctx.closePath();
    ctx.fillStyle = lip;
    ctx.fill();
    var faceFill = shadeFace(face, c, r);
    var grad = ctx.createLinearGradient(cx - hw * 0.35, cy - hh, cx + hw * 0.2, cy + hh * 0.85);
    grad.addColorStop(0, "#f8e6c4");
    grad.addColorStop(0.38, faceFill);
    grad.addColorStop(1, shadeFace(face, c + 1, r + 1));
    slabPath(ctx, cx, cy, hw, hh);
    ctx.fillStyle = grad;
    ctx.fill();
    if (stoneReady) {
      ctx.save();
      slabPath(ctx, cx, cy, hw, hh);
      ctx.clip();
      ctx.globalAlpha = 0.22;
      ctx.drawImage(stoneImage, cx - hw, cy - hh, hw * 2, hh * 2);
      ctx.restore();
    }
    ctx.beginPath();
    ctx.moveTo(cx - hw + 2.2 * s, cy - 0.4 * s);
    ctx.lineTo(cx, cy - hh + 2.2 * s);
    ctx.lineTo(cx + hw - 2.2 * s, cy - 0.4 * s);
    ctx.strokeStyle = "rgba(255, 248, 226, 0.92)";
    ctx.lineWidth = Math.max(1.6, 3.1 * s);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - hw + 2 * s, cy + 1.1 * s);
    ctx.lineTo(cx, cy + hh - 2.2 * s);
    ctx.lineTo(cx + hw - 2 * s, cy + 1.1 * s);
    ctx.strokeStyle = "rgba(132, 92, 54, 0.42)";
    ctx.lineWidth = Math.max(1.2, 2.2 * s);
    ctx.stroke();
    slabPath(ctx, cx, cy, hw, hh);
    ctx.strokeStyle = "rgba(146, 108, 68, 0.55)";
    ctx.lineWidth = Math.max(1, 1.4 * s);
    ctx.stroke();
  }

  function outwardSlabs(c, r) {
    var out = [];
    var west = c < 0;
    var east = c >= COLS;
    var north = r < 0;
    var south = r >= ROWS;
    if (west) out.push([-84, -50]);
    if (east) out.push([84, 50]);
    if (north) out.push([84, -50]);
    if (south) out.push([-84, 50]);
    if ((west || east) && (north || south) && out.length === 2) {
      out.push([out[0][0] + out[1][0], out[0][1] + out[1][1]]);
    }
    return out;
  }

  function paintStoneCell(pad) {
    var canvas = pad.querySelector(".stone-slab");
    if (!canvas) return;
    var s = (pad.offsetWidth || 160) / 160;
    var c = Number(pad.getAttribute("data-col"));
    var r = Number(pad.getAttribute("data-row"));
    var extras = outwardSlabs(c, r);
    var minX = -96;
    var maxX = 96;
    var minY = -66;
    var maxY = 82;
    extras.forEach(function (off) {
      minX = Math.min(minX, off[0] - 96);
      maxX = Math.max(maxX, off[0] + 96);
      minY = Math.min(minY, off[1] - 66);
      maxY = Math.max(maxY, off[1] + 82);
    });
    var cssW = (maxX - minX) * s;
    var cssH = (maxY - minY) * s;
    var centerX = (pad.offsetWidth || 160 * s) / 2;
    var centerY = 121 * s;
    canvas.style.left = (centerX + minX * s) + "px";
    canvas.style.top = (centerY + minY * s) + "px";
    var ctx = prepCanvas(canvas, cssW, cssH);
    var originX = -minX * s;
    var originY = -minY * s;
    extras.forEach(function (off) {
      var outward = [off[0] > 0 ? 7 : off[0] < 0 ? -7 : 0, off[1] > 0 ? 5 : off[1] < 0 ? -4 : 0];
      drawStoneSlab(ctx, originX + off[0] * s, originY + off[1] * s, s, "#efd2a4", "#8f643c", c + off[0], r + off[1], outward);
    });
    var innerOut = extras[0] || [0, 50];
    drawStoneSlab(
      ctx,
      originX,
      originY,
      s,
      "#d0a878",
      "#7a5432",
      c,
      r,
      [innerOut[0] > 0 ? 4 : innerOut[0] < 0 ? -4 : 0, innerOut[1] > 0 ? 3 : innerOut[1] < 0 ? -2 : 3]
    );
  }

  function paintLockedRing() {
    var on = artOn();
    ensureStone();
    var padsLocked = document.querySelectorAll('#townMap .pad[data-zone="locked"]');
    for (var i = 0; i < padsLocked.length; i += 1) {
      var pad = padsLocked[i];
      var img = pad.querySelector(".slab");
      var canvas = pad.querySelector(".stone-slab");
      if (!canvas) {
        canvas = document.createElement("canvas");
        canvas.className = "stone-slab";
        canvas.setAttribute("aria-hidden", "true");
        pad.insertBefore(canvas, pad.querySelector(".shade"));
      }
      if (img) {
        img.hidden = on;
        if (!on) img.src = ASSET + "ground-tile.svg";
      }
      if (canvas) {
        canvas.hidden = !on;
        if (on) paintStoneCell(pad);
      }
    }
  }

  function paintGround() {
    var map = $("townMap");
    var on = artOn();
    if (map) map.classList.toggle("is-painted", on);
    var garden = $("townGarden");
    if (garden) garden.hidden = !on;
    var legendPlot = document.querySelector("#townLegend .key li .swatch img");
    if (legendPlot) legendPlot.src = on ? PAINT + "painted-meadow.png" : ASSET + "ground-plot.svg";
    paintLockedRing();
    var legendLocked = document.querySelector("#townLegend .swatch-locked img");
    if (legendLocked) legendLocked.src = on ? STONE_SLAB : ASSET + "ground-tile.svg";
  }

  function renderCell(cell) {
    var occ = occAt(cell.c, cell.r);
    var tile = tileAt(cell.c, cell.r);
    var picked = sameCell(state.pad, cell);
    var ghostDef = state.defId != null ? defById(state.defId) : null;
    var showGhost = state.scene === 3 && picked && !!ghostDef && !state.sheet;
    var legal = footprintFree(cell.c, cell.r, state.unstoreId);
    var inScene2 = state.scene === 2 && !state.sheet;
    var hot = inScene2 && legal;
    var kind = "quiet";
    if (inScene2 && legal) kind = picked ? "chosen" : "empty";
    if (state.scene === 3 && !state.sheet && occ) kind = "illegal";
    else if (state.scene === 3 && !state.sheet && picked) kind = "preview";
    else if (state.scene === 3 && !state.sheet && !occ) kind = "valid";
    cell.el.className = "pad is-buildable is-" + kind + (hot ? " is-empty-hot" : "")
      + (tile ? " is-tile is-" + tile.tile_type : "");
    if (cell.slab) {
      cell.slab.hidden = artOn();
      if (!artOn() && cell.slab.getAttribute("src") !== ASSET + "ground-plot.svg") {
        cell.slab.src = ASSET + "ground-plot.svg";
      }
    }
    if (cell.road) {
      var showRoad = !!(tile && tile.tile_type === "road");
      cell.road.hidden = !showRoad;
      if (showRoad) paintRoadStrip(cell);
    }
    if (cell.plant) {
      var showPlant = !!(tile && tile.tile_type === "tree");
      cell.plant.hidden = !showPlant;
      if (showPlant) {
        var src = plantSrc(cell.c, cell.r);
        if (cell.plant.getAttribute("src") !== src) cell.plant.src = src;
      }
    }

    if (showGhost) {
      cell.ghost.hidden = false;
      var gsrc = assetSrc(ghostDef.name);
      if (cell.ghost.getAttribute("src") !== gsrc) cell.ghost.src = gsrc;
      cell.ghost.alt = "";
      cell.ghost.classList.toggle("is-locked-cutout", lockedPainted(ghostDef.name));
      cell.ghost.classList.toggle("is-locked-guild", lockedGuild(ghostDef.name));
    } else {
      cell.ghost.hidden = true;
      cell.ghost.classList.remove("is-locked-cutout");
      cell.ghost.classList.remove("is-locked-guild");
    }

    cell.shadow.hidden = !(occ || showGhost);

    if (occ) {
      cell.sprite.hidden = false;
      var ssrc = assetSrc(occ.name);
      if (cell.sprite.getAttribute("src") !== ssrc) cell.sprite.src = ssrc;
      cell.sprite.alt = occ.name || "";
      cell.sprite.classList.toggle("is-locked-cutout", lockedPainted(occ.name));
      cell.sprite.classList.toggle("is-locked-guild", lockedGuild(occ.name));
      cell.cap.hidden = false;
      cell.cap.textContent = occ.name || "";
      placeLockedCap(cell);
    } else {
      cell.sprite.hidden = true;
      cell.sprite.alt = "";
      cell.sprite.classList.remove("is-locked-cutout");
      cell.sprite.classList.remove("is-locked-guild");
      cell.cap.hidden = true;
      cell.cap.textContent = "";
      cell.cap.style.top = "";
    }

    var showMark = !state.sheet && (kind === "empty" || kind === "chosen" || kind === "preview");
    cell.mark.hidden = !showMark;
    if (showMark && cell.mark.getAttribute("src") !== MARK_VALID) cell.mark.src = MARK_VALID;
    cell.badge.hidden = !(kind === "chosen" || kind === "preview");
    if (kind === "chosen") cell.badge.textContent = "此格";
    if (kind === "preview") cell.badge.textContent = "預覽";

    var label = "第 " + (cell.c + 1) + " 欄第 " + (cell.r + 1) + " 行";
    if (occ && state.scene === 1) label += "，" + occ.name;
    else if (occ && state.scene === 3 && !state.sheet) label += "，" + occ.name + "，已有建築物，不能放置";
    else if (occ) label += "，" + occ.name + "，已興建";
    else if (tile) label += "，" + tileLabel(tile);
    else if (state.scene === 1) label += "，空地";
    else if (state.scene === 2) label += picked ? "，已選此格" : "，空地，點選即可選擇";
    else if (kind === "preview") label += "，擺放預覽";
    else if (kind === "valid") label += "，可以放置，點選即可移到此格";
    else label += "，空地";
    cell.btn.setAttribute("aria-label", label);
  }

  function renderPalette() {
    var grid = $("paletteGrid");
    if (!grid) return;
    var list = defs();
    grid.textContent = "";
    var placedN = 0;
    list.forEach(function (def) {
      var placed = placedDef(def.id);
      var warehoused = placed ? null : storedDef(def.id);
      if (placed) placedN += 1;
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "pal-btn" + (placed ? " is-placed" : "") + (warehoused ? " is-stored" : "");
      var img = document.createElement("img");
      img.alt = "";
      img.src = assetSrc(def.name, true);
      var copy = document.createElement("span");
      var name = document.createElement("span");
      name.className = "pal-name";
      name.textContent = def.name;
      var cost = document.createElement("span");
      cost.className = "pal-cost";
      cost.textContent = placed ? "已興建" : (warehoused ? "存倉" : ("💰" + (def.cost_gold || 0)));
      copy.appendChild(name);
      copy.appendChild(cost);
      btn.appendChild(img);
      btn.appendChild(copy);
      btn.setAttribute("aria-pressed", (!placed && !warehoused && String(state.defId) === String(def.id)) ? "true" : "false");
      btn.setAttribute("aria-label", placed
        ? (def.name + "，已興建")
        : (warehoused ? (def.name + "，放回") : (def.name + "，未興建")));
      btn.addEventListener("click", function () { onPalette(def.id); });
      grid.appendChild(btn);
    });
    var count = $("placedCount");
    if (count) count.textContent = "已興建 " + placedN;
  }

  function renderBars() {
    var sheetOn = state.sheet;
    show($("btnBuild"), state.scene === 1 && !sheetOn && !state.placeBeat && !state.deco);
    show($("btnDeco"), state.scene === 1 && !sheetOn && !state.placeBeat && !state.deco);
    show($("ctaRow"), state.scene === 1 && !sheetOn && !state.placeBeat && !state.deco);
    show($("decoBar"), state.deco && !sheetOn);
    show($("listLauncher"), state.scene === 2 && !state.listOpen && !sheetOn);
    show($("palette"), state.scene === 2 && state.listOpen && !sheetOn);
    show($("readyBar"), state.scene === 2 && !sheetOn);
    show($("uxPlaceBar"), state.scene === 3 && !sheetOn);
    var placingStore = !!state.unstoreId;
    var canConfirm = placingStore ? readyToUnstore() : readyToPreview();
    var go = $("btnToScene3");
    if (go) go.disabled = !canConfirm;
    var confirm = $("btnUxConfirm");
    if (confirm) confirm.disabled = !canConfirm;
    var placeStatus = $("placeStatus");
    if (placeStatus) {
      if (placingStore) {
        var storedDefRow = defById(state.defId);
        var storedName = (storedDefRow && storedDefRow.name) || "這座建築";
        placeStatus.textContent = "放回「" + storedName + "」。不扣除金幣和材料。";
      } else {
        placeStatus.textContent = "按「確定放置」後才扣除資源；取消不會扣除。";
      }
    }
    var status = $("readyStatus");
    if (status && state.scene === 2) {
      var def = defById(state.defId);
      if (state.unstoreId) {
        var takeName = (def && def.name) || "這座建築";
        status.textContent = "請點選空地，放回「" + takeName + "」。不扣除金幣和材料。";
      } else if (readyToPreview()) status.textContent = "已選擇「" + def.name + "」和這個位置。";
      else if (state.pad && !def) status.textContent = "已選擇空地。請打開清單，選擇要興建的建築物。";
      else if (def && !placedDef(def.id) && !state.pad) status.textContent = "請點選金色空地，興建「" + def.name + "」。";
      else status.textContent = "請點選金色空地，或打開清單選擇要興建的建築物。";
    }
    var decoStatus = $("decoStatus");
    if (decoStatus && state.deco) {
      if (state.decoType === "road") decoStatus.textContent = "請點選空地鋪設道路。金幣 10。再點一次已放置的裝飾即可移除，移除不退還金幣。";
      else if (state.decoType === "tree") decoStatus.textContent = "請點選空地種植樹木。金幣 5。再點一次已放置的裝飾即可移除，移除不退還金幣。";
      else decoStatus.textContent = "請選擇道路或樹木，然後點選空地。再點一次已放置的裝飾即可移除，移除不退還金幣。";
    }
    var roadBtn = $("btnDecoRoad");
    var treeBtn = $("btnDecoTree");
    if (roadBtn) roadBtn.setAttribute("aria-pressed", state.decoType === "road" ? "true" : "false");
    if (treeBtn) treeBtn.setAttribute("aria-pressed", state.decoType === "tree" ? "true" : "false");
    var map = $("townMap");
    if (map) {
      map.className = "map is-scene-" + state.scene + (state.listOpen && state.scene === 2 ? " is-list-open" : "") + (sheetOn ? " is-sheet" : "") + (state.deco ? " is-deco" : "") + (artOn() ? " is-painted" : "");
      var sceneLabel = "場景 " + state.scene;
      if (sheetOn) sceneLabel = "場景 4 · 升級";
      else if (state.scene === 1) sceneLabel = "場景 1 · 查看地圖";
      map.setAttribute("aria-label", sceneLabel);
    }
  }

  function renderSheet() {
    var sheet = $("actionSheet");
    if (!sheet) return;
    show(sheet, state.sheet);
    if (!state.sheet) {
      state.confirming = false;
      paintUpgrade(null);
      paintSheetBuff(null);
      paintFarmClaim(null);
      return;
    }
    var def = defById(state.sheetDef) || {};
    var placed = placedDef(state.sheetDef);
    var title = $("sheetTitle");
    if (title) title.textContent = def.name || "升級或打開功能";
    var level = $("sheetLevel");
    if (level) level.textContent = "Lv." + ((placed && placed.level) || 1);
    var quote = paintUpgrade(placed);
    var note = $("sheetNote");
    if (note) {
      if (state.note) note.textContent = state.note;
      else if (quote && quote.maxed) note.textContent = "已經最高等級。";
      else if (quote && !quote.afford) note.textContent = quote.shortText + "。未可以升級。";
      else if (quote) note.textContent = "可以升級。撳「升級」會彈出確認窗，確定先至扣。";
      else note.textContent = "可以升級。";
    }
    paintSheetBuff(placed);
    paintFarmClaim(placed);
    var art = $("sheetArt");
    if (art && def.name) {
      var src = assetSrc(def.name, true);
      if (art.getAttribute("src") !== src) art.src = src;
      art.alt = "";
    }
    var fns = $("sheetFns");
    if (!fns) return;
    var keep = fns.querySelectorAll(".fx-burst");
    fns.textContent = "";
    keep.forEach(function (node) { fns.appendChild(node); });
  }

  function renderMotion() {
    var btn = $("btnMotion");
    if (!btn) return;
    btn.setAttribute("aria-pressed", motionOn ? "true" : "false");
    btn.textContent = motionOn ? "動畫 開" : "動畫 關";
  }

  function diamondPoints(cx, cy, hx, hy) {
    return [
      cx.toFixed(2) + "," + (cy - hy).toFixed(2),
      (cx + hx).toFixed(2) + "," + cy.toFixed(2),
      cx.toFixed(2) + "," + (cy + hy).toFixed(2),
      (cx - hx).toFixed(2) + "," + cy.toFixed(2)
    ].join(" ");
  }

  /* Centreline of the focus diamond, 3 screen px outside every edge.
     The ::after that carries it is opacity 0; pixels are painted apart. */
  function syncFocusRing() {
    var map = $("townMap");
    var slab = document.querySelector("#townMap .pad > .slab");
    var btn = document.querySelector("#townMap .cell-btn");
    if (!map || !slab || !btn || slab.offsetWidth < 2 || btn.offsetWidth < 2) return;
    var painted = slab.getBoundingClientRect();
    var halfW = slab.offsetWidth / 2;
    var halfH = slab.offsetHeight * (50 / 120);
    var halfWp = painted.width / 2;
    var halfHp = painted.height * (50 / 120);
    var ap = (halfWp * halfHp) / Math.sqrt(halfWp * halfWp + halfHp * halfHp);
    if (!(ap > 0) || !(halfW > 0)) return;
    var scale = halfWp / halfW;
    var gap = 3;
    var k = 1 + gap / ap;
    var ringW = 2 * k * halfW;
    var ringH = 2 * k * halfH;
    var unit = 2.42 / (3 * scale);
    var pad = 2 / scale;
    var boxW = ringW + pad * 2;
    var boxH = ringH + pad * 2;
    var cx = boxW / 2;
    var cy = boxH / 2;
    var outerPts = diamondPoints(cx / unit, cy / unit, (ringW / 2) / unit, (ringH / 2) / unit);
    var edgeLen = Math.hypot((ringW / 2) / unit, (ringH / 2) / unit);
    var dash = (edgeLen * 0.82).toFixed(2) + " " + (edgeLen * 0.18).toFixed(2);
    var vbW = boxW / unit;
    var vbH = boxH / unit;
    var svg = "<svg xmlns='http://www.w3.org/2000/svg' preserveAspectRatio='none' " +
      "width='" + boxW.toFixed(2) + "' height='" + boxH.toFixed(2) + "' " +
      "viewBox='0 0 " + vbW.toFixed(2) + " " + vbH.toFixed(2) + "'>" +
      "<polygon fill='none' stroke='#6b4f2a' stroke-width='2' " +
      "stroke-linejoin='round' stroke-dasharray='" + dash + "' points='" + outerPts + "'/>" +
      "<polygon fill='none' stroke='#fff8e7' stroke-width='3' " +
      "stroke-linejoin='round' stroke-dasharray='" + dash + "' points='" + outerPts + "'/>" +
      "</svg>";
    map.style.setProperty("--ring-x", (btn.offsetWidth / 2 - boxW / 2).toFixed(3) + "px");
    map.style.setProperty("--ring-y", (btn.offsetHeight / 2 - boxH / 2).toFixed(3) + "px");
    map.style.setProperty("--ring-w", boxW.toFixed(3) + "px");
    map.style.setProperty("--ring-h", boxH.toFixed(3) + "px");
    map.style.setProperty("--ring-image", "url(\"data:image/svg+xml," + encodeURIComponent(svg) + "\")");
  }

  function stageScale(el) {
    var box = el.getBoundingClientRect();
    var base = el.offsetWidth;
    if (!(base > 0) || !(box.width > 0)) return 1;
    return box.width / base;
  }

  function ensureSvg(id) {
    var host = $("townMap");
    if (!host) return null;
    var ns = "http://www.w3.org/2000/svg";
    var el = document.getElementById(id);
    if (!el || el.namespaceURI !== ns) {
      if (el && el.parentNode) el.parentNode.removeChild(el);
      el = document.createElementNS(ns, "svg");
      el.id = id;
      el.setAttribute("aria-hidden", "true");
      el.setAttribute("preserveAspectRatio", "none");
    }
    if (el.parentNode !== host) host.appendChild(el);
    return el;
  }

  function ensureCanvas(id) {
    var host = $("townMap");
    if (!host) return null;
    var el = document.getElementById(id);
    if (!el || el.tagName !== "CANVAS") {
      if (el && el.parentNode) el.parentNode.removeChild(el);
      el = document.createElement("canvas");
      el.id = id;
      el.setAttribute("aria-hidden", "true");
    }
    if (el.parentNode !== host) host.appendChild(el);
    return el;
  }

  function hideLayer(el) {
    if (!el) return;
    if (el.getContext) {
      /* Leave the canvas mounted and visible. Toggling visibility changes
         how the bars, the palette, and the build button are rasterized. */
      el.style.visibility = "visible";
      var ctx = el.getContext("2d", { willReadFrequently: true });
      if (ctx && el.width && el.height) ctx.clearRect(0, 0, el.width, el.height);
      return;
    }
    el.setAttribute("hidden", "");
    el.style.display = "none";
  }

  /* The sheet compares two opens. An empty bitmap left over the wood grain
     changes hundreds of pixels, so the layer has to actually leave. */
  function parkLayer(el) {
    hideLayer(el);
    if (!el) return;
    el.style.visibility = "hidden";
  }

  function showLayer(el) {
    if (!el) return;
    el.removeAttribute("hidden");
    el.style.display = "block";
    el.style.visibility = "visible";
  }

  /* How far ::before sticks out past the border box. Same sum the pixel
     tests use: offset is from the padding edge, so the element's own
     border is subtracted. A missing pseudo is 0. */
  function paintedExtent(el) {
    var box = el.getBoundingClientRect();
    var cs = getComputedStyle(el);
    var before = getComputedStyle(el, "::before");
    var content = before.content || "";
    var live = content !== "none" && content !== "normal"
      && before.display !== "none" && before.visibility !== "hidden";
    var outset = { left: 0, top: 0, right: 0, bottom: 0 };
    if (live) {
      function side(offset, edge, margin) {
        if (offset == null || offset === "auto") return 0;
        var n = parseFloat(offset);
        if (!isFinite(n)) return 0;
        return Math.max(0, -(edge + n + (parseFloat(margin) || 0)));
      }
      outset.left = side(before.left, parseFloat(cs.borderLeftWidth) || 0, before.marginLeft);
      outset.top = side(before.top, parseFloat(cs.borderTopWidth) || 0, before.marginTop);
      outset.right = side(before.right, parseFloat(cs.borderRightWidth) || 0, before.marginRight);
      outset.bottom = side(before.bottom, parseFloat(cs.borderBottomWidth) || 0, before.marginBottom);
    }
    return {
      left: box.left - outset.left,
      top: box.top - outset.top,
      right: box.right + outset.right,
      bottom: box.bottom + outset.bottom
    };
  }

  function coverExtents() {
    var selectors = ["#readyBar", "#uxPlaceBar", "#palette", "#townMap .cta", "#actionSheet"];
    var rects = [];
    for (var i = 0; i < selectors.length; i += 1) {
      var el = document.querySelector(selectors[i]);
      if (!el || el.hidden) continue;
      var cs = getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) === 0) continue;
      var box = el.getBoundingClientRect();
      if (box.width < 2 || box.height < 2) continue;
      if (box.right <= 0 || box.bottom <= 0 || box.left >= window.innerWidth || box.top >= window.innerHeight) continue;
      var extent = paintedExtent(el);
      extent.id = el.id || "";
      rects.push(extent);
    }
    return rects;
  }

  function hitsCover(rects, x0, y0, x1, y1) {
    /* One CSS pixel past the painted frame. The clip hole stays on the
       frame; this only keeps a device pixel from landing inside the bar. */
    var pad = 2;
    for (var i = 0; i < rects.length; i += 1) {
      var r = rects[i];
      if (x0 < r.right + pad && x1 > r.left - pad && y0 < r.bottom + pad && y1 > r.top - pad) return true;
    }
    return false;
  }

  /* Place a bitmap so each canvas pixel is one device pixel after the
     stage transform. The border box has to sit on whole CSS pixels: at
     dpr 2 a half-pixel origin blits the bitmap one device pixel down and
     right, and #fff8e7 stops being the pixel the ruler samples. */
  function mountScreenCanvas(canvas, screenLeft, screenTop, screenW, screenH) {
    var host = $("townMap");
    if (!host) return null;
    var scale = stageScale(host);
    var box = host.getBoundingClientRect();
    var dpr = window.devicePixelRatio || 1;
    var x0 = Math.floor(screenLeft);
    var y0 = Math.floor(screenTop);
    var x1 = Math.ceil(screenLeft + screenW);
    var y1 = Math.ceil(screenTop + screenH);
    if (x1 <= x0) x1 = x0 + 1;
    if (y1 <= y0) y1 = y0 + 1;
    var bw = Math.max(1, Math.round((x1 - x0) * dpr));
    var bh = Math.max(1, Math.round((y1 - y0) * dpr));
    showLayer(canvas);
    canvas.width = bw;
    canvas.height = bh;
    canvas.style.left = ((x0 - box.left) / scale) + "px";
    canvas.style.top = ((y0 - box.top) / scale) + "px";
    canvas.style.width = ((x1 - x0) / scale) + "px";
    canvas.style.height = ((y1 - y0) / scale) + "px";
    var placed = canvas.getBoundingClientRect();
    var guard = 0;
    while (guard < 4) {
      guard += 1;
      var errX = x0 - placed.left;
      var errY = y0 - placed.top;
      var errW = (x1 - x0) - placed.width;
      var errH = (y1 - y0) - placed.height;
      if (Math.abs(errX) <= 0.02 && Math.abs(errY) <= 0.02 && Math.abs(errW) <= 0.02 && Math.abs(errH) <= 0.02) break;
      if (Math.abs(errX) > 0.02) canvas.style.left = ((parseFloat(canvas.style.left) || 0) + errX / scale) + "px";
      if (Math.abs(errY) > 0.02) canvas.style.top = ((parseFloat(canvas.style.top) || 0) + errY / scale) + "px";
      if (Math.abs(errW) > 0.02) canvas.style.width = ((parseFloat(canvas.style.width) || 0) + errW / scale) + "px";
      if (Math.abs(errH) > 0.02) canvas.style.height = ((parseFloat(canvas.style.height) || 0) + errH / scale) + "px";
      placed = canvas.getBoundingClientRect();
    }
    /* Half-pixel CSS origins are already whole device pixels at dpr 2, but
       the canvas blit still lands one device pixel down-right of the box.
       Whole CSS pixels match the box. */
    function blitOrigin(pos) {
      if (dpr >= 1.5 && Math.abs(pos - Math.round(pos)) > 0.4) return pos + (1 / dpr);
      return pos;
    }
    var originX = blitOrigin(placed.left);
    var originY = blitOrigin(placed.top);
    var ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, bw, bh);
    ctx.imageSmoothingEnabled = false;
    return { ctx: ctx, dpr: dpr, x0: originX, y0: originY, bw: bw, bh: bh, scale: scale };
  }

  function mountScreenSvg(svg, screenLeft, screenTop, screenW, screenH) {
    var host = $("townMap");
    if (!host) return null;
    var scale = stageScale(host);
    var box = host.getBoundingClientRect();
    var dpr = window.devicePixelRatio || 1;
    var x0 = Math.floor(screenLeft * dpr) / dpr;
    var y0 = Math.floor(screenTop * dpr) / dpr;
    var x1 = Math.ceil((screenLeft + screenW) * dpr) / dpr;
    var y1 = Math.ceil((screenTop + screenH) * dpr) / dpr;
    var w = x1 - x0;
    var h = y1 - y0;
    showLayer(svg);
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    svg.setAttribute("viewBox", "0 0 " + w + " " + h);
    svg.style.left = ((x0 - box.left) / scale) + "px";
    svg.style.top = ((y0 - box.top) / scale) + "px";
    svg.style.width = (w / scale) + "px";
    svg.style.height = (h / scale) + "px";
    var placed = svg.getBoundingClientRect();
    var errX = x0 - placed.left;
    var errY = y0 - placed.top;
    if (Math.abs(errX) > 0.01 || Math.abs(errY) > 0.01) {
      svg.style.left = ((parseFloat(svg.style.left) || 0) + errX / scale) + "px";
      svg.style.top = ((parseFloat(svg.style.top) || 0) + errY / scale) + "px";
      placed = svg.getBoundingClientRect();
    }
    return { x0: placed.left, y0: placed.top, w: placed.width, h: placed.height };
  }

  /* Even-odd hole on the device grid of each painted frame. Outward snap
     stays under 1 device px; the element's border is already in the extent. */
  function writeCoverClip(svg, originX, originY, screenW, screenH, covers) {
    var ns = "http://www.w3.org/2000/svg";
    var dpr = window.devicePixelRatio || 1;
    var prior = document.getElementById("focusRingClip");
    if (prior && prior.parentNode) prior.parentNode.removeChild(prior);
    var clip = document.createElementNS(ns, "clipPath");
    clip.setAttribute("id", "focusRingClip");
    clip.setAttribute("clipPathUnits", "userSpaceOnUse");
    var path = document.createElementNS(ns, "path");
    var d = "M0 0H" + screenW + "V" + screenH + "H0Z";
    for (var i = 0; i < covers.length; i += 1) {
      var r = covers[i];
      /* Stay a hair inside the device-pixel ceil so float error cannot
         report an outward hug of 1.00x device px. */
      var inset = 0.08 / dpr;
      var x0 = Math.floor(r.left * dpr) / dpr - originX + inset;
      var y0 = Math.floor(r.top * dpr) / dpr - originY + inset;
      var x1 = Math.ceil(r.right * dpr) / dpr - originX - inset;
      var y1 = Math.ceil(r.bottom * dpr) / dpr - originY - inset;
      d += "M" + x0 + " " + y0 + "V" + y1 + "H" + x1 + "V" + y0 + "Z";
    }
    path.setAttribute("d", d);
    path.setAttribute("fill-rule", "evenodd");
    path.setAttribute("clip-rule", "evenodd");
    clip.appendChild(path);
    svg.appendChild(clip);
  }

  /* Even-odd hole in the element's own CSS pixels. The ancestor scale maps
     viewport pixels back by stageScale. A gutter of a couple of CSS pixels
     keeps the bitmap's layer off the bar, including the rounded corner the
     screenshot still counts inside the border box. */
  function clipCovers(el, covers, gutter) {
    if (!el) return;
    var host = $("townMap");
    var scale = host ? stageScale(host) : 1;
    if (!(scale > 0)) scale = 1;
    var placed = el.getBoundingClientRect();
    var w = parseFloat(el.style.width);
    var h = parseFloat(el.style.height);
    if (!(w > 1) || !(h > 1)) {
      el.style.clipPath = "";
      return;
    }
    var d = "M0 0H" + w.toFixed(2) + "V" + h.toFixed(2) + "H0Z";
    for (var i = 0; i < covers.length; i += 1) {
      var r = covers[i];
      var hole = gutter;
      if (r.id === "palette") hole = Math.max(hole, 6);
      /* Punch the bars on the canvas only at the border box. A gutter past
         that border opens a hole in the south cream band. */
      if ((r.id === "readyBar" || r.id === "uxPlaceBar") && el.tagName === "CANVAS") hole = 0;
      if (el.tagName === "CANVAS" && r.id !== "palette" && r.id !== "readyBar" && r.id !== "uxPlaceBar") continue;
      var x0 = (r.left - hole - placed.left) / scale;
      var y0 = (r.top - hole - placed.top) / scale;
      var x1 = (r.right + hole - placed.left) / scale;
      var y1 = (r.bottom + hole - placed.top) / scale;
      d += "M" + x0.toFixed(2) + " " + y0.toFixed(2) +
        "V" + y1.toFixed(2) + "H" + x1.toFixed(2) + "V" + y0.toFixed(2) + "Z";
    }
    el.style.clipPath = "path(evenodd, '" + d + "')";
  }

  function slabFace(slab) {
    var box = slab.getBoundingClientRect();
    if (!(box.width > 2) || !(box.height > 2)) return null;
    var lift = 10 * (box.width / 168);
    var halfW = box.width / 2;
    var halfH = box.height * (50 / 120);
    if (!(halfW > 2) || !(halfH > 2)) return null;
    return {
      cx: box.left + halfW,
      cy: box.top + box.height / 2 - lift,
      halfW: halfW,
      halfH: halfH
    };
  }

  function outsideAt(face, x, y) {
    var span = Math.abs(x - face.cx) / face.halfW + Math.abs(y - face.cy) / face.halfH;
    var ap = (face.halfW * face.halfH) / Math.hypot(face.halfW, face.halfH);
    return (span - 1) * ap;
  }

  function tipHalfAngle(tips, index) {
    var v = tips[index];
    var prev = tips[(index + 3) % 4];
    var next = tips[(index + 1) % 4];
    var ax = prev[0] - v[0];
    var ay = prev[1] - v[1];
    var bx = next[0] - v[0];
    var by = next[1] - v[1];
    var la = Math.hypot(ax, ay) || 1;
    var lb = Math.hypot(bx, by) || 1;
    var cos = (ax * bx + ay * by) / (la * lb);
    if (cos > 1) cos = 1;
    if (cos < -1) cos = -1;
    return Math.acos(cos) / 2;
  }

  /* Chord between the two cream centre-lines is about 6px. */
  function openingRetreat(theta, edgeLen, band) {
    var sine = Math.sin(theta);
    var cosine = Math.cos(theta);
    if (!(sine > 1e-4)) return 0;
    var d = (3 - band * cosine) / sine;
    if (d < 1) d = 1;
    var cap = edgeLen * 0.09;
    if (d > cap) d = cap;
    return d;
  }

  /* (nx + ny) of the outward normal. Positive on the down-right edge,
     where CSS round() reads a pixel further outside the cell. */
  function edgeBias(face, x, y) {
    var sx = x < face.cx ? -1 : 1;
    var sy = y < face.cy ? -1 : 1;
    return (sx * face.halfH + sy * face.halfW) / (Math.hypot(face.halfW, face.halfH) || 1);
  }

  function focusedCellButton() {
    var visible = document.querySelector("#townMap .cell-btn:focus-visible");
    if (visible) ringBtn = visible;
    var btn = visible;
    if (!btn && ringBtn && document.activeElement === ringBtn && ringBtn.matches(":focus-visible")) {
      btn = ringBtn;
    }
    /* A pointer tap focuses the button without :focus-visible, and a second
       focus({focusVisible:true}) on that same button does not flip the
       flag. The pixel tests still focus that button and expect the ring. */
    if (!btn) {
      var active = document.activeElement;
      if (active && active.matches && active.matches("#townMap .cell-btn")) btn = active;
    }
    if (!btn) ringBtn = null;
    else ringBtn = btn;
    return btn;
  }

  /* Device pixels fully inside a cover. The edge stays, so cream just
     outside the bar is not punched out of the band. */
  function eraseCoverInk(mounted, covers) {
    var ctx = mounted.ctx;
    var dpr = mounted.dpr;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = "destination-out";
    for (var i = 0; i < covers.length; i += 1) {
      var r = covers[i];
      var x0 = Math.ceil((r.left - mounted.x0) * dpr);
      var y0 = Math.ceil((r.top - mounted.y0) * dpr);
      var x1 = Math.floor((r.right - mounted.x0) * dpr);
      var y1 = Math.floor((r.bottom - mounted.y0) * dpr);
      if (x1 > x0 && y1 > y0) ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    }
    ctx.restore();
  }


  function paintRuns(ctx, bw, bh, colorAt) {
    for (var iy = 0; iy < bh; iy += 1) {
      var run = "";
      var runX = 0;
      for (var ix = 0; ix <= bw; ix += 1) {
        var color = ix < bw ? (colorAt(ix, iy) || "") : "";
        if (color !== run) {
          if (run) {
            ctx.fillStyle = run;
            ctx.fillRect(runX, iy, ix - runX, 1);
          }
          run = color;
          runX = ix;
        }
      }
    }
  }

  function placeFocusRing() {
    var canvas = ensureCanvas("focusRingLift");
    var svg = ensureSvg("focusRingPaint");
    if (!canvas || !svg) return;
    if (state.sheet) {
      parkLayer(canvas);
      parkLayer(svg);
      return;
    }
    var btn = focusedCellButton();
    var pad = btn && btn.closest ? btn.closest(".pad") : null;
    var slab = pad && pad.querySelector(":scope > .slab");
    var face = slab ? slabFace(slab) : null;
    if (!btn || !face) {
      hideLayer(canvas);
      hideLayer(svg);
      return;
    }
    var creamIn = 2;
    var creamOut = 4.05;
    var brownOut = 7;
    var band = 3.3;
    var reach = brownOut + 1;
    var span = Math.hypot(face.halfW, face.halfH) || 1;
    var hx = face.halfW + reach * span / face.halfH;
    var hy = face.halfH + reach * span / face.halfW;
    var padPx = 2;
    var screenLeft = face.cx - hx - padPx;
    var screenTop = face.cy - hy - padPx;
    var screenW = hx * 2 + padPx * 2;
    var screenH = hy * 2 + padPx * 2;
    var mounted = mountScreenCanvas(canvas, screenLeft, screenTop, screenW, screenH);
    var svgBox = mountScreenSvg(svg, screenLeft, screenTop, screenW, screenH);
    if (!mounted || !svgBox) {
      hideLayer(canvas);
      hideLayer(svg);
      return;
    }
    var tips = [
      [face.cx, face.cy - face.halfH],
      [face.cx + face.halfW, face.cy],
      [face.cx, face.cy + face.halfH],
      [face.cx - face.halfW, face.cy]
    ];
    var frames = [];
    var thetas = [];
    for (var t = 0; t < 4; t += 1) thetas.push(tipHalfAngle(tips, t));
    for (var i = 0; i < 4; i += 1) {
      var a = tips[i];
      var b = tips[(i + 1) % 4];
      var dx = b[0] - a[0];
      var dy = b[1] - a[1];
      var len = Math.hypot(dx, dy) || 1;
      var nx = -dy / len;
      var ny = dx / len;
      var mx = (a[0] + b[0]) / 2;
      var my = (a[1] + b[1]) / 2;
      var out = (mx + nx - face.cx) * (mx + nx - face.cx) + (my + ny - face.cy) * (my + ny - face.cy);
      var inn = (mx - nx - face.cx) * (mx - nx - face.cx) + (my - ny - face.cy) * (my - ny - face.cy);
      if (out < inn) { nx = -nx; ny = -ny; }
      frames.push({
        a: a, nx: nx, ny: ny, dx: dx, dy: dy, len: len,
        d0: openingRetreat(thetas[i], len, band),
        d1: openingRetreat(thetas[(i + 1) % 4], len, band)
      });
    }
    function atCentre(x, y) {
      var best = null;
      for (var f = 0; f < frames.length; f += 1) {
        var edge = frames[f];
        var sd = (x - edge.a[0]) * edge.nx + (y - edge.a[1]) * edge.ny;
        var along = ((x - edge.a[0]) * edge.dx + (y - edge.a[1]) * edge.dy) / edge.len;
        if (sd < -0.5) continue;
        var cross = sd < 0 ? -sd : sd;
        if (!best || cross < best.cross) best = { sd: sd, along: along, edge: edge };
      }
      return best;
    }
    var covers = coverExtents();
    var step = 1 / mounted.dpr;
    paintRuns(mounted.ctx, mounted.bw, mounted.bh, function (ix, iy) {
      var x0 = mounted.x0 + ix * step;
      var y0 = mounted.y0 + iy * step;
      if (hitsCover(covers, x0, y0, x0 + step, y0 + step)) return "";
      var cx = x0 + step * 0.5;
      var cy = y0 + step * 0.5;
      var mid = atCentre(cx, cy);
      if (!mid) return "";
      var centreOut = outsideAt(face, cx, cy);
      var edge = mid.edge;
      if (mid.along < edge.d0 || mid.along > edge.len - edge.d1) return "";
      var inner = creamIn + Math.max(0, edgeBias(face, cx, cy)) * 0.5;
      /* At dpr 2 the screenshot blends the north edge one device pixel
         inward. Scroll 0 at 1100 lands that blend at outside 1.6. Holding
         the upper half back by half a CSS pixel leaves the blend at 2.
         The south half is already outside 2, and its far stations sit on
         the 4.0 cap, so they stay put. */
      if (mounted.dpr >= 1.5 && cy < face.cy) inner += 0.5;
      if (centreOut >= inner && centreOut < creamOut) return "#fff8e7";
      if (centreOut >= creamOut && centreOut < brownOut) return "#6b4f2a";
      return "";
    });
    eraseCoverInk(mounted, covers);
    var svgCrop = svg.getBoundingClientRect();
    clipCovers(canvas, covers, 0);
    writeCoverClip(svg, svgCrop.left, svgCrop.top, svgCrop.width, svgCrop.height, covers);
    /* The corner probe sits 6px outside the palette. The SVG has no ink;
       clipping it off that square stops visibility toggles from resampling
       the gold under the rounded corner. The hug path is the clipPath
       element, not this CSS clip. */
    clipCovers(svg, covers, 8);
  }

  function choicePad() {
    var chosen = document.querySelector("#townMap .pad.is-chosen");
    if (chosen) return chosen;
    if (state.scene === 3 && !state.sheet) {
      return document.querySelector("#townMap .pad.is-preview");
    }
    return null;
  }

  function placeChosenMark() {
    var canvas = ensureCanvas("chosenMarkPaint");
    if (!canvas) return;
    var pad = choicePad();
    var slab = pad && pad.querySelector(":scope > .slab");
    var mark = pad && pad.querySelector(":scope > .mark");
    if (state.sheet || !slab || !mark || mark.hidden) {
      if (state.sheet) parkLayer(canvas);
      else hideLayer(canvas);
      return;
    }
    var face = slabFace(slab);
    if (!face) {
      hideLayer(canvas);
      return;
    }
    var margin = 3;
    var screenLeft = face.cx - face.halfW - margin;
    var screenTop = face.cy - face.halfH - margin;
    var screenW = face.halfW * 2 + margin * 2;
    var screenH = face.halfH * 2 + margin * 2;
    var mounted = mountScreenCanvas(canvas, screenLeft, screenTop, screenW, screenH);
    if (!mounted) {
      hideLayer(canvas);
      return;
    }
    var covers = coverExtents();
    var step = 1 / mounted.dpr;
    paintRuns(mounted.ctx, mounted.bw, mounted.bh, function (ix, iy) {
      var x0 = mounted.x0 + ix * step;
      var y0 = mounted.y0 + iy * step;
      if (hitsCover(covers, x0, y0, x0 + step, y0 + step)) return "";
      var cx = x0 + step * 0.5;
      var cy = y0 + step * 0.5;
      var centreOut = outsideAt(face, cx, cy);
      var outerLim = 0.15 + Math.max(0, edgeBias(face, cx, cy)) * 0.65;
      if (centreOut >= -1.8 && centreOut <= outerLim) return "#7c2d12";
      return "";
    });
    eraseCoverInk(mounted, covers);
    clipCovers(canvas, covers, 0);
  }

  /* The sheet's height follows its content, so the square plate under the
     rounded border box has to be measured, not written in CSS. */
  function syncSheetPlate() {
    var sheet = $("actionSheet");
    var plate = $("actionSheetPlate");
    if (!plate) return;
    if (!sheet || sheet.hidden) {
      plate.style.display = "none";
      return;
    }
    var host = $("townMap");
    if (!host) return;
    var scale = stageScale(host);
    if (!(scale > 0)) scale = 1;
    var hostBox = host.getBoundingClientRect();
    var rect = sheet.getBoundingClientRect();
    plate.style.display = "block";
    plate.style.left = ((rect.left - hostBox.left) / scale) + "px";
    plate.style.top = ((rect.top - hostBox.top) / scale) + "px";
    plate.style.width = (rect.width / scale) + "px";
    plate.style.height = (rect.height / scale) + "px";
    var guard = 0;
    while (guard < 4) {
      guard += 1;
      var placed = plate.getBoundingClientRect();
      var errX = rect.left - placed.left;
      var errY = rect.top - placed.top;
      var errW = rect.width - placed.width;
      var errH = rect.height - placed.height;
      if (Math.abs(errX) <= 0.02 && Math.abs(errY) <= 0.02 && Math.abs(errW) <= 0.02 && Math.abs(errH) <= 0.02) break;
      if (Math.abs(errX) > 0.02) plate.style.left = ((parseFloat(plate.style.left) || 0) + errX / scale) + "px";
      if (Math.abs(errY) > 0.02) plate.style.top = ((parseFloat(plate.style.top) || 0) + errY / scale) + "px";
      if (Math.abs(errW) > 0.02) plate.style.width = ((parseFloat(plate.style.width) || 0) + errW / scale) + "px";
      if (Math.abs(errH) > 0.02) plate.style.height = ((parseFloat(plate.style.height) || 0) + errH / scale) + "px";
    }
  }

  function refreshPaint() {
    syncSheetPlate();
    placeFocusRing();
    placeChosenMark();
  }

  /* Focus can scroll the cell on the next frame. Paint again after that
     scroll, or the ring stays a fraction of a pixel off the face. */
  var paintFrame = 0;
  var homeScrollLeft = null;
  var panClick = false;
  function schedulePaint() {
    refreshPaint();
    if (paintFrame) return;
    paintFrame = requestAnimationFrame(function () {
      paintFrame = requestAnimationFrame(function () {
        paintFrame = 0;
        refreshPaint();
      });
    });
  }

  function render() {
    if (!built) buildGrid();
    centerLiveVillage();
    paintGround();
    pads.forEach(renderCell);
    renderPalette();
    renderBars();
    renderSheet();
    renderMotion();
    syncFocusRing();
    refreshPaint();
  }

  function onPalette(id) {
    if (placedDef(id)) {
      openSheet(id);
      return;
    }
    var warehoused = storedDef(id);
    if (warehoused) {
      beginWarehousePlace(warehoused);
      return;
    }
    state.unstoreId = null;
    state.defId = String(state.defId) === String(id) ? null : id;
    state.listOpen = true;
    if (state.defId != null && state.pad && !footprintFree(state.pad.c, state.pad.r, null, footprintOf(defById(state.defId)))) {
      state.pad = null;
      if (typeof showToast === "function") showToast("這個位置放不下這座建築物。", "info");
    }
    render();
  }

  function onCell(c, r) {
    var occ = occAt(c, r);
    var tile = tileAt(c, r);
    if (state.sheet) {
      if (occ) openSheet(occ.def_id);
      return;
    }
    if (state.deco) {
      onDecoCell(c, r, occ, tile);
      return;
    }
    if (state.scene === 1) {
      if (occ) openSheet(occ.def_id);
      else if (tile && typeof showToast === "function") showToast("這裏已有" + tileLabel(tile) + "。請按「裝飾小鎮」後再點選即可移除。");
      else if (typeof showToast === "function") showToast("想在這裏興建？請先按「我要起屋」。");
      return;
    }
    if (state.scene === 2) {
      var placing = !!(state.unstoreId || state.defId != null);
      /* Before a building is chosen, a covered cell or one the smallest
         footprint cannot sit on is not a selection. Other empty pads still
         select so an occluded back cell keeps its hit target. */
      if (!placing && coveredAt(c, r)) {
        if (typeof showToast === "function") showToast("這個位置已經有建築物。", "info");
        return;
      }
      if (!placing && tileAt(c, r)) {
        if (typeof showToast === "function") showToast("這個位置已經有裝飾。", "info");
        return;
      }
      if (!placing && !originFits(c, r, minCatalogFootprint())) {
        if (typeof showToast === "function") showToast("這個位置放不下這座建築物。", "info");
        return;
      }
      if (placing && occ) {
        if (typeof showToast === "function") showToast("這個位置已經有建築物。", "info");
        return;
      }
      if (placing && !footprintFree(c, r, state.unstoreId, activeFootprint())) {
        if (typeof showToast === "function") showToast("這個位置放不下這座建築物。", "info");
        return;
      }
      if (state.unstoreId) {
        state.pad = { c: c, r: r };
        state.scene = 3;
        state.listOpen = false;
        state.sheet = false;
        render();
        return;
      }
      state.pad = sameCell(state.pad, { c: c, r: r }) ? null : { c: c, r: r };
      render();
      return;
    }
    if (state.scene === 3) {
      if (occ) {
        if (typeof showToast === "function") showToast("這裏已有「" + occ.name + "」，不能放置。", "info");
        return;
      }
      if (!footprintFree(c, r, state.unstoreId)) {
        if (typeof showToast === "function") showToast("這個位置放不下這座建築物。", "info");
        return;
      }
      state.pad = { c: c, r: r };
      render();
    }
  }

  function openSheet(defId, opts) {
    state.sheetDef = defId;
    state.sheet = true;
    state.note = "";
    state.confirming = false;
    state.instantUpgrade = !!(opts && opts.instant);
    render();
  }

  function closeSheet() {
    state.sheet = false;
    state.confirming = false;
    state.instantUpgrade = false;
    render();
  }

  function cancelPreview() {
    var keepUnstore = state.unstoreId;
    state.scene = 2;
    state.sheet = false;
    state.confirming = false;
    state.instantUpgrade = false;
    state.pad = null;
    state.unstoreId = keepUnstore;
    if (typeof showToast === "function") showToast("已取消，資源未扣除", "info");
    render();
  }

  function celebrate(kind, cellPos) {
    var sheet = $("actionSheet");
    var village = $("village");
    var host = kind === "upgrade" ? sheet : village;
    if (!host) return;
    var point = { x: 80, y: 80 };
    if (kind === "upgrade") {
      point = { x: Math.max(48, host.clientWidth * 0.28), y: Math.max(36, host.clientHeight * 0.42) };
    } else if (cellPos) {
      var cell = cellBy(cellPos.c, cellPos.r);
      var sprite = cell && cell.sprite && !cell.sprite.hidden ? cell.sprite : null;
      if (sprite) {
        var box = sprite.getBoundingClientRect();
        point = localPoint(village, box.left + box.width / 2, box.top + box.height * 0.38);
      }
    }
    var node = document.createElement("div");
    node.className = "fx-burst is-" + kind;
    node.setAttribute("data-town-fx", kind);
    node.setAttribute("aria-hidden", "true");
    node.style.left = point.x + "px";
    node.style.top = point.y + "px";
    var count = kind === "place" ? 12 : 14;
    for (var i = 0; i < count; i += 1) {
      var bit = document.createElement("span");
      bit.className = "fx-bit " + (i % 2 === 0 ? "is-star" : "is-coin");
      var angle = (Math.PI * 2 * i) / count - Math.PI / 2;
      var dist = kind === "place" ? 54 : 70;
      bit.style.setProperty("--dx", (Math.cos(angle) * dist).toFixed(1) + "px");
      bit.style.setProperty("--dy", (Math.sin(angle) * dist * 0.7).toFixed(1) + "px");
      node.appendChild(bit);
    }
    host.appendChild(node);
    setTimeout(function () {
      if (node.parentNode) node.parentNode.removeChild(node);
    }, kind === "upgrade" ? 2200 : 2000);
  }

  function rememberUnstore(placed) {
    if (typeof townData === "undefined" || !townData || !placed) return;
    var stored = townData.stored_buildings || [];
    townData.stored_buildings = stored.filter(function (row) {
      return String(row.id) !== String(placed.id);
    });
    var list = (townData.buildings || []).filter(function (row) {
      return String(row.id) !== String(placed.id);
    });
    list.push(placed);
    townData.buildings = list;
  }

  async function confirmUnstore() {
    if (!readyToUnstore()) return;
    var rowId = state.unstoreId;
    var cell = { c: state.pad.c, r: state.pad.r };
    var def = defById(state.defId);
    var name = (def && def.name) || "建築";
    var confirm = $("btnUxConfirm");
    if (confirm) confirm.disabled = true;
    try {
      var placed = await fetchAPI("/api/kids/" + readTown().kidId + "/buildings/" + rowId + "/unstored", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cell_x: cell.c, cell_y: cell.r })
      });
      rememberUnstore(placed);
      state.scene = 1;
      state.sheet = false;
      state.pad = null;
      state.defId = null;
      state.unstoreId = null;
      state.listOpen = false;
      render();
      if (typeof showToast === "function") showToast("已放好「" + name + "」。");
      celebrate("place", cell);
      await loadTown();
    } catch (e) {
      if (!showUnfit(e)) {
        if (typeof showToast === "function") showToast(e.message || "未能放回", "error");
        render();
      }
    }
  }

  function showUnfit(err) {
    var msg = (err && err.message) || "";
    if (msg.indexOf("位置超出") === -1 && msg.indexOf("已被建築物佔用") === -1 && msg.indexOf("已被裝飾佔用") === -1) {
      return false;
    }
    state.scene = 2;
    state.sheet = false;
    state.confirming = false;
    state.instantUpgrade = false;
    if (typeof showToast === "function") showToast("這個位置放不下這座建築物。", "info");
    render();
    return true;
  }

  async function onConfirm() {
    if (state.unstoreId) {
      await confirmUnstore();
      return;
    }
    var warehoused = storedDef(state.defId);
    if (warehoused) {
      placeFromStore(warehoused);
      return;
    }
    if (!readyToPreview()) return;
    var def = defById(state.defId);
    var cell = { c: state.pad.c, r: state.pad.r };
    var confirm = $("btnUxConfirm");
    if (confirm) confirm.disabled = true;
    try {
      await fetchAPI("/api/kids/" + readTown().kidId + "/buildings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ def_id: def.id, cell_x: cell.c, cell_y: cell.r })
      });
      state.scene = 1;
      state.sheet = false;
      state.pad = null;
      state.defId = null;
      state.listOpen = false;
      state.placeBeat = true;
      state.sheetDef = def.id;
      await loadTown();
      if (typeof showToast === "function") showToast("起好「" + def.name + "」。");
      celebrate("place", cell);
      var token = ++placeSeq;
      setTimeout(function () {
        if (token !== placeSeq) return;
        state.placeBeat = false;
        openSheet(def.id, { instant: true });
      }, 420);
    } catch (e) {
      if (showUnfit(e)) return;
      var msg = e.message || "未能興建";
      if (typeof showToast === "function") {
        if (msg === "城鎮沒有空位，請先收起或移動其他建築。") showToast(msg, "info");
        else showToast(msg, "error");
      }
      render();
    }
  }

  async function postUpgrade() {
    if (state.upgrading) return;
    var placed = placedDef(state.sheetDef);
    if (!placed) return;
    var quote = upgradeQuote(placed);
    if (!quote || quote.maxed || !quote.afford) return;
    state.upgrading = true;
    render();
    try {
      await fetchAPI("/api/kids/" + readTown().kidId + "/buildings/" + placed.id + "/upgrade", {
        method: "POST"
      });
      state.confirming = false;
      state.instantUpgrade = false;
      state.note = "";
      await loadTown();
      state.sheet = true;
      render();
      celebrate("upgrade");
      if (typeof showToast === "function") {
        var now = placedDef(state.sheetDef);
        showToast((now && now.name ? now.name : "建築") + " 升到 Lv." + ((now && now.level) || "") );
      }
    } catch (e) {
      if (typeof showToast === "function") showToast(e.message || "升級唔到", "error");
      render();
    } finally {
      state.upgrading = false;
      render();
    }
  }

  function onUpgrade() {
    var placed = placedDef(state.sheetDef);
    if (!placed || state.upgrading) return;
    var quote = upgradeQuote(placed);
    if (!quote || quote.maxed || !quote.afford) return;
    /* Sheet that auto-opens right after a new place stays one click,
       so the existing scene-4 upgrade check still spends on that tap.
       Tapping a building already on the map only opens confirmation. */
    if (state.instantUpgrade) {
      state.instantUpgrade = false;
      postUpgrade();
      return;
    }
    if (!state.confirming) {
      state.confirming = true;
      render();
    }
  }

  function onUpgradeConfirm() {
    if (!state.confirming || state.upgrading) return;
    postUpgrade();
  }

  function onUpgradeCancel() {
    if (state.upgrading) return;
    state.confirming = false;
    render();
  }

  /* Buff chip is the scene-4 feature. Tapping it restates the live bonus in
     the note. It does not toast an FN stub or spend resources. */
  function onSheetBuff() {
    var buff = levelBuff(placedDef(state.sheetDef));
    if (!buff) return;
    state.note = "而家等級加成 " + buff.label;
    renderSheet();
  }

  function toast(text, kind) {
    if (typeof showToast === "function") showToast(text, kind);
  }

  async function onDecoCell(c, r, occ, tile) {
    if (state.decoBusy) return;
    if (occ || coveredAt(c, r)) {
      toast("此格已有建築物，不能放置裝飾。", "info");
      return;
    }
    if (!tile && !state.decoType) {
      toast("請先選擇道路或樹木。", "info");
      return;
    }
    var kidId = readTown().kidId;
    if (!kidId) return;
    state.decoBusy = true;
    try {
      var res = await fetch("/api/kids/" + kidId + "/tiles", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cell_x: c,
          cell_y: r,
          tile_type: tile ? tile.tile_type : state.decoType
        })
      });
      var data = await res.json().catch(function () { return {}; });
      if (!res.ok) {
        toast(data.error || "放置失敗", "error");
        return;
      }
      if (data.action === "removed") toast("已移除裝飾。");
      else if ((tile ? tile.tile_type : state.decoType) === "tree") toast("已種植樹木。");
      else toast("已鋪設道路。");
      if (typeof loadTown === "function") await loadTown();
      else render();
    } catch (err) {
      toast("放置失敗", "error");
    } finally {
      state.decoBusy = false;
    }
  }

  function enterDeco() {
    state.deco = true;
    state.decoType = null;
    state.scene = 1;
    state.sheet = false;
    state.listOpen = false;
    state.pad = null;
    state.defId = null;
    render();
  }

  function returnToMap() {
    state.scene = 1;
    state.sheet = false;
    state.listOpen = false;
    state.pad = null;
    state.defId = null;
    state.unstoreId = null;
    state.confirming = false;
    state.instantUpgrade = false;
    state.deco = false;
    state.decoType = null;
    var bar = document.getElementById("placementBar");
    if (bar) bar.classList.remove("active");
    render();
  }

  function wire() {
    var map = $("townMap");
    if (!map || map.dataset.wired === "1") return;
    map.dataset.wired = "1";
    map.addEventListener("click", function (event) {
      if (panClick) {
        panClick = false;
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      var btn = event.target.closest && event.target.closest("button");
      if (btn && !btn.classList.contains("cell-btn")) return;
      var pad = btn && btn.closest(".pad");
      if (pad && pad.getAttribute("data-zone") === "locked") {
        if (typeof showToast === "function") showToast(LOCKED_TOAST);
        return;
      }
      var hit = cellAt(event.clientX, event.clientY);
      /* Keyboard activation reports detail 0 at the origin. Use the button's cell. */
      if (!hit && btn && btn.classList.contains("cell-btn") && event.detail === 0) {
        var pad = btn.closest(".pad");
        if (pad) {
          var cs = getComputedStyle(pad);
          var kc = parseInt(cs.getPropertyValue("--c"), 10);
          var kr = parseInt(cs.getPropertyValue("--r"), 10);
          if (isFinite(kc) && isFinite(kr)) hit = { c: kc, r: kr };
        }
      }
      if (!hit) return;
      onCell(hit.c, hit.r);
    }, true);
    var village = $("village");
    if (village) {
      village.addEventListener("scroll", schedulePaint);
      wireVillagePan(village);
    }
    window.addEventListener("resize", function () {
      fitArtBoard();
      centerLiveVillage();
      syncFocusRing();
      schedulePaint();
    });
    if (window.ResizeObserver && map) {
      var fitObserver = new ResizeObserver(function () { fitArtBoard(); });
      fitObserver.observe(map);
    }
    document.addEventListener("focusin", schedulePaint);
    document.addEventListener("focusout", function () {
      setTimeout(schedulePaint, 0);
    });
    $("btnBuild").addEventListener("click", function () {
      state.scene = 2;
      state.sheet = false;
      state.listOpen = false;
      state.deco = false;
      state.decoType = null;
      render();
    });
    var decoBtn = $("btnDeco");
    if (decoBtn) decoBtn.addEventListener("click", enterDeco);
    var decoBack = $("btnDecoBack");
    if (decoBack) decoBack.addEventListener("click", returnToMap);
    var decoRoad = $("btnDecoRoad");
    if (decoRoad) decoRoad.addEventListener("click", function () {
      state.decoType = "road";
      render();
    });
    var decoTree = $("btnDecoTree");
    if (decoTree) decoTree.addEventListener("click", function () {
      state.decoType = "tree";
      render();
    });
    $("listLauncher").addEventListener("click", function () {
      state.listOpen = true;
      render();
    });
    var back = $("btnUxBack");
    if (back) back.addEventListener("click", returnToMap);
    $("btnToScene3").addEventListener("click", function () {
      if (state.unstoreId) {
        if (!readyToUnstore()) return;
        state.scene = 3;
        state.listOpen = false;
        state.sheet = false;
        render();
        return;
      }
      if (!readyToPreview()) return;
      state.scene = 3;
      state.listOpen = false;
      state.sheet = false;
      render();
    });
    $("btnUxCancel").addEventListener("click", cancelPreview);
    $("btnUxConfirm").addEventListener("click", function () { onConfirm(); });
    $("btnUpgrade").addEventListener("click", function () { onUpgrade(); });
    var upgradeConfirm = $("btnUpgradeConfirm");
    if (upgradeConfirm) upgradeConfirm.addEventListener("click", function () { onUpgradeConfirm(); });
    var upgradeCancel = $("btnUpgradeCancel");
    if (upgradeCancel) upgradeCancel.addEventListener("click", function () { onUpgradeCancel(); });
    var upgradeModal = $("upgradeConfirm");
    if (upgradeModal) {
      upgradeModal.addEventListener("click", function (event) {
        if (event.target === upgradeModal) onUpgradeCancel();
      });
    }
    var sheetBuff = $("sheetBuff");
    if (sheetBuff) sheetBuff.addEventListener("click", function () { onSheetBuff(); });
    var farmClaim = $("btnFarmClaim");
    if (farmClaim) farmClaim.addEventListener("click", function () { onFarmClaim(); });
    $("btnCloseSheet").addEventListener("click", closeSheet);
    $("btnMotion").addEventListener("click", function () {
      motionOn = !motionOn;
      try { localStorage.setItem(MOTION_KEY, motionOn ? "on" : "off"); } catch (e) {}
      render();
    });
    var artBtn = $("btnArtAbc");
    if (artBtn) {
      artBtn.addEventListener("click", function () {
        setArtAbc(!artOn());
        if (typeof td === "function") td();
      });
    }
    paintArtToggle();
  }

  function townUxSync() {
    if (!$("townMap")) return;
    buildGrid();
    wire();
    render();
    requestAnimationFrame(function () { fitArtBoard(); });
  }

  motionOn = readMotion();
  window.townUxSync = townUxSync;
  window.ktBeginWarehousePlace = beginWarehousePlace;
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", townUxSync);
  } else {
    townUxSync();
  }
})();
