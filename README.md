# DBML Layout for Obsidian

![DBML Layout illustrated schema](media/dbml-layout-cover.svg)

Open a `.dbml` file as a database diagram in Obsidian. Follow relationships between tables, arrange the diagram, edit the schema visually or as text, and embed a read-only view in a note. The plugin works with local files. It never connects to a database or runs migrations.

> **Desktop plugin.** Start with a disposable vault. The compatibility section below lists the environments verified so far.

[Video tutorials](#video-tutorials) · [Quick start](#quick-start) · [How to read DBML](#how-to-read-dbml) · [What gets saved](#what-gets-saved) · [Commands](#commands) · [Troubleshooting](#troubleshooting) · [คู่มือเริ่มต้นภาษาไทย](guide/quick-start-th.md)

## Video tutorials

Three silent, landscape videos for **DBML Layout 1.2.0**. Recorded in a sample vault on Obsidian 1.15.1 for macOS, with English on-screen instructions.

1. [Canvas and tables (2:51)](https://github.com/burapol01/dbml-layout/releases/download/1.2.0/DBML-Layout-1.2.0-01-Canvas-and-Tables.mp4) — find and arrange tables, add a table, and edit columns.
2. [Relationships and DBML (2:12)](https://github.com/burapol01/dbml-layout/releases/download/1.2.0/DBML-Layout-1.2.0-02-Relationships-and-DBML.mp4) — create and remove references, adjust line routes, and recover a draft.
3. [Settings and Markdown (1:52)](https://github.com/burapol01/dbml-layout/releases/download/1.2.0/DBML-Layout-1.2.0-03-Settings-and-Markdown.mp4) — set defaults and use linked or inline diagrams in a note.

[Chapter times and practice tasks](guide/video-tutorials.md) · [คู่มือเริ่มต้นภาษาไทย](guide/quick-start-th.md)

**New in 1.2.1:** [Settings walkthrough (0:37)](https://github.com/burapol01/dbml-layout/releases/download/1.2.1/DBML-Layout-1.2.1-Settings-Light.mp4) · [Release QA and checksums](guide/release-1.2.1-verification.md)

## Install in a test vault

1. Create a disposable vault in Obsidian. Use this vault for the examples below.
2. Download and unzip the [1.2.1 desktop package](https://github.com/burapol01/dbml-layout/releases/download/1.2.1/DBML-Layout-1.2.1-desktop.zip). No build is required.
3. Quit Obsidian. In the test vault, create `.obsidian/plugins/dbml-layout/` and copy `main.js`, `manifest.json` and `styles.css` from the same build directly into it. The `.obsidian` folder may be hidden.
4. Reopen the test vault. Under **Settings → Community plugins**, allow community plugins if Restricted mode is on, then enable **DBML Layout** in the installed list.

For the source build and rollback instructions, see [Getting started](guide/getting-started.md).

## Quick start

1. Copy the [examples folder](examples/) into the top level of your test vault. You should have `examples/reading-list.dbml`.
2. Open the command palette, search for **DBML Layout**, run **Open a DBML diagram** and choose `reading-list.dbml`. You can also select the file in the file explorer.
3. Look for two cards, **books** and **reading_entries**, joined by one line. Click **books** to highlight the relationship. Drag a card by its header, then choose **Save Positions** (the canvas **Save** button).
4. Open [Markdown preview.md](examples/Markdown%20preview.md) in the vault in Reading View. The linked diagram uses your saved positions. Select **Open** (**Open source**) to return to the editable file.

### Create the same diagram without the example files

1. Run **DBML Layout: Create a .dbml file** from the command palette. Choose the vault root and enter `reading-list` in **File name**.
2. Check the path and select **Create**. The plugin creates an empty `reading-list.dbml` and opens it. If the code pane is hidden, select **Show code** (**Show DBML**).
3. Paste the DBML below without the backticks. Wait for the two cards and one line to appear, then select **Save DBML**.

## How to read DBML

DBML (Database Markup Language) describes a database's structure, or *schema*, in plain text. Start by deciding what one row represents. Here, a book has one record even if you read it several times. Each reading gets a separate entry.

```dbml
Table books {
  id int [pk]
  title varchar(120) [not null]
}

Table reading_entries {
  id int [pk]
  book_id int [not null]
  started_on date
}

Ref: reading_entries.book_id > books.id
```

- **Tables and columns.** A table holds records of one kind. Each row represents one record. The card lists its columns (fields) and their types. `int` holds a whole number, `varchar(120)` allows up to 120 characters and `date` holds a date.
- **Constraints.** `[not null]` (**NN**) requires a value. Here every book needs a title, while `started_on` can be left empty.
- **Keys.** A primary key (`[pk]`, **PK**) identifies one row. Choose a stable identifier such as `books.id` because different books can share a title. A unique key (`[unique]`, **UQ**) prevents duplicate values and can also be a relationship target.
- **Foreign keys.** `Ref` links a child column (**FK**) to a key in the parent. For example, entries 12 and 18 can both have `book_id = 7`. Each points to the book whose `id` is 7. The entry's own `id` still identifies that particular reading.
- **Cardinality** describes how many records can be linked. Read `>` from left to right as many-to-one. The same link can be written `Ref: books.id < reading_entries.book_id` (one-to-many). Use only one spelling. A book can have zero or many entries. Here `[not null]` makes the book required for each entry.

DBML also uses `-` for one-to-one and `<>` for many-to-many. For a many-to-many design such as books and authors, a linking table with one foreign key to each parent makes both links explicit in the diagram. See the [DBML syntax reference](https://dbml.dbdiagram.io/docs/).

## What gets saved

**Table and column forms can write directly to your file.** Use **Preview** to review the change first or **Cancel** to leave the form. Pressing Enter in a form field can submit it.

| Action | Effect |
| --- | --- |
| Move cards, reshape lines or run **Beautiful** | Preview the layout. **Save Positions** keeps table positions, label positions and in-range hand-shaped routes in plugin data. The DBML stays unchanged. |
| Choose **Undo** or **Redo** (⌘Z / ⇧⌘Z, or Ctrl+Z / Ctrl+Y, with the diagram focused) | Step back or forward through layout and schema changes made since the diagram was opened. A layout step changes the preview; **Save Positions** still keeps it. A schema step writes the file, unless the file changed outside the diagram. |
| Type in the code pane, create a relationship or remove one | Preview a draft. **Save DBML** writes the valid draft to the file. **Revert Draft** discards all unsaved schema edits. **Done** leaves edit mode without saving. |
| Add a table, add a column or change a type in a form | **Preview** shows the proposed changes. **Save Changes** on that screen writes to the file. The direct buttons **Save Table**, **Add Column** and **Change Type** also write immediately. **Revert Draft** cannot undo these saves; **Undo** can. |
| Interact with a diagram in a Markdown note | The preview is read-only. Moving cards there is temporary. Edit the linked file or the inline text to change the schema. |

Save or revert a pending schema draft before using the table and column forms or saving positions. Save your layout before switching files.

## Edit the reading list

Use a copy of the sample to add a table for book reviews and link it to `books`.

1. Open `reading-list.dbml`, select **Edit** (**Edit Schema**) and choose **Add Table**.
2. Name the table `reviews`. Keep `id` as an `int` primary key. Choose **+ Add column** inside the form and enter `book_id` with type `int` to match `books.id`.
3. Select **Preview**. Check the proposed table and columns, then choose **Save Changes**. The new card is now saved. A matching column name alone creates no relationship.
4. Drag from the circle beside `reviews.book_id` onto the **id** row of **books**. Alternatively, focus the circle, press Enter, choose the other endpoint and select **Preview Relationship**.
5. Check the new line and the draft in the code pane. Look for `Ref: reviews.book_id > books.id`. Select **Save DBML**. Close and reopen the file to check that the line remains.
6. To practice removing a link, enter **Edit Schema**, select the new line and choose **Remove Relationship** or press Delete. Both columns remain. Select **Revert Draft** to bring the line back or **Save DBML** to keep the removal.

To extend an existing table, use **Add column** on the card, enter a name and type, then preview and save. To change an unlinked column’s type, select its type, enter the replacement and choose **Preview** → **Save Changes**. Use the code pane for indexes, notes or changes outside the visual forms. **Go to table** and **Find in DBML** help navigate longer files.

### Link a composite key

In [orders.dbml](examples/orders.dbml), order numbers can repeat across shops. The pair `(shop_id, order_no)` identifies an order. A shipment must reference both columns **in the same order**. The diagram shows one relationship for the pair.

`Ref: ops.shipments.(shop_id, order_no) > ops.orders.(shop_id, order_no)`

To recreate it on a copy, remove the existing relationship and save the draft first. In **Edit Schema**, drag the circle beside either key column on **ops.orders** onto the **header** of **ops.shipments**. Check the paired columns in the draft before selecting **Save DBML**. A header drop can reuse existing columns or create missing ones.

The same gesture works for a multi-column unique key. If a column belongs to several keys, press Enter on its circle to choose the key and destination.

## Arrange a diagram

- Search by table name and press Enter to cycle through matches. Scroll to pan, pinch or use the zoom buttons, and choose **Fit** to see all tables.
- Drag a header to move a table. Drag across empty space to select several, then move them together. Expand a long card to see hidden columns.
- **Beautiful** expands the cards, groups related tables and routes lines around them. **Arrange** (**Auto Arrange**) packs cards by size. **Undo** restores the layout before either operation.
- Select a line and drag a segment, corner or handle to change its route. Drag its label to reposition it. Choose **Save Positions**. Automatic routes are recalculated when the diagram opens.

**Check the save notice on large diagrams.** The plugin rounds table positions and shifts the layout right or down if needed to leave a 24 px margin. If any table's top-left corner then exceeds 30,000 px on either axis, the save fails. Move a distant group toward the top-left. If the table positions span more than 29,976 px on either axis, move the tables closer together or use **Reset Layout** before trying again.

If only a hand-shaped line exceeds the limit, the rest of the layout saves. Each such save keeps any earlier shape for the skipped line. If either table moved, the notice warns that the old shape is hidden. Reopening the diagram shows the automatic line, and the first **Save Positions** after that removes the hidden shape, unless you [reshape the line inside the limit](guide/arranging-diagrams.md#keep-the-layout) first.

## Embed a diagram in a note

With the examples folder in your vault, paste this entire block into a Markdown note. If you created the file at the vault root instead, use `file: reading-list.dbml`. Use Reading View or move the cursor outside the block in Live Preview.

````markdown
```dbml-layout
file: examples/orders.dbml
```
````

Use one `file:` line with the exact path from the vault root, including `.dbml`. Use forward slashes and omit the leading slash. The preview refreshes after the saved file changes or you save positions. It shows saved labels and reuses hand-shaped routes while both endpoint tables still match their saved positions. Unsaved drafts stay in the editor.

For a self-contained example, put DBML directly inside the block. Edit the note to change this diagram. Inline previews use automatic layout.

````markdown
```dbml
Table colors {
  id int [pk]
  name varchar(40)
}
```
````

Both forms accept `dbml-layout` or `dbml`. Prefer `dbml-layout` if another plugin handles `dbml`.

## Commands

Search for **DBML Layout** in the command palette. Diagram commands depend on the active pane and current selection or draft. Assign shortcuts under **Settings → Hotkeys**.

| Command | Use it to |
| --- | --- |
| Open a DBML diagram | Pick a vault file. |
| Open current DBML file as a diagram | Open the active `.dbml` file in DBML Layout. |
| Create a .dbml file | Choose a folder and create an empty schema. |
| Toggle Edit Schema | Show or hide visual editing controls. |
| Save DBML | Write a valid schema draft to the file. |
| Save Positions | Keep the current layout. |
| Undo diagram change | Undo the last layout or schema change in the open diagram. |
| Redo diagram change | Redo what was undone. |
| Find a Table | Focus the table search box. |

Under **Settings → DBML Layout**, choose a default folder, initial zoom and Markdown scrolling behavior, then select **Save**. **Auto** uses the active DBML diagram's folder, otherwise the vault root.

## Limits and storage

- The editor supports up to **250,000 characters** and **500 tables**. Larger files may open read-only or show an error. Markdown previews also support up to **1,000 relationships**. Direct many-to-many links may display incompletely.
- In visual forms, use letters (A–Z or a–z), digits and underscores. Start with a letter or underscore. Choose common types such as `int`, `text`, `date` and `varchar(50)`. The type form blocks changes to columns used in relationships. For more complex definitions, edit the DBML text and check both ends of each link.
- Saved layouts and settings share `.obsidian/plugins/dbml-layout/data.json` in a standard vault. Let sync finish before saving positions on another device. Concurrent saves can overwrite each other's layouts.
- Saved layouts normally follow file and folder moves in Obsidian. Update each note's `file:` path after a move. Renaming a table inside the schema can break its association with a saved position.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| Plugin missing after installation | Check for all three files directly in `.obsidian/plugins/dbml-layout/`. Restart Obsidian and check Restricted mode. |
| Another plugin opens the file | Choose **Open with DBML Layout** from the file menu or run **Open current DBML file as a diagram**. |
| Note shows code or a missing file | Try Reading View and the `dbml-layout` fence. Check the exact vault path. Wiki links, URLs and `..` aren't supported. |
| Diagram stops updating | Invalid draft text leaves the last valid diagram visible. Check the message below the code pane for the cause and line number when available. Mixed line endings make the schema read-only. |
| Can't create a link | Enter **Edit Schema**. Check matching types, a primary or unique target and whether the link already exists. Drop composite keys on the header. |
| File changed while editing | Copy the draft before closing. Reopen the latest file, compare and reapply your edits. The plugin refuses to overwrite a changed source. |
| An unsaved draft appears | Use **View Draft** to inspect the recovery copy stored on this device. **Restore Draft** resumes a matching draft. **Discard Local Draft** deletes the copy. Copy your work before closing if recovery fails. Recovery requires both the original and the draft to be at most 250,000 characters each. |
| Positions can't be saved | Resolve any draft first. If the notice mentions previously saved positions beyond 30,000 px, **Save Positions** is off for that diagram. Follow [Recover older table positions](guide/troubleshooting.md#recover-older-table-positions). A [damaged layout record](guide/troubleshooting.md) can block position saves across diagrams. |

When [reporting a problem](.github/ISSUE_TEMPLATE/bug_report.md), include the build, Obsidian version, operating system and steps with a small invented schema. Keep private vault data out of reports.

## Compatibility and license

The [manifest](manifest.json) sets **Obsidian 1.15.1** as the minimum and limits this release to desktop. Native testing covered **Obsidian 1.15.1 on macOS** in a disposable vault. Windows and Linux have not been verified. Mobile is not supported.

DBML Layout's own source is available under the [MIT License](LICENSE). [Third-party notices](vendor-notices/) apply separately to the bundled dependencies.

## Support

DBML Layout is free and open source. If it saves you time, you can [buy me a coffee](https://buymeacoffee.com/burapolussd) to support bug fixes, documentation, and future updates.

<a href="https://buymeacoffee.com/burapolussd"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me a Coffee" width="174"></a>

## Further reading

[Getting started](guide/getting-started.md) · [Arranging diagrams](guide/arranging-diagrams.md) · [Editing diagrams](guide/editing-diagrams.md) · [Import and export (1.2.3)](guide/import-export.md) · [Markdown previews](guide/markdown.md) · [Settings and keyboard](guide/settings-and-keyboard.md) · [Compatibility and privacy](guide/compatibility-and-privacy.md) · [Troubleshooting](guide/troubleshooting.md)

[Changelog](CHANGELOG.md) · [For contributors](CONTRIBUTING.md) · Maintained by **Franz.**
