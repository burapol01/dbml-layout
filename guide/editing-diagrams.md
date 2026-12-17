# Editing diagrams

Video walkthrough: [Canvas and tables](video-tutorials.md#1-canvas-and-tables) and [Relationships and DBML](video-tutorials.md#2-relationships-and-dbml).

Select **Edit Schema** to start editing (it changes to **Done** while you edit). Text edits and relationship changes stay in a draft until you select **Save DBML**. **Revert Draft** discards those unsaved changes.

**Save Table**, **Add Column** and **Change Type** write directly to the file. To review a change first, choose **Preview**, then **Save Changes** or **Cancel**. Pressing Enter in a form field can submit it. **Revert Draft** cannot undo a form save.

**Undo** and **Redo** step back and forward through the changes made in an open diagram: moving tables (one drag or a run of arrow presses is one step), Beautiful, Auto Arrange, Reset Layout, label positions, line shapes, and schema changes (Add Table, Add Column, Change Type, Connect FK, Remove Relationship, Save DBML). Use the buttons, or ⌘Z / ⇧⌘Z on macOS and Ctrl+Z / Ctrl+Y (or Ctrl+Shift+Z) on Windows and Linux while the diagram has focus. In the code panel and other text fields these keys keep their usual meaning. Undoing a schema step writes the file back, but only if the file still holds what the diagram last saved; if it changed outside the diagram, nothing is written and the history starts over. If the code panel has typing that isn't saved, save or revert it first. Each file keeps its own history when you switch files in the same diagram pane. It is not kept after you close the pane, and an outside change to the source or saved positions invalidates stale history.

## Tables and columns

- **Add Table:** opens a form for the table name and its columns.
- **+ Add column** at the bottom of a card adds a column to that table.
- Select an unlinked column's type to **Change Data Type**.

Supported types: `int`, `integer`, `bigint`, `smallint`, `text`, `boolean`, `bool`, `date`, `datetime`, `timestamp`, `uuid`, `float`, `double` and `varchar(n)`. For anything else, edit the DBML text.

## Relationships

Each column has a small circle at its right edge. Drag from it to create a foreign key:

- **Column to a unique key:** drag a regular column onto a single-column primary or unique key, or the other way round. The types must match.
- **Single-column primary or unique key to table header:** dropping `users.id` looks for `users_id`, then `user_id`. If neither exists, the draft adds `users_id`. Check the draft before saving.
- **Multi-column primary key:** drag any of its columns onto another table's **header**. You get one `Ref` such as `Ref: ops.shipments.(shop_id, order_no) > ops.orders.(shop_id, order_no)`.
- **Multi-column unique key:** drag any key column onto another table's **header**. This also creates one `Ref`.

For either multi-column key, the plugin first looks for `<table>_<column>` in the child table. If the parent table name ends in `s`, it next tries the prefix without that final `s`. Finally it tries the column name alone, skipping the child's own single-column primary key for this last match. Missing columns are created with matching types.

If column belongs to more than one key, drag is ambiguous. Focus its circle and press Enter to choose key and destination. Keyboard picker also lists each multi-column unique key as **Link unique key**.

**Remove Relationship:** click a line, then select **Remove Relationship** (it appears above the diagram) or press Delete. The `Ref` is removed from the draft; the columns stay. It works for a `Ref:` line, a named `Ref` block and an inline `[ref: …]` setting.

**Delete table or column:** In **Edit Schema**, choose **Delete…**, select the table and optionally a column, and review the number of related foreign keys before confirming. The deletion and removed relationships are one Undo step. If a group, index or unsupported source construct prevents a safe delete, use the DBML text instead.

## Edit the DBML text

Select **Show DBML** to open the text beside the diagram. Valid edits update the diagram. Invalid text leaves the last valid diagram visible. Use **Go to table** and **Find in DBML** to move around. Anything the visual tools don't cover, such as indexes, notes or enums, is edited here.

## Unsaved drafts

Draft recovery uses local storage on this device when available. The original file and draft must each fit within 250,000 characters. Recovery is specific to the file path. If storage is unavailable, the draft is too large or another window has saved a recovery copy, copy your work before closing. When you reopen the file, use **View Draft** to inspect a recovery copy or **Discard Local Draft** to delete it. **Restore Draft** resumes a matching draft without changing the file. If the file changed or was replaced, compare and copy the draft manually.

**Save DBML** refuses to save if the file changed on disk after you opened it, so another edit isn't overwritten. Copy your draft, reopen the file, and apply your edit again.
