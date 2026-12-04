const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const tools = require('@inteyvat-wiki/resource-tools');
const { evidence, hash, read, verify, identity } = require('./map-evidence');
const { parseIndex } = require('./resource-index');
const { parseSource } = require('../extract/source-json');
const { tableFile, crossSceneEntries } = require('../extract/maps/cross-scenes');

function prepare({ sourceRoot, studio, map, output, game = 'GI', dotnet, timeoutMs = 120000 }) {
    fs.mkdirSync(output);
    const table = path.resolve(sourceRoot, tableFile);
    const rows = crossSceneEntries(parseSource(fs.readFileSync(table, 'utf8')));
    const keys = new Set(rows.flatMap(row => [row.icon, row.picture]));
    assert(keys.size, 'No cross-scene art keys');
    const sdk = { studio, game, dotnet, timeoutMs };
    const inputs = [map, table];
    const lookup = (name, types, containers) => tools.readAssetMap({ ...sdk, map,
        output: path.join(output, name + '.json'), types, containers }).entries;
    const art = lookup('index-entry', ['MiHoYoBinData'], ['111']).filter(entry =>
        path.basename(entry.Source) === '31049740.blk' && entry.Offset === 0 && entry.PathID === '3'
        && entry.Source.split(/[\\/]/i).includes('StreamingAssets'));
    assert.equal(art.length, 1, 'Ambiguous or missing client art index');
    const index = tools.extractRawResources({ ...sdk, entries: art, inputs, format: 'payload', output: path.join(output, 'art-index') });
    assert.equal(index.resources.length, 1, 'Missing extracted client art index');
    const packs = parseIndex(fs.readFileSync(index.resources[0].file), keys);
    const containers = new Map([...keys].map(key => {
        const bytes = Buffer.alloc(8);
        bytes.writeBigUInt64LE(BigInt(key));
        return [key, bytes.readInt32LE(1).toString()];
    }));
    const entries = lookup('sprite-entries', ['Sprite'], [...new Set(containers.values())]);
    const selected = new Map([...keys].map(key => {
        const { block, offset } = packs.get(key).pack;
        const matches = entries.filter(entry => entry.Container === containers.get(key)
            && Number(path.basename(entry.Source, '.blk')) === block && entry.Offset === offset);
        assert.equal(matches.length, 1, `Ambiguous or missing cross-scene Sprite: ${key}`);
        return [key, matches[0]];
    }));
    const sprites = [...selected.values()];
    const rawDir = path.join(output, 'serialized');
    const imageDir = path.join(output, 'images');
    tools.extractRawResources({ ...sdk, entries: sprites, inputs, format: 'serialized', output: rawDir });
    tools.extractResources({ ...sdk, entries: sprites, inputs, selection: 'preserve', output: imageDir });
    const proof = evidence();
    proof.report(path.join(output, 'art-index', 'extraction-report.json'), 'payload');
    const raw = proof.report(path.join(rawDir, 'extraction-report.json'), 'serialized');
    const extraction = proof.report(path.join(imageDir, 'extraction-report.json'));
    for (const key of ['index-entry', 'sprite-entries']) proof.remember(hash(path.join(output, key + '.json')));
    const images = Object.fromEntries([...selected].map(([key, entry]) => {
        const origin = raw.resources.find(item => identity(item) === identity(entry));
        assert(origin, `Missing serialized cross-scene Sprite: ${key}`);
        const cab = read(origin.metadata.file).serializedFile.name.toLowerCase();
        const candidates = extraction.batches.filter(batch => batch.entries.some(item => identity(item) === identity(entry)))
            .flatMap(batch => batch.validation.candidates.filter(group => group.name === entry.Name).flatMap(group => group.images))
            .filter(image => path.basename(path.dirname(image.file)).toLowerCase() === cab
                && path.basename(path.dirname(path.dirname(image.file))) === path.basename(entry.Source) + '_export');
        const files = [...new Map(candidates.map(image => [image.file, image])).values()];
        assert.equal(files.length, 1, `Unable to verify exported cross-scene Sprite origin: ${key}`);
        proof.remember(files[0]);
        const { file, sha256 } = files[0];
        return [key, { entry, image: { file, sha256 } }];
    }));
    const file = path.join(output, 'map-cross-scenes.json');
    fs.writeFileSync(file, JSON.stringify({ schema: 1, inputs: [...proof.inputs.values()], images }, null, 2), { flag: 'wx' });
    return { file, images: selected.size };
}

function readResourceCache(file) {
    const cache = read(file);
    assert.equal(cache.schema, 1);
    cache.inputs.forEach(verify);
    for (const { image } of Object.values(cache.images))
        assert(cache.inputs.some(input => input.file === image.file && input.sha256 === image.sha256), 'Unverified cross-scene image');
    return cache;
}

module.exports = { prepare, readResourceCache };
