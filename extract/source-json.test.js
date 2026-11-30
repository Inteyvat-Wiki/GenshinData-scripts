const assert = require('node:assert/strict');
const test = require('node:test');

for (const folder of ['maps', 'misc']) {
    test(folder + ' preserves integer references but accepts float sentinel literals', () => {
        const { parseSource } = require('./' + folder + '/source');
        assert.deepEqual(parseSource('[18446744073709551615,-9223372036854775808,-3.4028235E+38,1e20,0.5,42,null]'),
            ['18446744073709551615', '-9223372036854775808', -3.4028235e38, 1e20, 0.5, 42, null]);
    });
}
