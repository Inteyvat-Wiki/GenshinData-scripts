const test = require('node:test');
const assert = require('node:assert/strict');
const { parseIndex } = require('./resource-index');

function fixture({kind = 1, type = 'UnityEngine.GameObject', size = 20, block = 100, extra = false} = {}) {
    const parts = [], u32 = n => { const b = Buffer.alloc(4); b.writeUInt32LE(n); parts.push(b); };
    const string = s => { const b = Buffer.from(s); u32(b.length); parts.push(b); };
    u32(1); string(type); string('.GameObject');
    u32(extra ? 2 : 1);
    for (const key of extra ? [9007199254740999n, 9007199254740997n] : [9007199254740999n]) {
        const b = Buffer.alloc(8); b.writeBigUInt64LE(key); parts.push(b, Buffer.from([kind, 0])); u32(42);
        if (kind === 2) parts.push(Buffer.alloc(5));
    }
    u32(0); parts.push(Buffer.alloc(8)); u32(0); u32(0); u32(0);
    u32(1); u32(block); u32(1); u32(42); u32(100); u32(size); u32(0);
    return Buffer.concat(parts);
}
const key = '9007199254740999';

test('content updates preserve the index grammar without registering a new content digest', () => {
    for (const options of [{}, {extra: true}, {block: 101, size: 21}, {kind: 2}, {size: 0},
        {type: 'Base`1[[Class, Assembly, Version=0.0.0.0]]'}]) {
        const result = parseIndex(fixture(options), new Set([key])).get(key);
        assert.equal(result.key, key);
        assert.equal(result.pack.block, options.block || 100);
        assert.equal(result.pack.size, options.size ?? 20);
    }
});

test('unrecognized entry layouts and malformed type strings fail even when not requested', () => {
    assert.throws(() => parseIndex(fixture({kind: 3}), new Set()), /Unsupported resource index entry kind/);
    for (const type of ['', 'bad\u0000type', '类型'])
        assert.throws(() => parseIndex(fixture({type}), new Set([key])), /Invalid resource index type/);
    const valid = fixture();
    assert.throws(() => parseIndex(valid.subarray(0, -1), new Set([key])), /bounds/);
    assert.throws(() => parseIndex(Buffer.concat([valid, Buffer.alloc(1)]), new Set([key])), /trailing bytes/);
});
