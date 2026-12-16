# Troubleshooting

| Problem | What to do |
| --- | --- |
| The plugin isn't listed | Check that `main.js`, `manifest.json` and `styles.css` are directly in `.obsidian/plugins/dbml-layout/`, then reload Obsidian. Check that Restricted mode is off. |
| A `.dbml` file opens in another plugin | Only one plugin can open `.dbml` files. Use **Open with DBML Layout** from the file's menu, or turn the other plugin off and reload. |
| "Could not open the diagram" | Close the tab and open the file again. |
| "Line N: …" under the DBML editor, with "Showing the last valid diagram" | The draft has an error at that line, for example a `Ref` to a column that doesn't exist. The diagram keeps showing the last valid version and **Save DBML** stays off until the text is fixed. |
| "Positions weren’t saved: a table would be more than 30,000 px right of or below the canvas origin" | Move a distant group toward the top-left. If the table positions span more than 29,976 px on either axis, reduce the spacing or use **Reset Layout**, then try **Save Positions** again. See [Keep the layout](arranging-diagrams.md#keep-the-layout). |
| "… hand-shaped line(s) … were not saved" | Those lines reach past the 30,000 px area. The rest of the layout and any earlier shapes for the skipped lines were saved. Saving again while the line still reaches past the limit skips it again and keeps the old shape. If the notice says an old shape is hidden, reopening shows the automatic line, and the first save after that removes the hidden shape. Reshape the line inside the limit before saving to keep a custom route. See [Arranging diagrams](arranging-diagrams.md). |
| "Saved layout data couldn’t be read…" or "Positions can’t be saved right now…" | Part of `.obsidian/plugins/dbml-layout/data.json` is damaged. Diagrams still open, but Save Positions is off and the plugin leaves that data unchanged. Saved route coordinates outside ±30,000 px count as damaged. With Obsidian closed, back up `data.json` before repairing the affected entry in `dbmlLayoutV1`, `dbmlEdgeLabelsV1` or `dbmlRoutesV1`. |
| "This diagram’s saved positions are farther than 30,000 px from the canvas origin…" | The plugin skips the saved table positions for this diagram and disables **Save Positions** for it. This entry alone does not block other diagrams. See [Recover older table positions](#recover-older-table-positions). |
| Saved positions did not follow a rename | If the plugin detects damaged layout data, it skips the move. If destination already has saved positions, old positions stay under old name. If the notice says the move couldn't be confirmed, the positions may already be under the new name: check the saved layout data before retrying. For damage or conflicts affecting multiple files in a folder move, the notice includes the count. Update any `file:` links to the new path. |
| "… was renamed while open. Close and reopen its tab …" | The open tab still shows what it had, including moves and DBML edits you haven't saved, but it can't save to the renamed file. Copy any unsaved DBML text and note unsaved moves, then close the tab, open the file again and reapply them. A local draft made before the rename stays stored under the old name. |
| An edit button or Remove Relationship isn't there | Select **Edit Schema** first. Save or revert any pending draft to restore the table and column forms. Remove Relationship appears only while a line is selected. |
| "Data types do not match" | Both ends of a foreign key need the same type. Change one with **Change Data Type**, or write the `Ref` in the DBML text. |
| A row-to-row drag on a multi-column key is refused | Drop it on the other table's **header** instead, so the whole key is linked. |
| "Remove this relationship in the DBML text" | The `Ref` is written in a way the button can't find exactly once. Select **Show DBML** and delete it there. |
| **Save DBML** is disabled or fails | Fix invalid DBML and wait for validation. If the file changed, copy your draft, reopen the file and reapply your edits. If the save couldn't be confirmed, copy your draft and check the file before retrying. |
| The note shows code, not a diagram | Move the cursor out of the block, or switch to Reading View. Check that the fence is `dbml` or `dbml-layout` and the `file:` path starts at the vault root. |
| A line or table I expected is missing | Check the DBML for errors with **Show DBML**. Many-to-many `<>` references may not be drawn. |

When reporting a problem, include the Obsidian version, your system, the plugin build, and steps using a small made-up DBML file. Don't send your vault or a real schema.

## Recover older table positions

Use these steps only for the notice about **previously saved table positions** beyond 30,000 px. If even one table coordinate is below −30,000 or above 30,000, the plugin skips all saved table positions for that file. Saving another diagram preserves these coordinate values. JSON spacing and number formatting may change.

1. **Back up first.** Close Obsidian and copy the entire `.obsidian/plugins/dbml-layout/data.json` somewhere safe. It contains settings and layouts for multiple diagrams. Try the repair in a disposable copy of the vault first.
2. **Find the affected file.** Open `data.json` in a JSON editor and go to `dbmlLayoutV1` → `files`. For `Schemas/shop.dbml`, look for the key `f:Schemas/shop.dbml`. Check every table in that entry, including any no longer in the schema. If the key is missing or the structure differs, stop and check the notice again.
3. **Choose how to recover.** To keep the spacing, [adjust the coordinates](#keep-the-spacing). To start over, remove only that file's entry under `dbmlLayoutV1.files`. Leave other files, settings and the `.dbml` source alone. Save valid JSON.
4. **Check before saving positions.** Reopen Obsidian and the diagram. Check that the warning has cleared and inspect the tables, labels and hand-shaped lines. Editing or removing table positions leaves separate label and route records in place. An old shape can be hidden when its endpoints no longer match. Saving the automatic line can then remove the old shape. Reshape any lines you want to keep before selecting **Save Positions**.
5. Reopen the diagram to verify the result. To undo the repair, close Obsidian and restore the backup. This also rolls back any other changes to that shared file since the backup.

### Keep the spacing

The editor rounds each table's top-left coordinates to whole pixels on save. It shifts the group right or down if needed to leave a 24 px margin. Aim for **24 through 30,000 on each axis** to avoid another shift.

- Work on `x` and `y` separately. For each axis, subtract the smallest rounded value from the largest. If the difference exceeds **29,976 px**, shifting the whole group cannot fit it. Reposition individual tables or start over as described above.
- For an axis that needs moving, add `24 − smallest rounded value` to every rounded value on that axis. Write whole numbers without thousands separators. For example, `x` values of `25` and `30001` become `24` and `30000`. For `y` values of `-30001` and `-30000`, add `30025` to get `24` and `25`.
- Watch for the 24 px margin. Subtracting 1 from `24` and `30001` gives `23` and `30000`. The editor shifts both right by 1 on save, putting the second table back over the limit.
