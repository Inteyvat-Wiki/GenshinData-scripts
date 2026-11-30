const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fixtures = require('./fixtures/world-area-client.json');
const { PROFILE, PROFILE_72, decodeWorldArea } = require('./world-area-binary');

test('real client payloads decode complete groups, heights and multiple parts without JSON input', () => {
    for (const fixture of fixtures) {
        const bytes = Buffer.from(fixture.base64, 'base64');
        assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'), fixture.sha256);
        assert.deepEqual(decodeWorldArea(bytes, PROFILE), fixture.expected);
    }
    const scene102 = decodeWorldArea(Buffer.from(fixtures.find(f => f.scene === 102).base64, 'base64'), PROFILE);
    assert.equal(scene102.level1Areas.length, 3);
    assert.equal(scene102.level1Areas[0].level2Areas.filter(a => a.id2 === 90002).length, 2);
    assert.deepEqual(decodeWorldArea(Buffer.from([0x4b]), PROFILE), {});
});

test('7.2 puts IDs before geometry and the maximum after vertices', () => {
    // Scene 51195: a complete 69-byte resource with optional Y in bounds only.
    const bytes = Buffer.from('5b70b4914f56a1ab96f37825da74064a306e992f9c73243fc717c67b06ba86893eb073243fc7bacacd6ab1878ad347ba74064a307ba030c7da86893eb06e992f1c878ad347', 'hex');
    const [group] = decodeWorldArea(bytes, PROFILE_72).level1Areas;
    assert.equal(group.level1Area.id1, 99);
    assert.deepEqual(group.level1Area.polygonData.minArea, { x: -1587.903076171875, y: -1000, z: -2710.432861328125 });
    assert.deepEqual(group.level1Area.polygonData.maxArea, { x: 3502.18603515625, y: 1000, z: 3550.570068359375 });
    assert.equal(group.level1Area.polygonData.roadPoints.length, 3);
    assert(group.level1Area.polygonData.roadPoints.every(point => !Object.hasOwn(point, 'y')));
    assert.throws(() => decodeWorldArea(bytes, PROFILE), /root/);
    assert.throws(() => decodeWorldArea(bytes.subarray(0, -1), PROFILE_72), /EOF/);
    assert.throws(() => decodeWorldArea(Buffer.concat([bytes, Buffer.of(0)]), PROFILE_72), /trailing/);
});
test('client decoder rejects truncation, trailing bytes, incompatible profiles and field layouts', () => {
    for (const fixture of fixtures) {
        const bytes = Buffer.from(fixture.base64, 'base64');
        assert.throws(() => decodeWorldArea(bytes.subarray(0, -1), PROFILE));
        assert.throws(() => decodeWorldArea(Buffer.concat([bytes, Buffer.from([0])]), PROFILE), /trailing/);
        assert.throws(() => decodeWorldArea(bytes, 'unknown'), /profile/);
        const changed = Buffer.from(bytes); changed[8] = 0x90;
        assert.throws(() => decodeWorldArea(changed, PROFILE));
        const count = Buffer.from(bytes); count[1] ^= 1;
        assert.throws(() => decodeWorldArea(count, PROFILE));
    }
});
