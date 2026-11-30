const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { resolveCostumeIconField } = require('../extract/archives/fields');
const { parseIndex } = require('./resource-index');
const schema = 1;
const digest = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const tables = ['BeyondCostumeExcelConfigData', 'BeyondCostumeSuitExcelConfigData', 'BeyondCostumeDrawingExcelConfigData'];

function resolve(hits, entries) {
    const packs = new Map();
    for (const entry of entries) {
        if (!['Sprite', 'Texture2D'].includes(entry.Type)) continue;
        const block = /(?:^|[\\/])(\d+)\.blk$/i.exec(entry.Source)?.[1];
        if (!block) continue;
        const id = `${Number(block)}:${entry.Offset}`;
        if (!packs.has(id)) packs.set(id, []);
        packs.get(id).push(entry);
    }
    return Object.fromEntries([...hits].map(([key, hit]) => {
        const candidates = packs.get(`${hit.pack.block}:${hit.pack.offset}`) || [];
        // Container is only a consistency check AFTER exact 64-bit/pack lookup.
        const container = BigInt.asIntN(32, BigInt(key) >> 8n).toString();
        const images = candidates.filter(entry => entry.Container === container);
        const sprites = images.filter(entry => entry.Type === 'Sprite');
        const selected = sprites.length ? sprites : images.filter(entry => entry.Type === 'Texture2D');
        assert.equal(selected.length, 1, `Ambiguous/missing image for full key ${key}`);
        const image = selected[0];
        assert(/^UI_[A-Za-z0-9_]+$/.test(image.Name), `Unsafe resource name: ${image.Name}`);
        assert(/^-?\d+$/.test(image.PathID), 'PathID must be an exact decimal string');
        const stat = fs.statSync(image.Source);
        assert(hit.pack.offset + hit.pack.size <= stat.size, `Pack exceeds block: ${key}`);
        return [key, { ...hit, image }];
    }));
}

function prepare(index, mapFile, output, source, selections = tables.map((table, i) => ({ table, field: i === 0 ? resolveCostumeIconField : 'iconHash' }))) {
    const map = JSON.parse(fs.readFileSync(mapFile, 'utf8'));
    assert.equal(digest(map.map), map.sha256, 'Asset map snapshot changed');
    const hashes = new Set();
    const inputs = selections.map(({ table, field }) => {
        const file = path.join(source, 'ExcelBinOutput', table + '.json');
        const rows = JSON.parse(fs.readFileSync(file, 'utf8'), (key, value, context) =>
            typeof value === 'number' && !Number.isSafeInteger(value) && context?.source ? context.source : value);
        const key = typeof field === 'function' ? field(rows) : field;
        for (const row of rows) {
            const value = row[key];
            assert(typeof value === 'string' || Number.isSafeInteger(value), `Imprecise hash in ${table}`);
            const hash = String(value);
            assert(/^\d+$/.test(hash) && BigInt(hash) <= 0xffffffffffffffffn, `Invalid exact hash in ${table}`);
            hashes.add(hash);
        }
        return { file, sha256: digest(file) };
    });
    const resources = resolve(parseIndex(fs.readFileSync(index), hashes), map.entries);
    const cache = { schema, inputs: [...inputs, { file: path.resolve(index), sha256: digest(index) },
        { file: map.map, sha256: map.sha256 }], resources };
    fs.mkdirSync(path.dirname(output), { recursive: true });
    fs.writeFileSync(output, JSON.stringify(cache, null, 2) + '\n', { flag: 'wx' });
    return { keys: hashes.size, images: Object.keys(resources).length, output };
}

function readResourceCache(file) {
    assert(fs.existsSync(file), `Prepare resource cache first: ${file}; see resources/README.md`);
    const cache = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(cache.schema, schema, 'Rebuild resource cache for current parser');
    for (const input of cache.inputs) assert.equal(digest(input.file), input.sha256, `Stale resource cache: ${input.file}`);
    return cache;
}
function createResourceLookup(filename) {
    let cache;
    return hash => {
        if (!cache) cache = readResourceCache(filename());
        assert(Object.hasOwn(cache.resources, hash), `Unresolved resource icon ${hash}`);
        return cache.resources[hash];
    };
}
const resourceIcon = createResourceLookup(() => require('../runtime-paths').resourceCachePath('miliastra'));
module.exports = { parseIndex, resolve, prepare, resourceIcon, readResourceCache, createResourceLookup };
if (require.main === module) {
    const [index, map, output, source] = process.argv.slice(2);
    assert(source, 'Usage: node resources/miliastra.js INDEX IMAGE_MAP_JSON CACHE_OUTPUT RAW_DATA');
    console.log(JSON.stringify(prepare(index, map, output, source)));
}
