# Try a DBML Layout preview

Copy the entire `examples/` folder into your vault. Open this note in Reading View, or move the cursor outside the code block in Live Preview.

## Linked file

Two tables and one foreign key:

```dbml-layout
file: examples/reading-list.dbml
```

## Inline DBML

One table and no foreign keys, using the plain `dbml` fence:

```dbml
Table colors {
  id int [pk]
  name varchar(40)
}
```
