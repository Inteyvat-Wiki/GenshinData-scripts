const test = require('node:test');
const assert = require('node:assert/strict');
const { resourceKey, readResourceCache } = require('./world-areas');
const { createSource } = require('../extract/maps/source');
const { parse } = require('../cache/cli');
const { clientBlockEntries, clientDesignIndex } = require('./client-map-blocks');
const { profileForBlock, PROFILE, PROFILE_72 } = require('../extract/maps/world-area-binary');

test('WorldArea paths resolve exact client full UInt64 keys and preserve signed containers', () => {
    assert.deepEqual(resourceKey(3), { scene_id: 3, asset_path: 'Data/_BinOutput/Scene/WorldArea/scene3_worldArea.MiHoYoBinData', resource_key: '10662376625415199788', container: '210980124' });
    assert.equal(resourceKey(101).resource_key, '3713855103054728295');
    assert.equal(resourceKey(101).container, '-1978345140');
    assert.throws(() => resourceKey(-1));
});

test('an explicit block tree selects payloads without losing the only design index', () => {
    const index = { Source: 'fixture/base/31049741.blk', Type: 'MiHoYoBinData', Offset: 0, PathID: '3', Name: '0000006f' };
    const base = { Source: 'fixture/base/24230448.blk' };
    const patch = { Source: 'fixture/patch/24230448.blk' };
    const sibling = { Source: 'fixture/patch-old/24230448.blk' };
    const entries = [index, base, patch, sibling];
    assert.deepEqual(clientBlockEntries(entries, 'fixture/patch'), [patch]);
    assert.deepEqual(clientDesignIndex(entries, 'fixture/patch'), [index]);
    const patchIndex = { ...index, Source: 'fixture/patch/31049741.blk' };
    assert.throws(() => clientDesignIndex([...entries, patchIndex]), /Ambiguous/);
    assert.deepEqual(clientDesignIndex([...entries, patchIndex], 'fixture/patch'), [patchIndex]);
});

test('block profiles accept verified base and patch revisions only', () => {
    assert.equal(profileForBlock('71fbe2d10404655fa20e5d612daf5fa2f2336c1d6250ae209b722c894169aff7'), PROFILE);
    for (const digest of ['cb1a68de51f3baeba7afc771284d46410a7b6cb993aa3d085a0c8a7813e14768',
        '22d85ebd268b39739563f6e0eb0e184e94f8d4d93a7340d3c34a110f45ec3b0f']) assert.equal(profileForBlock(digest), PROFILE_72);
    assert.throws(() => profileForBlock('0'.repeat(64)), /verify the decoder/);
});
test('missing client data cannot silently fall back to the community WorldArea JSON', () => {
    assert.throws(() => readResourceCache(), /fallback is disabled/);
    const source = createSource('does-not-exist', () => '');
    assert.throws(() => source.bin('Scene/WorldArea/scene3_worldArea'), /client resources/);
    assert.throws(() => source.files('Scene/WorldArea'), /client resources/);
    assert.deepEqual(parse(['prepare', '--folders', 'maps', '--world-area-resources', 'client.json']).options.resourceCaches, { worldAreas: 'client.json' });
});
