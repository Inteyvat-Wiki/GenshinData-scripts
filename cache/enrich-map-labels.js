// Add newly decoded labels to an existing map snapshot without reparsing newer
// obfuscated tables. Text comes from the snapshot's pinned Git revision.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { openSnapshot, putJSON, publish, digest } = require('./storage');
const { PROFILE, buildSurfaceLabels, surfaceLabelRecords } = require('../extract/maps/surface-labels');
const { linkPlaceNameRules } = require('../extract/maps/place-name-rules');
// Upgrade relations on a snapshot that already contains the labels. No client
// resources, source checkout, TextMaps or catalogue extraction are needed.
function enrichMapLabelRules(cacheRoot, snapshotId) {
    const lock = path.join(cacheRoot, 'prepare.lock'); fs.mkdirSync(lock);
    try {
        const previous = openSnapshot({ cacheRoot, snapshotId });
        assert.equal(openSnapshot({ cacheRoot }).snapshotId, snapshotId, 'Pinned snapshot is not current');
        const { files, plan: parentPlan } = previous.manifest();
        let modified = 0, foundPlaces = false;
        for (const language of ['ChineseSimplified', 'English']) {
            const records = Object.fromEntries(previous.keys(language, 'maps')
                .filter(key => /^(map-place|map-tag|label)-/.test(key))
                .map(key => [key, previous.getRecord(language, 'maps', key)]));
            const kinds = new Set(Object.values(records).map(record => record.kind));
            if (!kinds.has('map_place')) continue;
            foundPlaces = true;
            assert(kinds.has('label') && kinds.has('map_tag'), `Missing name-rule or map-tag records in ${language}`);
            for (const record of linkPlaceNameRules(records)) {
                files[`${language}/maps/${record.id}.json`].hash = putJSON(cacheRoot, record);
                modified++;
            }
        }
        assert(foundPlaces, 'Snapshot contains no map_place records to upgrade');
        if (!modified) return previous;
        const plan = { ...parentPlan, mapPlaceNameRules: { parent: snapshotId, code:
            [__filename, require.resolve('../extract/maps/place-name-rules')].map(file => ({ file, sha256: digest(fs.readFileSync(file)) })) } };
        plan.key = digest(JSON.stringify(plan));
        return publish(cacheRoot, files, plan, previous);
    } finally { fs.rmdirSync(lock); }
}
function enrichMapLabels(cacheRoot, snapshotId, baseFile, sourceRoot) {
    const base = require('../resources/map-base').readResourceCache(baseFile);
    const labels = buildSurfaceLabels(base, JSON.parse(fs.readFileSync(base.plan.prefabCacheFile, 'utf8')));
    const lock = path.join(cacheRoot, 'prepare.lock'); fs.mkdirSync(lock);
    try {
        const previous = openSnapshot({ cacheRoot, snapshotId }), manifest = previous.manifest();
        assert.equal(openSnapshot({ cacheRoot }).snapshotId, snapshotId, 'Pinned snapshot is not current');
        const revision = manifest.plan.source.head; assert(/^[a-f0-9]{40}$/.test(revision));
        const inputs = [];
        const readPinned = file => {
            const bytes = execFileSync('git', ['show', `${revision}:${file}`], { cwd: sourceRoot, maxBuffer: 256 * 1024 * 1024, windowsHide: true });
            inputs.push({ file, revision, sha256: digest(bytes) }); return JSON.parse(bytes);
        };
        const table = readPinned('ExcelBinOutput/ManualTextMapConfigData.json');
        const files = structuredClone(manifest.files);
        for (const [language, suffix] of [['ChineseSimplified', 'CHS'], ['English', 'EN']]) {
            // Match getTextMap(): Medium contains UI names absent from the main file.
            const textMap = Object.assign(readPinned(`TextMap/TextMap${suffix}.json`), readPinned(`TextMap/TextMap_Medium${suffix}.json`));
            const records = Object.fromEntries(previous.keys(language, 'maps').map(key => [key, previous.getRecord(language, 'maps', key)]));
            // Detect a dirty original TextMap or a mismatched historical revision.
            for (const record of Object.values(records).filter(record => record.kind === 'map_place')) {
                const hash = table.find(row => row.textMapId === record.data.text_key)?.textMapContentTextMapHash;
                assert.equal(String(hash), record.texts.find(text => text.role === 'name')?.hash, `Pinned label key mismatch: ${record.id}`);
                assert.equal(textMap[String(hash)], record.name, `Pinned label text mismatch: ${record.id}`);
            }
            const added = surfaceLabelRecords(labels, baseFile, {
                source: { excel: name => { assert.equal(name, 'ManualTextMapConfigData'); return table; }, text: (_lang, hash) => textMap[hash] || '' },
                language,
            });
            const corrected = linkPlaceNameRules({ ...records, ...added });
            for (const record of Object.values(added)) {
                assert.equal(record.diagnostics.length, 0, `Incomplete surface label: ${record.id}`);
                const key = `${language}/maps/${record.id}.json`;
                assert(!files[key], `Existing label must not be overwritten: ${key}`);
                files[key] = { hash: putJSON(cacheRoot, record), id: record.id };
            }
            for (const record of corrected.filter(record => !added[record.id])) {
                files[`${language}/maps/${record.id}.json`].hash = putJSON(cacheRoot, record);
            }
        }
        const plan = { ...manifest.plan, mapSurfaceLabels: { profile: PROFILE, parent: snapshotId,
            resource: { file: path.resolve(baseFile), sha256: digest(fs.readFileSync(baseFile)) }, inputs,
            code: [__filename, require.resolve('../extract/maps/surface-labels'), require.resolve('../extract/maps/place-name-rules'), require.resolve('../extract/maps/atlas')]
                .map(file => ({ file, sha256: digest(fs.readFileSync(file)) })) } };
        plan.key = digest(JSON.stringify(plan)); return publish(cacheRoot, files, plan, previous);
    } finally { fs.rmdirSync(lock); }
}
module.exports = { enrichMapLabels, enrichMapLabelRules };
if (require.main === module) {
    const args = process.argv.slice(2);
    if (args[0] === '--rules-only') {
        assert.equal(args.length, 3, 'Usage: --rules-only CACHE_ROOT CURRENT_SNAPSHOT_ID');
        const result = enrichMapLabelRules(args[1], args[2]);
        console.log(JSON.stringify({ snapshotId: result.snapshotId, modified: result.snapshotId === args[2] ? 0 : result.manifest().changes.modified.length }));
    } else {
        assert.equal(args.length, 4, 'Usage: CACHE_ROOT CURRENT_SNAPSHOT_ID BASE_CACHE SOURCE_REPO');
        const result = enrichMapLabels(...args);
        console.log(JSON.stringify({ snapshotId: result.snapshotId, added: result.manifest().changes.added.length }));
    }
}
