"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const Module = require("module");

const originalLoad = Module._load;
Module._load = function patchedLoad(request, parent, isMain) {
  if (request === "obsidian") {
    class Base {}
    return {
      Plugin: Base,
      MarkdownRenderChild: Base,
      TextFileView: Base,
      Notice: class {
        constructor() {}
      },
    };
  }
  return originalLoad.call(this, request, parent, isMain);
};

const {
  parseDbml,
  routeOrthogonal,
  roundedOrthoPath,
  clearArrowTip,
  routeBus,
  applySegmentDrag,
  defaultOrthoPoints,
  collapseColinear,
  parseSurveyRef,
  parseCsv,
  formatSurveyType,
  pathMidpoint,
  beautifulLayout,
} = require("../src/canvas.cjs");

const sample = `
// height: 1200
// @pos SHOP_ORDER 10 20
Project Demo {
  Note: 'sample'
}
// --- SHOP_2026 @ demo_db (demo) ---
Table SHOP_ORDER {
  ORDER_ID numeric(18,0) [pk, not null, note: 'x']
  REF_NO nvarchar(30) [note: 'y']
  Note: 'app'
}
Table SHOP_CUSTOMER {
  CLIENT_ID numeric(18,0) [pk]
  ORDER_ID numeric(18,0)
}
Ref: SHOP_CUSTOMER.ORDER_ID > SHOP_ORDER.ORDER_ID [note: 'CODE_PATH | writers']
`;

const model = parseDbml(sample);
assert.strictEqual(model.height, 1200);
assert.strictEqual(model.tables.length, 2);
assert.strictEqual(model.refs.length, 1);
assert.strictEqual(model.refs[0].kind, "CODE_PATH");
assert.ok(model.groups.some((g) => g.name === "SHOP_2026"));
assert.strictEqual(model.tableByName.get("SHOP_ORDER").group, "SHOP_2026");
assert.deepStrictEqual(model.positions.get("SHOP_ORDER"), { x: 10, y: 20 });

const physical = parseDbml(`
Project ClubDemo {
  database_type: 'PostgreSQL'
}
Table "Users" {
  "Id" "uuid" [not null, pk]
  "Username" "character varying(37)" [not null]
  indexes {
    ("Username") [name: 'IX_Users_Username', unique]
  }
}
Table "InviteRequests" {
  "LinkId" "uuid" [not null, pk]
  "EventId" "uuid" [not null]
}
Table "InviteLinks" {
  "Id" "uuid" [not null, pk]
  "EventId" "uuid" [not null]
}
Table "Passwords" {
  "UserId" "uuid" [not null, pk]
}
Table "Groups" {
  "Id" "uuid" [not null, pk]
}
Table "Members" {
  "GroupId" "uuid" [not null]
}
Ref "FK_InviteRequests_InviteLinks_LinkId_EventId": "InviteRequests".("LinkId", "EventId") > "InviteLinks".("Id", "EventId") [delete: restrict]
Ref "FK_Passwords_Users_UserId": "Users"."Id" - "Passwords"."UserId" [delete: restrict]
Ref "FK_Members_Groups_GroupId": "Groups"."Id" < "Members"."GroupId" [delete: cascade]
`);
assert.strictEqual(physical.tables.length, 6);
assert.strictEqual(physical.refs.length, 3);
assert.strictEqual(physical.tableByName.get("Users").columns.find((x) => x.name === "Username").uq, true);
assert.strictEqual(physical.tableByName.get("Users").columns.find((x) => x.name === "Username").notNull, true);
assert.strictEqual(physical.refs[0].fromCols.join(","), "LinkId,EventId");
assert.strictEqual(physical.refs[0].deleteAction, "restrict");
assert.strictEqual(physical.refs[1].oneToOne, true);
assert.strictEqual(physical.refs[1].fromTable, "Passwords");
assert.strictEqual(physical.refs[1].toTable, "Users");
assert.strictEqual(physical.refs[2].fromTable, "Members");
assert.strictEqual(physical.refs[2].toTable, "Groups");

const spinePath = path.join(
  __dirname,
  "..",
  "..",
  "..",
  "..",
  "06-Database-Dictionary",
  "12-แผนภาพความสัมพันธ์-ERD",
  "ftr-submission-spine.dbml",
);
if (fs.existsSync(spinePath)) {
  const spine = parseDbml(fs.readFileSync(spinePath, "utf8"));
  assert.ok(spine.tables.length >= 10, `expected many tables, got ${spine.tables.length}`);
  assert.ok(spine.refs.length >= 1, "expected drawn refs");
  console.log(`spine ok: ${spine.tables.length} tables, ${spine.refs.length} refs, ${spine.groups.length} groups`);
} else {
  console.log("spine dbml not found — sample-only check");
}

const pts = routeOrthogonal(0, 10, 100, 80, 1);
assert.strictEqual(pts.length, 4);
const ortho = roundedOrthoPath(pts, 8);
assert.ok(ortho.includes("Q"), `expected rounded corners, got ${ortho}`);
const cleared = clearArrowTip([{ x: 0, y: 0 }, { x: 100, y: 0 }], 12);
assert.ok(cleared[1].x < 100, "arrow tip should pull back from endpoint");
const bus = routeBus(0, 20, 200, 80, 120);
assert.strictEqual(bus.length, 4);
assert.strictEqual(bus[1].x, 120);
assert.strictEqual(bus[2].x, 120);

const base = defaultOrthoPoints(0, 10, 200, 90, 0);
const moved = applySegmentDrag(base, 1, "v", { x: 140, y: 0 });
assert.strictEqual(moved[1].x, 140);
assert.strictEqual(moved[2].x, 140);
assert.strictEqual(moved[0].x, 0, "start stays pinned");
assert.strictEqual(moved[3].x, 200, "end stays pinned");
const collapsed = collapseColinear([
  { x: 0, y: 0 },
  { x: 50, y: 0 },
  { x: 100, y: 0 },
  { x: 100, y: 40 },
]);
assert.strictEqual(collapsed.length, 3, "colinear mid on H should drop");

const ref = parseSurveyRef("demo_db/SHOP_2026/dbo.SHOP_ITEM | 63 columns | surveyed");
assert.deepStrictEqual(ref, { pack: "demo_db/SHOP_2026", table: "SHOP_ITEM" });
const csv = parseCsv('"table_name","column_name","ordinal","data_type","max_length"\n"SHOP_ITEM","CURRENCY","9","nvarchar","6"\n');
assert.strictEqual(csv.length, 1);
assert.strictEqual(csv[0].column_name, "CURRENCY");
assert.strictEqual(formatSurveyType(csv[0]), "nvarchar(3)");
const mid = pathMidpoint([
  { x: 0, y: 0 },
  { x: 100, y: 0 },
  { x: 100, y: 100 },
  { x: 200, y: 100 },
]);
assert.ok(Math.abs(mid.x - 100) < 1 && Math.abs(mid.y - 50) < 1, `label mid should be path center, got ${JSON.stringify(mid)}`);

const beauModel = {
  groups: [{ name: "g", tables: ["P", "C1", "C2"] }],
  tableByName: new Map([
    ["P", { name: "P", columns: [] }],
    ["C1", { name: "C1", columns: [] }],
    ["C2", { name: "C2", columns: [] }],
  ]),
  refs: [
    { fromTable: "C1", toTable: "P", fromCol: "id", toCol: "id" },
    { fromTable: "C2", toTable: "P", fromCol: "id", toCol: "id" },
  ],
};
const beau = beautifulLayout(beauModel, () => 100);
assert.ok(beau.get("P").x < beau.get("C1").x, "parent should sit left of children");
assert.ok(beau.get("C1").y < beau.get("C2").y, "children stack vertically");

const { reanchorRoute } = require("../src/canvas.cjs");
const reanchored = reanchorRoute(
  [
    { x: 0, y: 10 },
    { x: 50, y: 10 },
    { x: 50, y: 80 },
    { x: 100, y: 80 },
  ],
  20,
  30,
  120,
  100,
);
assert.ok(Math.abs(reanchored[1].x - 70) < 1, `mid should follow group drag, got ${reanchored[1].x}`);
assert.strictEqual(reanchored[1].y, 30, "first stub stays on from-row Y");

console.log("dbml-canvas parse.test.js PASS");
