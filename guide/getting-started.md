# Getting started

## Install

To try a build manually on desktop, start with a disposable vault:

1. Build it: `npm ci`, then `npm run build`. The files are in `release/`.
2. **Quit Obsidian** with Cmd+Q (closing the window isn't enough).
3. Install into your vault:

   ```
   python3 tools/install-vault.py install --vault <your vault> --record <a new folder outside the vault> --require-closed
   ```

   The script copies `main.js`, `manifest.json` and `styles.css` into `<vault>/.obsidian/plugins/dbml-layout`, turns the plugin on, and keeps a copy of what it replaced in the record folder. It never changes your `.dbml` files or saved layouts. To undo: `python3 tools/install-vault.py rollback --record <that folder>`.
4. Open Obsidian. If it asks, trust the plugin. **DBML Layout** appears under **Settings → Community plugins**.

You can also copy the three files from `release/` into `<vault>/.obsidian/plugins/dbml-layout/` yourself and turn the plugin on.

## Open a diagram

- Select a `.dbml` file in the file explorer. It opens as a diagram.
- Or run **DBML Layout: Open a DBML diagram** from the command palette and pick a file.
- To start a new schema, run **DBML Layout: Create a .dbml file**.

If another plugin already opens `.dbml` files, DBML Layout shows a notice and leaves that plugin in charge. Use **Open with DBML Layout** from the file's menu, or **DBML Layout: Open current DBML file as a diagram**.

## Next

- [Arrange the diagram](arranging-diagrams.md) and save the layout.
- [Edit the schema](editing-diagrams.md).
- [Show the diagram in a note](markdown.md).
