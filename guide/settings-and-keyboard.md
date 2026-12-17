# Settings and keyboard

Video walkthrough: [Settings in 1.2.1 (0:37)](https://github.com/burapol01/dbml-layout/releases/download/1.2.1/DBML-Layout-1.2.1-Settings-Light.mp4).

## Settings

**Settings → DBML Layout:**

| Setting | Choices |
| --- | --- |
| Default folder for .dbml files | Where **Create a .dbml file** puts new files. **Auto** uses the active DBML diagram's folder. If another pane is active, it uses the vault root. |
| Initial canvas view | **Fit diagram** or **100% (actual size)** when a diagram opens. |
| Markdown scrolling | **Scroll the note** or **Pan the diagram** when you scroll over a Markdown preview. |

Search folders by name or path, or select **Browse folders** to see the list. Press **Enter** to select the top match. **Use Auto** sets the default back to Auto. Changes take effect only after **Save**.

## Commands

Run them from the command palette, or give them hotkeys in **Settings → Hotkeys** (none are set by default).

| Command | Does |
| --- | --- |
| Open a DBML diagram | Pick a `.dbml` file to open. |
| Open current DBML file as a diagram | Opens the active `.dbml` file in DBML Layout. |
| Create a .dbml file | Creates a new schema file. |
| Toggle Edit Schema | Starts or ends editing. |
| Save DBML | Writes the draft to the file. |
| Save Positions | Keeps the current layout. |
| Undo diagram change | Undoes the last layout or schema change (formerly Undo Layout; existing hotkeys still work). |
| Redo diagram change | Redoes what was undone. |
| Find a Table | Moves to the search box. |

## Keys in a diagram

| Key | Does |
| --- | --- |
| Arrow keys | Move the focused table 12 px (Shift: 48 px). |
| Ctrl/Cmd + A | Select every table. |
| ⌘Z / ⇧⌘Z (macOS), Ctrl+Z / Ctrl+Y or Ctrl+Shift+Z (Windows, Linux) | Undo / Redo in the diagram. Only while the diagram has focus; in the code panel and text fields they undo text. |
| Escape | Clear the selection or highlight; cancel a drag. |
| Delete | In Edit Schema mode, remove the selected relationship from the draft. |
| Enter on a column's circle | Choose the other end of a new foreign key from a list. |
| Enter / Shift + Enter in Find | Next match / move focus to the match. |
