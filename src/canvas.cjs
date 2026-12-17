"use strict";

const { Notice } = require("obsidian");
const { avoidCards, routeHitsCards } = require("./route-avoid.cjs");


const MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || "");
const PALETTE = Object.freeze(["#4338CA", "#0F766E", "#B45309", "#BE123C", "#0369A1", "#7C3AED"]);
// R37 toolbar: 24px stroke icons (Lucide-style geometry, drawn inline so no host icon API is needed).
const TOOL_ICONS = Object.freeze({
  minus: "M5 12h14",
  plus: "M12 5v14M5 12h14",
  fit: "M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3",
  select: "M5 3a2 2 0 0 0-2 2M19 3a2 2 0 0 1 2 2M21 19a2 2 0 0 1-2 2M5 21a2 2 0 0 1-2-2M9 3h1M14 3h1M9 21h1M14 21h1M3 9v1M21 9v1M3 14v1M21 14v1",
  sparkle: "M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9zM19 15v4M17 17h4",
  grid: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z",
  reset: "M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8M3 3v5h5",
  undo: "M9 14L4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11",
  redo: "M15 14l5-5-5-5M20 9H9.5a5.5 5.5 0 0 0 0 11H13",
  transfer: "M4 7h15m-4-4 4 4-4 4M20 17H5m4-4-4 4 4 4",
  copy: "M9 9h11v11H9zM5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1",
  save: "M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2zM17 21v-8H7v8M7 3v5h8",
  check: "M20 6L9 17l-5-5",
  search: "M11 3a8 8 0 1 0 0 16a8 8 0 1 0 0-16M21 21l-4.3-4.3",
  enter: "M9 10l-5 5 5 5M20 4v7a4 4 0 0 1-4 4H4",
  focus: "M12 2v3M12 19v3M2 12h3M19 12h3M12 6a6 6 0 1 0 0 12a6 6 0 1 0 0-12",
  pan: "M18 11V6a2 2 0 0 0-4 0v0M14 10V4a2 2 0 0 0-4 0v2M10 10.5V6a2 2 0 0 0-4 0v8M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15",
  open: "M15 3h6v6M10 14L21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6",
  code: "M16 18l6-6-6-6M8 6l-6 6 6 6",
  panelOpen: "M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM9 3v18M14 9l3 3-3 3",
  panelClose: "M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM9 3v18M17 15l-3-3 3-3",
  pencil: "M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z",
});
function toolIcon(doc, name) {
  const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", "dbml-icon");
  const path = doc.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", TOOL_ICONS[name] || "");
  svg.appendChild(path);
  return svg;
}
/** Icon + optional short visible label; the accessible name stays the full command name. */
function labelTool(btn, icon, name, short) {
  const doc = btn.ownerDocument;
  const previous = btn.getAttribute("aria-label");
  if (!btn.getAttribute("title") || btn.getAttribute("title") === previous) btn.setAttribute("title", name);
  btn.setAttribute("aria-label", name);
  const parts = [toolIcon(doc, icon)];
  if (short) {
    const span = doc.createElement("span");
    span.className = "dbml-btn-label";
    span.textContent = short;
    parts.push(span);
  } else btn.classList.add("is-icon");
  btn.replaceChildren(...parts);
  return btn;
}
const REL_META = Object.freeze({
  DECLARED: { tone: "declared", dash: null },
  CODE_PATH: { tone: "codepath", dash: "4 4" },
  INFERRED: { tone: "inferred", dash: "7 4" },
});
const CARD_W = 250;
const CARD_GAP_X = 36;
const CARD_GAP_Y = 28;
const GROUP_GAP_X = 64;
const CORNER_R = 14;
const CROW_SIZE = 11;
const CLEAR_MANY = CROW_SIZE + 8; // room for circle + crow's foot at child end
const CLEAR_ONE = 8; // room for cardinality bar at parent end
const COLLAPSED_COLS = 10;
const SURVEY_META_ROOT = "00-AI-Brain/control/40-evidence/db-metadata";
/** Soft cap so a big group (e.g. 18 tables) wraps into several columns instead of one tall pile. */
const MAX_COLUMN_HEIGHT = 720;

/** Table Note: `demo_db/SHOP_2026/dbo.SHOP_ITEM | 63 columns | …` */
function parseSurveyRef(note) {
  const text = String(note || "");
  let m = text.match(/^([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)\/(?:dbo\.)?([A-Za-z0-9_]+)/i);
  if (m) return { pack: m[1], table: m[2] };
  m = text.match(/columns\.csv\s*\|\s*([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)/i);
  if (m) return { pack: m[1], table: null };
  return null;
}

function splitCsvLine(line) {
  const out = [];
  let cur = "";
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQ) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') inQ = false;
      else cur += ch;
    } else if (ch === '"') inQ = true;
    else if (ch === ",") {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

function parseCsv(text) {
  const lines = String(text || "")
    .split(/\r?\n/)
    .filter((l) => l.length);
  if (!lines.length) return [];
  const headers = splitCsvLine(lines[0]).map((h) => h.replace(/^\uFEFF/, ""));
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const cells = splitCsvLine(lines[i]);
    const row = {};
    headers.forEach((h, idx) => {
      row[h] = cells[idx] ?? "";
    });
    rows.push(row);
  }
  return rows;
}

function formatSurveyType(row) {
  const t = String(row.data_type || "unknown").toLowerCase();
  const len = Number(row.max_length);
  const prec = Number(row.precision);
  const scale = Number(row.scale);
  if (["varchar", "nvarchar", "char", "nchar"].includes(t) && Number.isFinite(len) && len > 0) {
    const n = t.startsWith("n") ? Math.floor(len / 2) : len;
    return `${t}(${n === -1 || len === -1 ? "max" : n})`;
  }
  if (["decimal", "numeric"].includes(t) && Number.isFinite(prec)) {
    return `${t}(${prec},${Number.isFinite(scale) ? scale : 0})`;
  }
  return t;
}

function unquoteIdent(value) {
  const text = String(value || "").trim();
  if (text.length >= 2 && text.startsWith('"') && text.endsWith('"')) {
    return text.slice(1, -1).replace(/""/g, '"');
  }
  return text;
}

function splitIdentifierList(value) {
  const text = String(value || "").trim();
  if (!text.startsWith("(") || !text.endsWith(")")) return [unquoteIdent(text)];
  const inner = text.slice(1, -1);
  const parts = [];
  let start = 0;
  let quoted = false;
  for (let i = 0; i < inner.length; i++) {
    if (inner[i] === '"') {
      if (quoted && inner[i + 1] === '"') i++;
      else quoted = !quoted;
    } else if (inner[i] === "," && !quoted) {
      parts.push(unquoteIdent(inner.slice(start, i)));
      start = i + 1;
    }
  }
  parts.push(unquoteIdent(inner.slice(start)));
  return parts.filter(Boolean);
}

function parseRefSide(value) {
  const match = String(value || "").trim().match(/^("(?:""|[^"])*"|[^\s.]+)\s*\.\s*(.+)$/);
  if (!match) return null;
  const columns = splitIdentifierList(match[2]);
  return columns.length ? { table: unquoteIdent(match[1]), columns } : null;
}

function relKindOf(note) {
  const text = String(note || "").toUpperCase();
  if (text.includes("DECLARED")) return "DECLARED";
  if (text.includes("INFERRED")) return "INFERRED";
  return "CODE_PATH";
}

function parseDbml(source) {
  const lines = String(source || "").split(/\r?\n/);
  const tables = [];
  const tableByName = new Map();
  const groups = [];
  const refs = [];
  const positions = new Map();
  let height = 0;
  let projectNote = "";
  let softGroup = null;

  let i = 0;
  while (i < lines.length) {
    const trimmed = lines[i].trim();

    const heightMatch = trimmed.match(/^\/\/\s*height:\s*(\d+)/i);
    if (heightMatch) {
      height = Number(heightMatch[1]) || 0;
      i++;
      continue;
    }

    const posMatch = trimmed.match(/^\/\/\s*@pos\s+(\S+)\s+(-?\d+)\s+(-?\d+)/i);
    if (posMatch) {
      positions.set(posMatch[1], { x: Number(posMatch[2]), y: Number(posMatch[3]) });
      i++;
      continue;
    }

    const sectionMatch = trimmed.match(/^\/\/\s*---\s*([^\s@]+)(?:\s*@\s*\S+)?(?:\s*\(([^)]*)\))?\s*---/);
    if (sectionMatch) {
      softGroup = sectionMatch[1];
      if (!groups.some((g) => g.name === softGroup)) {
        groups.push({ name: softGroup, note: sectionMatch[2] || "", tables: [], soft: true });
      }
      i++;
      continue;
    }

    const tableMatch = trimmed.match(/^Table\s+("(?:""|[^"])*"|\S+)\s*\{$/);
    if (tableMatch) {
      const name = unquoteIdent(tableMatch[1]);
      const columns = [];
      let note = "";
      let depth = 1;
      let indexesDepth = null;
      const uniqueColumns = new Set();
      i++;
      while (i < lines.length && depth > 0) {
        const colLine = lines[i].trim();
        i++;
        if (!colLine) continue;
        if (colLine === "indexes {") {
          depth++;
          indexesDepth = depth;
          continue;
        }
        if (colLine === "checks {") {
          depth++;
          continue;
        }
        if (colLine === "}") {
          if (indexesDepth === depth) indexesDepth = null;
          depth--;
          continue;
        }
        if (depth > 1) {
          if (indexesDepth === depth) {
            const index = colLine.match(/^(\(.+\))\s+\[(.*)\]$/);
            if (index && /\bunique\b/i.test(index[2]) && !/\bwhere\s*:/i.test(index[2])) {
              const indexed = splitIdentifierList(index[1]);
              if (indexed.length === 1) uniqueColumns.add(indexed[0]);
            }
          }
          continue;
        }
        const noteOnly = colLine.match(/^Note:\s*'([^']*)'\s*$/);
        if (noteOnly) {
          note = noteOnly[1];
          continue;
        }
        const colMatch = colLine.match(/^("(?:""|[^"])*"|\S+)\s+([^[]+?)\s*(?:\[(.*)\])?$/);
        if (!colMatch) continue;
        const colName = unquoteIdent(colMatch[1]);
        let colType = colMatch[2].trim();
        if (colType.startsWith('"') && colType.endsWith('"')) colType = unquoteIdent(colType);
        const attrs = colMatch[3] || "";
        const moreMatch = colName.match(/^and_(\d+)_more_columns$/);
        const pk = /\bpk\b/i.test(attrs);
        const notNull = pk || /(?:^|,)\s*not\s+null(?:,|$)/i.test(attrs);
        const nullable = !notNull && /(?:^|,)\s*null(?:,|$)/i.test(attrs);
        columns.push({
          name: colName,
          type: colType,
          pk,
          notNull,
          nullable,
          uq: /(?:^|,)\s*(?:uq|unique)(?:,|$)/i.test(attrs),
          more: moreMatch ? Number(moreMatch[1]) : 0,
        });
      }
      for (const column of columns) if (uniqueColumns.has(column.name)) column.uq = true;
      const table = { name, columns, note, group: softGroup || null };
      tables.push(table);
      tableByName.set(name, table);
      if (softGroup) {
        const g = groups.find((x) => x.name === softGroup);
        if (g && !g.tables.includes(name)) g.tables.push(name);
      }
      continue;
    }

    const groupMatch = trimmed.match(/^TableGroup\s+("(?:""|[^"])*"|\S+)\s*\{$/);
    if (groupMatch) {
      const name = unquoteIdent(groupMatch[1]);
      const groupTables = [];
      let note = "";
      i++;
      while (i < lines.length && lines[i].trim() !== "}") {
        const inner = lines[i].trim();
        i++;
        if (!inner) continue;
        const noteMatch = inner.match(/^Note:\s*'([^']*)'\s*$/);
        if (noteMatch) {
          note = noteMatch[1];
          continue;
        }
        groupTables.push(unquoteIdent(inner));
      }
      i++;
      const existing = groups.find((g) => g.name === name);
      if (existing) {
        existing.tables = groupTables;
        existing.note = note || existing.note;
        existing.soft = false;
      } else {
        groups.push({ name, note, tables: groupTables, soft: false });
      }
      continue;
    }

    const projectMatch = trimmed.match(/^Project\s+(\S+)\s*\{$/);
    if (projectMatch) {
      i++;
      while (i < lines.length && lines[i].trim() !== "}") {
        const inner = lines[i].trim();
        i++;
        const noteMatch = inner.match(/^Note:\s*'([^']*)'\s*$/);
        if (noteMatch) projectNote = noteMatch[1];
      }
      i++;
      continue;
    }

    const refMatch = trimmed.match(/^Ref(?:\s+("(?:""|[^"])*"|[^\s:]+))?\s*:\s*(.+?)\s*([<>-])\s*(.+?)(?:\s+\[([^\]]*)\])?$/);
    if (refMatch) {
      const from = parseRefSide(refMatch[2]);
      const to = parseRefSide(refMatch[4]);
      if (from && to && from.columns.length === to.columns.length) {
        const operator = refMatch[3];
        const attrs = refMatch[5] || "";
        const note = attrs.match(/\bnote:\s*'([^']*)'/i)?.[1] || "";
        const deleteAction = attrs.match(/\bdelete:\s*([A-Za-z_]+)/i)?.[1]?.toLowerCase() || null;
        const updateAction = attrs.match(/\bupdate:\s*([A-Za-z_]+)/i)?.[1]?.toLowerCase() || null;
        const refName = refMatch[1] ? unquoteIdent(refMatch[1]) : null;
        const fromIsDependent = refName?.startsWith(`FK_${from.table}_`) || false;
        const toIsDependent = refName?.startsWith(`FK_${to.table}_`) || false;
        const reverse = operator === "<" || (operator === "-" && toIsDependent && !fromIsDependent);
        const child = reverse ? to : from;
        const parent = reverse ? from : to;
        refs.push({
          name: refName,
          fromTable: child.table,
          fromCol: child.columns[0],
          fromCols: child.columns,
          toTable: parent.table,
          toCol: parent.columns[0],
          toCols: parent.columns,
          note,
          deleteAction,
          updateAction,
          oneToOne: operator === "-",
          directionKnown: operator !== "-" || fromIsDependent !== toIsDependent,
          kind: note ? relKindOf(note) : "DECLARED",
        });
      }
      i++;
      continue;
    }

    i++;
  }

  for (const group of groups) {
    for (const tableName of group.tables) {
      const table = tableByName.get(tableName);
      if (table) table.group = group.name;
    }
  }
  for (const ref of refs) {
    for (const colName of ref.fromCols || [ref.fromCol]) {
      const column = tableByName.get(ref.fromTable)?.columns.find((x) => x.name === colName);
      if (column) column.fk = true;
    }
  }
  for (const table of tables) {
    if (!table.group) table.group = "(ungrouped)";
  }
  if (!groups.length && tables.length) {
    groups.push({ name: "(ungrouped)", note: "", tables: tables.map((t) => t.name), soft: true });
  } else {
    const named = new Set(groups.flatMap((g) => g.tables));
    const orphan = tables.filter((t) => !named.has(t.name)).map((t) => t.name);
    if (orphan.length) {
      let ungrouped = groups.find((g) => g.name === "(ungrouped)");
      if (!ungrouped) {
        ungrouped = { name: "(ungrouped)", note: "", tables: [], soft: true };
        groups.push(ungrouped);
      }
      for (const name of orphan) {
        if (!ungrouped.tables.includes(name)) ungrouped.tables.push(name);
      }
    }
  }

  return { tables, tableByName, groups, refs, height, projectNote, positions };
}

function estimateCardHeight(table) {
  const real = table.columns.filter((c) => !c.more).length;
  const shown = Math.min(10, real);
  const more = real > 10 || table.columns.some((c) => c.more);
  return 36 + shown * 22 + (more ? 22 : 8) + 8;
}

function autoLayout(model, widthOf = () => CARD_W) {
  const layout = new Map();
  let groupOriginX = 24;
  for (const [name,pos] of model.positions) {
    if (model.tableByName.has(name)) groupOriginX = Math.max(groupOriginX,pos.x+widthOf(name)+CARD_GAP_X);
  }
  const topY = 48;

  for (const group of model.groups) {
    if (!group.tables.length) continue;

    // Honour saved // @pos for any table that has one; auto-grid the rest.
    const pending = [];
    for (const name of group.tables) {
      const table = model.tableByName.get(name);
      if (!table) continue;
      const saved = model.positions.get(name);
      if (saved) {
        layout.set(name, { x: saved.x, y: saved.y });
      } else {
        pending.push(table);
      }
    }

    let colX = groupOriginX;
    let colY = topY;
    let columnWidth = 0;
    let groupMaxX = groupOriginX + CARD_W;

    for (const table of pending) {
      const h = estimateCardHeight(table);
      if (colY > topY && colY + h > topY + MAX_COLUMN_HEIGHT) {
        colX += columnWidth + CARD_GAP_X;
        colY = topY;
        columnWidth = 0;
      }
      layout.set(table.name, { x: colX, y: colY });
      colY += h + CARD_GAP_Y;
      columnWidth = Math.max(columnWidth, widthOf(table.name));
      groupMaxX = Math.max(groupMaxX, colX + columnWidth);
    }

    for (const name of group.tables) {
      const pos = layout.get(name);
      if (!pos) continue;
      groupMaxX = Math.max(groupMaxX, pos.x + widthOf(name));
    }

    groupOriginX = groupMaxX + GROUP_GAP_X;
  }
  return layout;
}

/**
 * Beautiful layout (R40): layered (Sugiyama-style) arrangement.
 * 1. Connected components are laid out separately (largest first), unrelated tables go last.
 * 2. Layer = longest parent chain: a referenced (parent) table sits left of every child.
 * 3. Barycenter sweeps order each layer to reduce crossings; children sit level with parents.
 * 4. Tall layers wrap into sub-columns; the gap after a layer widens with the buses it carries.
 * heightOf(name) should return measured card height when available.
 */
const BEAUTIFUL = Object.freeze({ gapY: 36, subGapX: 56, baseGapX: 120, laneW: 14, maxLaneGap: 260, maxColumnH: 2400, compGap: 160 });
function beautifulLayout(model, heightOf, widthOf = () => CARD_W) {
  const hOf = (name) => {
    const h = typeof heightOf === "function" ? heightOf(name) : 0;
    return h > 0 ? h : estimateCardHeight(model.tableByName.get(name) || { columns: [] });
  };
  const names = [];
  for (const group of model.groups) for (const name of group.tables) if (model.tableByName.has(name) && !names.includes(name)) names.push(name);
  for (const name of model.tableByName.keys()) if (!names.includes(name)) names.push(name);
  const parentsOf = new Map(names.map((n) => [n, new Set()]));
  const childrenOf = new Map(names.map((n) => [n, new Set()]));
  for (const ref of model.refs) {
    const c = ref.fromTable, p = ref.toTable;
    if (c === p || !parentsOf.has(c) || !parentsOf.has(p)) continue;
    parentsOf.get(c).add(p);
    childrenOf.get(p).add(c);
  }
  const degree = (n) => parentsOf.get(n).size + childrenOf.get(n).size;

  // Components (undirected).
  const seen = new Set(), comps = [], lonely = [];
  for (const n of names) {
    if (seen.has(n)) continue;
    if (!degree(n)) { seen.add(n); lonely.push(n); continue; }
    const comp = [], queue = [n];
    seen.add(n);
    while (queue.length) {
      const x = queue.shift();
      comp.push(x);
      for (const y of [...parentsOf.get(x), ...childrenOf.get(x)]) if (!seen.has(y)) { seen.add(y); queue.push(y); }
    }
    comps.push(comp);
  }
  comps.sort((a, b) => b.length - a.length);

  function layoutComponent(comp) {
    // Longest-path layering with cycle guard (back edges ignored).
    const layer = new Map(), state = new Map();
    const visit = (n) => {
      if (state.get(n) === 2) return layer.get(n);
      if (state.get(n) === 1) return -1;
      state.set(n, 1);
      let l = 0;
      for (const p of parentsOf.get(n)) { const pl = visit(p); if (pl >= 0) l = Math.max(l, pl + 1); }
      state.set(n, 2);
      layer.set(n, l);
      return l;
    };
    comp.forEach(visit);
    // R41 balance: move each table within [last parent + 1, first child - 1] to the layer
    // that minimises the total span of its edges (long edges are what cross the most).
    for (let pass = 0; pass < 6; pass++) {
      let moved = false;
      for (const n of comp) {
        const here = layer.get(n);
        const ps = [...parentsOf.get(n)].map((q) => layer.get(q)).filter((l) => l < here);
        const cs = [...childrenOf.get(n)].map((q) => layer.get(q)).filter((l) => l > here);
        const lo = ps.length ? Math.max(...ps) + 1 : 0;
        const hi = cs.length ? Math.min(...cs) - 1 : lo;
        if (hi < lo) continue;
        let best = here, bestCost = Infinity;
        for (let l = lo; l <= hi; l++) {
          const cost = ps.reduce((t, x) => t + l - x, 0) + cs.reduce((t, x) => t + x - l, 0);
          if (cost < bestCost || (cost === bestCost && Math.abs(l - here) < Math.abs(best - here))) { best = l; bestCost = cost; }
        }
        if (best !== here) { layer.set(n, best); moved = true; }
      }
      if (!moved) break;
    }
    const minLayer = Math.min(...comp.map((n) => layer.get(n)));
    for (const n of comp) layer.set(n, layer.get(n) - minLayer);
    const layers = [];
    for (const n of comp) (layers[layer.get(n)] ||= []).push(n);
    for (let i = 0; i < layers.length; i++) layers[i] ||= [];
    // Initial order: hubs first.
    layers.forEach((L) => L.sort((a, b) => degree(b) - degree(a)));
    const pos = new Map();
    const index = () => layers.forEach((L) => L.forEach((n, i) => pos.set(n, i / Math.max(1, L.length - 1))));
    index();
    const bary = (n, side) => {
      const ns = [...side.get(n)].filter((m) => pos.has(m));
      return ns.length ? ns.reduce((t, m) => t + pos.get(m), 0) / ns.length : pos.get(n);
    };
    for (let sweep = 0; sweep < 8; sweep++) {
      const down = sweep % 2 === 0;
      const order = down ? layers.map((_, i) => i).slice(1) : layers.map((_, i) => i).reverse().slice(1);
      for (const i of order) {
        const key = new Map(layers[i].map((n) => [n, bary(n, down ? parentsOf : childrenOf)]));
        layers[i].sort((a, b) => key.get(a) - key.get(b));
        layers[i].forEach((n, k) => pos.set(n, k / Math.max(1, layers[i].length - 1)));
      }
    }

    // R41 transpose: swap neighbours in a layer while that removes crossings with every
    // other layer (positions normalised per layer, so long edges count too).
    const neighbours = (n) => [...parentsOf.get(n), ...childrenOf.get(n)].filter((m) => pos.has(m) && layer.get(m) !== layer.get(n));
    const crossPair = (u, v) => {
      let c = 0;
      for (const a of neighbours(u)) for (const b of neighbours(v)) {
        const sideA = layer.get(a) < layer.get(u), sideB = layer.get(b) < layer.get(v);
        if (sideA === sideB && pos.get(a) > pos.get(b)) c++;
      }
      return c;
    };
    for (let round = 0; round < 12; round++) {
      let improved = false;
      for (const L of layers) {
        for (let i = 0; i < L.length - 1; i++) {
          const u = L[i], v = L[i + 1];
          if (crossPair(v, u) < crossPair(u, v)) {
            L[i] = v; L[i + 1] = u;
            L.forEach((n, k) => pos.set(n, k / Math.max(1, L.length - 1)));
            improved = true;
          }
        }
      }
      if (!improved) break;
    }

    // Place columns left → right; y follows parents (or children for the first layer).
    const place = new Map();
    let x = 0;
    const centre = (n) => place.get(n).y + hOf(n) / 2;
    const stack = (list, colX, want) => {
      const cols = [];
      let col = [], used = 0;
      for (const n of list) {
        const h = hOf(n);
        if (col.length && used + h > BEAUTIFUL.maxColumnH) { cols.push(col); col = []; used = 0; }
        col.push(n); used += h + BEAUTIFUL.gapY;
      }
      if (col.length) cols.push(col);
      let cx = colX;
      for (const c of cols) {
        let cursor = 0;
        for (const n of c) {
          const h = hOf(n);
          const target = cols.length === 1 && want ? want(n) : null;
          const y = target == null ? cursor : Math.max(cursor, target - h / 2);
          place.set(n, { x: cx, y });
          cursor = y + h + BEAUTIFUL.gapY;
        }
        cx += Math.max(...c.map(widthOf)) + BEAUTIFUL.subGapX;
      }
      return cx - BEAUTIFUL.subGapX;
    };
    layers.forEach((L, i) => {
      const want = i === 0 ? null : (n) => {
        const ps = [...parentsOf.get(n)].filter((p) => place.has(p));
        return ps.length ? ps.reduce((t, p) => t + centre(p), 0) / ps.length : null;
      };
      const right = stack(L, x, want);
      const buses = new Set(L.filter((n) => childrenOf.get(n).size)).size;
      x = right + Math.min(BEAUTIFUL.maxLaneGap, BEAUTIFUL.baseGapX + buses * BEAUTIFUL.laneW);
    });
    // Re-centre the first layer on its children (single column only), keeping order.
    if (layers[0]?.length) {
      const first = layers[0];
      const x0 = place.get(first[0]).x;
      if (first.every((n) => place.get(n).x === x0)) {
        let cursor = 0;
        for (const n of first) {
          const kids = [...childrenOf.get(n)].filter((k) => place.has(k));
          const h = hOf(n);
          const target = kids.length ? kids.reduce((t, k) => t + centre(k), 0) / kids.length - h / 2 : cursor;
          const y = Math.max(cursor, target);
          place.get(n).y = y;
          cursor = y + h + BEAUTIFUL.gapY;
        }
      }
    }
    const minY = Math.min(...[...place.values()].map((p) => p.y));
    for (const p of place.values()) p.y -= minY;
    const w = Math.max(...[...place].map(([n, p]) => p.x + widthOf(n)));
    const h = Math.max(...[...place].map(([n, p]) => p.y + hOf(n)));
    return { place, w, h };
  }

  const blocks = comps.map(layoutComponent);
  if (lonely.length) {
    // Unrelated tables: a compact grid, about square.
    const place = new Map();
    const perCol = Math.max(1, Math.ceil(Math.sqrt(lonely.length)));
    let x = 0, y = 0, colW = 0, k = 0;
    for (const n of lonely) {
      if (k && k % perCol === 0) { x += colW + CARD_GAP_X; y = 0; colW = 0; }
      place.set(n, { x, y });
      y += hOf(n) + BEAUTIFUL.gapY;
      colW = Math.max(colW, widthOf(n));
      k++;
    }
    blocks.push({ place, w: Math.max(...[...place].map(([n, p]) => p.x + widthOf(n))), h: Math.max(...[...place].map(([n, p]) => p.y + hOf(n))) });
  }
  // Shelf-pack blocks: rows no wider than the widest block or ~1.6 × sqrt(total area).
  const area = blocks.reduce((t, b) => t + b.w * b.h, 0);
  const rowMax = Math.max(...blocks.map((b) => b.w), Math.sqrt(area) * 1.6);
  const layout = new Map();
  let bx = 40, by = 40, rowH = 0;
  for (const b of blocks) {
    if (bx > 40 && bx + b.w > 40 + rowMax) { bx = 40; by += rowH + BEAUTIFUL.compGap; rowH = 0; }
    for (const [n, p] of b.place) layout.set(n, { x: Math.round(bx + p.x), y: Math.round(by + p.y) });
    bx += b.w + BEAUTIFUL.compGap;
    rowH = Math.max(rowH, b.h);
  }
  return layout;
}

/** Orthogonal polyline with rounded corners (dbdiagram-style). */
function roundedOrthoPath(points, radius = CORNER_R) {
  if (points.length < 2) return "";
  if (points.length === 2) {
    return `M ${points[0].x} ${points[0].y} L ${points[1].x} ${points[1].y}`;
  }
  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length - 1; i++) {
    const prev = points[i - 1];
    const cur = points[i];
    const next = points[i + 1];
    const inDx = cur.x - prev.x;
    const inDy = cur.y - prev.y;
    const outDx = next.x - cur.x;
    const outDy = next.y - cur.y;
    const inLen = Math.hypot(inDx, inDy) || 1;
    const outLen = Math.hypot(outDx, outDy) || 1;
    const r = Math.min(radius, inLen / 2, outLen / 2);
    const before = {
      x: cur.x - (inDx / inLen) * r,
      y: cur.y - (inDy / inLen) * r,
    };
    const after = {
      x: cur.x + (outDx / outLen) * r,
      y: cur.y + (outDy / outLen) * r,
    };
    d += ` L ${before.x} ${before.y} Q ${cur.x} ${cur.y} ${after.x} ${after.y}`;
  }
  const last = points[points.length - 1];
  d += ` L ${last.x} ${last.y}`;
  return d;
}

/**
 * dbdiagram-style orthogonal bus: children meet a shared vertical trunk near the parent,
 * then enter the parent column (rounded elbows via roundedOrthoPath).
 */
function routeBus(x1, y1, x2, y2, busX) {
  if (Math.abs(x1 - busX) < 1 && Math.abs(y1 - y2) < 1) {
    return clearArrowEnds([
      { x: x1, y: y1 },
      { x: x2, y: y2 },
    ]);
  }
  return clearArrowEnds([
    { x: x1, y: y1 },
    { x: busX, y: y1 },
    { x: busX, y: y2 },
    { x: x2, y: y2 },
  ]);
}

function routeOrthogonal(x1, y1, x2, y2, lane = 0) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const laneOff = lane * 22;
  if (Math.abs(dx) < 2 && Math.abs(dy) < 2) return [{ x: x1, y: y1 }, { x: x2, y: y2 }];

  if (Math.abs(dx) >= Math.abs(dy)) {
    const mx = x1 + dx * (0.45 + (lane % 5) * 0.06) + laneOff;
    return clearArrowEnds([
      { x: x1, y: y1 },
      { x: mx, y: y1 },
      { x: mx, y: y2 },
      { x: x2, y: y2 },
    ]);
  }
  const my = y1 + dy * (0.45 + (lane % 5) * 0.06) + laneOff;
  return clearArrowEnds([
    { x: x1, y: y1 },
    { x: x1, y: my },
    { x: x2, y: my },
    { x: x2, y: y2 },
  ]);
}

/** Pull ends back so crow's foot / one-bar sit just outside the card border. */
function clearArrowEnds(points, clearStart = CLEAR_MANY, clearEnd = CLEAR_ONE) {
  if (!points || points.length < 2) return points;
  const out = points.map((p) => ({ x: p.x, y: p.y }));
  const s0 = out[0];
  const s1 = out[1];
  const sdx = s1.x - s0.x;
  const sdy = s1.y - s0.y;
  const slen = Math.hypot(sdx, sdy) || 1;
  const spull = Math.min(clearStart, slen * 0.45);
  s0.x = s0.x + (sdx / slen) * spull;
  s0.y = s0.y + (sdy / slen) * spull;

  const a = out[out.length - 2];
  const b = out[out.length - 1];
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const pull = Math.min(clearEnd, len * 0.45);
  b.x = b.x - (dx / len) * pull;
  b.y = b.y - (dy / len) * pull;
  return out;
}

/** @deprecated alias kept for tests */
function clearArrowTip(points, clear = CLEAR_ONE) {
  return clearArrowEnds(points, 0, clear);
}

function clonePts(pts) {
  return (pts || []).map((p) => ({ x: p.x, y: p.y }));
}

function nearlyEq(a, b, eps = 1.25) {
  return Math.abs(a - b) < eps;
}

function isVertSeg(a, b) {
  return Math.abs(a.x - b.x) <= Math.abs(a.y - b.y);
}

/** Drop redundant colinear corners; keep orthogonal polylines tidy. */
function collapseColinear(pts) {
  if (!pts || pts.length <= 2) return clonePts(pts);
  const out = [{ x: pts[0].x, y: pts[0].y }];
  for (let i = 1; i < pts.length - 1; i++) {
    const prev = out[out.length - 1];
    const cur = pts[i];
    const next = pts[i + 1];
    if (nearlyEq(prev.x, cur.x) && nearlyEq(prev.y, cur.y)) continue;
    const colV = nearlyEq(prev.x, cur.x) && nearlyEq(cur.x, next.x);
    const colH = nearlyEq(prev.y, cur.y) && nearlyEq(cur.y, next.y);
    if (colV || colH) continue;
    out.push({ x: cur.x, y: cur.y });
  }
  const last = pts[pts.length - 1];
  const tail = out[out.length - 1];
  if (!nearlyEq(tail.x, last.x) || !nearlyEq(tail.y, last.y)) out.push({ x: last.x, y: last.y });
  return out;
}

function defaultOrthoPoints(x1, y1, x2, y2, lane = 0) {
  const mx = x1 + (x2 - x1) * 0.45 + lane * 20;
  return [
    { x: x1, y: y1 },
    { x: mx, y: y1 },
    { x: mx, y: y2 },
    { x: x2, y: y2 },
  ];
}

/** Point at ~50% arc length along an orthogonal polyline (for edge labels). */
function pathMidpoint(points) {
  if (!points || !points.length) return { x: 0, y: 0 };
  if (points.length === 1) return { x: points[0].x, y: points[0].y };
  let total = 0;
  const segLens = [];
  for (let i = 0; i < points.length - 1; i++) {
    const len = Math.hypot(points[i + 1].x - points[i].x, points[i + 1].y - points[i].y);
    segLens.push(len);
    total += len;
  }
  if (total < 1) {
    return {
      x: (points[0].x + points[points.length - 1].x) / 2,
      y: (points[0].y + points[points.length - 1].y) / 2,
    };
  }
  let remain = total * 0.5;
  for (let i = 0; i < segLens.length; i++) {
    const len = segLens[i];
    if (remain <= len || i === segLens.length - 1) {
      const t = len < 1 ? 0.5 : remain / len;
      const a = points[i];
      const b = points[i + 1];
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    }
    remain -= len;
  }
  const last = points[points.length - 1];
  return { x: last.x, y: last.y };
}

/**
 * Refresh pinned ends onto a saved route.
 * Interior elbows follow the end deltas (fixes “stuck bus” when dragging a linked group).
 */
function reanchorRoute(saved, x1, y1, x2, y2, lane = 0) {
  if (!saved || saved.length < 4) return defaultOrthoPoints(x1, y1, x2, y2, lane);
  const pts = clonePts(saved);
  const n = pts.length;
  const dx1 = x1 - pts[0].x;
  const dy1 = y1 - pts[0].y;
  const dx2 = x2 - pts[n - 1].x;
  const dy2 = y2 - pts[n - 1].y;
  pts[0] = { x: x1, y: y1 };
  pts[n - 1] = { x: x2, y: y2 };
  for (let i = 1; i < n - 1; i++) {
    const t = i / (n - 1);
    pts[i].x += dx1 * (1 - t) + dx2 * t;
    pts[i].y += dy1 * (1 - t) + dy2 * t;
  }
  // Keep entry/exit stubs horizontal against the column anchors.
  pts[1].y = y1;
  if (Math.abs(pts[1].x - x1) < 1) pts[1].x = x1 + (x2 >= x1 ? 48 : -48);
  pts[n - 2].y = y2;
  if (Math.abs(pts[n - 2].x - x2) < 1) {
    pts[n - 2].x = x2 + (x1 >= x2 ? 48 : -48);
  }
  return pts;
}

/**
 * Expand once so a pinned-end segment becomes independently movable.
 * Returns { pts, segIndex, axis }.
 */
function prepareSegmentDrag(input, si) {
  let pts = clonePts(input);
  const n = pts.length;
  if (si < 0 || si >= n - 1) return { pts, segIndex: Math.max(0, si), axis: "v" };
  const a = pts[si];
  const b = pts[si + 1];
  const vert = isVertSeg(a, b);
  const startPinned = si === 0;
  const endPinned = si + 1 === n - 1;

  if (vert) {
    if (startPinned && endPinned) {
      const my = (a.y + b.y) / 2;
      // U-jog: start -H- midTop -V- midBot -H- end (vertical center is editable)
      pts = [
        { x: a.x, y: a.y },
        { x: a.x + 24, y: a.y },
        { x: a.x + 24, y: my },
        { x: a.x + 24, y: b.y },
        { x: b.x, y: b.y },
      ];
      return { pts, segIndex: 2, axis: "v" };
    }
    if (startPinned) {
      pts.splice(1, 0, { x: a.x, y: a.y });
      return { pts, segIndex: 1, axis: "v" };
    }
    if (endPinned) {
      pts.splice(n - 1, 0, { x: b.x, y: b.y });
      return { pts, segIndex: si, axis: "v" };
    }
    return { pts, segIndex: si, axis: "v" };
  }

  if (startPinned && endPinned) {
    const mx = (a.x + b.x) / 2;
    pts = [
      { x: a.x, y: a.y },
      { x: mx, y: a.y },
      { x: mx, y: a.y + 24 },
      { x: b.x, y: a.y + 24 },
      { x: b.x, y: b.y },
    ];
    return { pts, segIndex: 2, axis: "h" };
  }
  if (startPinned) {
    const leadX = a.x + (b.x - a.x) * 0.4 || a.x + 24;
    pts.splice(1, 0, { x: leadX, y: a.y }, { x: leadX, y: a.y });
    return { pts, segIndex: 2, axis: "h" };
  }
  if (endPinned) {
    const leadX = a.x + (b.x - a.x) * 0.6 || b.x - 24;
    pts.splice(si + 1, 0, { x: leadX, y: a.y }, { x: leadX, y: b.y });
    return { pts, segIndex: si, axis: "h" };
  }
  return { pts, segIndex: si, axis: "h" };
}

/** Move one orthogonal segment; endpoints stay pinned. No collapse (call on pointerup). */
function applySegmentDrag(pts, segIndex, axis, pointer) {
  const out = clonePts(pts);
  const i = segIndex;
  if (i < 0 || i >= out.length - 1) return out;
  if (axis === "v") {
    const x = pointer.x;
    if (i > 0) out[i].x = x;
    if (i + 1 < out.length - 1) out[i + 1].x = x;
    return out;
  }
  const y = pointer.y;
  if (i > 0) out[i].y = y;
  if (i + 1 < out.length - 1) out[i + 1].y = y;
  return out;
}

/** Move an interior corner; keep adjacent segments orthogonal. */
function applyCornerDrag(pts, cornerIndex, pointer) {
  const out = clonePts(pts);
  if (cornerIndex <= 0 || cornerIndex >= out.length - 1) return out;
  const prev = out[cornerIndex - 1];
  const next = out[cornerIndex + 1];
  const cur = out[cornerIndex];
  if (nearlyEq(prev.y, cur.y)) {
    cur.x = pointer.x;
    cur.y = prev.y;
    if (cornerIndex + 1 < out.length - 1) next.x = cur.x;
  } else {
    cur.y = pointer.y;
    cur.x = prev.x;
    if (cornerIndex + 1 < out.length - 1) next.y = cur.y;
  }
  return out;
}

/**
 * World Y of a column row center.
 * Use getBoundingClientRect / camera scale — offsetTop+parentElement double-counts
 * when the card is position:absolute (offsetParent skips body).
 */
function columnAnchorY(cardEl, colName, cardTop, fallbackY, scale = 1) {
  if (!cardEl || !colName) return fallbackY;
  const s = scale > 0.0001 ? scale : 1;
  const want = String(colName);
  let row =
    cardEl.querySelector(`.dbml-row[data-col="${cssEscape(want)}"]`) ||
    null;
  if (!row) {
    const rows = cardEl.querySelectorAll(".dbml-row");
    for (const r of rows) {
      const nameEl = r.querySelector(".dbml-col-name");
      if (nameEl && nameEl.textContent === want) {
        row = r;
        break;
      }
      if (nameEl && nameEl.textContent.toLowerCase() === want.toLowerCase()) {
        row = r;
        break;
      }
    }
  }
  if (!row) return fallbackY;
  const cardRect = cardEl.getBoundingClientRect();
  const rowRect = row.getBoundingClientRect();
  if (!cardRect.height || !rowRect.height) {
    return cardTop + row.offsetTop + row.offsetHeight / 2;
  }
  const localMid = (rowRect.top + rowRect.height / 2 - cardRect.top) / s;
  return cardTop + localMid;
}

function cssEscape(value) {
  if (typeof CSS !== "undefined" && typeof CSS.escape === "function") return CSS.escape(value);
  return String(value).replace(/[^a-zA-Z0-9_-]/g, "\\$&");
}

function edgeLabelKey(ref) {
  return JSON.stringify([ref.fromTable, ref.fromCols || [ref.fromCol],
    ref.toTable, ref.toCols || [ref.toCol], ref.name || ""]);
}

function sampleLabelPath(path, total) {
  const count = Math.min(256, Math.max(16, Math.ceil(total / 5)));
  return Array.from({length: count + 1}, (_, i) => path.getPointAtLength(total * i / count));
}

function nearestLabelOffset(samples, point, preferred) {
  let best = preferred, bestDistance = Infinity;
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1], b = samples[i];
    const dx = b.x - a.x, dy = b.y - a.y;
    const length2 = dx * dx + dy * dy;
    if (length2 < 1e-9) continue;
    const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / length2));
    const distance = (a.x + t * dx - point.x) ** 2 + (a.y + t * dy - point.y) ** 2;
    const offset = (i - 1 + t) / (samples.length - 1);
    if (distance < bestDistance - 1e-7 || (Math.abs(distance - bestDistance) <= 1e-7 &&
        Math.abs(offset - preferred) < Math.abs(best - preferred))) {
      best = offset;
      bestDistance = distance;
    }
  }
  return best;
}

function renderDiagram(host, model, options = {}) {
  const document = host.ownerDocument;
  const window = document.defaultView;
  const requestAnimationFrame = window.requestAnimationFrame.bind(window);
  let disposed = false;
  host.empty();
  host.addClass("dbml-shell");
  const app = options.app || null;
  const markdown = options.markdown;
  let wheelPan = !markdown || markdown.wheelPan;

  if (!model.tables.length && !options.inline) {
    host.createDiv({ cls: "dbml-empty", text: "No Table blocks found in this DBML." });
    return;
  }

  // Infinite canvas camera (screen = world * scale + translate). No scroll bars / edges.
  const inline = options.inline;
  const cam = inline?.state?.cam ? {...inline.state.cam} : { x: 0, y: 0, scale: 0.85 };
  const ZOOM_MIN = 0.05;
  const ZOOM_MAX = 4;
  const layout = autoLayout(model);
  const selected = new Set();
  const groupColor = new Map();
  model.groups.forEach((group, index) => {
    // A TableGroup [color: …] keeps its own color; others take the palette by position.
    groupColor.set(group.name, group.color || PALETTE[index % PALETTE.length]);
  });

  const toolbar = host.createDiv({ cls: "dbml-toolbar" });
  const titleWrap = toolbar.createDiv();
  titleWrap.createDiv({ cls: "dbml-title", text: options.title || "DBML ERD" });
  const tally = (n, name) => `${n} ${name}${n === 1 ? "" : "s"}`;
  titleWrap.createDiv({
    cls: "dbml-meta",
    text: `${tally(model.tables.length, "table")} · ${tally(model.refs.length, "relationship")}${markdown ? " · Read-only preview · Layout changes here are not saved" : " · Click a line to edit its route · Click a parent table to show direction"}`,
  });

  const tools = toolbar.createDiv({ cls: "dbml-tools" });
  // R37 lifecycle order: mode (prepended by the editor) → find → view → arrange → keep.
  const group = (name, label) => tools.createDiv({ cls: `dbml-group is-${name}`, attr: { role: "group", "aria-label": label } });
  // Undo/redo for the open file (studio only): table, label and line moves, arranging, and schema edits.
  const historyGroup = inline?.travel ? group("history", "Undo and redo") : null;
  const findGroup = group("find", "Find tables");
  const viewGroup = group("view", "View controls");
  const arrangeGroup = group("arrange", "Arrange layout");
  const keepGroup = group("keep", "Keep changes");
  if (options.transfer) {
    const transfer = labelTool(keepGroup.createEl("button", {
      attr: { type: "button", title: "Import or export schema and images" },
    }), "transfer", "Import / Export", "Transfer");
    transfer.addEventListener("click", options.transfer);
  }
  const zoomGroup = viewGroup.createDiv({ cls: "dbml-segment" });
  const zoomOut = labelTool(zoomGroup.createEl("button", { attr: { type: "button", title: "Zoom out" } }), "minus", "Zoom out");
  const zoomReset = zoomGroup.createEl("button", { text: "85%", cls: "dbml-zoom-level", attr: { type: "button", title: "Reset zoom" } });
  const zoomIn = labelTool(zoomGroup.createEl("button", { attr: { type: "button", title: "Zoom in" } }), "plus", "Zoom in");
  const fitBtn = labelTool(viewGroup.createEl("button", { attr: { type: "button", title: "Fit diagram to view" } }), "fit", "Fit");
  const beautifulBtn = labelTool(arrangeGroup.createEl("button", {
    cls: "dbml-beautiful-btn",
    attr: { type: "button", title: "Beautiful · expand columns, arrange related tables and route connectors" },
  }), "sparkle", "Beautiful", "Beautiful");
  const selectAllBtn = labelTool(arrangeGroup.createEl("button", { attr: { type: "button", title: "Select all tables to move them together" } }), "select", "Select All");
  const resetLayout = labelTool(arrangeGroup.createEl("button", { attr: { type: "button", title: "Reset Layout · restore the default layout" } }), "reset", "Reset Layout");
  const copyBtn = labelTool(keepGroup.createEl("button", { attr: { type: "button", title: "Copy DBML · copy the source text" } }), "copy", "Copy DBML");

  if (markdown) {
    const panBtn = viewGroup.createEl("button", { text: "Pan with wheel", attr: {
      type: "button", "aria-pressed": String(wheelPan),
      title: "Toggle two-finger or wheel pan. When off, scrolling moves the note. Pinch or Ctrl + wheel still zooms."
    } });
    labelTool(panBtn, "pan", "Pan with wheel");
    panBtn.addEventListener("click", () => {
      wheelPan = !wheelPan;
      panBtn.setAttribute("aria-pressed", String(wheelPan));
    });
    if (markdown.onOpen) {
      const openBtn = labelTool(keepGroup.createEl("button", { attr: {
        type: "button", title: "Open the linked DBML file"
      } }), "open", "Open source", "Open");
      openBtn.addEventListener("click", markdown.onOpen);
    }
  }

  const positionSave = options.save && labelTool(keepGroup.createEl("button",{cls:"dbml-save-btn",attr:{type:"button",title:"Save table, label and line positions."}}),"save","Save Positions","Save");
  let savedTimer = 0;
  const toolWin = host.ownerDocument.defaultView;
  // Layout lifecycle shown on the Save button: idle → unsaved changes → saving → saved.
  function setLayoutState(state) {
    if (!positionSave || disposed) return;
    toolWin.clearTimeout(savedTimer);
    positionSave.dataset.state = state;
    const label = positionSave.querySelector(".dbml-btn-label");
    if (label) label.textContent = state === "saving" ? "Saving…" : state === "saved" ? "Saved" : "Save";
    const icon = positionSave.querySelector(".dbml-icon path");
    if (icon) icon.setAttribute("d", TOOL_ICONS[state === "saved" ? "check" : "save"]);
    if (state === "saved") savedTimer = toolWin.setTimeout(() => { if (positionSave.dataset.state === "saved") setLayoutState("idle"); }, 1800);
  }
  const markLayoutDirty = () => setLayoutState("dirty");
  if (positionSave) setLayoutState("idle");
  if (positionSave) positionSave.addEventListener("click",async()=>{
    if (disposed || positionSave.disabled || (inline && !inline.canSaveLayout())) return;
    positionSave.disabled = true;
    const previous = positionSave.dataset.state;
    setLayoutState("saving");
    inline?.layoutBusy(true);
    try {
      const savedRoutes = new Map();
      if (options.routes?.stable) for (const [key,points] of routeWays) {
        if (autoRouteKeys.has(key)) continue;
        const index=Number(/^edge:(\d+)$/.exec(key)?.[1]);
        const ref=Number.isInteger(index)?model.refs[index]:null;
        if (ref) {
          const a=layout.get(ref.fromTable), b=layout.get(ref.toTable), self=ref.fromTable===ref.toTable;
          const autoFrom=self || (a.x+cardWidth(ref.fromTable)/2 <= b.x+cardWidth(ref.toTable)/2);
          const autoTo=self || !autoFrom, side=routeSides.get(key)||{};
          savedRoutes.set(edgeLabelKey(ref),{points:points.map(p=>[p.x,p.y]),sides:{
            from:side.from|| (autoFrom?"R":"L"),to:side.to|| (autoTo?"R":"L")
          },ends:[ref.fromTable,ref.toTable].map(table=>({table,...layout.get(table)}))});
        }
      }
      const result = await options.save(layout, labelPositions, savedRoutes);
      if (!disposed) {
        inline?.saved?.();
        setLayoutState("saved");
        new Notice(options.savedMessage ? options.savedMessage(result) : "Table, label and line positions saved.");
      }
    } catch (error) {
      setLayoutState(previous === "idle" ? "idle" : "dirty");
      if (!disposed) new Notice(error?.userMessage || "Could not confirm that positions were saved. Reopen the diagram.");
    } finally {
      inline?.layoutBusy(false);
      positionSave.disabled = false;
    }
  });
  const status = inline && toolbar.createEl("span",{cls:"dbl-status",attr:{role:"status","aria-live":"polite"}});
  const historyKeys = MAC ? ["⌘Z", "⇧⌘Z"] : ["Ctrl+Z", "Ctrl+Y"];
  const undoBtn = historyGroup && labelTool(historyGroup.createEl("button", { cls: "dbml-undo-btn", attr: { type: "button" } }), "undo", "Undo", "Undo");
  const redoBtn = historyGroup && labelTool(historyGroup.createEl("button", { cls: "dbml-redo-btn", attr: { type: "button" } }), "redo", "Redo", "Redo");
  undoBtn?.addEventListener("click", () => { void inline.travel(-1); });
  redoBtn?.addEventListener("click", () => { void inline.travel(1); });
  // The studio says what can be undone or redone; the buttons are off when there is nothing.
  function showHistory({ undo = null, redo = null, enabled = false } = {}) {
    if (!undoBtn || disposed) return;
    undoBtn.disabled = !enabled || !undo;
    redoBtn.disabled = !enabled || !redo;
    undoBtn.title = undo ? `Undo ${undo} (${historyKeys[0]})` : "Nothing to undo";
    redoBtn.title = redo ? `Redo ${redo} (${historyKeys[1]})` : "Nothing to redo";
  }
  showHistory();
  // Shown only in Edit Schema mode (CSS) while a line is selected.
  const unlinkBtn = inline?.unlink ? document.createElement("button") : null;
  if (unlinkBtn) {
    unlinkBtn.type = "button";
    unlinkBtn.className = "dbml-unlink-btn";
    unlinkBtn.textContent = "Remove Relationship";
    unlinkBtn.title = "Remove the selected relationship from the draft · Delete. Its columns are kept; nothing is written until Save DBML.";
  }
  if (unlinkBtn) unlinkBtn.hidden = true;
  const selectedRef = () => {
    const index = /^edge:(\d+)$/.exec(selectedEdgeKey || "")?.[1];
    return index === undefined ? null : model.refs[Number(index)] || null;
  };
  const removeSelectedRelationship = () => {
    const ref = selectedRef();
    if (!ref || !inline?.unlink) return false;
    return inline.unlink({fromTable:ref.fromTable,fromCols:[...(ref.fromCols||[ref.fromCol])],toTable:ref.toTable,toCols:[...(ref.toCols||[ref.toCol])]});
  };
  unlinkBtn?.addEventListener("click", () => removeSelectedRelationship());
  // It floats over the diagram, so the board's pan and marquee must not see its press.
  unlinkBtn?.addEventListener("pointerdown", (ev) => ev.stopPropagation());
  const linkPicker = inline && host.createDiv({cls:"dbl-keyboard-link",attr:{role:"group","aria-label":"Connect foreign key"}});
  if (linkPicker) linkPicker.hidden = true;
  const form = inline && host.createDiv();
  const trigger = inline?.mount(tools, form, status);
  const legend = host.createDiv({ cls: "dbml-legend" });
  model.groups.forEach((group, index) => {
    if (!group.tables.length) return;
    const item = legend.createDiv({ cls: "dbml-legend-item" });
    item.createEl("i", {
      cls: "dbml-dot",
      attr: { style: `background:${groupColor.get(group.name)}` },
    });
    item.createEl("span", { text: `${group.name} (${group.tables.length})` });
  });
  for (const [kind, meta] of Object.entries(REL_META)) {
    const item = legend.createDiv({ cls: "dbml-legend-item" });
    item.createEl("i", { cls: `dbml-legend-line is-${meta.tone}` });
    item.createEl("span", { text: kind });
  }

  const viewport = host.createDiv({ cls: "dbml-viewport" });
  // Fill the shell (75vh). Do not use DBML // height: — that left a short strip.

  const canvas = viewport.createDiv({ cls: "dbml-canvas" });
  if (unlinkBtn) viewport.append(unlinkBtn); // floats above the canvas; appearing never shifts the layout
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.classList.add("dbml-edges");
  canvas.appendChild(svg);
  // Keep defs node empty (markers drawn as geometry so crow's foot stays sharp when zoomed)
  const defs = document.createElementNS("http://www.w3.org/2000/svg", "defs");
  svg.appendChild(defs);

  // R42 flow overlay (dbdiagram-style): only the highlighted paths, sized to what is on screen,
  // on their own layer. Animating dots here never repaints the edge layer or the cards.
  const flowSvg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  flowSvg.classList.add("dbml-flow-layer");
  flowSvg.setAttribute("aria-hidden", "true");
  flowSvg.style.display = "none";
  canvas.appendChild(flowSvg);
  let flowItems = [], litRows = [], flowFrame = 0, flowCover = null;
  const rafWin = host.ownerDocument.defaultView;
  const board = canvas.createDiv({ cls: "dbml-board" });
  const marquee = board.createDiv({ cls: "dbml-marquee" });
  marquee.style.display = "none";
  if (!model.tables.length) viewport.createDiv({cls:"dbl-empty",text:"Add a table or show the DBML source to get started."});
  const tableEls = new Map();
  const cardWidth = name => tableEls.get(name)?.offsetWidth || CARD_W;
  const syncNameAccess = card => {
    for (const name of card.querySelectorAll(".dbml-col-name")) {
      const clipped = name.clientWidth > 0 && name.scrollWidth - name.clientWidth > 1;
      const row = name.parentElement;
      if (clipped) {
        name.tabIndex = 0;
        row.dataset.fullName = name.textContent;
      } else if (row.dataset.fullName !== undefined) {
        name.removeAttribute("tabindex");
        delete row.dataset.fullName;
      }
    }
  };
  const syncAllNameAccess = () => {
    for (const card of tableEls.values()) syncNameAccess(card);
  };
  const wireLayer = inline && document.createElementNS("http://www.w3.org/2000/svg","svg");
  if (wireLayer) {
    wireLayer.classList.add("dbml-wire-layer");
    canvas.append(wireLayer);
  }
  const ports = inline?.ports(canvas, wireLayer, status, () => cam.scale, linkPicker);
  let activeTabCard;
  let highlighted, lastFind = "", matchIndex = 0;
  // Pointer edits in progress (table, line or label drags): undo and redo wait until they end.
  let interacting = 0;
  // Layout before an edit, for the undo history (null when this canvas keeps no history).
  const takeForHistory = () => inline?.record ? takeLayout() : null;
  const recordLayout = (label, before, merge) => { if (before && !disposed) inline.record(label, before, merge); };
  let jumpAfterSave;
  /** Per-edge orthogonal waypoints (full point list). Each ref is independent. */
  const routeWays = options.routes?.ways ?? new Map();
  // Automatic Beautiful routes are rechecked when any card moves. User-edited routes keep elbows.
  const autoRouteKeys = new Set();
  const autoRouteSigs = new Map();
  /** Per-edge attachment sides: { from: 'L'|'R', to: 'L'|'R' } — FK/PK columns stay fixed. */
  const routeSides = options.routes?.sides ?? new Map();
  const labelPositions = options.labelPositions instanceof Map ? options.labelPositions : null;
  const labelNodes = new Map();
  let labelDrag = null;
  let selectedEdgeKey = null;
  let selectedSeg = null;
  /** Parent table whose outbound refs (children) show flow animation. */
  let flowParent = null;
  const hubTables = new Set();
  {
    const kids = new Map();
    for (const ref of model.refs) if (ref.fromTable !== ref.toTable) kids.set(ref.toTable, (kids.get(ref.toTable) || 0) + 1);
    for (const [name, n] of kids) if (n >= 8 && n >= model.refs.length * 0.25) hubTables.add(name);
  }

  function angleToward(from, to) {
    return (Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI;
  }

  /** Crow's foot + circle (0..*) at many end. Local +x points into the many table. */
  function appendCrowsFoot(ns, parent, x, y, deg, tone, withCircle) {
    const g = document.createElementNS(ns, "g");
    g.setAttribute("class", `dbml-crows is-${tone}`);
    g.setAttribute("transform", `translate(${x} ${y}) rotate(${deg})`);
    if (withCircle) {
      const c = document.createElementNS(ns, "circle");
      c.setAttribute("cx", String(-(CROW_SIZE * 0.55)));
      c.setAttribute("cy", "0");
      c.setAttribute("r", "3.4");
      c.setAttribute("class", `dbml-crows-circle is-${tone}`);
      g.appendChild(c);
    }
    // Three-prong fork (crow's foot) opening into the table — matches ER 0..* style.
    const foot = document.createElementNS(ns, "path");
    const tip = CROW_SIZE;
    const spread = CROW_SIZE * 0.72;
    foot.setAttribute(
      "d",
      `M 0 0 L ${tip} ${-spread} M 0 0 L ${tip} 0 M 0 0 L ${tip} ${spread}`,
    );
    foot.setAttribute("class", `dbml-crows-foot is-${tone}`);
    g.appendChild(foot);
    parent.appendChild(g);
  }

  /** Perpendicular bar for cardinality "1" at the one/parent end. +x toward parent table. */
  function appendOneBar(ns, parent, x, y, deg, tone) {
    const g = document.createElementNS(ns, "g");
    g.setAttribute("class", `dbml-onebar is-${tone}`);
    g.setAttribute("transform", `translate(${x} ${y}) rotate(${deg})`);
    const bar = document.createElementNS(ns, "path");
    bar.setAttribute("d", `M 0 ${-6} L 0 6`);
    bar.setAttribute("class", `dbml-onebar-line is-${tone}`);
    g.appendChild(bar);
    parent.appendChild(g);
  }

  function placeCard(name) {
    const el = tableEls.get(name);
    const pos = layout.get(name);
    if (!el || !pos) return;
    el.style.left = `${pos.x}px`;
    el.style.top = `${pos.y}px`;
  }

  function syncSelectionClass() {
    for (const [name, el] of tableEls) {
      el.classList.toggle("is-selected", selected.has(name));
    }
  }

  function setSelection(names, additive) {
    if (!additive) selected.clear();
    for (const name of names) selected.add(name);
    syncSelectionClass();
    drawEdges();
  }

  function contentBounds() {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const [name, pos] of layout) {
      const el = tableEls.get(name);
      const w = cardWidth(name);
      const h = el ? el.offsetHeight || estimateCardHeight(model.tableByName.get(name) || { columns: [] }) : 160;
      minX = Math.min(minX, pos.x);
      minY = Math.min(minY, pos.y);
      maxX = Math.max(maxX, pos.x + w);
      maxY = Math.max(maxY, pos.y + h);
    }
    if (!Number.isFinite(minX)) {
      return { minX: 0, minY: 0, maxX: 800, maxY: 600, width: 800, height: 600 };
    }
    return {
      minX,
      minY,
      maxX,
      maxY,
      width: Math.max(1, maxX - minX),
      height: Math.max(1, maxY - minY),
    };
  }

  function applyCamera() {
    canvas.style.transform = `translate(${cam.x}px, ${cam.y}px) scale(${cam.scale})`;
    if (flowItems.length && !flowFrame && rafWin?.requestAnimationFrame) flowFrame = rafWin.requestAnimationFrame(() => { flowFrame = 0; syncFlow(false); });
    zoomReset.textContent = `${Math.round(cam.scale * 100)}%`;
  }

  function syncWorldSurface() {
    // Keep SVG/board large enough for cards (including negative world coords).
    const b = contentBounds();
    const pad = 2400;
    const x0 = b.minX - pad;
    const y0 = b.minY - pad;
    const w = b.width + pad * 2;
    const h = b.height + pad * 2;
    board.style.width = `${Math.max(w, 4000)}px`;
    board.style.height = `${Math.max(h, 3000)}px`;
    svg.style.left = `${x0}px`;
    svg.style.top = `${y0}px`;
    svg.setAttribute("width", String(w));
    svg.setAttribute("height", String(h));
    svg.setAttribute("viewBox", `${x0} ${y0} ${w} ${h}`);
  }

  // R46: fitting only moves the camera; callers that also moved tables pass redraw=true.
  function fitToView(redraw = false) {
    const b = contentBounds();
    const pad = 40;
    const vw = Math.max(120, viewport.clientWidth - pad * 2);
    const vh = Math.max(120, viewport.clientHeight - pad * 2);
    // Fill the viewport as much as possible (allow >100% if content is small)
    cam.scale = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, Math.min(vw / b.width, vh / b.height)));
    const cx = (b.minX + b.maxX) / 2;
    const cy = (b.minY + b.maxY) / 2;
    cam.x = viewport.clientWidth / 2 - cx * cam.scale;
    cam.y = viewport.clientHeight / 2 - cy * cam.scale;
    applyCamera();
    if (!redraw) return;
    syncWorldSurface();
    drawEdges();
  }

  function boardPointFromClient(clientX, clientY) {
    const rect = viewport.getBoundingClientRect();
    return {
      x: (clientX - rect.left - cam.x) / cam.scale,
      y: (clientY - rect.top - cam.y) / cam.scale,
    };
  }

  function zoomAt(clientX, clientY, nextScale) {
    const rect = viewport.getBoundingClientRect();
    const vx = clientX - rect.left;
    const vy = clientY - rect.top;
    const worldX = (vx - cam.x) / cam.scale;
    const worldY = (vy - cam.y) / cam.scale;
    cam.scale = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, nextScale));
    cam.x = vx - worldX * cam.scale;
    cam.y = vy - worldY * cam.scale;
    applyCamera();
    // R44: zoom moves no edge; rebuilding all paths every wheel tick repainted the world layer.
  }

  function isParentTable(tableName) {
    return model.refs.some((r) => r.toTable === tableName);
  }

  function clearEdgeSelection() {
    selectedEdgeKey = null;
    selectedSeg = null;
  }

  function startCardDrag(ev, tableName) {
    if (ev.button !== 0) return;
    ev.preventDefault();
    ev.stopPropagation();

    clearEdgeSelection();
    flowParent = isParentTable(tableName) ? tableName : null;
    routingPaused = true;

    const additive = ev.ctrlKey || ev.metaKey || ev.shiftKey;
    if (additive) {
      if (selected.has(tableName)) selected.delete(tableName);
      else selected.add(tableName);
    } else if (!selected.has(tableName)) {
      selected.clear();
      selected.add(tableName);
    }
    syncSelectionClass();

    const moving = selected.size ? [...selected] : [tableName];
    if (!moving.includes(tableName)) moving.push(tableName);
    const origins = new Map(moving.map((name) => {
      const pos = layout.get(name);
      return [name, { x: pos.x, y: pos.y }];
    }));
    const startX = ev.clientX;
    const startY = ev.clientY;
    const movingSet = new Set(moving);
    for (const name of moving) tableEls.get(name)?.classList.add("is-dragging");

    const target = ev.currentTarget;
    target.setPointerCapture(ev.pointerId);
    const historyBefore = takeForHistory();
    interacting++;

    let moved = false;
    const onMove = (moveEv) => {
      const dx = (moveEv.clientX - startX) / cam.scale;
      const dy = (moveEv.clientY - startY) / cam.scale;
      if (dx || dy) moved = true;
      for (const name of moving) {
        const origin = origins.get(name);
        const pos = layout.get(name);
        pos.x = origin.x + dx;
        pos.y = origin.y + dy;
        placeCard(name);
      }
      invalidatePartialRoutes(movingSet);
      syncWorldSurface();
      drawEdges();
    };
    const onUp = (upEv) => {
      routingPaused = false;
      interacting--;
      if (moved) markLayoutDirty?.();
      else if (!additive) inline?.pickTable?.(tableName); // R48: click a table → code jumps to it
      for (const name of moving) tableEls.get(name)?.classList.remove("is-dragging");
      target.releasePointerCapture(ev.pointerId);
      target.removeEventListener("pointermove", onMove);
      target.removeEventListener("pointerup", onUp);
      target.removeEventListener("pointercancel", onUp);
      drawEdges();
      // One drag and release is one step, for one table or the whole selection.
      if (moved) {
        recordLayout(moving.length > 1 ? `Move ${moving.length} tables` : `Move ${tableName}`, historyBefore);
        // Pointerdown suppresses the default focus change. After a real drag, let the
        // canvas handle immediate Undo; leave simple clicks and cancelled drags alone.
        if (upEv.type === "pointerup" && inline?.travel) host.focus({ preventScroll: true });
      }
    };
    target.addEventListener("pointermove", onMove);
    target.addEventListener("pointerup", onUp);
    target.addEventListener("pointercancel", onUp);
    drawEdges();
  }

  // One-sided links lose custom elbows; when both endpoints move as a group
  // drawEdges reanchors both ends while retaining the custom route.
  function invalidatePartialRoutes(moving) {
    model.refs.forEach((ref,index)=>{
      if (moving.has(ref.fromTable) !== moving.has(ref.toTable)) {
        const key = `edge:${index}`;
        routeWays.delete(key);
        autoRouteKeys.delete(key);
        autoRouteSigs.delete(key);
      }
    });
  }
  const NUDGE_KEYS = {ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
  function nudgeTables(ev, name) {
    if (!Object.hasOwn(NUDGE_KEYS,ev.key) || !inline?.canSaveLayout()
      || ev.ctrlKey || ev.metaKey || ev.altKey || ev.isComposing) return;
    if (name && !selected.has(name)) {
      // The focused table takes precedence over an unrelated prior selection.
      selected.clear();
      selected.add(name);
      syncSelectionClass();
    }
    if (!selected.size) return;
    const historyBefore = takeForHistory();
    const [dx,dy] = NUDGE_KEYS[ev.key];
    const step = ev.shiftKey ? 48 : 12;
    for (const key of selected) {
      const pos = layout.get(key);
      pos.x += step * dx;
      pos.y += step * dy;
      placeCard(key);
    }
    invalidatePartialRoutes(selected);
    refreshEdgesSoon();
    markLayoutDirty?.();
    // Arrow presses in a row on the same tables are one step.
    const names = [...selected].sort();
    recordLayout(names.length > 1 ? `Move ${names.length} tables` : `Move ${names[0]}`, historyBefore, "nudge:" + JSON.stringify(names));
    ev.preventDefault();
    ev.stopPropagation();
  }
  const CARD_ACTIONS = ".dbml-add-column, .dbml-more, .dbml-change-type, .dbl-port";
  function setTabCard(card) {
    if (activeTabCard !== card) {
      for (const button of activeTabCard?.querySelectorAll(CARD_ACTIONS) ?? []) button.tabIndex = -1;
      activeTabCard = card;
    }
    for (const button of card.querySelectorAll(CARD_ACTIONS)) button.tabIndex = 0;
  }
  function panToKeyboardCard(name, head) {
    const bounds = viewport.getBoundingClientRect();
    const rect = head.getBoundingClientRect();
    const x = (rect.left + rect.right) / 2;
    const y = (rect.top + rect.bottom) / 2;
    if (x >= bounds.left && x <= bounds.right && y >= bounds.top && y <= bounds.bottom) return;
    const p = layout.get(name);
    cam.x = viewport.clientWidth / 2 - (p.x + cardWidth(name) / 2) * cam.scale;
    cam.y = viewport.clientHeight / 3 - p.y * cam.scale;
    applyCamera();
    drawEdges();
  }
  const expandedTables = new Set((inline?.state?.expanded ?? []).filter(name => model.tableByName.has(name)));
  const surveyColCache = new Map(); // tableName -> [{name,type,pk}]

  function relatedColNames(tableName) {
    const names = new Set();
    for (const ref of model.refs) {
      if (ref.fromTable === tableName) for (const col of ref.fromCols || [ref.fromCol]) names.add(col);
      if (ref.toTable === tableName) for (const col of ref.toCols || [ref.toCol]) names.add(col);
    }
    return names;
  }

  function appendColRow(body, col, linked, table) {
    const row = body.createDiv({
      cls: `dbml-row${linked ? " is-linked" : ""}`,
      attr: { "data-col": col.name },
    });
    row.createEl("i", { cls: `dbml-key${col.pk ? " is-pk" : ""}` });
    row.createEl("span", { text: col.name, cls: `dbml-col-name${col.pk ? " is-pk" : ""}`, attr: {title: col.name} });
    const flags = [col.pk ? "PK" : null, col.fk ? "FK" : null, col.uq && !col.pk ? "UQ" : null,
      col.notNull ? "NN" : col.nullable ? "NULL" : null].filter(Boolean).join(" ");
    const metadata = [col.type, flags].filter(Boolean).join(" · ");
    const text = row.createEl("span", { text: metadata, cls: "dbml-col-type", attr: { title: metadata } });
    const schemaTable = inline?.tables.get(table.id);
    const field = schemaTable?.fields.find(f => f.name === col.name);
    if (field) {
      ports.add(row, schemaTable, field);
      if (trigger) {
        const change = trigger(metadata, "type", schemaTable, field);
        change.className = "dbml-col-type dbml-change-type";
        change.title = "Change data type for " + table.name + "." + col.name;
        change.setAttribute("aria-label", change.title);
        row.insertBefore(change, text.nextSibling);
        text.classList.add("dbml-read-type");
      }
    }
  }

  /** Collapsed list keeps FK/PK link columns visible so edges can pin to the right row. */
  function visibleColumns(sourceCols, tableName, expanded) {
    if (expanded) return sourceCols.slice();
    const related = relatedColNames(tableName);
    const out = [];
    const seen = new Set();
    for (const c of sourceCols.slice(0, COLLAPSED_COLS)) {
      out.push(c);
      seen.add(c.name);
    }
    for (const c of sourceCols) {
      if (related.has(c.name) && !seen.has(c.name)) {
        out.push(c);
        seen.add(c.name);
      }
    }
    return out;
  }

  function invalidateRoutesForTable(tableName) {
    model.refs.forEach((ref, index) => {
      if (ref.fromTable === tableName || ref.toTable === tableName) {
        const key = `edge:${index}`;
        routeWays.delete(key);
        autoRouteKeys.delete(key);
        autoRouteSigs.delete(key);
      }
    });
  }

  function refreshEdgesSoon(tableName) {
    if (tableName) invalidateRoutesForTable(tableName);
    requestAnimationFrame(() => {
      drawEdges();
      requestAnimationFrame(() => drawEdges());
    });
  }

  async function loadSurveyColumns(table) {
    if (surveyColCache.has(table.name)) return surveyColCache.get(table.name);
    const ref = parseSurveyRef(table.note);
    if (!ref || !app?.vault || ref.pack.split("/").some(s=>s==="." || s==="..")) return null;
    const path = `${SURVEY_META_ROOT}/${ref.pack}/columns.csv`;
    const af = app.vault.getAbstractFileByPath(path);
    if (!af) return null;
    const text = await app.vault.read(af);
    const rows = parseCsv(text);
    const want = (ref.table || table.name).toUpperCase();
    const cols = rows
      .filter((r) => String(r.table_name || "").toUpperCase() === want)
      .sort((a, b) => Number(a.ordinal) - Number(b.ordinal))
      .map((r) => ({
        name: r.column_name,
        type: formatSurveyType(r),
        pk: false,
        more: 0,
      }));
    // Mark PKs already known from DBML preview
    const known = new Map(table.columns.map(c=>[c.name,c]));
    for (const c of cols) {
      const original = known.get(c.name);
      if (original) Object.assign(c,{pk:original.pk,fk:original.fk,uq:original.uq,
        notNull:original.notNull,nullable:original.nullable});
    }
    surveyColCache.set(table.name, cols);
    return cols;
  }

  function paintCardBody(table, body) {
    body.empty();
    const embedded = table.columns.filter((c) => !c.more);
    const generatorMore = table.columns.find((c) => c.more)?.more || 0;
    const expanded = expandedTables.has(table.name);
    const full = surveyColCache.get(table.name);
    const sourceCols = full && full.length ? full : embedded;
    const related = relatedColNames(table.name);
    const list = visibleColumns(sourceCols, table.name, expanded);
    for (const c of list) appendColRow(body, c, related.has(c.name), table);

    const totalKnown = full && full.length ? full.length : embedded.length + generatorMore;
    const remaining = Math.max(0, totalKnown - list.length);
    body.classList.toggle("is-expanded", expanded);
    const card = body.parentElement;
    if (card) card.classList.toggle("is-expanded", expanded);
    if (inline) for (const element of body.querySelectorAll(CARD_ACTIONS)) element.tabIndex = card === activeTabCard ? 0 : -1;
    if (card) syncNameAccess(card);

    if (expanded) {
      // Only offer to collapse when collapsing would hide something (Beautiful expands every card).
      if (visibleColumns(sourceCols, table.name, false).length >= list.length) return;
      const less = body.createEl("button", {
        cls: "dbml-more",
        text: "Show fewer columns",
        attr: { type: "button" },
      });
      if (inline) less.tabIndex = card === activeTabCard ? 0 : -1;
      less.addEventListener("pointerdown", (ev) => ev.stopPropagation());
      less.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        expandedTables.delete(table.name);
        paintCardBody(table, body);
        if (ev.detail === 0) body.querySelector(".dbml-more")?.focus({preventScroll:true});
        refreshEdgesSoon(table.name);
      });
      return;
    }

    if (remaining <= 0) return;

    const more = body.createEl("button", {
      cls: "dbml-more",
      text: `+${remaining} more columns`,
      attr: { type: "button", title: "Show all columns and connect lines to the matching fields" },
    });
    if (inline) more.tabIndex = card === activeTabCard ? 0 : -1;
    more.addEventListener("pointerdown", (ev) => ev.stopPropagation());
    more.addEventListener("click", async (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      more.disabled = true;
      more.setText("Loading…");
      try {
        const cols = await loadSurveyColumns(table);
        if (cols && cols.length) {
          expandedTables.add(table.name);
          paintCardBody(table, body);
          if (ev.detail === 0) body.querySelector(".dbml-more")?.focus({preventScroll:true});
          refreshEdgesSoon(table.name);
          return;
        }
        if (embedded.length > list.length) {
          expandedTables.add(table.name);
          paintCardBody(table, body);
          if (ev.detail === 0) body.querySelector(".dbml-more")?.focus({preventScroll:true});
          refreshEdgesSoon(table.name);
          return;
        }
        new Notice(
          `No columns.csv found for ${table.name}. The DBML shows ${tally(embedded.length, "column")}; ${generatorMore} hidden.`,
        );
        more.disabled = false;
        more.setText(`+${remaining} more columns`);
      } catch (err) {
        more.disabled = false;
        more.setText(`+${remaining} more columns`);
        new Notice(`Could not load columns: ${err && err.message ? err.message : String(err)}`);
      }
    });
  }

  for (const group of model.groups) {
    for (const tableName of group.tables) {
      const table = model.tableByName.get(tableName);
      if (!table) continue;
      // Table [headercolor: …] wins over its group's color.
      const color = table.headerColor || groupColor.get(table.group) || PALETTE[0];
      const pos = layout.get(table.name) || { x: 24, y: 24 };
      layout.set(table.name, pos);

      const card = board.createDiv({
        cls: "dbml-card",
        attr: { "data-table": table.name, title: table.note || table.name },
      });
      card.style.setProperty("--dbml-accent", color);
      // Image export (Diagram colors) uses the accent only when it is the table's own: a header
      // color or a real group. An ungrouped table's accent is a display default, so it exports neutral.
      if (table.headerColor || (table.group && table.group !== "(ungrouped)")) card.dataset.ownColor = "1";

      const head = card.createDiv({ cls: "dbml-card-head", text: table.name });
      const schemaTable = inline?.tables.get(table.id);
      if (schemaTable) {
        ports.target(head, schemaTable);
        head.tabIndex = 0;
        head.setAttribute("aria-description","Arrow keys move this table or the current selection. Shift moves farther.");
        card.addEventListener("focusin", ev=>{
          setTabCard(card);
          if (ev.target === head) panToKeyboardCard(table.name,head);
        });
        head.addEventListener("keydown", ev=>{
          if (ev.target !== head) return;
          // R47 (RT-09): Enter/Space highlights the table like a click; again clears it.
          if ((ev.key === "Enter" || ev.key === " ") && !ev.ctrlKey && !ev.metaKey && !ev.altKey && !ev.shiftKey && !ev.isComposing) {
            ev.preventDefault();
            const on = selected.size === 1 && selected.has(table.name);
            clearEdgeSelection();
            selected.clear();
            if (!on) selected.add(table.name);
            flowParent = !on && isParentTable(table.name) ? table.name : null;
            syncSelectionClass();
            drawEdges();
            if (!on) inline?.pickTable?.(table.name);
            return;
          }
          nudgeTables(ev,table.name);
        });
      }
      const body = card.createDiv({ cls: "dbml-card-body" });
      paintCardBody(table, body);
      if (trigger && schemaTable) {
        const add = trigger("＋","column",schemaTable);
        add.className = "dbml-add-column";
        labelTool(add, "plus", "Add column to " + table.name, "Add column");
        add.title = "Add column to " + table.name;
        add.tabIndex = -1;
        head.append(add);
      }

      // Whole card is draggable (not only header) — more button stops propagation
      card.addEventListener("pointerdown", (ev) => {
        if (ev.target.closest("button")) return;
        startCardDrag(ev, table.name);
      });
      tableEls.set(table.name, card);
      placeCard(table.name);
    }
  }

  // Intrinsic card widths are available only once the rows are in the DOM.
  // Repack the generated positions with the real widths, retaining every saved origin.
  setPositions(autoLayout(model, cardWidth));
  // R48: code → canvas. The DBML pane marks the table whose block holds the text cursor (class toggle only).
  let sourceMarked = null;
  if (inline) inline.markTable = name => {
    if (disposed) return;
    tableEls.get(sourceMarked)?.classList.remove("is-source-cursor");
    sourceMarked = name;
    tableEls.get(name)?.classList.add("is-source-cursor");
  };

  function nudgeZoom(factor, clientX, clientY) {
    const rect = viewport.getBoundingClientRect();
    const cx = typeof clientX === "number" ? clientX : rect.left + viewport.clientWidth / 2;
    const cy = typeof clientY === "number" ? clientY : rect.top + viewport.clientHeight / 2;
    zoomAt(cx, cy, cam.scale * factor);
  }

  function sideX(pos, width, onRight, pad = 4) {
    return onRight ? pos.x + width + pad : pos.x - pad;
  }

  function estimateColY(tableName, colName, cardEl, cardTop) {
    const cols = surveyColCache.get(tableName);
    if (!cols || !cols.length) return null;
    const idx = cols.findIndex((c) => c.name === colName);
    if (idx < 0) return null;
    const head = cardEl.querySelector(".dbml-card-head");
    const headH = head ? head.offsetHeight : 32;
    const sample = cardEl.querySelector(".dbml-row");
    const rowH = sample ? sample.offsetHeight : 20;
    return cardTop + headH + idx * rowH + rowH / 2;
  }

  function resolveEdgeAnchors(ref, index) {
    const fromEl = tableEls.get(ref.fromTable);
    const toEl = tableEls.get(ref.toTable);
    const fromPos = layout.get(ref.fromTable);
    const toPos = layout.get(ref.toTable);
    if (!fromEl || !toEl || !fromPos || !toPos) return null;
    const aw = cardWidth(ref.fromTable);
    const bw = cardWidth(ref.toTable);
    const self = ref.fromTable === ref.toTable;
    const editKey = `edge:${index}`;
    const scale = cam.scale;
    const fromFallback =
      estimateColY(ref.fromTable, ref.fromCol, fromEl, fromPos.y) ??
      fromPos.y + Math.min(48, ahSafe(fromEl, fromPos) * 0.15);
    const toFallback =
      estimateColY(ref.toTable, ref.toCol, toEl, toPos.y) ??
      toPos.y + Math.min(48, ahSafe(toEl, toPos) * 0.15);
    const y1 = columnAnchorY(fromEl, ref.fromCol, fromPos.y, fromFallback, scale);
    const y2 = columnAnchorY(toEl, ref.toCol, toPos.y, toFallback, scale);
    const autoFromRight = self ? true : fromPos.x + aw / 2 <= toPos.x + bw / 2;
    const autoToRight = self ? true : !autoFromRight;
    const pref = routeSides.get(editKey) || {};
    const fromRight = pref.from === "R" ? true : pref.from === "L" ? false : autoFromRight;
    const toRight = pref.to === "R" ? true : pref.to === "L" ? false : autoToRight;
    return {
      fromEl,
      toEl,
      fromPos,
      toPos,
      aw,
      bw,
      self,
      editKey,
      y1,
      y2,
      fromRight,
      toRight,
      x1: sideX(fromPos, aw, fromRight),
      x2: sideX(toPos, bw, toRight),
    };
  }

  // R50 (RT-04): routes must not run under cards. Seeded routes are cleaned when seeded; default and
  // self-ref routes are cleaned at draw time and memoised on the card boxes. A card drag pauses it.
  let routingPaused = false;
  const avoidMemo = new Map();
  function cardRects() {
    return [...layout].map(([name, p]) => ({ name, x0: p.x, y0: p.y, x1: p.x + cardWidth(name),
      y1: p.y + (tableEls.get(name)?.offsetHeight || estimateCardHeight(model.tableByName.get(name) || { columns: [] })) }));
  }
  function defaultPointsForAnchors(a, lane) {
    if (a.self) {
      const out = (a.fromRight ? 1 : -1) * (36 + Math.abs(lane) * 12);
      const midX = a.x1 + out;
      return [
        { x: a.x1, y: a.y1 },
        { x: midX, y: a.y1 },
        { x: midX, y: a.y2 },
        { x: a.x2, y: a.y2 },
      ];
    }
    return defaultOrthoPoints(a.x1, a.y1, a.x2, a.y2, lane);
  }

  function drawEdges() {
    if (unlinkBtn) unlinkBtn.hidden = !selectedRef();
    const focusedLabel = document.activeElement?.parentElement === svg ? document.activeElement?.dataset?.labelKey : null;
    labelNodes.clear();
    while (svg.childNodes.length > 1) svg.removeChild(svg.lastChild);
    syncWorldSurface();
    const ns = "http://www.w3.org/2000/svg";
    // The selected line, with its drag handles, is drawn after every other line. Otherwise a
    // line drawn later lies over the handles where routes overlap and steals the drag.
    const onTop = [];

    // Sibling lanes: stagger default midX so lines are not glued to one trunk
    const groups = new Map();
    model.refs.forEach((ref, index) => {
      const key = `${ref.toTable}::${(ref.toCols || [ref.toCol]).join("+")}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push({ ref, index });
    });
    const laneOf = new Map();
    for (const [, items] of groups) {
      items.forEach((item, i) => {
        laneOf.set(item.index, i - (items.length - 1) / 2);
      });
    }

    flowItems = [];
    const boxes = routingPaused ? null : cardRects();
    const boxSig = boxes ? boxes.map((r) => `${r.x0},${r.y0},${r.x1},${r.y1}`).join(";") : null;
    model.refs.forEach((ref, index) => {
      const a = resolveEdgeAnchors(ref, index);
      if (!a) return;
      const { editKey, x1, y1, x2, y2 } = a;
      const lane = laneOf.get(index) || 0;

      let raw = routeWays.has(editKey)
        ? reanchorRoute(routeWays.get(editKey), x1, y1, x2, y2, lane)
        : defaultPointsForAnchors(a, lane);
      if (routeWays.has(editKey) && autoRouteKeys.has(editKey) && boxes && autoRouteSigs.get(editKey) !== boxSig) {
        if (routeHitsCards(raw, boxes)) {
          const sides = routeSides.get(editKey) || {};
          raw = avoidCards(raw, boxes, {
            startDir: sides.from === "L" ? -1 : sides.from === "R" ? 1 : a.fromRight ? 1 : -1,
            endDir: sides.to === "L" ? -1 : sides.to === "R" ? 1 : a.toRight ? 1 : -1,
          });
        }
        autoRouteSigs.set(editKey, boxSig);
      }
      if (!routeWays.has(editKey)) {
        const ends = `${x1},${y1},${x2},${y2},${lane}`;
        const memo = avoidMemo.get(editKey);
        if (memo && memo.ends === ends && (!boxes || memo.sig === boxSig)) raw = clonePts(memo.pts);
        else if (boxes) {
          // Cheapest first: plain route if clear, else the last detour if still clear, else search.
          if (routeHitsCards(raw, boxes)) {
            raw = memo && memo.ends === ends && !routeHitsCards(memo.pts, boxes) ? clonePts(memo.pts)
              : avoidCards(raw, boxes, { startDir: a.fromRight ? 1 : -1, endDir: a.toRight ? 1 : -1 });
          }
          avoidMemo.set(editKey, { ends, sig: boxSig, pts: clonePts(raw) });
        }
      }
      // Keep live anchors in the stored route so next drag starts clean
      if (routeWays.has(editKey)) routeWays.set(editKey, clonePts(raw));

      const points = clearArrowEnds(clonePts(raw));
      const tip = points[points.length - 1];
      const start = points[0];
      const d = roundedOrthoPath(points, CORNER_R);
      const meta = REL_META[ref.kind] || REL_META.CODE_PATH;
      const tone = meta.tone;
      const edgeSelected = selectedEdgeKey === editKey;
      const edgeOn =
        edgeSelected ||
        (selected.size > 0 && (selected.has(ref.fromTable) || selected.has(ref.toTable)));
      // Ref: child > parent — flow from parent toward children when parent is focused
      const isFlowing = Boolean(flowParent && ref.toTable === flowParent);
      // R41: edges of a hub (a table most of the schema points to) recede until it is in focus.
      const isHub = hubTables.has(ref.toTable) && !edgeOn && !isFlowing;

      const hit = document.createElementNS(ns, "path");
      hit.setAttribute("d", d);
      hit.setAttribute("class", `dbml-edge-hit${edgeSelected ? " is-selected" : ""}`);
      hit.setAttribute("fill", "none");
      hit.dataset.editKey = editKey;
      hit.dataset.refIndex = String(index);
      svg.appendChild(hit);
      if (edgeSelected) onTop.push(hit);

      const path = document.createElementNS(ns, "path");
      path.setAttribute(
        "d",
        d,
      );
      path.setAttribute(
        "class",
        `dbml-edge is-${tone}${edgeOn ? " is-active" : ""}${isFlowing ? " is-flowing" : ""}${edgeSelected ? " is-selected" : ""}${isHub ? " is-hub" : ""}`,
      );
      path.setAttribute("fill", "none");
      const edgeTitle = document.createElementNS(ns, "title");
      const fromCols = ref.fromCols || [ref.fromCol];
      const toCols = ref.toCols || [ref.toCol];
      const arrow = ref.oneToOne && !ref.directionKnown ? "↔" : "→";
      const endpoint = (table,cols) => `${table}.${cols.length > 1 ? "(" + cols.join(", ") + ")" : cols[0]}`;
      const fullLabel = `${endpoint(ref.fromTable,fromCols)} ${arrow} ${endpoint(ref.toTable,toCols)}`;
      edgeTitle.textContent = [fullLabel, ref.name, ref.oneToOne ? "one-to-one" : null,
        ref.deleteAction ? `on delete ${ref.deleteAction}` : null,
        ref.updateAction ? `on update ${ref.updateAction}` : null].filter(Boolean).join(" · ");
      if (edgeTitle.textContent) path.appendChild(edgeTitle);
      if (meta.dash && !edgeOn && !isFlowing) path.setAttribute("stroke-dasharray", meta.dash);
      path.dataset.editKey = editKey;
      path.dataset.refIndex = String(index);
      svg.appendChild(path); // in the DOM now: the label below measures it
      if (edgeSelected) onTop.push(path);

      if (isFlowing || edgeSelected) {
        const xs = points.map((q) => q.x), ys = points.map((q) => q.y);
        flowItems.push({ d, tone, ref, pts: points, x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) });
      }
      const intoChild = angleToward(points[1] || tip, start);
      const intoParent = angleToward(points[points.length - 2] || start, tip);
      const markTone = isHub ? tone + " is-hub" : tone;
      if (ref.oneToOne) appendOneBar(ns, svg, start.x, start.y, intoChild, markTone);
      else appendCrowsFoot(ns, svg, start.x, start.y, intoChild, markTone, true);
      appendOneBar(ns, svg, tip.x, tip.y, intoParent, markTone);

      const mid = pathMidpoint(raw);
      const labelText = `${fromCols.join(", ")} ${arrow} ${endpoint(ref.toTable,toCols)}`;
      const approxW = Math.min(280, 10 + labelText.length * 6.2);
      const bg = document.createElementNS(ns,"rect");
      bg.setAttribute("width",String(approxW));
      bg.setAttribute("height","16");
      bg.setAttribute("rx","4");
      bg.setAttribute("class",`dbml-edge-label-bg${edgeOn || isFlowing ? " is-active" : ""}`);
      const label = document.createElementNS(ns,"text");
      label.setAttribute("text-anchor","middle");
      label.setAttribute("dominant-baseline","middle");
      label.setAttribute("class",`dbml-edge-label${edgeOn || isFlowing ? " is-active" : ""}`);
      label.setAttribute("aria-hidden","true");
      label.textContent = labelText;
      const total = labelPositions ? path.getTotalLength() : 0;
      const group = document.createElementNS(ns,"g");
      const control = {group,bg,label,path,total,width:approxW};
      const title = document.createElementNS(ns,"title");
      title.textContent = fullLabel;
      group.setAttribute("class",(total > 1 ? "dbml-edge-label-control" : "dbml-edge-label-info") + (isHub ? " is-hub" : ""));
      group.append(title,bg,label);
      svg.appendChild(group);
      if (total > 1) {
        const key = edgeLabelKey(ref);
        group.setAttribute("tabindex","0");
        group.setAttribute("role","slider");
        group.setAttribute("aria-label","FK label position: " + fullLabel);
        group.setAttribute("aria-description","Drag along the line or use arrow keys. Press 0 to center.");
        group.setAttribute("aria-valuemin","0");
        group.setAttribute("aria-valuemax","100");
        group.dataset.labelKey = key;
        labelNodes.set(key,control);
        paintLabel(key,control);
        if (key === focusedLabel && !labelDrag) group.focus({preventScroll:true});
      } else {
        group.setAttribute("role","img");
        group.setAttribute("aria-label",fullLabel);
        placeLabel(control,mid);
      }
      let hovering = false;
      const showDetails = (event) => {
        if (event?.type === "pointerenter") hovering = true;
        if (event?.type === "pointerleave") hovering = false;
        const active = hovering || event?.type === "focus" || (event?.type !== "blur" && document.activeElement === group);
        label.textContent = active ? fullLabel : labelText;
        const measured = active ? label.getComputedTextLength?.() : 0;
        control.width = active ? 12 + (measured || fullLabel.length * 7) : approxW;
        bg.setAttribute("width",String(control.width));
        if (total > 1) paintLabel(group.dataset.labelKey,control);
        else placeLabel(control,mid);
      };
      for (const event of ["pointerenter","pointerleave","focus","blur"]) group.addEventListener(event,showDetails);
      if (document.activeElement === group) showDetails();

      // Handles only after the edge is clicked/selected
      if (!edgeSelected) return;

      const mkPort = (x, y, which) => {
        const port = document.createElementNS(ns, "circle");
        port.setAttribute("cx", String(x));
        port.setAttribute("cy", String(y));
        port.setAttribute("r", "6");
        const on = selectedSeg === `port:${which}`;
        port.setAttribute("class", `dbml-edge-port${on ? " is-active" : ""}`);
        port.dataset.editKey = editKey;
        port.dataset.mode = "endpoint";
        port.dataset.end = which;
        port.dataset.refIndex = String(index);
        onTop.push(port);
      };
      mkPort(start.x, start.y, "from");
      mkPort(tip.x, tip.y, "to");

      for (let si = 0; si < raw.length - 1; si++) {
        const pa = raw[si];
        const pb = raw[si + 1];
        const len = Math.hypot(pb.x - pa.x, pb.y - pa.y);
        if (len < 16) continue;
        const vert = isVertSeg(pa, pb);
        const hx = (pa.x + pb.x) / 2;
        const hy = (pa.y + pb.y) / 2;
        const handle = document.createElementNS(ns, "rect");
        handle.setAttribute("x", String(hx - 5));
        handle.setAttribute("y", String(hy - 5));
        handle.setAttribute("width", "10");
        handle.setAttribute("height", "10");
        handle.setAttribute("rx", "2");
        const segActive = selectedSeg === si;
        handle.setAttribute(
          "class",
          `dbml-edge-handle is-${vert ? "v" : "h"}${segActive ? " is-active" : ""}`,
        );
        handle.dataset.editKey = editKey;
        handle.dataset.segIndex = String(si);
        handle.dataset.axis = vert ? "v" : "h";
        handle.dataset.mode = "segment";
        handle.dataset.refIndex = String(index);
        onTop.push(handle);
      }
      for (let ci = 1; ci < raw.length - 1; ci++) {
        const c = raw[ci];
        const corner = document.createElementNS(ns, "circle");
        corner.setAttribute("cx", String(c.x));
        corner.setAttribute("cy", String(c.y));
        corner.setAttribute("r", "5");
        const cornerActive = selectedSeg === `c${ci}`;
        corner.setAttribute("class", `dbml-edge-corner${cornerActive ? " is-active" : ""}`);
        corner.dataset.editKey = editKey;
        corner.dataset.cornerIndex = String(ci);
        corner.dataset.mode = "corner";
        corner.dataset.refIndex = String(index);
        onTop.push(corner);
      }
    });
    for (const el of onTop) svg.appendChild(el); // re-appending moves an inserted node to the top
    syncFlow();
    syncLinkedRows();
  }

  const FLOW_MAX = 16;
  const FLOW_PERIOD = 1100;
  let flowShown = new Set();
  // A route is orthogonal, so a segment crosses the rectangle when its bounding box does.
  function crossesRect(it, r) {
    if (it.x1 < r.x0 || it.x0 > r.x1 || it.y1 < r.y0 || it.y0 > r.y1) return false;
    for (let i = 1; i < it.pts.length; i++) {
      const a = it.pts[i - 1], b = it.pts[i];
      if (Math.max(a.x, b.x) >= r.x0 && Math.min(a.x, b.x) <= r.x1 && Math.max(a.y, b.y) >= r.y0 && Math.min(a.y, b.y) <= r.y1) return true;
    }
    return false;
  }
  // R44: the overlay covers the screen plus half a screen on each side. Pan or zoom-in inside that
  // cover touches nothing; only leaving it re-clips. Paths are kept by their geometry, and new ones
  // join the shared animation phase, so dots never jump or restart while the camera moves.
  function syncFlow(force = true) {
    if (!flowItems.length || !viewport.clientWidth) {
      flowCover = null;
      flowShown = new Set();
      while (flowSvg.firstChild) flowSvg.removeChild(flowSvg.firstChild);
      flowSvg.style.display = "none";
      return;
    }
    const sw = viewport.clientWidth / cam.scale, sh = viewport.clientHeight / cam.scale;
    const vx0 = -cam.x / cam.scale, vy0 = -cam.y / cam.scale;
    const screen = { x0: vx0, y0: vy0, x1: vx0 + sw, y1: vy0 + sh };
    // R46: dots go to the lines actually on screen first (a hub has more than FLOW_MAX lines).
    const onScreen = flowItems.filter((it) => crossesRect(it, screen));
    if (!force && flowCover && vx0 >= flowCover.x0 && vy0 >= flowCover.y0 && screen.x1 <= flowCover.x1 && screen.y1 <= flowCover.y1
      && onScreen.slice(0, FLOW_MAX).every((it) => flowShown.has(it.d))) return;
    const cover = { x0: vx0 - sw / 2, y0: vy0 - sh / 2, x1: vx0 + sw * 1.5, y1: vy0 + sh * 1.5 };
    const near = flowItems.filter((it) => !onScreen.includes(it) && crossesRect(it, cover));
    const shown = onScreen.concat(near).slice(0, FLOW_MAX);
    flowShown = new Set(shown.map((it) => it.d));
    flowCover = cover;
    const keep = new Map();
    for (const el of [...flowSvg.children]) keep.set(el.getAttribute("d") + "|" + el.getAttribute("class"), el);
    const want = new Set();
    for (const it of shown) {
      const cls = `dbml-flow-dots is-${it.tone}`;
      const key = it.d + "|" + cls;
      want.add(key);
      if (keep.has(key)) continue;
      const dots = document.createElementNS("http://www.w3.org/2000/svg", "path");
      dots.setAttribute("d", it.d);
      dots.setAttribute("class", cls);
      const now = rafWin?.performance?.now?.() ?? 0;
      dots.style.animationDelay = `${-(now % FLOW_PERIOD)}ms`;
      flowSvg.appendChild(dots);
    }
    for (const [key, el] of keep) if (!want.has(key)) el.remove();
    if (!shown.length) { flowSvg.style.display = "none"; return; }
    const x0 = Math.max(cover.x0, Math.min(...shown.map((it) => it.x0)) - 8);
    const y0 = Math.max(cover.y0, Math.min(...shown.map((it) => it.y0)) - 8);
    const x1 = Math.min(cover.x1, Math.max(...shown.map((it) => it.x1)) + 8);
    const y1 = Math.min(cover.y1, Math.max(...shown.map((it) => it.y1)) + 8);
    const w = Math.max(1, x1 - x0), h = Math.max(1, y1 - y0);
    const box = `${x0} ${y0} ${w} ${h}`;
    if (flowSvg.getAttribute("viewBox") !== box) {
      flowSvg.style.left = `${x0}px`;
      flowSvg.style.top = `${y0}px`;
      flowSvg.setAttribute("width", String(w));
      flowSvg.setAttribute("height", String(h));
      flowSvg.setAttribute("viewBox", box);
    }
    if (flowSvg.style.display) flowSvg.style.display = "";
  }

  // dbdiagram-style: tint the key rows that the highlighted relationships connect.
  function syncLinkedRows() {
    for (const row of litRows) row.classList.remove("is-flow-key");
    litRows = [];
    for (const { ref } of flowItems) {
      const ends = [[ref.fromTable, ref.fromCols || [ref.fromCol]], [ref.toTable, ref.toCols || [ref.toCol]]];
      for (const [table, cols] of ends) {
        const card = tableEls.get(table);
        if (!card) continue;
        for (const col of cols) {
          const row = card.querySelector(`.dbml-row[data-col="${cssEscape(col)}"]`);
          if (row && !litRows.includes(row)) { row.classList.add("is-flow-key"); litRows.push(row); }
        }
      }
    }
  }

  function placeLabel(control, point) {
    const y = point.y - 8;
    control.bg.setAttribute("x", String(point.x - control.width / 2));
    control.bg.setAttribute("y", String(y - 12));
    control.label.setAttribute("x", String(point.x));
    control.label.setAttribute("y", String(y));
  }

  const currentLabel = (key) => labelPositions?.get(key) ?? 0.5;
  function paintLabel(key, control = labelNodes.get(key)) {
    if (!control) return;
    const value = currentLabel(key);
    placeLabel(control, control.path.getPointAtLength(control.total * value));
    control.group.setAttribute("aria-valuenow", String(Math.round(value * 100)));
    control.group.classList.toggle("is-label-dragging", labelDrag?.key === key);
  }

  function setLabel(key, value, exact = false) {
    const next = exact ? value : Math.round(Math.max(0, Math.min(1, value)) * 1000) / 1000;
    if (next == null || next === 0.5) labelPositions.delete(key);
    else labelPositions.set(key, next);
    paintLabel(key);
  }

  function finishLabelDrag(cancelled) {
    const drag = labelDrag;
    if (!drag) return;
    labelDrag = null;
    interacting--;
    if (svg.hasPointerCapture(drag.id)) svg.releasePointerCapture(drag.id);
    if (cancelled) setLabel(drag.key, drag.before, true);
    else {
      paintLabel(drag.key);
      if (drag.moved) recordLayout("Move relationship label", drag.history);
    }
  }

  function startLabelDrag(ev, hit) {
    if (ev.button !== 0 || labelDrag) return;
    const key = hit.dataset.labelKey;
    const control = labelNodes.get(key);
    if (!control) return;
    ev.preventDefault();
    ev.stopPropagation();
    hit.focus({preventScroll: true});
    const point = boardPointFromClient(ev.clientX, ev.clientY);
    const anchor = control.path.getPointAtLength(control.total * currentLabel(key));
    labelDrag = { key, id: ev.pointerId, before: labelPositions.get(key), history: takeForHistory(),
      dx: point.x - anchor.x, dy: point.y - anchor.y, x: ev.clientX, y: ev.clientY };
    interacting++;
    svg.setPointerCapture(ev.pointerId);
    paintLabel(key, control);
  }

  if (labelPositions) {
    svg.addEventListener("pointermove", (ev) => {
      const drag = labelDrag;
      if (!drag || drag.id !== ev.pointerId) return;
      if (!drag.moved && Math.hypot(ev.clientX - drag.x, ev.clientY - drag.y) < 3) return;
      drag.moved = true;
      const control = labelNodes.get(drag.key);
      if (!control) return finishLabelDrag(true);
      const point = boardPointFromClient(ev.clientX, ev.clientY);
      control.samples ||= sampleLabelPath(control.path, control.total);
      setLabel(drag.key, nearestLabelOffset(control.samples,
        {x: point.x - drag.dx, y: point.y - drag.dy}, currentLabel(drag.key)));
    });
    for (const event of ["pointerup", "pointercancel", "lostpointercapture"]) {
      svg.addEventListener(event, (ev) => {
        if (labelDrag?.id === ev.pointerId) finishLabelDrag(event !== "pointerup");
      });
    }
    svg.addEventListener("keydown", (ev) => {
      const key = ev.target.dataset?.labelKey;
      if (!key || labelDrag) return;
      const step = ev.shiftKey ? 0.15 : 0.03;
      const value = currentLabel(key);
      const next = { ArrowLeft: value - step, ArrowDown: value - step, ArrowRight: value + step,
        ArrowUp: value + step, Home: 0, End: 1, "0": 0.5 };
      if (!Object.hasOwn(next, ev.key)) return;
      ev.preventDefault();
      ev.stopPropagation();
      const historyBefore = takeForHistory();
      setLabel(key, next[ev.key]);
      recordLayout("Move relationship label", historyBefore, "label:" + key);
    });
  }

  function ahSafe(el, pos) {
    return el.offsetHeight || 120;
  }

  function nearestSegmentIndex(pts, point) {
    let best = 0;
    let bestDist = Infinity;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len2 = dx * dx + dy * dy || 1;
      let t = ((point.x - a.x) * dx + (point.y - a.y) * dy) / len2;
      t = Math.max(0, Math.min(1, t));
      const px = a.x + t * dx;
      const py = a.y + t * dy;
      const dist = Math.hypot(point.x - px, point.y - py);
      if (dist < bestDist) {
        bestDist = dist;
        best = i;
      }
    }
    return best;
  }

  function beginEndpointSideDrag(ev, editKey, opts) {
    ev.preventDefault();
    ev.stopPropagation();
    const refIndex = Number(opts.refIndex);
    const ref = model.refs[refIndex];
    if (!ref) return;
    const which = opts.end === "to" ? "to" : "from";
    const historyBefore = takeForHistory();
    interacting++;
    selectedEdgeKey = editKey;
    selectedSeg = `port:${which}`;
    viewport.classList.add("is-edge-dragging");
    svg.setPointerCapture(ev.pointerId);

    let lastSide = null;
    const applySide = (cur) => {
      const a = resolveEdgeAnchors(ref, refIndex);
      if (!a) return;
      const pos = which === "from" ? a.fromPos : a.toPos;
      const w = which === "from" ? a.aw : a.bw;
      const mid = pos.x + w / 2;
      const side = cur.x >= mid ? "R" : "L";
      if (side === lastSide) return;
      lastSide = side;
      autoRouteKeys.delete(editKey);
      autoRouteSigs.delete(editKey);
      const pref = { ...(routeSides.get(editKey) || {}) };
      pref[which] = side;
      routeSides.set(editKey, pref);
      // Side flip keeps FK/PK columns; rebuild path for new ports
      const next = resolveEdgeAnchors(ref, refIndex);
      if (next) routeWays.set(editKey, defaultPointsForAnchors(next, 0));
      drawEdges();
    };

    applySide(boardPointFromClient(ev.clientX, ev.clientY));

    const onMove = (moveEv) => applySide(boardPointFromClient(moveEv.clientX, moveEv.clientY));
    const onUp = () => {
      interacting--;
      viewport.classList.remove("is-edge-dragging");
      try {
        svg.releasePointerCapture(ev.pointerId);
      } catch (_) {
        /* ignore */
      }
      svg.removeEventListener("pointermove", onMove);
      svg.removeEventListener("pointerup", onUp);
      svg.removeEventListener("pointercancel", onUp);
      drawEdges();
      recordLayout("Move line end", historyBefore);
    };
    svg.addEventListener("pointermove", onMove);
    svg.addEventListener("pointerup", onUp);
    svg.addEventListener("pointercancel", onUp);
  }

  function beginEdgeEdit(ev, editKey, opts) {
    ev.preventDefault();
    ev.stopPropagation();
    selectedEdgeKey = editKey;

    const refIndex = Number(opts.refIndex);
    const ref = model.refs[refIndex];
    if (!ref) return;
    const a = resolveEdgeAnchors(ref, refIndex);
    if (!a) return;
    const { x1, y1, x2, y2 } = a;

    let base = routeWays.has(editKey) ? clonePts(routeWays.get(editKey)) : null;
    if (!base || base.length < 2) base = defaultPointsForAnchors(a, 0);
    else base = reanchorRoute(base, x1, y1, x2, y2, 0);

    let mode = opts.mode || "segment";
    let segIndex =
      opts.segIndex != null
        ? Number(opts.segIndex)
        : nearestSegmentIndex(base, boardPointFromClient(ev.clientX, ev.clientY));
    let cornerIndex = opts.cornerIndex != null ? Number(opts.cornerIndex) : -1;
    let axis = opts.axis || "v";

    if (mode === "segment") {
      const prepared = prepareSegmentDrag(base, segIndex);
      base = prepared.pts;
      segIndex = prepared.segIndex;
      axis = prepared.axis;
      selectedSeg = segIndex;
    } else {
      selectedSeg = `c${cornerIndex}`;
    }

    const historyBefore = takeForHistory();
    interacting++;
    const topology = clonePts(base);
    autoRouteKeys.delete(editKey);
    autoRouteSigs.delete(editKey);
    routeWays.set(editKey, topology);
    viewport.classList.add("is-edge-dragging");
    viewport.classList.toggle("is-axis-v", axis === "v" && mode === "segment");
    viewport.classList.toggle("is-axis-h", axis === "h" && mode === "segment");
    svg.setPointerCapture(ev.pointerId);

    const pinEnds = (pts) => {
      const live = resolveEdgeAnchors(ref, refIndex) || a;
      const next = clonePts(pts);
      next[0] = { x: live.x1, y: live.y1 };
      next[next.length - 1] = { x: live.x2, y: live.y2 };
      return next;
    };

    const onMove = (moveEv) => {
      const cur = boardPointFromClient(moveEv.clientX, moveEv.clientY);
      let next =
        mode === "corner"
          ? applyCornerDrag(topology, cornerIndex, cur)
          : applySegmentDrag(topology, segIndex, axis, cur);
      next = pinEnds(next);
      routeWays.set(editKey, next);
      drawEdges();
    };

    const onUp = () => {
      const cleaned = collapseColinear(pinEnds(routeWays.get(editKey) || topology));
      routeWays.set(editKey, cleaned);
      interacting--;
      viewport.classList.remove("is-edge-dragging", "is-axis-v", "is-axis-h");
      try {
        svg.releasePointerCapture(ev.pointerId);
      } catch (_) {
        /* ignore */
      }
      svg.removeEventListener("pointermove", onMove);
      svg.removeEventListener("pointerup", onUp);
      svg.removeEventListener("pointercancel", onUp);
      drawEdges();
      recordLayout("Reshape line", historyBefore);
    };
    svg.addEventListener("pointermove", onMove);
    svg.addEventListener("pointerup", onUp);
    svg.addEventListener("pointercancel", onUp);
    drawEdges();
  }

  svg.addEventListener("pointerdown", (ev) => {
    const label = ev.target.closest?.(".dbml-edge-label-control");
    if (label) { startLabelDrag(ev, label); return; }
    if (labelDrag) return;
    const port = ev.target.closest?.(".dbml-edge-port");
    const corner = ev.target.closest?.(".dbml-edge-corner");
    const handle = ev.target.closest?.(".dbml-edge-handle");
    const hit = ev.target.closest?.(".dbml-edge-hit, .dbml-edge");
    const el = port || corner || handle || hit;
    if (!el || !el.dataset?.editKey) return;

    ev.preventDefault();
    ev.stopPropagation();
    flowParent = null;
    selected.clear();
    syncSelectionClass();

    const key = el.dataset.editKey;
    const alreadySelected = selectedEdgeKey === key;

    // First click only selects — handles appear; second interaction edits.
    if (!alreadySelected) {
      selectedEdgeKey = key;
      selectedSeg = null;
      drawEdges();
      // Keyboard (Escape, Delete) acts on the selected line, so keep focus in this diagram.
      if (unlinkBtn && !host.contains(document.activeElement)) host.focus({ preventScroll: true });
      return;
    }

    if (el.dataset.mode === "endpoint") {
      beginEndpointSideDrag(ev, key, {
        end: el.dataset.end,
        refIndex: el.dataset.refIndex,
      });
      return;
    }
    beginEdgeEdit(ev, key, {
      mode: el.dataset.mode || "segment",
      segIndex: el.dataset.segIndex,
      cornerIndex: el.dataset.cornerIndex,
      axis: el.dataset.axis,
      refIndex: el.dataset.refIndex,
    });
  });


  zoomOut.addEventListener("click", () => nudgeZoom(1 / 1.08));
  zoomIn.addEventListener("click", () => nudgeZoom(1.08));
  zoomReset.addEventListener("click", () => {
    const rect = viewport.getBoundingClientRect();
    zoomAt(rect.left + viewport.clientWidth / 2, rect.top + viewport.clientHeight / 2, 1);
  });
  fitBtn.addEventListener("click", () => fitToView());
  selectAllBtn.addEventListener("click", () => {
    setSelection([...tableEls.keys()], false);
    new Notice(`Selected ${tally(tableEls.size, "table")}. Drag any selected table to move them together.`);
  });

  // Touchpad: two-finger scroll = pan; pinch (usually ctrl+wheel) = zoom.
  viewport.addEventListener(
    "wheel",
    (ev) => {
      const pinchZoom = ev.ctrlKey || ev.metaKey;
      if (!pinchZoom && !wheelPan) return;
      ev.preventDefault();
      if (pinchZoom) {
        const intensity = Math.min(0.08, Math.abs(ev.deltaY) / 600);
        const step = 1 + intensity;
        const factor = ev.deltaY > 0 ? 1 / step : step;
        nudgeZoom(factor, ev.clientX, ev.clientY);
        return;
      }
      // Two-finger pan (deltaX/deltaY). Invert so content follows fingers.
      cam.x -= ev.deltaX;
      cam.y -= ev.deltaY;
      applyCamera();
    },
    { passive: false },
  );
  // R40: every FK gets an orthogonal route. Children right of the parent column share one trunk
  // per parent key; each parent gets its own slot in that gap so trunks never sit on top of each other.
  function seedBusRoutes() {
    routeWays.clear();
    routeSides.clear();
    autoRouteKeys.clear();
    autoRouteSigs.clear();
    const right = (name) => layout.get(name).x + cardWidth(name);
    const byParent = new Map();
    model.refs.forEach((ref, index) => {
      if (ref.fromTable === ref.toTable || !layout.get(ref.fromTable) || !layout.get(ref.toTable)) return;
      const key = `${ref.toTable}::${(ref.toCols || [ref.toCol]).join("+")}`;
      if (!byParent.has(key)) byParent.set(key, []);
      byParent.get(key).push({ ref, index });
    });
    // Column right edge = widest card sharing the parent's x.
    const columnRight = new Map();
    for (const [name, p] of layout) {
      const k = Math.round(p.x);
      columnRight.set(k, Math.max(columnRight.get(k) ?? -Infinity, right(name)));
    }
    // Cards between parent and child must not be crossed: pick a clear horizontal.
    const rects = [...layout].map(([name, p]) => ({ name, x0: p.x - 6, x1: p.x + cardWidth(name) + 6,
      y0: p.y - 6, y1: p.y + (tableEls.get(name)?.offsetHeight || estimateCardHeight(model.tableByName.get(name) || { columns: [] })) + 6 }));
    const blocked = (y, xa, xb, skip) => rects.some((r) => !skip.includes(r.name) && y > r.y0 && y < r.y1 && r.x1 > Math.min(xa, xb) && r.x0 < Math.max(xa, xb));
    let laneSeed = 0;
    // Reserved channels: a horizontal or vertical run may only be shared by edges of the same parent.
    const usedH = [], usedV = [];
    const clashH = (y, xa, xb, owner) => usedH.some((u) => u.owner !== owner && Math.abs(u.y - y) < 7 && u.x1 > Math.min(xa, xb) && u.x0 < Math.max(xa, xb));
    const clashV = (x, ya, yb, owner) => usedV.some((u) => u.owner !== owner && Math.abs(u.x - x) < 7 && u.y1 > Math.min(ya, yb) && u.y0 < Math.max(ya, yb));
    const reserve = (pts, owner) => {
      for (let k = 0; k < pts.length - 1; k++) {
        const p = pts[k], q = pts[k + 1];
        if (Math.abs(p.y - q.y) < .5) usedH.push({ owner, y: p.y, x0: Math.min(p.x, q.x), x1: Math.max(p.x, q.x) });
        else usedV.push({ owner, x: p.x, y0: Math.min(p.y, q.y), y1: Math.max(p.y, q.y) });
      }
      return pts;
    };
    function clearRoute(a, busX, parent, child) {
      const skip = [parent, child];
      const direct = [{ x: a.x1, y: a.y1 }, { x: busX, y: a.y1 }, { x: busX, y: a.y2 }, { x: a.x2, y: a.y2 }];
      if (!blocked(a.y1, busX, a.x1, skip) && !clashH(a.y1, busX, a.x1, parent)) return reserve(direct, parent);
      // Trunk beside the child: free vertical slot in the child's left gap.
      let nearX = a.x1 - 18;
      for (let k = 0; k < 12 && clashV(nearX, a.y1, a.y2, parent); k++) nearX -= 8;
      if (!blocked(a.y2, busX, nearX, skip) && !blocked(a.y1, nearX, a.x1, skip) && !clashH(a.y2, busX, nearX, parent))
        return reserve([{ x: a.x1, y: a.y1 }, { x: nearX, y: a.y1 }, { x: nearX, y: a.y2 }, { x: a.x2, y: a.y2 }], parent);
      // Detour through the free corridor nearest to the middle of the two rows, on a channel of its own.
      const xa = busX, xb = nearX;
      const span = rects.filter((r) => !skip.includes(r.name) && r.x1 > Math.min(xa, xb) && r.x0 < Math.max(xa, xb)).sort((p, q) => p.y0 - q.y0);
      const cand = [span.length ? span[0].y0 - 14 : a.y1];
      for (const r of span) cand.push(r.y1 + 10);
      const mid = (a.y1 + a.y2) / 2;
      let yc = null;
      for (const base of cand.sort((p, q) => Math.abs(p - mid) - Math.abs(q - mid))) {
        for (let k = 0; k < 6; k++) {
          const y = base + (base === cand[0] && base < (span[0]?.y0 ?? Infinity) ? -k * 8 : k * 8);
          if (!blocked(y, xa, xb, skip) && !clashH(y, xa, xb, parent)) { yc = y; break; }
        }
        if (yc != null) break;
      }
      if (yc == null) return reserve(direct, parent);
      return reserve([{ x: a.x1, y: a.y1 }, { x: nearX, y: a.y1 }, { x: nearX, y: yc }, { x: busX, y: yc }, { x: busX, y: a.y2 }, { x: a.x2, y: a.y2 }], parent);
    }
    const gaps = new Map();
    for (const [key, items] of byParent) {
      const parent = items[0].ref.toTable;
      const pp = layout.get(parent);
      const kids = items.filter(({ ref }) => layout.get(ref.fromTable).x >= right(parent) + 8);
      if (!kids.length) continue;
      const g = Math.round(pp.x);
      if (!gaps.has(g)) gaps.set(g, []);
      gaps.get(g).push({ key, parent, kids, nearest: Math.min(...kids.map(({ ref }) => layout.get(ref.fromTable).x)) });
    }
    for (const [g, list] of gaps) {
      // Upper parents take the outer (rightmost) slots: their stubs then pass above lower trunks.
      list.sort((a, b) => (layout.get(b.parent).y - layout.get(a.parent).y));
      const edge = columnRight.get(g);
      const room = Math.max(24, Math.min(...list.map((b) => b.nearest)) - edge);
      const step = Math.min(14, (room - 32) / Math.max(1, list.length));
      list.forEach((bus, slot) => {
        const busX = edge + 16 + slot * Math.max(6, step);
        for (const { ref, index } of bus.kids) {
          const editKey = `edge:${index}`;
          routeSides.set(editKey, { from: "L", to: "R" });
          const a = resolveEdgeAnchors(ref, index);
          if (!a) continue;
          routeWays.set(editKey, clearRoute(a, busX, bus.parent, ref.fromTable));
        }
      });
    }
    const boxes = cardRects();
    const boxSig = boxes.map((r) => `${r.x0},${r.y0},${r.x1},${r.y1}`).join(";");
    for (const [key, pts] of routeWays) {
      const side = routeSides.get(key) || {};
      routeWays.set(key, avoidCards(pts, boxes, { startDir: side.from === "L" ? -1 : 1, endDir: side.to === "L" ? -1 : 1 }));
      autoRouteKeys.add(key);
      autoRouteSigs.set(key, boxSig);
    }
  }

  async function runBeautifulMode() {
    if (model.tables.length < 2) {
      new Notice("Add at least two tables to arrange.");
      return;
    }
    // R43/R46: keep the layout and the expanded cards from *before* Beautiful expands them, for Undo.
    const historyBefore = takeForHistory();
    beautifulBtn.disabled = true;
    beautifulBtn.classList.add("is-active");
    labelTool(beautifulBtn, "sparkle", "Arranging…", "Arranging…");
    try {
      for (const table of model.tables) {
        try {
          await loadSurveyColumns(table);
        } catch (_) {
          /* expand whatever we have */
        }
        if (disposed) return;
        expandedTables.add(table.name);
        const card = tableEls.get(table.name);
        const body = card?.querySelector(".dbml-card-body");
        if (body) paintCardBody(table, body);
      }

      model.positions = new Map();
      const next = beautifulLayout(model, (name) => tableEls.get(name)?.offsetHeight || 0, cardWidth);
      for (const [name, pos] of next) {
        layout.set(name, { ...pos });
        placeCard(name);
      }

      selected.clear();
      clearEdgeSelection();
      flowParent = null;
      syncSelectionClass();
      seedBusRoutes();
      syncWorldSurface();
      drawEdges();
      requestAnimationFrame(() => {
        drawEdges();
        fitToView();
      });
      markLayoutDirty?.();
      recordLayout("Beautiful", historyBefore);
      new Notice("Columns expanded, tables arranged and connectors routed.");
    } catch (err) {
      new Notice(`Could not arrange the diagram: ${err && err.message ? err.message : String(err)}`);
    } finally {
      beautifulBtn.disabled = false;
      labelTool(beautifulBtn, "sparkle", "Beautiful", "Beautiful");
    }
  }

  beautifulBtn.addEventListener("click", () => {
    runBeautifulMode();
  });

  resetLayout.addEventListener("click", () => {
    // Reset Layout is its own step: Undo puts back the layout from before it.
    const historyBefore = takeForHistory();
    model.positions = new Map();
    const next = autoLayout(model, cardWidth);
    for (const [name, pos] of next) layout.set(name, { ...pos });
    for (const name of tableEls.keys()) placeCard(name);
    routeWays.clear();
    routeSides.clear();
    autoRouteKeys.clear();
    autoRouteSigs.clear();
    labelPositions?.clear();
    selected.clear();
    clearEdgeSelection();
    flowParent = null;
    syncSelectionClass();
    markLayoutDirty?.();
    fitToView(true);
    recordLayout("Reset Layout", historyBefore);
  });
  copyBtn.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(options.source || "");
      copyBtn.classList.add("is-done");
      host.ownerDocument.defaultView.setTimeout(() => copyBtn.classList.remove("is-done"), 1200);
      new Notice("DBML copied");
    } catch (_) {
      new Notice("Copy failed");
    }
  });

  function snapshot() {
    return {
      cam:{...cam},
      positions:new Map([...layout].map(([name,p])=>[name,{...p}])),
      expanded:[...expandedTables]
    };
  }
  function setPositions(next) {
    for (const [name,p] of next) {
      layout.set(name,{...p});
      placeCard(name);
    }
  }
  // The layout as the undo history keeps it. Lines and labels are keyed by relationship (as they are
  // saved), not by their index in this render, so a step still finds them after a schema edit.
  function takeLayout() {
    const keyOf = new Map(model.refs.map((ref, index) => [`edge:${index}`, edgeLabelKey(ref)]));
    const routes = new Map();
    for (const [edge, key] of keyOf) {
      if (!routeWays.has(edge) && !routeSides.has(edge)) continue;
      routes.set(key, {
        points: routeWays.has(edge) ? routeWays.get(edge).map(p => ({ x: p.x, y: p.y })) : null,
        sides: routeSides.has(edge) ? { ...routeSides.get(edge) } : null,
        auto: autoRouteKeys.has(edge),
      });
    }
    return {
      positions: [...layout].map(([name, p]) => [name, { x: p.x, y: p.y }]),
      labels: labelPositions ? [...labelPositions] : [],
      routes: [...routes],
      expanded: [...expandedTables],
    };
  }
  function applyLayout(next, { expanded = false } = {}) {
    if (!next || disposed) return;
    if (expanded) {
      const want = new Set(next.expanded);
      for (const [name, card] of tableEls) {
        if (want.has(name) === expandedTables.has(name)) continue;
        if (want.has(name)) expandedTables.add(name); else expandedTables.delete(name);
        const table = model.tableByName.get(name), body = card.querySelector(".dbml-card-body");
        if (table && body) paintCardBody(table, body);
      }
    }
    setPositions(next.positions.filter(([name]) => tableEls.has(name)));
    if (labelPositions) {
      labelPositions.clear();
      for (const [key, value] of next.labels) labelPositions.set(key, value);
    }
    const edgeOf = new Map(model.refs.map((ref, index) => [edgeLabelKey(ref), `edge:${index}`]));
    routeWays.clear();
    routeSides.clear();
    autoRouteKeys.clear();
    autoRouteSigs.clear();
    for (const [key, route] of next.routes) {
      const edge = edgeOf.get(key);
      if (!edge) continue;
      if (route.points) routeWays.set(edge, route.points.map(p => ({ x: p.x, y: p.y })));
      if (route.sides) routeSides.set(edge, { ...route.sides });
      if (route.auto) autoRouteKeys.add(edge);
    }
    selected.clear();
    clearEdgeSelection();
    flowParent = null;
    syncSelectionClass();
    syncWorldSurface();
    drawEdges();
  }
  if (inline) {
    const searchBox = findGroup.createDiv({ cls: "dbml-search" });
    searchBox.appendChild(toolIcon(searchBox.ownerDocument, "search"));
    const search = searchBox.createEl("input",{cls:"dbl-table-search",attr:{type:"search","aria-label":"Find a table",placeholder:"Find a table"}});
    search.setAttribute("title","Enter: next match · Shift+Enter: focus match · Esc: clear");
    const findStatus = toolbar.createEl("span",{cls:"dbl-status dbl-find-status",attr:{role:"status","aria-live":"polite"}});
    let found;
    function reveal(name, focus = false, created = false) {
      const p = layout.get(name);
      if (!p) return;
      highlighted?.classList.remove("is-found");
      highlighted = tableEls.get(name);
      highlighted.classList.add("is-found");
      cam.scale = focus ? Math.min(1.15, Math.max(cam.scale,.85)) : Math.max(cam.scale,.85);
      cam.x = viewport.clientWidth/2 - (p.x + cardWidth(name)/2)*cam.scale;
      cam.y = viewport.clientHeight/3 - p.y*cam.scale;
      applyCamera();
      syncWorldSurface();
      drawEdges();
      if (created) status.textContent = created === true ? "Created " + name : created;
      else findStatus.textContent = "Showing " + name;
      if (focus) highlighted.querySelector(".dbml-card-head")?.focus({preventScroll:true});
      inline?.pickTable?.(name);
    }
    function clearFind() {
      lastFind = "";
      matchIndex = 0;
      found = undefined;
      highlighted?.classList.remove("is-found");
      highlighted = undefined;
      findStatus.textContent = "";
    }
    function find(focus = false) {
      const q = search.value.trim().toLocaleLowerCase();
      if (!q) return clearFind();
      const matches = [...tableEls.keys()].filter(name => name.toLocaleLowerCase().includes(q));
      const exact = matches.findIndex(name=>name.toLocaleLowerCase()===q);
      if (exact > 0) matches.unshift(matches.splice(exact,1)[0]);
      if (q !== lastFind) { clearFind(); lastFind=q; }
      if (!matches.length) {
        findStatus.textContent = "No matching table.";
        return;
      }
      const name = (focus && found) || matches[matchIndex++ % matches.length];
      found = name;
      reveal(name,focus);
    }
    search.addEventListener("input",clearFind);
    search.addEventListener("keydown",e=>{
      if (e.isComposing) return;
      if (e.key === "Enter") { e.preventDefault(); find(e.shiftKey); }
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        search.value="";
        clearFind();
      }
    });
    const jump = labelTool(searchBox.createEl("button",{attr:{type:"button",title:"Find or cycle table matches · Enter"}}),"enter","Find");
    jump.addEventListener("click",()=>find());
    const focusMatch = labelTool(searchBox.createEl("button",{attr:{type:"button",title:"Move keyboard focus to the matching table · Shift+Enter"}}),"focus","Focus Match");
    focusMatch.addEventListener("click",()=>find(true));
    const auto = labelTool(arrangeGroup.createEl("button",{attr:{type:"button",title:"Auto Arrange · pack tables by measured size"}}),"grid","Auto Arrange","Arrange");
    arrangeGroup.insertBefore(auto, selectAllBtn);
    jump.disabled = focusMatch.disabled = search.disabled = auto.disabled = !tableEls.size;
    inline.hold(snapshot,()=>{ syncAllNameAccess(); syncWorldSurface(); drawEdges(); },(id,checking)=>{
      if (disposed) return false;
      if (id === "find-table" && !search.disabled) {
        if (!checking) { search.focus(); search.select(); }
        return true;
      }
      if (id === "save-positions" && positionSave && !positionSave.disabled && inline.canSaveLayout()) {
        if (!checking) positionSave.click();
        return true;
      }
      return false;
    });
    function pack() {
      return inline.pack([...tableEls].map(([id,el])=>({id,height:el.offsetHeight,width:cardWidth(id)})),viewport.clientWidth,viewport.clientHeight,CARD_W);
    }
    auto.addEventListener("click",()=>{
      if (!inline.canSaveLayout() || beautifulBtn.disabled) return;
      const historyBefore = takeForHistory();
      setPositions(pack());
      routeWays.clear();
      routeSides.clear();
      autoRouteKeys.clear();
      autoRouteSigs.clear();
      fitToView(true);
      markLayoutDirty?.();
      status.textContent="Layout preview · Save Positions to keep it";
      recordLayout("Auto Arrange", historyBefore);
    });
    if (inline.state?.positions) {
      setPositions([...inline.state.positions].filter(([name])=>tableEls.has(name)));
    } else if (inline.balance && !model.positions.size) {
      setPositions(pack());
    }
    if (tableEls.has(inline.focusTable)) {
      const name = inline.focusTable;
      // Preserve positions of all existing cards and place the new card in free
      // space, even when the prior layout is a dense saved or manual arrangement.
      const before = inline.state?.positions;
      if (before?.size && !before.has(name)) {
        const other = [...layout].filter(([key]) => key !== name);
        const right = Math.max(24,...other.map(([id,p])=>p.x+cardWidth(id)+CARD_GAP_X));
        const top = Math.min(...other.map(([,p])=>p.y));
        if (other.length) setPositions([[name,{x:right,y:top}]]);
      }
      const col = inline.focusColumn;
      jumpAfterSave = () => {
        reveal(name,true,col ? "Added " + col + " to " + name : true);
        const row = col && tableEls.get(name)?.querySelector(`.dbml-row[data-col="${cssEscape(col)}"]`);
        if (!row) return;
        row.classList.add("is-new");
        const r = row.getBoundingClientRect(), v = viewport.getBoundingClientRect();
        if (r.bottom > v.bottom - 24) { cam.y -= r.bottom - v.bottom + v.height / 3; applyCamera(); }
      };
    }
  }

  // Empty drag = marquee select. Pan = two-finger touchpad (or middle mouse).
  function startPan(ev) {
    ev.preventDefault();
    const origin = { x: ev.clientX, y: ev.clientY, camX: cam.x, camY: cam.y };
    viewport.classList.add("is-panning");
    viewport.setPointerCapture(ev.pointerId);
    const onMove = (moveEv) => {
      cam.x = origin.camX + (moveEv.clientX - origin.x);
      cam.y = origin.camY + (moveEv.clientY - origin.y);
      applyCamera();
    };
    const onUp = () => {
      viewport.classList.remove("is-panning");
      try {
        viewport.releasePointerCapture(ev.pointerId);
      } catch (_) {
        /* ignore */
      }
      viewport.removeEventListener("pointermove", onMove);
      viewport.removeEventListener("pointerup", onUp);
      viewport.removeEventListener("pointercancel", onUp);
    };
    viewport.addEventListener("pointermove", onMove);
    viewport.addEventListener("pointerup", onUp);
    viewport.addEventListener("pointercancel", onUp);
  }

  function startMarquee(ev) {
    ev.preventDefault();
    ev.stopPropagation();
    const start = boardPointFromClient(ev.clientX, ev.clientY);
    const additive = ev.ctrlKey || ev.metaKey || ev.shiftKey;
    if (!additive) {
      selected.clear();
      clearEdgeSelection();
      flowParent = null;
      syncSelectionClass();
      drawEdges();
    }
    marquee.style.display = "block";
    marquee.style.left = `${start.x}px`;
    marquee.style.top = `${start.y}px`;
    marquee.style.width = "0px";
    marquee.style.height = "0px";
    viewport.classList.add("is-marqueeing");
    viewport.setPointerCapture(ev.pointerId);

    const onMove = (moveEv) => {
      const cur = boardPointFromClient(moveEv.clientX, moveEv.clientY);
      const x = Math.min(start.x, cur.x);
      const y = Math.min(start.y, cur.y);
      marquee.style.left = `${x}px`;
      marquee.style.top = `${y}px`;
      marquee.style.width = `${Math.abs(cur.x - start.x)}px`;
      marquee.style.height = `${Math.abs(cur.y - start.y)}px`;
    };
    const onUp = (upEv) => {
      const cur = boardPointFromClient(upEv.clientX, upEv.clientY);
      const x1 = Math.min(start.x, cur.x);
      const y1 = Math.min(start.y, cur.y);
      const x2 = Math.max(start.x, cur.x);
      const y2 = Math.max(start.y, cur.y);
      marquee.style.display = "none";
      viewport.classList.remove("is-marqueeing");
      try {
        viewport.releasePointerCapture(ev.pointerId);
      } catch (_) {
        /* ignore */
      }
      viewport.removeEventListener("pointermove", onMove);
      viewport.removeEventListener("pointerup", onUp);
      viewport.removeEventListener("pointercancel", onUp);

      if (Math.abs(x2 - x1) < 4 && Math.abs(y2 - y1) < 4) {
        if (!additive) {
          selected.clear();
          syncSelectionClass();
          drawEdges();
        }
        return;
      }

      const hit = [];
      for (const [name, el] of tableEls) {
        const pos = layout.get(name);
        const w = el.offsetWidth || CARD_W;
        const h = el.offsetHeight || 120;
        if (pos.x < x2 && pos.x + w > x1 && pos.y < y2 && pos.y + h > y1) hit.push(name);
      }
      setSelection(hit, additive);
    };
    viewport.addEventListener("pointermove", onMove);
    viewport.addEventListener("pointerup", onUp);
    viewport.addEventListener("pointercancel", onUp);
  }

  viewport.addEventListener("pointerdown", (ev) => {
    if (ev.target.closest(".dbml-card, button, a, input, .dbml-toolbar, .dbml-legend")) return;
    host.focus({ preventScroll: true });

    // Middle mouse still pans (optional); primary empty-drag = marquee
    if (ev.button === 1) {
      startPan(ev);
      return;
    }
    if (ev.button !== 0) return;
    startMarquee(ev);
  });

  // Ctrl/Cmd+A = select all tables
  host.tabIndex = 0;
  const onKey = (ev) => {
    if (ev.defaultPrevented || ev.isComposing || ev.target.closest?.("input, textarea, select, [contenteditable], .dbl-inspector, .dbl-keyboard-link")) return;
    if (ev.target === host) nudgeTables(ev);
    // R47 (RT-09): Escape clears the table/edge highlight.
    if (ev.key === "Escape" && (flowParent || selected.size || selectedEdgeKey)) {
      ev.preventDefault();
      selected.clear();
      clearEdgeSelection();
      flowParent = null;
      syncSelectionClass();
      drawEdges();
    }
    if ((ev.key === "Delete" || ev.key === "Backspace") && selectedEdgeKey && unlinkBtn
      && host.closest(".dbml-is-editing") && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
      ev.preventDefault();
      removeSelectedRelationship();
    }
    // Undo/redo only while focus is in this canvas (not its text fields): ⌘Z / ⇧⌘Z on macOS,
    // Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z elsewhere. The code panel and Obsidian keep their own Undo.
    if (inline?.travel && (MAC ? ev.metaKey && !ev.ctrlKey : ev.ctrlKey && !ev.metaKey) && !ev.altKey) {
      const key = String(ev.key).toLowerCase();
      const dir = key === "z" ? (ev.shiftKey ? 1 : -1) : key === "y" && !MAC && !ev.shiftKey ? 1 : 0;
      if (dir) {
        ev.preventDefault();
        ev.stopPropagation();
        void inline.travel(dir);
        return;
      }
    }
    if ((ev.ctrlKey || ev.metaKey) && !ev.altKey && !ev.shiftKey && String(ev.key).toLowerCase() === "a"
      && (ev.target === host || ev.target.closest?.(".dbml-viewport") === viewport)) {
      ev.preventDefault();
      setSelection([...tableEls.keys()], false);
      new Notice(`Selected ${tally(tableEls.size, "table")}.`);
    }
  };
  host.addEventListener("keydown", onKey);
  const onLabelCancel = (ev) => {
    if (labelDrag && (ev.type === "blur" || ev.key === "Escape")) {
      if (ev.type !== "blur") ev.preventDefault();
      finishLabelDrag(true);
    }
  };
  if (labelPositions) {
    window.addEventListener("keydown", onLabelCancel, true);
    window.addEventListener("blur", onLabelCancel);
  }

  let fitTimer = null;
  // R43: a viewport resize (Show/Hide code, pane drag) does not move any edge, so do not rebuild
  // the whole edge SVG; only re-clip the flow overlay. Redraw once if we were mounted hidden.
  let roSize = "";
  const ro = new window.ResizeObserver(() => {
    if (disposed) return;
    const was = roSize;
    roSize = `${viewport.clientWidth}x${viewport.clientHeight}`;
    if (!was || was.startsWith("0x") || was.endsWith("x0")) drawEdges();
    else syncFlow();
    // Re-fit when the note pane / shell grows so leftover black space is used
    if (!inline && options.initialView !== 'actual') {
      if (fitTimer) window.clearTimeout(fitTimer);
      fitTimer = window.setTimeout(() => fitToView(), 80);
    }
  });
  ro.observe(viewport);
  ro.observe(host);
  const cardsObserver = new window.ResizeObserver(entries => {
    if (disposed) return;
    for (const { target } of entries) syncNameAccess(target);
    drawEdges();
  });
  for (const card of tableEls.values()) cardsObserver.observe(card);
  requestAnimationFrame(() => {
    if (disposed) return;
    if (jumpAfterSave) { jumpAfterSave(); return; }
    if (inline?.state?.cam) {
      applyCamera();
      syncWorldSurface();
      drawEdges();
    } else if (options.initialView === 'actual' && layout.size) {
      // Anchor the topmost table so a sparse schema never opens on a blank region.
      const first = [...layout.values()].reduce((a, b) =>
        b.y < a.y || (b.y === a.y && b.x < a.x) ? b : a);
      cam.scale = 1;
      cam.x = 40 - first.x;
      cam.y = 40 - first.y;
      applyCamera();
      syncWorldSurface();
      drawEdges();
    } else fitToView(true);
  });

  inline?.ready?.({
    take: takeLayout,
    apply: applyLayout,
    setDirty: dirty => { if (!positionSave?.disabled) setLayoutState(dirty ? "dirty" : "idle"); },
    idle: () => !disposed && !interacting && !labelDrag && !beautifulBtn.disabled,
    history: showHistory,
  });

  return () => {
    disposed = true;
    host.removeEventListener("keydown",onKey);
    finishLabelDrag(true);
    window.removeEventListener("keydown", onLabelCancel, true);
    window.removeEventListener("blur", onLabelCancel);
    ro.disconnect();
    cardsObserver.disconnect();
    if (fitTimer) window.clearTimeout(fitTimer);
    if (flowFrame) rafWin?.cancelAnimationFrame?.(flowFrame);
    flowFrame = 0;
    flowItems = [];
  };
}

module.exports = {renderDiagram, nearestLabelOffset, edgeLabelKey, labelTool};
module.exports.parseDbml = parseDbml;
module.exports.roundedOrthoPath = roundedOrthoPath;
module.exports.routeOrthogonal = routeOrthogonal;
module.exports.routeBus = routeBus;
module.exports.clearArrowTip = clearArrowTip;
module.exports.clearArrowEnds = clearArrowEnds;
module.exports.applySegmentDrag = applySegmentDrag;
module.exports.collapseColinear = collapseColinear;
module.exports.defaultOrthoPoints = defaultOrthoPoints;
module.exports.pathMidpoint = pathMidpoint;
module.exports.beautifulLayout = beautifulLayout;
module.exports.reanchorRoute = reanchorRoute;
module.exports.parseSurveyRef = parseSurveyRef;
module.exports.parseCsv = parseCsv;
module.exports.formatSurveyType = formatSurveyType;
