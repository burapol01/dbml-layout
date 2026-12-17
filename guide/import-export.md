# Import and export

**Import and export since 1.2.3; Animated SVG and Export colors in 1.2.4 (in development).** Open **Import / Export** in a diagram. To import without an open diagram, use the command palette → **DBML Layout: Import a DBML or SQL Server schema**.

| File | Import | Export |
| --- | --- | --- |
| `.dbml` | Create a new editable DBML file | Copy the saved schema |
| `.sql` | Convert supported SQL Server schema DDL to a new DBML file | Generate SQL Server schema DDL for inspection |
| `.svg` | No | Vector image of the whole diagram as displayed |
| `.animated.svg` | No | The same vector image, with dots flowing along each relationship from the parent key (PK) to the child key (FK) |
| `.png` | No | Raster image of the whole diagram as displayed, scaled down when necessary |

## Import without changing the original

Select the format, choose a local file, and click **Preview**. If conversion succeeds, check the table and relationship count and any notices. Choose a folder and a new file name, then click **Save new file**. Preview and Cancel do not write files. Existing names cannot be overwritten; Windows-style case collisions are checked on every desktop. If you do not see an expected table or key, stop and check the input before saving.

For SQL Server, generate a **Schema only** script, not **Data only** or **Schema and data**. [Microsoft's SSMS guide](https://learn.microsoft.com/en-us/ssms/scripting/generate-and-publish-scripts-wizard#advanced-scripting-options-page) describes the option. Start with table definitions, explicit column nullability, and primary, unique, and foreign keys. Defaults, checks, computed columns, filtered or secondary indexes, data commands, and cross-database names are not supported in the first release. Unsupported statements or constraints are refused rather than silently dropped. Use explicit `NULL` or `NOT NULL` for ordinary columns so conversion does not guess database settings. The conversion reads the file as text, never executes SQL and never connects to a database. The exported DDL is for review and is not a migration plan.

## Export without changing the diagram

Save any changes in **Save DBML** first if you want them included. Open **Import / Export**, choose a format and click **Preview**, then save to a new file. SQL and DBML exports do not include saved canvas positions or manually arranged lines. Images use the current positions and drawn lines across the full diagram, not the current viewport. Expand collapsed tables first if you want more column rows shown in the image. The image is not an editable schema backup.

## Export colors (images only)

PNG, SVG and Animated SVG offer **Export colors**. Each time the dialog opens it starts at **Clean light**; the choice is not saved, and DBML and SQL exports have no color option.

- **Clean light** keeps the 1.2.3 look: white tables, light header bands, relationship lines in their usual colors.
- **Diagram colors** puts each table's color on its header band and a thin border. Table bodies and the background stay light. Relationship lines use one neutral grey, and the Animated SVG dots one orange accent. A table with no color of its own is grey; no color is invented for it.

A table's color comes from the DBML, in this order: `Table name [headercolor: #hex]`, then the `TableGroup name [color: #hex] { … }` it belongs to, then, for a group without a color, the diagram's palette color for that group. Only `#rgb` and `#rrggbb` colors are used. Colors are written into the file as plain values, so a saved SVG looks the same when opened outside Obsidian. Preview shows exactly the file that **Save new file** writes.

Animated SVG uses SVG's own animation (no script or style sheet), so it plays in Obsidian embeds and browsers. It does not follow a reduced-motion setting; use plain SVG or PNG where motion is unwanted.
