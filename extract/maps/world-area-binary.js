const assert = require('node:assert/strict');
const { mapClientProfile, decodeVector72 } = require('./client-map-revisions');

// Independently verified against 20 extracted files and 418 unchanged legacy
// polygons. Field transforms/order are revision-specific, not a generic BinOutput codec.
const PROFILE = 'gi-world-area-cn-7.1-v1';
const PROFILE_72 = 'gi-world-area-cn-7.2-v1';
const PROFILES = { '7.1': PROFILE, '7.2': PROFILE_72 };
function profileForBlock(sha256) { return mapClientProfile(sha256, 'WorldArea', PROFILES); }
function decodeWorldArea(buffer, profile) {
    assert([PROFILE, PROFILE_72].includes(profile), 'Unsupported WorldArea decoder profile');
    assert(Buffer.isBuffer(buffer));
    const newer = profile === PROFILE_72;
    let p = 0;
    function byte() { assert(p < buffer.length, `WorldArea EOF at ${p}`); return buffer[p++]; }
    function word() { assert(p + 4 <= buffer.length, `WorldArea EOF at ${p}`); const n = buffer.readUInt32LE(p); p += 4; return n; }
    function expect(n) { const at = p; assert.equal(byte(), n, `Unsupported WorldArea layout at ${at}`); }
    function float(n) {
        const bits = Buffer.alloc(4); bits.writeUInt32LE(n >>> 0); const value = bits.readFloatLE();
        assert(Number.isFinite(value) && Math.abs(value) < 1e8, `Invalid WorldArea float at ${p}`);
        return value;
    }
    function vector() {
        if (newer) return decodeVector72(byte, word, float, 'WorldArea');
        const mask = byte() ^ 0x98;
        assert([5, 7].includes(mask), `Unsupported WorldArea vector mask at ${p - 1}`);
        const result = {};
        // Presence is preserved: absent height is not a serialized zero.
        if (mask & 2) result.y = float((word() - 0x99274ed9) ^ 0x3e98c6be);
        result.z = float(word() - 0xda087e21);
        result.x = float(word() ^ 0xdf729864);
        return result;
    }
    function polygon() {
        expect(newer ? 0x25 : 0x42);
        const minArea = vector(), oldMax = newer ? undefined : vector();
        const count = newer ? ((word() - 0x067bc579) ^ 0x9d) >>> 0 : ((word() - 0xa36b60ab) ^ 0xc3) >>> 0;
        // Only this interval is established by the known-plaintext comparison.
        assert(count >= 3 && count < 256, `Unsupported WorldArea point count ${count}`);
        const roadPoints = Array.from({ length: count }, vector);
        const maxArea = newer ? vector() : oldMax;
        for (const axis of ['x', 'z']) {
            assert.equal(Math.min(...roadPoints.map(v => v[axis])), minArea[axis], `WorldArea minimum ${axis} mismatch`);
            assert.equal(Math.max(...roadPoints.map(v => v[axis])), maxArea[axis], `WorldArea maximum ${axis} mismatch`);
        }
        if (minArea.y !== undefined && maxArea.y !== undefined) assert(minArea.y <= maxArea.y, 'Inverted WorldArea height');
        // Vertex y is not the vertical interval; do not clamp it to min/max y.
        return { minArea, maxArea, roadPoints };
    }
    function area(level) {
        expect(newer ? (level === 1 ? 0xa1 : 0x21) : (level === 1 ? 0x88 : 0xa8));
        const newId2 = newer && level === 2 ? (word() - 0xb1536b63) >>> 0 : undefined;
        const newId1 = newer ? (word() ^ 0x78f396c8) >>> 0 : undefined;
        const polygonData = polygon(), id1 = newer ? newId1 : (word() - 0x84b5865c) >>> 0;
        assert(id1 > 0 && id1 < 10000, `Invalid WorldArea id1 ${id1}`);
        const result = { id1, polygonData };
        if (level === 2) {
            result.id2 = newer ? newId2 : (word() ^ 0xb3b8156d) >>> 0;
            assert(result.id2 > 0 && result.id2 < 1e7, `Invalid WorldArea id2 ${result.id2}`);
        }
        return result;
    }
    const rootMask = byte();
    if (!newer && rootMask === 0x4b) { assert.equal(p, buffer.length, 'WorldArea trailing bytes'); return {}; }
    assert.equal(rootMask, newer ? 0x5b : 0xcb, 'Unsupported WorldArea root');
    const count = newer ? (word() ^ 0x4f91b471) >>> 0 : (word() - 0x6e49a4bb) >>> 0;
    assert(count > 0 && count < 1000, `Invalid WorldArea group count ${count}`);
    const level1Areas = [];
    for (let i = 0; i < count; i++) {
        const mask = byte();
        const withChildren = newer ? 0x57 : 0xff;
        assert(mask === withChildren || mask === (newer ? 0x56 : 0), `Unsupported WorldArea group at ${p - 1}`);
        const level1Area = area(1), group = { level1Area };
        if (mask === withChildren) {
            const children = (word() ^ (newer ? 0x3a99f9ae : 0xfbd01bce)) >>> 0;
            assert(children < 1000, `Invalid WorldArea child count ${children}`);
            group.level2Areas = Array.from({ length: children }, () => {
                const child = area(2); assert.equal(child.id1, level1Area.id1, 'WorldArea parent mismatch'); return child;
            });
        }
        level1Areas.push(group);
    }
    assert.equal(p, buffer.length, 'WorldArea trailing bytes');
    return { level1Areas };
}
module.exports = { PROFILE, PROFILE_72, profileForBlock, decodeWorldArea };
