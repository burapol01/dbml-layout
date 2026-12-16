# DBML Layout 1.2.1 release verification

The patch reorganizes settings without a data-format change. Minimum app version remains Obsidian 1.15.1, desktop only.

- **164 unit tests**, **7 installer tests**, and **31 Chromium suites** passed.
- **12 integration checks in Obsidian 1.15.1 on macOS** passed in an isolated synthetic vault. The test mounted the settings component in the native app and verified keyboard selection, saving to disk, reopening, resetting to Auto and preserving other plugin data. It did not use the Community installer, Windows, Linux or a live personal vault.
- A clean build independently reproduced the three assets byte for byte. The GitHub Actions evidence workflow builds and signs provenance without publishing a release.
- The 37-second silent tutorial uses the 1.2.1 settings bundle with synthetic data in Chromium. It is not native footage.

Compare the SHA-256 hashes after downloading the three loose assets:

```text
bcbdb952ae09f449a958bbfe77012b1a3f93914a12b6643f13b22a77b7a2bcf3  main.js
c9e4094d70abc90354f4dfa4eb23f27280fa19343ae20edb5bd2262a70c5bf49  manifest.json
34c8430df6fad71a9ea52b007c91db8bdcb5ce6d8670618bbd5b64a2e8002891  styles.css
```

Verify signed build provenance with GitHub CLI:

```sh
gh attestation verify main.js --repo burapol01/dbml-layout
gh attestation verify manifest.json --repo burapol01/dbml-layout
gh attestation verify styles.css --repo burapol01/dbml-layout
```

[Release assets](https://github.com/burapol01/dbml-layout/releases/tag/1.2.1) · [Release evidence runs](https://github.com/burapol01/dbml-layout/actions/workflows/release-evidence.yml)
