# Video tutorials for DBML Layout

Three silent 1080p videos with English on-screen instructions, captured in a sample vault on Obsidian 1.15.1 for macOS. The MP4 links download from GitHub Releases. Start with the [manual installation guide](getting-started.md) or the [Thai quick start](quick-start-th.md). Use a copy of the [example files](../examples/) for practice.

## New in 1.2.1: Settings

[Download the updated settings walkthrough (0:37)](https://github.com/burapol01/dbml-layout/releases/download/1.2.1/DBML-Layout-1.2.1-Settings-Light.mp4). Silent, using the 1.2.1 settings bundle with synthetic data in Chromium. It shows folder search, display preferences, saving and reopening settings. The main chapter matches the earlier light-theme videos. [Dark theme alternate](https://github.com/burapol01/dbml-layout/releases/download/1.2.1/DBML-Layout-1.2.1-Settings.mp4).

The three parts below were recorded in 1.2.0 in Obsidian on macOS. Use the new walkthrough above for the updated settings screen.

## 1. Canvas and tables

[Download part 1 (2:51)](https://github.com/burapol01/dbml-layout/releases/download/1.2.0/DBML-Layout-1.2.0-01-Canvas-and-Tables.mp4)

- **0:00** Open a diagram, search for a table, zoom, fit and copy DBML.
- **0:34** Drag tables, select a group, compare Auto Arrange and Beautiful, then save positions.
- **1:18** Create a DBML file and add a table.
- **1:55** Add a column, change its type and preview a change before saving.

**Try it:** Open `examples/reading-list.dbml`, drag a table, select **Save Positions** and reopen the file. The positions should remain, but the DBML text should be unchanged. See [Arranging diagrams](arranging-diagrams.md).

## 2. Relationships and DBML

[Download part 2 (2:12)](https://github.com/burapol01/dbml-layout/releases/download/1.2.0/DBML-Layout-1.2.0-02-Relationships-and-DBML.mp4)

- **0:00** Create, preview and remove a relationship.
- **0:37** Move a relationship route or label to make the diagram easier to read.
- **1:10** Edit the DBML, find text and save the draft.
- **1:40** Review, restore or discard a saved local draft.

**Try it:** On a copy of the sample, add a foreign key and check the resulting `Ref` before selecting **Save DBML**. Moving a route does not edit the reference. The clear routes shown are examples, not a guarantee that every schema will have no overlaps. See [Editing diagrams](editing-diagrams.md).

## 3. Settings and Markdown

[Download part 3 (1:52)](https://github.com/burapol01/dbml-layout/releases/download/1.2.0/DBML-Layout-1.2.0-03-Settings-and-Markdown.mp4)

- **0:00** Set the default DBML folder, initial canvas view and Markdown scrolling behavior. Save, then reopen Settings to check.
- **0:38** Use linked and inline diagrams in Reading View or Live Preview. Try zoom, fit, pan and copy. Open the source of a linked diagram or edit the inline note block.

**Try it:** Open [Markdown preview.md](../examples/Markdown%20preview.md) in Reading View. Select **Open** to edit the linked source. Layout changes made in the preview itself are temporary. See [Settings and keyboard](settings-and-keyboard.md) and [Markdown previews](markdown.md).

The videos show standard controls and some context-dependent actions. Error-only recovery controls and the operating system's expanded dropdown menus are not shown.
