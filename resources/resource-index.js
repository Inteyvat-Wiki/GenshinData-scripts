const assert = require('node:assert/strict');

// The index is a counted, unencrypted container, unlike the version-specific
// WorldArea/SimplePolygon payloads it locates. Validate its complete layout and
// exact UInt64 keys; a content hash change is not a layout change.
function parseIndex(buffer, wanted) {
    assert(Buffer.isBuffer(buffer), 'Resource index must be bytes');
    let p = 0;
    function skip(n) { assert(Number.isSafeInteger(n) && n >= 0 && p + n <= buffer.length, `Resource index bounds at ${p}`); p += n; }
    function u32() { const start = p; skip(4); return buffer.readUInt32LE(start); }
    const types = u32();
    for (let i = 0; i < types; i++) for (let j = 0; j < 2; j++) {
        const n = u32(), start = p; skip(n);
        // Assembly-qualified generic names contain spaces and punctuation.
        assert(n && buffer.subarray(start, p).every(byte => byte >= 0x20 && byte <= 0x7e), 'Invalid resource index type name');
    }
    const count = u32(), hits = new Map();
    for (let i = 0; i < count; i++) {
        const byteOffset = p; skip(8); const key = buffer.readBigUInt64LE(byteOffset).toString();
        skip(2); const kind = buffer[p - 2], flag = buffer[p - 1], subAssetId = u32();
        assert(kind === 1 || kind === 2, `Unsupported resource index entry kind: ${kind}`);
        if (kind === 2) skip(5);
        if (wanted.has(key)) {
            assert(!hits.has(key), `Duplicate full resource key ${key}`);
            hits.set(key, { key, index: i, byteOffset, kind, flag, subAssetId });
        }
    }
    const dependencies = u32(); skip(8);
    for (let i = 0; i < dependencies; i++) { u32(); const n = u32(); skip(n * 4); }
    for (let i = 0; i < 2; i++) { const n = u32(); skip(n * 4); }
    const groups = u32();
    for (let i = 0; i < groups; i++) { u32(); const n = u32(); skip(n * 6); }
    const required = new Set([...hits.values()].map(hit => hit.subAssetId)), blocks = new Map();
    const blockCount = u32();
    for (let i = 0; i < blockCount; i++) {
        const block = u32(), n = u32();
        for (let j = 0; j < n; j++) {
            const id = u32(), offset = u32(), size = u32();
            if (required.has(id)) {
                assert(!blocks.has(id), `Duplicate subasset ${id}`);
                // The design index uses zero as an unspecified pack length;
                // the extracted object/report supplies its actual byte bounds.
                blocks.set(id, { block, offset, size });
            }
        }
    }
    const tail = u32(); skip(tail * 4); assert.equal(p, buffer.length, 'Resource index trailing bytes');
    for (const key of wanted) {
        const hit = hits.get(key); assert(hit, `Resource key not found: ${key}`);
        assert(blocks.has(hit.subAssetId), `Missing block for ${key}`);
        hit.pack = blocks.get(hit.subAssetId);
    }
    return hits;
}

module.exports = { parseIndex };
