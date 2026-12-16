# Markdown previews

Video walkthrough: [Settings and Markdown, 0:38](video-tutorials.md#3-settings-and-markdown).

Use a `dbml` or `dbml-layout` code block. Both work the same way. `dbml-layout` always belongs to DBML Layout; `dbml` is used only when no other plugin has claimed it first. The preview appears in **Reading View**, and in **Live Preview** when the cursor is outside the block. It's read-only.

## Link to a saved schema

````markdown
```dbml-layout
file: Schemas/orders.dbml
```
````

Use exactly one `file:` line with the path from the **vault root** (not from the note), ending in `.dbml`. Wiki links, URLs and `..` don't work. Select **Open source** to open the file as an editable diagram. The preview updates when the saved file changes; unsaved drafts aren't shown. Linked previews use that file's saved table positions and label positions. They also use a hand-shaped route while both connected tables remain at the positions saved with the route; otherwise they draw the automatic route. Saving Positions in the `.dbml` view refreshes open linked previews.

## Put DBML in the note

````markdown
```dbml
Table colors {
  id int [pk]
  name varchar(40)
}
```
````

Edit the text in the note to change the diagram. [The example note](../examples/Markdown%20preview.md) shows both kinds.

## Scrolling

By default, scrolling over a preview scrolls the note; pinch or Ctrl + wheel zooms the diagram. Use the pan button in a preview to make scrolling move that diagram instead, or change **Markdown scrolling** in the settings for all previews.

Layout changes in a preview aren't saved. Arrange the diagram in the `.dbml` file's own view and select **Save Positions**. Inline previews use automatic layout because they have no linked file.
