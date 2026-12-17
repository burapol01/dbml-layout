# Arranging diagrams

Video walkthrough: [Canvas and tables](video-tutorials.md#1-canvas-and-tables) and [Relationships and DBML](video-tutorials.md#2-relationships-and-dbml).

Arranging changes only where things are drawn. It never changes your `.dbml` file.

## Move around

- **Pan:** drag an empty part of the diagram with two fingers, or scroll.
- **Zoom:** pinch, Ctrl + wheel, or the **−** and **+** buttons. Select the percentage to reset the zoom.
- **Fit:** shows the whole diagram.
- **Find a table:** type in the search box and press Enter to cycle through matches. Shift+Enter moves keyboard focus to the match.

## Move tables

- Drag a table by its header. Drag an empty area to select several tables, or use **Select All**; then drag one to move them together.
- With a table focused, the arrow keys move it 12 px; Shift + arrow moves 48 px.
- **Beautiful** expands every card, places related tables next to each other and routes lines around cards. **Auto Arrange** packs tables by their size.
- **Undo** and **Redo** step through layout changes one at a time: a drag, a run of arrow presses, Beautiful, Auto Arrange, Reset Layout, a label move or a line reshape. **Reset Layout** returns to the default layout; **Undo** after it brings the earlier layout back. Undo changes the preview only: choose **Save Positions** to keep the result.

## Columns on long tables

A card shows the first 10 columns plus any column that a line connects to. Select **+N more columns** to show the rest, and **Show fewer columns** to collapse it again.

## Lines

- Click a parent table to see the direction of its lines.
- Click a line to select it. Drag its segments, corners or end handles to change its route. Drag a line's label to move it along the line.
- Lines are styled by the `note` on the `Ref`: a note containing `DECLARED` draws a solid line, `INFERRED` a dotted line, and any other note a dashed `CODE_PATH` line.

## Keep the layout

Select **Save Positions** to keep table positions, line label positions and line routes you shape by hand. They're stored in the plugin's data (`.obsidian/plugins/dbml-layout/data.json`) for that file, so the DBML stays as it is. Automatic routes are recomputed when diagrams open.

On **Save Positions**, the plugin rounds each table's top-left coordinates to whole pixels. It shifts the layout right or down if necessary to leave at least 24 px on the left and top. After that shift, table positions must fit between 24 and 30,000 px on each axis. Route points and endpoints must stay within ±30,000 px on each axis.

- If a table position exceeds the limit, the save fails. Move a distant group toward the top-left. If the rounded positions span more than 29,976 px on either axis, moving the whole group cannot help. Reduce the spacing or use **Reset Layout**, then save again.
- If an older entry contains table coordinates outside ±30,000 px, the plugin skips that diagram's saved table positions and disables **Save Positions** for it. **Reset Layout** alone cannot repair the stored entry. See [Recover older table positions](troubleshooting.md#recover-older-table-positions).
- If only hand-shaped lines exceed the limit, the notice counts the skipped lines. Tables, labels and other in-range routes are saved. Each such save keeps any earlier shape for each skipped line.

On reopening, an earlier shape appears only if both tables still match their saved positions. If either table moved, even during the shift, the notice warns that the earlier shape is hidden. Reopening the diagram shows the automatic line, and the first **Save Positions** after that removes the hidden shape. To keep a custom route, reshape the line inside the limit before saving again.

Linked Markdown previews use the saved table and label positions, plus hand-shaped routes whose endpoint tables still match their saved positions. If either endpoint moved, preview draws an automatic route. Saving Positions refreshes open previews linked to that file. Inline previews use automatic layout, and changes made in any preview are never saved.

Saved layouts normally follow file and folder moves and renames in Obsidian. Check any notice about positions that could not be moved. Deleting a file leaves its saved records in place, so restoring it from trash restores its layout too. Renaming a table inside DBML is not tracked; saved positions follow stable table IDs and may not follow a changed table name.

The **Initial canvas view** setting chooses whether a diagram opens fitted to the window or at 100%.
