const assert = require('node:assert/strict');
const { mapClientProfile } = require('./client-map-revisions');
const PROFILE = 'gi-map-area-cn-7.1-v1';
const PROFILE_72 = 'gi-map-area-cn-7.2-v1';
const PROFILES = { '7.1': PROFILE, '7.2': PROFILE_72 };
function profileForBlock(sha256) { return mapClientProfile(sha256, 'MapArea', PROFILES); }

function prefabString(buffer, take, lengthMask, blockOffset) {
    const length = buffer.readUInt16LE(take(2)) ^ lengthMask;
    assert(length > 0 && length < 1024, 'Invalid MapArea string length');
    const at = take(length), result = Buffer.alloc(length);
    for (let i = 0; i < length; i += 8) {
        const block = Buffer.alloc(8), size = Math.min(8, length - i);
        buffer.copy(block, 0, at + i, at + i + size);
        block.writeBigUInt64LE(BigInt.asUintN(64, block.readBigUInt64LE() - blockOffset));
        block.copy(result, i, 0, size);
    }
    const value = result.toString('utf8');
    assert(/^ART\/[\x20-\x7e]+$/.test(value), `Invalid MapArea prefab path at ${at} length ${length}`);
    return value;
}

// Revision-specific field layout, checked against all overlapping named records.
// No resource-name scan, per-record offsets, or legacy coordinates are inputs.
function decodeMapAreas(buffer, profile = PROFILE) {
    assert([PROFILE, PROFILE_72].includes(profile), 'Unsupported MapArea decoder profile');
    if (profile === PROFILE_72) return decodeMapAreas72(buffer);
    let p = 0;
    const take = n => { assert(p + n <= buffer.length, `MapArea EOF at ${p}`); const at = p; p += n; return at; };
    const byte = () => buffer[take(1)];
    const word = () => buffer.readUInt32LE(take(4));
    const count = (constant, max = 1000) => { const value = (word() - constant) >>> 0; assert(value < max, `Invalid MapArea count at ${p}`); return value; };
    const boolean = constant => { const value = byte() ^ constant; assert(value === 0 || value === 1, `Invalid MapArea boolean at ${p}`); return !!value; };
    const float = bits => { const b = Buffer.alloc(4); b.writeUInt32LE(bits >>> 0); const n = b.readFloatLE(); assert(Number.isFinite(n) && Math.abs(n) < 100000); return n; };
    function vector() {
        const flags = byte() ^ 0xd3; assert([0, 0x20, 0x40, 0x60].includes(flags), `Unknown MapArea vector at ${p}`);
        const v = {}; if (flags & 0x40) v.y = float(word() - 0xda670a95);
        if (flags & 0x20) v.x = float(word() ^ 0xd7398bb6); return v;
    }
    // This header/count pair is only established for the pinned client revision.
    assert.equal(word(), 0xe85e9ec9, 'Unsupported MapArea dictionary header');
    const configs = {};
    const types = { 0x19: 'FBIKKPDLOAF', 0x16: 'JDEMLDLHEPG', 0x17: 'DAHBPAALFNA', 0x14: 'HBAIOECPCPA' };
    for (let i = 0; i < 137; i++) {
        const key = (word() ^ 0x8ff85141) >>> 0, type = byte(), first = byte(), second = byte();
        assert(key > 0 && key < 10000 && !configs[key], 'Invalid MapArea dictionary key');
        assert(types[type] && [0x9f, 0xbf, 0xdf, 0xff].includes(first) && [0x2f, 0x6e, 0xae, 0xaf, 0xee, 0xef].includes(second), `Unknown MapArea layout ${key}`);
        const value = { $type: types[type] };
        if (!(second & 0x80)) value.showUnlockScenePoint = boolean(0xb9);
        if (second & 1) value.hideScenePointList = Array.from({ length: count(0xe542054d) }, () => (word() - 0xa66bd56e) >>> 0);
        value.prefabPath = prefabString(buffer, take, 0x26d7, 0x94be9262c3b2d929n);
        if (!(second & 0x40)) value.sortID = count(0x479bdca6);
        value.id = (word() ^ 0x3778ccbb) >>> 0;
        value.mapPosList = Array.from({ length: count(0xc9585adc) }, vector);
        if (!(first & 0x40)) value.useSubAnchor = boolean(0xad);
        if (first & 0x20) value.needAnim = boolean(0xa3);
        if (type === 0x16) {
            const mask = byte(); assert([0x56, 0x5c].includes(mask), `Unknown MapArea subtype ${key}`);
            if (mask === 0x56) value.index = count(0xb0f07563);
            if (mask === 0x5c) value.isBack = boolean(0xc1);
        }
        configs[key] = value;
    }
    assert.equal(p, buffer.length, 'MapArea trailing bytes'); return configs;
}

function decodeMapAreas72(buffer) {
    let p = 0;
    const take = n => { assert(p + n <= buffer.length, `MapArea EOF at ${p}`); const at = p; p += n; return at; };
    const byte = () => buffer[take(1)];
    const word = () => buffer.readUInt32LE(take(4));
    const list = (count, read) => {
        assert(count >= 0 && count < 1000, `Invalid MapArea count at ${p}`);
        return Array.from({ length: count }, read);
    };
    const boolean = mask => { const value = byte() ^ mask; assert(value <= 1, `Invalid MapArea boolean at ${p}`); return !!value; };
    const float = bits => {
        const raw = Buffer.alloc(4); raw.writeUInt32LE(bits >>> 0);
        const value = raw.readFloatLE(); assert(Number.isFinite(value) && Math.abs(value) < 100000);
        return value;
    };
    function vector() {
        const mask = byte(); assert([0x57, 0x53, 0x77, 0x73].includes(mask), `Unknown MapArea vector at ${p}`);
        const value = {};
        if (mask & 0x20) value.y = float(word() ^ 0xd794b212);
        if (!(mask & 4)) value.x = float(word() ^ 0x368a93e0);
        return value;
    }
    // This exact header/count pair is verified for both 7.2 blocks, not a
    // recovered generic dictionary-count formula. Verify both on revision bumps.
    assert.equal(word(), 0xca565b41, 'Unsupported MapArea dictionary header');
    const configs = {}, types = { 0xd9: 'FBIKKPDLOAF', 0xda: 'JDEMLDLHEPG', 0xdb: 'DAHBPAALFNA', 0xdc: 'HBAIOECPCPA' };
    for (let i = 0; i < 176; i++) {
        const key = word() - 0x0af3f0d0, type = byte(), first = byte(), second = byte();
        assert(key > 0 && key < 10000 && !configs[key], 'Invalid MapArea dictionary key');
        assert(types[type] && [0x01, 0x11, 0x80, 0x90, 0x91].includes(first)
            && [0x26, 0x27, 0x37, 0x66, 0x67].includes(second), `Unknown MapArea layout ${key}`);
        const value = { $type: types[type], id: (word() ^ 0xbfecbe07) >>> 0 };
        if (second & 0x40) value.sortID = 0xb904842f - word();
        value.mapPosList = list(((word() ^ 0x198dfc73) >>> 0) - 46, vector);
        if (first & 0x80) value.needAnim = boolean(0xbb);
        if (!(first & 1)) value.hideScenePointList = list(word() - 0xfc2dc56a, () => word() - 0x9f18322f);
        value.prefabPath = prefabString(buffer, take, 0xa632, 0x0e09072d891b59cen);
        if (!(second & 1)) value.useSubAnchor = boolean(0x82);
        if (!(first & 0x10)) value.showUnlockScenePoint = boolean(0xf9);
        // Observed on 20 event markers. Keep the byte as evidence, not semantics.
        if (second & 0x10) {
            value.unresolvedFlagByte = byte();
            assert.equal(value.unresolvedFlagByte, 0x36, `Unknown MapArea extra field ${key}`);
        }
        if (type === 0xda) {
            const mask = byte(); assert([0x69, 0x5d].includes(mask), `Unknown MapArea subtype ${key}`);
            if (mask === 0x69) value.index = word() - 0x104cfed6;
            if (mask === 0x5d) value.isBack = boolean(0xcb);
        }
        configs[key] = value;
    }
    assert.equal(p, buffer.length, 'MapArea trailing bytes');
    return configs;
}
module.exports = { PROFILE, PROFILE_72, profileForBlock, decodeMapAreas };
