const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {publish, putJSON, openSnapshot} = require('./storage');

function fixture(t) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'genshin-folder-digest-'));
    t.after(() => fs.rmSync(root, {recursive: true, force: true}));
    const body = putJSON(root, {id: 1, name: 'A'});
    const files = {'English/misc/a.json': {hash: body, id: 1},
        'ChineseSimplified/misc/a.json': {hash: putJSON(root, {id: 1, name: '甲'}), id: 1},
        'English/materials/a.json': {hash: body, id: 1},
        'interactions/QuestDialogue/one.json': {hash: putJSON(root, {dialogue: 1})},
        'recordVersions/misc.json': {hash: putJSON(root, {a: {introducedVersion: '1.x'}})}};
    const snapshot = publish(root, files, {key: 'one'});
    return {root, files, snapshot};
}

test('folder identity ignores plan, history, index IDs and manifest insertion order', t => {
    const {root, files, snapshot} = fixture(t);
    const changed = {...files, 'English/misc/a.json': {...files['English/misc/a.json'], id: 99},
        'recordVersions/misc.json': {hash: putJSON(root, {a: {introducedVersion: '7.2'}})},
        'image/misc.json': {hash: putJSON(root, {a: 'new image'})}};
    const next = publish(root, Object.fromEntries(Object.entries(changed).reverse()), {key: 'two', extractKey: 'new code'}, snapshot);
    assert.notEqual(snapshot.snapshotId, next.snapshotId);
    for (const [language, folder] of [['English', 'misc'], ['ChineseSimplified', 'misc'], ['English', 'materials'], ['Shared', 'interactions']]) {
        const value = snapshot.folderDigest(language, folder);
        assert.match(value, /^[a-f0-9]{64}$/);
        assert.equal(next.folderDigest(language, folder), value);
        assert.equal(openSnapshot({cacheRoot: root, snapshotId: snapshot.snapshotId}).folderDigest(language, folder), value);
    }
});

test('additions, deletions, renames and body edits invalidate only the affected group', t => {
    const {root, files, snapshot} = fixture(t);
    const cases = [
        {...files, 'English/misc/added.json': files['English/misc/a.json']},
        Object.fromEntries(Object.entries(files).filter(([key]) => key !== 'English/misc/a.json')),
        {...Object.fromEntries(Object.entries(files).filter(([key]) => key !== 'English/misc/a.json')), 'English/misc/renamed.json': files['English/misc/a.json']},
        {...files, 'English/misc/a.json': {hash: putJSON(root, {id: 1, name: 'Changed'})}},
    ];
    for (const [index, records] of cases.entries()) {
        const next = publish(root, records, {key: `change-${index}`}, snapshot);
        assert.notEqual(next.folderDigest('English', 'misc'), snapshot.folderDigest('English', 'misc'));
        assert.equal(next.folderDigest('ChineseSimplified', 'misc'), snapshot.folderDigest('ChineseSimplified', 'misc'));
        assert.equal(next.folderDigest('English', 'materials'), snapshot.folderDigest('English', 'materials'));
        assert.equal(next.folderDigest('English', 'interactions'), snapshot.folderDigest('English', 'interactions'));
    }
});

test('shared nested interactions and empty folders have unambiguous identities', t => {
    const {root, files, snapshot} = fixture(t);
    assert.equal(snapshot.folderDigest('English', 'interactions'), snapshot.folderDigest('ChineseSimplified', 'interactions'));
    assert.notEqual(snapshot.folderDigest('English', 'absent'), snapshot.folderDigest('ChineseSimplified', 'absent'));
    assert.notEqual(snapshot.folderDigest('English', 'absent'), snapshot.folderDigest('English', 'another'));
    const changed = {...files};
    changed['interactions/Other/one.json'] = changed['interactions/QuestDialogue/one.json'];
    delete changed['interactions/QuestDialogue/one.json'];
    const next = publish(root, changed, {key: 'nested-rename'}, snapshot);
    assert.notEqual(next.folderDigest('Shared', 'interactions'), snapshot.folderDigest('Shared', 'interactions'));
    for (const [language, folder] of [['../English', 'misc'], ['English', '../misc'], ['', 'interactions']])
        assert.throws(() => snapshot.folderDigest(language, folder), /Invalid cache key/);
});

test('computing a folder identity reads no bodies and does not replace integrity verification', t => {
    const {root, snapshot} = fixture(t);
    const read = t.mock.method(fs, 'readFileSync', () => { throw new Error('No file reads expected'); });
    const before = snapshot.folderDigest('English', 'misc');
    assert.equal(snapshot.folderDigest('English', 'misc'), before);
    assert.equal(read.mock.callCount(), 0);
    read.mock.restore();
    const hash = snapshot.manifest().files['English/misc/a.json'].hash;
    fs.writeFileSync(path.join(root, 'objects', hash.slice(0, 2), hash + '.json'), '{}');
    assert.equal(snapshot.folderDigest('English', 'misc'), before);
    assert.throws(() => snapshot.getRecord('English', 'misc', 'a'), /Corrupt snapshot record/);
    assert.throws(() => snapshot.verify(), /Corrupt snapshot record/);
});
