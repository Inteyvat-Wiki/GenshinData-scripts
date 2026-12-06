const test = require('node:test');
const assert = require('node:assert/strict');
const { localize } = require('./tables');

test('language projection keeps source rows, unchecked duplicates and verbatim strings; no fallback or Lua', () => {
    const tables = Array.from({length: 64}, (_, i) => ({id: i + 1, name: 'subtitle-tables-' + (i + 1),
        kind: 'subtitle_tables', groups: {}, reminders: {}, dialogs: {}, npcNameHashes: {}}));
    tables[2].dialogs[2001] = [{source: 'A', contentHashes: [3011]}, {source: 'B', contentHashes: [4099]}];
    const inputs = {tables, hashes: new Set([3011, 4099])};
    const before = JSON.stringify(tables);
    const a = localize(inputs, {3011: '一\\n二', 4099: '另一条', 5011: 'unused'});
    const b = localize(inputs, {3011: 'line\\nbreak'});
    assert.deepEqual(a['subtitle-tables-3'].dialogs, b['subtitle-tables-3'].dialogs);
    assert.deepEqual(a['subtitle-tables-4'].textMap, {3011: '一\\n二'});
    assert.deepEqual(b['subtitle-tables-4'].textMap, {3011: 'line\\nbreak'});
    assert.deepEqual(b['subtitle-tables-5'].textMap, {});
    assert.deepEqual(a['subtitle-tables-6'].textMap, {});
    assert.equal(JSON.stringify(tables), before);
});
