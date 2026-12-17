// Export the rendered world, not the camera or an HTML screenshot. Only generated
// SVG geometry/text is emitted: never copy arbitrary DOM, URLs, CSS or event handlers.
const XMLNS = "http://www.w3.org/2000/svg";
const MAX_COORD = 1e6;
const MAX_SVG_SIDE = 32768;
const MAX_PNG_SIDE = 4096;
const MAX_PNG_PIXELS = 12e6;
const PAD = 28;
const EDGE_COLORS = { declared: "#15803d", codepath: "#64748b", inferred: "#a16207" };
const EDGE_DASH = { codepath: "6 4", inferred: "2 4" };
// Animated export: beads travel each relationship from the parent key (PK) to the child key (FK).
// The edge path runs child → parent, so a growing dash offset moves the beads toward the child.
const FLOW_GAP = 18, FLOW_SECONDS = 1.4;
// Export colors. "clean" is the 1.2.3 look, byte for byte. "diagram" tints each grouped table's
// header band and thin border with its group color; the card body and background stay light.
// Every value is a literal hex color, so a saved SVG shows the same colors outside Obsidian.
export const EXPORT_COLORS = Object.freeze(["clean", "diagram"]);
const NEUTRAL = "#64748b";           // ungrouped tables: no color of their own, so none is invented
const LINE_NEUTRAL = "#64748b";      // relationship lines in Diagram colors (dash still tells the kind)
const FLOW_ACCENT = "#ea580c";       // the one accent for flow dots: distinct from the slate line
const HEX = /^#(?:[a-f\d]{3}|[a-f\d]{4}|[a-f\d]{6}|[a-f\d]{8})$/i;
// Mix a #rgb/#rrggbb color with white; used for the light header band.
function tint(hex, amount) {
  let h = hex.slice(1);
  if (h.length <= 4) h = [...h.slice(0, 3)].map(c => c + c).join("");
  const mix = i => Math.round(255 + (parseInt(h.slice(i, i + 2), 16) - 255) * amount).toString(16).padStart(2, "0");
  return "#" + mix(0) + mix(2) + mix(4);
}
const XML_CHARS = /[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu;
const esc = value => String(value ?? "").slice(0, 4096).replace(XML_CHARS, "")
  .replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]);
const number = n => {
  if (typeof n !== "number" || !Number.isFinite(n) || Math.abs(n) > MAX_COORD)
    throw new Error("The diagram has invalid coordinates. Reset or rearrange the layout and try again.");
  return Number(n.toFixed(3));
};
const attr = (el, name) => number(parseFloat(el.getAttribute(name) ?? ""));
const crop = (el, name) => number(parseFloat(el.style[name] ?? ""));
const pathData = el => {
  const d = el.getAttribute("d") ?? "";
  if (!d || d.length > 16000 || !/^[MmLlHhVvCcSsQqTtAaZzEe0-9+.,\s-]+$/.test(d))
    throw new Error("The diagram contains a relationship that cannot be exported.");
  for (const token of d.match(/[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi) ?? []) number(Number(token));
  return d;
};
function edgeTone(el) {
  return Object.keys(EDGE_COLORS).find(key => el.classList.contains("is-" + key)) ?? "codepath";
}
function bounds() {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  return {
    add(x, y, w, h) {
      [x, y, w, h].forEach(number);
      x0 = Math.min(x0, x); y0 = Math.min(y0, y);
      x1 = Math.max(x1, x + w); y1 = Math.max(y1, y + h);
    },
    frame() {
      const x = number(Math.floor(x0 - PAD)), y = number(Math.floor(y0 - PAD));
      const w = Math.ceil(x1 + PAD - x), h = Math.ceil(y1 + PAD - y);
      if (!(w > 0 && h > 0 && w <= MAX_SVG_SIDE && h <= MAX_SVG_SIDE))
        throw new Error("The diagram is too large to export. Bring the tables closer together and retry.");
      return { x, y, w, h };
    }
  };
}
function outputParts(canvas, animated = false, colors = "clean") {
  const tinted = colors === "diagram";
  const board = canvas.querySelector(":scope > .dbml-board");
  const cardEls = Array.from(board?.querySelectorAll(":scope > .dbml-card") ?? []);
  if (!cardEls.length) throw new Error("There are no tables to export.");
  if (cardEls.length > 512) throw new Error("There are too many tables to export at once.");
  const extents = bounds(), cards = [], lines = [], flows = [], labels = [], clips = [];
  let rowsSeen = 0;
  for (const [i, card] of cardEls.entries()) {
    const x = crop(card, "left"), y = crop(card, "top");
    const w = number(card.offsetWidth), h = number(card.offsetHeight);
    if (!(w > 0 && h > 0)) throw new Error("Open the diagram before exporting it.");
    extents.add(x, y, w, h);
    const head = card.querySelector(".dbml-card-head");
    const title = esc(card.dataset.table || head?.textContent);
    const hh = number(head?.offsetHeight || 29);
    const color = card.style.getPropertyValue("--dbml-accent").trim();
    const accent = !tinted ? (HEX.test(color) ? color : "#4338ca")
      : card.dataset.ownColor && HEX.test(color) ? color.slice(0, color.length === 5 ? 4 : 7).toLowerCase() : NEUTRAL;
    const rows = Array.from(card.querySelectorAll(".dbml-card-body > .dbml-row")).filter(row => row.offsetHeight > 0);
    rowsSeen += rows.length;
    if (rowsSeen > 20000) throw new Error("There are too many columns to export at once.");
    // The row number remains based on the on-screen rows so FK anchors remain aligned.
    const y0 = y + hh + 1;
    let nextY = y0;
    const split = Math.round(w * 0.52), rx = x + w;
    clips.push('<clipPath id="card' + i + '"><rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="7"/></clipPath>');
    clips.push('<clipPath id="name' + i + '"><rect x="' + (x + 16) + '" y="' + y0 + '" width="' + Math.max(0, split - 20) + '" height="' + h + '"/></clipPath>');
    clips.push('<clipPath id="type' + i + '"><rect x="' + (x + split) + '" y="' + y0 + '" width="' + Math.max(0, w - split - 7) + '" height="' + h + '"/></clipPath>');
    let fill = '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" fill="#fff"/>' +
      '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + hh + '" fill="' + (tinted ? tint(accent, .16) : "#eef2ff") + '"/>' +
      '<rect x="' + x + '" y="' + (y + hh - (tinted ? 2 : 1)) + '" width="' + w + '" height="' + (tinted ? 3 : 2) + '" fill="' + accent + '"/>' +
      '<text x="' + (x + 10) + '" y="' + (y + hh / 2 + 5) + '" font-size="14" font-weight="700" fill="#111827">' + title + '</text>';
    let names = "", types = "";
    for (const row of rows) {
      const rh = number(row.offsetHeight);
      // Offset coordinates stay in board units despite a zoomed/panned viewport.
      const rY = row.offsetParent === card ? number(y + card.clientTop + row.offsetTop) : nextY;
      const mid = number(rY + rh / 2 + 4);
      const name = esc(row.querySelector(".dbml-col-name")?.textContent);
      const type = esc(row.querySelector("span.dbml-col-type")?.textContent);
      const pk = row.querySelector(".dbml-key.is-pk");
      if (row.classList.contains("is-linked"))
        fill += '<rect x="' + x + '" y="' + rY + '" width="' + w + '" height="' + rh + '" fill="#eff6ff"/>';
      if (pk)
        fill += '<rect x="' + (x + 7) + '" y="' + (mid - 8) + '" width="6" height="6" rx="2" fill="#b45309"/>';
      names += '<text x="' + (x + 19) + '" y="' + mid + '"' + (pk ? ' font-weight="700"' : '') + '>' + name + '</text>';
      types += '<text x="' + (rx - 8) + '" y="' + mid + '" text-anchor="end">' + type + '</text>';
      nextY = rY + rh;
    }
    const more = card.querySelector(".dbml-more")?.textContent?.match(/^\+\d+ more columns$/)?.[0];
    if (more)
      fill += '<text x="' + (x + 10) + '" y="' + (y + h - 7) + '" fill="#475569" font-size="10">' + esc(more) + '</text>';
    cards.push('<g clip-path="url(#card' + i + ')"><title>' + title + '</title>' + fill +
      '<g clip-path="url(#name' + i + ')" fill="#111827" font-size="12">' + names + '</g>' +
      '<g clip-path="url(#type' + i + ')" fill="#475569" font-size="11">' + types + '</g>' +
      '</g><rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h +
      '" rx="7" fill="none" stroke="' + accent + '" stroke-opacity="' + (tinted ? '.9' : '.65') + '"/>');
  }
  const edgeSvg = canvas.querySelector(":scope > .dbml-edges");
  const paths = Array.from(edgeSvg?.querySelectorAll(":scope > .dbml-edge") ?? []);
  if (paths.length > 5000) throw new Error("There are too many relationships to export at once.");
  for (const path of paths) {
    const tone = edgeTone(path), box = path.getBBox();
    extents.add(box.x, box.y, box.width, box.height);
    const title = esc(path.querySelector("title")?.textContent);
    const dash = EDGE_DASH[tone];
    const d = pathData(path);
    const stroke = tinted ? LINE_NEUTRAL : EDGE_COLORS[tone];
    lines.push('<path d="' + d + '" fill="none" stroke="' + stroke +
      '" stroke-width="2" stroke-linecap="round"' + (dash ? ' stroke-dasharray="' + dash + '"' : '') +
      (animated && !tinted ? ' stroke-opacity=".55"' : '') + '><title>' + title + '</title></path>');
    // The base line keeps its dash in Animated SVG too: the dash, not the color, tells the
    // relationship kind (Diagram colors draws every line in one grey). Dots ride on top.
    // SMIL, not CSS or script: it plays wherever the SVG is shown as an image (Obsidian embeds, browsers).
    if (animated) flows.push('<path d="' + d + '" fill="none" stroke="' + (tinted ? FLOW_ACCENT : EDGE_COLORS[tone]) +
      '" stroke-width="4.5" stroke-linecap="round" stroke-dasharray="0.1 ' + FLOW_GAP + '"><animate attributeName="stroke-dashoffset" from="0" to="' +
      (FLOW_GAP + 0.1) + '" dur="' + FLOW_SECONDS + 's" repeatCount="indefinite"/></path>');
  }
  for (const mark of edgeSvg?.querySelectorAll(":scope > .dbml-crows, :scope > .dbml-onebar") ?? []) {
    const text = mark.getAttribute("transform") ?? "";
    const pieces = /^translate\(([^\s]+)\s+([^\s]+)\) rotate\(([^\s]+)\)$/.exec(text);
    if (!pieces) continue;
    const [x, y, angle] = pieces.slice(1).map(n => number(Number(n)));
    extents.add(x - 16, y - 16, 32, 32);
    const color = tinted ? LINE_NEUTRAL : EDGE_COLORS[edgeTone(mark)];
    const path = mark.querySelector("path"), circle = mark.querySelector("circle");
    lines.push('<g transform="translate(' + x + ' ' + y + ') rotate(' + angle +
      ')" fill="none" stroke="' + color + '" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
      (circle ? '<circle cx="' + attr(circle, "cx") + '" cy="' + attr(circle, "cy") + '" r="' + attr(circle, "r") + '" fill="#fff"/>' : '') +
      (path ? '<path d="' + pathData(path) + '"/>' : '') + '</g>');
  }
  for (const group of edgeSvg?.querySelectorAll(":scope > .dbml-edge-label-control, :scope > .dbml-edge-label-info") ?? []) {
    const t = group.querySelector(".dbml-edge-label"), rect = group.querySelector(".dbml-edge-label-bg");
    if (!t || !rect) continue;
    const tx = attr(t,"x"), ty = attr(t,"y");
    const x = attr(rect,"x"), y = attr(rect,"y"), w = attr(rect,"width"), h = attr(rect,"height");
    extents.add(x, y, w, h);
    const title = esc(group.querySelector("title")?.textContent) || esc(t.textContent);
    // Keep the visual text and its exact user-set position. Make full endpoint
    // available as a title even when the on-screen label is abbreviated.
    labels.push('<g><title>' + title + '</title><rect x="' + x + '" y="' + y +
      '" width="' + w + '" height="' + h + '" rx="4" fill="#fff" stroke="#cbd5e1"/><text x="' +
      tx + '" y="' + ty + '" text-anchor="middle" dominant-baseline="middle" font-size="10" fill="#334155">' +
      esc(t.textContent) + '</text></g>');
  }
  const frame = extents.frame();
  const { x, y, w, h } = frame;
  const svgText = (width = w, height = h) => '<svg xmlns="' + XMLNS + '" width="' + width + '" height="' + height + '" viewBox="' + [x,y,w,h].join(" ") + '">' +
    '<title>DBML Layout diagram</title>' +
    (animated ? '<desc>Animated: dots flow along each relationship from the parent primary key to the child foreign key.</desc>' : '') +
    '<defs>' + clips.join("") + '</defs>' +
    '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" fill="#f8fafc"/>' +
    '<g font-family="ui-monospace, monospace">' + lines.join("") + flows.join("") + labels.join("") + cards.join("") + '</g></svg>';
  return { svgText, w, h };
}

/** Return a local image Blob from the current rendered diagram. Viewport, zoom and pan do not crop it. */
export async function renderDiagramImage(host, format, { colors = "clean" } = {}) {
  if (format !== "svg" && format !== "png" && format !== "animated.svg") throw new Error("Choose SVG or PNG for diagram export.");
  const canvas = host?.matches?.(".dbml-canvas") ? host : host?.querySelector?.(".dbml-viewport > .dbml-canvas");
  if (!canvas) throw new Error("Open a rendered diagram before exporting it.");
  if (!EXPORT_COLORS.includes(colors)) throw new Error("Choose Clean light or Diagram colors.");
  const { svgText, w, h } = outputParts(canvas, format === "animated.svg", colors);
  const blob = text => new Blob([text], { type: "image/svg+xml" });
  if (format !== "png") return blob(svgText());

  const scale = Math.min(1, MAX_PNG_SIDE / w, MAX_PNG_SIDE / h, Math.sqrt(MAX_PNG_PIXELS / (w * h)));
  const width = Math.max(1, Math.floor(w * scale)), height = Math.max(1, Math.floor(h * scale));
  // Limit the SVG decode surface too; bounding only the canvas would still
  // leave the image decoder free to rasterize at the full world size.
  const svg = blob(svgText(width, height));
  const doc = canvas.ownerDocument;
  const win = doc.defaultView;
  const url = win.URL.createObjectURL(svg);
  try {
    const img = new win.Image();
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject(new Error("Could not rasterize the diagram. Try exporting as SVG."));
      img.src = url;
    });
    const raster = doc.createElement("canvas");
    raster.width = width;
    raster.height = height;
    const ctx = raster.getContext("2d");
    if (!ctx) throw new Error("PNG export is not available here. Try exporting as SVG.");
    ctx.drawImage(img, 0, 0, raster.width, raster.height);
    try {
      return await new Promise((resolve, reject) => raster.toBlob(
        blob => blob ? resolve(blob) : reject(new Error("Could not export PNG. Try exporting as SVG.")),
        "image/png"
      ));
    } finally {
      raster.width = raster.height = 0;
    }
  } finally {
    win.URL.revokeObjectURL(url);
  }
}
