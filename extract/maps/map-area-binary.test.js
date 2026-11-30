const test = require('node:test');
const assert = require('node:assert/strict');
const { PROFILE_72, decodeMapAreas } = require('./map-area-binary');
const u32 = value => { const b = Buffer.alloc(4); b.writeUInt32LE(value >>> 0); return b; };
function prefab(text, mask = 0x26d7, offset = 0x94be9262c3b2d929n) {
    const source = Buffer.from(text), length = Buffer.alloc(2); length.writeUInt16LE(source.length ^ mask);
    const encoded = Buffer.alloc(source.length);
    for (let i = 0; i < source.length; i += 8) {
        const block = Buffer.alloc(8); source.copy(block, 0, i, i + 8);
        block.writeBigUInt64LE(BigInt.asUintN(64, block.readBigUInt64LE() + offset)); block.copy(encoded, i, 0, Math.min(8, source.length - i));
    }
    return Buffer.concat([length, encoded]);
}
function fixture() {
    return Buffer.concat([u32(0xe85e9ec9), ...Array.from({ length: 137 }, (_, i) => Buffer.concat([
        u32((i + 1) ^ 0x8ff85141), Buffer.from([0x19, 0xdf, 0xee]), prefab(`ART/Fixture/Area_${i + 1}`),
        u32((i + 1) ^ 0x3778ccbb), u32(0xc9585add), Buffer.from([0xb3]), // x+y vector
        u32(0xda670a95 + 0x40000000), u32(0xd7398bb6 ^ 0xbf800000),
    ]))]);
}
test('MapArea client decoder preserves all IDs, string remainders, and signed vector components', () => {
    const result = decodeMapAreas(fixture()); assert.equal(Object.keys(result).length, 137);
    assert.equal(result[137].prefabPath, 'ART/Fixture/Area_137'); assert.equal(result[10].id, 10);
    assert.deepEqual(result[1].mapPosList, [{ y: 2, x: -1 }]);
    assert.equal(result[1].useSubAnchor, undefined);
});

test('7.2 MapArea parses vectors before the prefab, plus optional control bytes and subtype', () => {
    const fixture72 = Buffer.concat([u32(0xca565b41), ...Array.from({ length: 176 }, (_, i) => {
        const subtype = i === 1;
        return Buffer.concat([
            u32(0x0af3f0d0 + i + 1),
            Buffer.from(subtype ? [0xda, 0x11, 0x67] : [0xd9, 0x11, 0x37]),
            u32((i + 1) ^ 0xbfecbe07),
            ...(subtype ? [u32(0xb904842d)] : []),
            u32(47 ^ 0x198dfc73), Buffer.of(0x73),
            u32(0xd794b212 ^ 0x40000000), u32(0x368a93e0 ^ 0xbf800000),
            prefab(`ART/Fixture/Area_${i + 1}`, 0xa632, 0x0e09072d891b59cen),
            ...(subtype ? [Buffer.of(0x69), u32(0x104cfed7)] : [Buffer.of(0x36)]),
        ]);
    })]);
    const result = decodeMapAreas(fixture72, PROFILE_72);
    assert.equal(Object.keys(result).length, 176);
    assert.deepEqual(result[1].mapPosList, [{ x: -1, y: 2 }]);
    assert.equal(result[176].prefabPath, 'ART/Fixture/Area_176');
    assert.equal(result[1].unresolvedFlagByte, 0x36);
    assert.equal(result[2].sortID, 2);
    assert.equal(result[2].index, 1);
    assert.throws(() => decodeMapAreas(fixture72), /header/);
    assert.throws(() => decodeMapAreas(fixture72.subarray(0, -1), PROFILE_72), /EOF/);
    assert.throws(() => decodeMapAreas(Buffer.concat([fixture72, Buffer.of(0)]), PROFILE_72), /trailing/);
});
test('MapArea client revision and malformed inputs fail closed', () => {
    const bytes = fixture(); assert.throws(() => decodeMapAreas(bytes.subarray(0, -1)), /EOF/);
    assert.throws(() => decodeMapAreas(Buffer.concat([bytes, Buffer.from([0])])), /trailing/);
    const bad = Buffer.from(bytes); bad[0] ^= 1; assert.throws(() => decodeMapAreas(bad), /header/);
    const duplicate = Buffer.from(bytes); duplicate.writeUInt32LE(0x8ff85141, 4); assert.throws(() => decodeMapAreas(duplicate), /key/);
});
