Upgrade fixtures cover synthetic user data written through historical code at commits `beb6baf`, `fae9b32`, `fecb6dc`, `f2c3b7f`, `8c5c125`, and `0952aee`.

All fixtures contain table positions for `subfolder/orders.dbml` and `資料/注文.dbml`, labels for both, display settings, and `otherPlugin.keep`; `1.2.0-with-routes.json` and `main.json` also contain hand-shaped routes.

The two historical layout-store modules under legacy-stores are byte-identical synthetic-test fixtures from the named source revisions. They let the downgrade tests run from a source archive without Git history.
