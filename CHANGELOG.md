# Changelog

## 1.2.4 (unreleased)

- Export the diagram as an **Animated SVG** (`.animated.svg`): dots flow along each relationship from the parent key (PK) to the child key (FK), on the routes as you shaped them, with solid and dashed lines kept as in the diagram. It uses SVG animation only (no script or CSS), so it plays in Obsidian embeds and browsers.
- Redesigned the Import / Export dialog: Export/Import tabs, format cards, a clear destination with the file extension shown beside the name, and a fixed action bar.
- Fix: where lines overlap, the selected line and its drag handles are now drawn above every other line, so a handle under another line can be grabbed.
- Image exports (PNG, SVG, Animated SVG) offer **Export colors**: *Clean light* (default, unchanged) or *Diagram colors*, which puts each table’s color (header color or group color) on its header band and thin border while the tables and background stay light. Tables with no color of their own get a neutral grey. Relationship lines use a neutral color, and the flow dots one accent color. DBML and SQL exports have no color option.
- The diagram shows colors written in DBML: `Table [headercolor: #hex]` on that table, and `TableGroup [color: #hex] { … }` on its tables (a group written with a color is now also recognised as a group). A table's own header color wins over its group's. Colors never count as schema changes.

## 1.2.3

- Import local DBML and supported SQL Server schema-only files. Preview the conversion and save as a new DBML file; no database connection or SQL execution.
- Export saved schemas as DBML or SQL Server DDL. Export the displayed diagram as SVG or PNG without changing the diagram or its saved positions.
- Add the standard Obsidian support link for optional donations.

## 1.2.2

- Undo and Redo, step by step, for the open diagram. Each drag, arrow-key run, Beautiful, Auto Arrange, Reset Layout, label move and line reshape is a step, and so is each schema change (Add Table, Add Column, Change Type, Connect FK, Remove Relationship, Save DBML). Undoing a deleted table or relationship also brings back its lines and positions.
- Buttons and keys: ⌘Z / ⇧⌘Z on macOS, Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z elsewhere, only while the diagram has focus. Dragging a card gives its diagram focus immediately; the code panel, text fields and Obsidian keep their own Undo.
- Undoing a layout change shows the earlier layout; **Save Positions** still decides what is kept. Undoing a schema change writes the file the same way a schema edit does. If the file changed outside the diagram, Undo leaves it unchanged, clears the history and says so.
- Switching files in the same diagram pane keeps each file’s own history and unsaved layout until that pane closes. If the source or saved layout changed elsewhere, the old history is discarded. **Reset Layout** is a separate action, and Undo after it brings back the layout from before.
- **Delete…** in Edit Schema removes an existing table or column, previews affected relationships, and restores the whole change in one Undo step.
- The **Undo Layout** command is now **Undo diagram change** (same command ID, so existing hotkeys keep working), with a new **Redo diagram change** command.

## 1.2.1

- Organize DBML Layout preferences into folder and display sections.
- Keep the folder list out of the way until you search or choose Browse folders.
- Show when settings are unsaved, saving, or up to date. Existing layouts and settings are kept.

## 1.2.0

- Open and edit standalone DBML files on a diagram. Changes to the schema and saved positions are separate actions.
- Draw primary, unique and composite key references. Table positions, line labels and still-valid manual routes can be saved independently of DBML.
- Embed a linked read-only diagram or inline DBML in Markdown.
- Improve draft recovery, rename handling and messages about malformed layout records.
- Desktop-only: verified with Obsidian 1.15.1 on macOS. Windows and Linux have not been verified, and mobile is not supported.
