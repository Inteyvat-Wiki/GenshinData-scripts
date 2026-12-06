# Research catalogue extraction

These CommonJS modules own source-table selection, obfuscated-field calibration,
TextMap resolution, source relationships and exact 64-bit resource references for
`serenitea`, `tcg` and `miliastra`. They do not import genshin-db or Wiki code.

Run from the extraction repository:

```text
npm run export:archives
npm run export:archives -- serenitea
npm run test:archives
```

The ordinary `main.js` export also includes these folders. Both paths use the
standard `exportData` writer and version tracking, currently for CHS and EN.
The configured `genshin_output_folder` receives the per-record genshin-db JSON;
`genshin_export_folder` receives aggregate files. Build the database indices next:

```text
cd ../genshin-db
npm run makeIndex -- --folders serenitea tcg miliastra --languages ChineseSimplified English
```

IDs are source-qualified (`companion-9002`, `card-1101`, `suit-265348`), not
translated filenames. `order` preserves the source catalogue order even though
the database index sorts filenames. Missing translations remain empty.

No image plan, native index, Studio installation or PNG cache is required to export these folders.
Miliastra images contain the original hash (decimal string), material icon or hall theme/preview names.
Catalog targets remain relations. TCG stages retain `opponentPortrait` (the picture ID, explicit talk
icon/circle and Avatar fallback when present; null if no picture was referenced). They do not
choose an opponent PNG or attach a linked stage portrait to a player. External relations carry explicit
source IDs; they do not assume that a Wiki page exists. `source_dialogue` retains
the original dialog IDs, menu prompt, perform path and raw condition parameters.
The Wiki converts these using its shared dialogue engine, resolves actual page
links and matches its already-extracted PNGs. No game Lua is executed here.

Raw-source assertions live alongside these modules. Wiki-side checks must query
genshin-db and must not read source tables or this repository's configuration.

`fields.js` calibrates Miliastra, circular TCG portraits and Serenitea suite
layouts using exact source witnesses through `extract/field-inference.js`.
Miliastra classification keys are resolved separately per table; nested slot
keys are calibrated from known slot lists. Only extraction calibrates obfuscated fields. Wiki-data queries those normalized
records through genshin-db; the image preparer never opens the source tables. No revision-key aliases or
process-wide field caches are used. Empty resource tables are allowed; a
nonempty table without its unique witnesses fails rather than falling back.

Run `node --test extract/archives/fields.test.js` for
renaming, ambiguity, missing-witness and exact-hash tests. Run
`node extract/archives/check_fields.js [RAW_DATA]` to verify calibration and
arbitrary per-table renaming against a current source, without writing exports
or requiring an asset cache. Catalogue checks compare current source-qualified
membership, relationships and text instead of frozen revision totals. Referenced
dialogues with no source body must remain absent and explicitly diagnosed.
The catalogue check verifies source identities, not native image caches. See
`Inteyvat-Wiki-data/docs/images.md` for downstream preparation, validation and extraction.
