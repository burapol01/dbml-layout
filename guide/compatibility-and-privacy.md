# Compatibility and privacy

## Where it works

- Desktop only. The manifest minimum is **Obsidian 1.15.1**, the version verified on **macOS** in a disposable vault. Windows and Linux have not been verified. Mobile is not supported.
- Up to **500 tables** and **250,000 characters** of DBML per file. Larger files open read-only or show a message. Markdown previews also support up to **1,000 relationships**.
- Relationships drawn: `>`, `<` and `-`. Many-to-many `<>` may not be drawn.
- If another plugin already opens `.dbml` files or uses the `dbml` code block, DBML Layout leaves it in charge and keeps `dbml-layout` blocks and its commands working.
- It edits DBML text. It doesn't connect to a database or run migrations.

## What it reads and writes

Everything stays on your device. The plugin has no network access, account or telemetry.

| What | Where |
| --- | --- |
| Your schema | **Save DBML** writes text and relationship drafts to the `.dbml` file. Table and column forms write directly on submission. Both check that the file is unchanged before writing. |
| Table, label and line positions, settings | `.obsidian/plugins/dbml-layout/data.json`. **Save Positions** and settings changes write here. Moving or renaming a file or folder can also update saved layout paths. Malformed layout data can block position saves across diagrams. If the only issue is [older table positions outside the limit](troubleshooting.md#recover-older-table-positions), you can still save positions in other diagrams. |
| Unsaved drafts | Local storage for this vault and file path on this device, when available. The original and draft must each fit within 250,000 characters. Copy your work if recovery fails. |

A linked preview reads the `.dbml` file named in its `file:` line and the saved layout from plugin data. An inline preview uses the text in the block and automatic layout. Sync services you've set up may copy these files like any others in the vault.

### Updating

Plugin updates keep saved table positions, line label positions, hand-shaped routes, display settings, and data owned by other plugins in `data.json`. Upgrade tests load data written by versions 1.0.27 through current main and check both normal saves and renames.

### Using one vault on several devices

Saved positions for every diagram live in one file, `data.json`. If two devices select **Save Positions** before your sync service has copied the other device's change, the sync service decides which `data.json` wins, and the positions saved on the other device can be lost. Save positions on one device at a time and let sync finish before you arrange diagrams on another. Your `.dbml` files aren't affected by this.
