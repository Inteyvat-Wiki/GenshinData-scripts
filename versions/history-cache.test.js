const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { git } = require('./releases');
const { collectCachedHistory, historyCode, historyKey } = require('./history-cache');
const { listTargets } = require('./record-history');
const { digest } = require('../cache/storage');

const record = (key, id, folder = 'materials') => ({ folder, key, data: { id } });
function fixture(t) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'history-cache-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const run = (...args) => git(root, ['-c', 'core.autocrlf=false', '-c', 'commit.gpgsign=false',
        '-c', 'user.name=Test', '-c', 'user.email=fixture@example.invalid', ...args], { encoding: 'utf8' }).trim();
    run('init', '-q');
    function save(name, value) {
        const file = path.join(root, name);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, JSON.stringify(value));
    }
    function commit(text, version) {
        save('ExcelBinOutput/MaterialExcelConfigData.json', [{ id: 1, nameTextMapHash: 11 }]);
        save('TextMap/TextMapCHS.json', { 11: text });
        save('TextMap/TextMapEN.json', { 11: text });
        run('add', 'ExcelBinOutput', 'TextMap'); run('commit', '-qm', version);
        return { commit: run('rev-parse', 'HEAD'), version };
    }
    const snapshots = [commit('old', '1.x'), commit('new', '1.5')];
    const cacheRoot = path.join(root, 'cache'), messages = [];
    const options = { cacheRoot, log: value => messages.push(value) };
    return { root, snapshots, options, messages, commit,
        cacheFile: () => path.join(cacheRoot, 'history', fs.readdirSync(path.join(cacheRoot, 'history'))[0]) };
}

test('history cache remaps renamed/reordered outputs, preserves unknowns and rejects language collisions', t => {
    const { root, snapshots, options, messages } = fixture(t);
    const initial = collectCachedHistory(root, snapshots, [record('old-key', 1), record('unknown', 2)], options);
    assert.deepEqual(initial.materials['old-key'], { introducedVersion: '1.x', updatedVersion: '1.5' });
    assert.deepEqual(initial.materials.unknown, { introducedVersion: null, updatedVersion: null });
    messages.length = 0;
    // No Git access on a hit: the pinned commit identities are portable between
    // source checkouts, just as parser identities are portable between installs.
    const renamed = collectCachedHistory(path.join(root, 'not-a-checkout'), snapshots,
        [record('new-unknown', 2), record('new-key', 1), record('collision', 1), record('collision', 2)], options);
    assert.deepEqual(renamed.materials['new-key'], initial.materials['old-key']);
    assert.deepEqual(renamed.materials.collision, initial.materials.unknown);
    assert(!Object.hasOwn(renamed.materials, 'old-key'));
    assert.equal(messages.length, 1);
    assert.match(messages[0], /Reusing source record history/);
});

test('changed snapshots, identities and explicit force rebuild history', t => {
    const { root, snapshots, options, messages, commit } = fixture(t);
    const records = [record('one', 1)];
    collectCachedHistory(root, snapshots, records, options);
    for (const next of [records, [...records, record('two', 2)], records]) {
        messages.length = 0;
        collectCachedHistory(root, snapshots, next, { ...options, force: next === records });
        assert(messages.some(message => /Source record history:/.test(message)));
    }
    snapshots.push(commit('latest', '1.6'));
    messages.length = 0;
    const changed = collectCachedHistory(root, snapshots, records, options);
    assert.equal(changed.materials.one.updatedVersion, '1.6');
    assert(messages.some(message => /Source record history:/.test(message)));
});

test('damaged checksum, incomplete entries and invalid versions are rebuilt, never treated as unknown', t => {
    const { root, snapshots, options, messages, cacheFile } = fixture(t);
    const records = [record('one', 1)];
    const expected = collectCachedHistory(root, snapshots, records, options);
    for (const corrupt of [
        () => '{',
        value => { value.values[0][1].updatedVersion = null; return JSON.stringify(value); },
        value => { value.values = []; value.checksum = digest(JSON.stringify(value.values)); return JSON.stringify(value); },
        value => { value.values[0][1].updatedVersion = '999.0'; value.checksum = digest(JSON.stringify(value.values)); return JSON.stringify(value); },
    ]) {
        fs.writeFileSync(cacheFile(), corrupt(JSON.parse(fs.readFileSync(cacheFile(), 'utf8'))));
        messages.length = 0;
        assert.deepEqual(collectCachedHistory(root, snapshots, records, options), expected);
        assert(messages.some(message => /Rebuilding damaged/.test(message)));
    }
});

test('history does not discard unreadable caches or retry failed callbacks', t => {
    const { root, snapshots, options, cacheFile } = fixture(t), records = [record('one', 1)];
    collectCachedHistory(root, snapshots, records, options);
    const file = cacheFile(), read = fs.readFileSync, denied = Object.assign(new Error('history denied'), { code: 'EACCES' });
    const logError = new Error('logger failed');
    assert.throws(() => collectCachedHistory(root, snapshots, records, { ...options,
        log() { throw logError; } }), e => e === logError);
    t.mock.method(fs, 'readFileSync', (target, ...args) => {
        if (target === file) throw denied;
        return read(target, ...args);
    });
    assert.throws(() => collectCachedHistory(root, snapshots, records, options), e => e === denied);
});

test('history cache keys include parser and placeholder rules, identity profiles and ordered commit labels', () => {
    const code = historyCode();
    for (const file of ['versions/record-history.js', 'versions/record-schema.js', 'versions/record-starts.js',
        'versions/releases.js', 'extract/artifact-readable.js', 'versions/history-cache.js'])
        assert(code.some(entry => entry.path === file), file);
    assert(code.every(entry => !path.isAbsolute(entry.path) && /^[a-f0-9]{64}$/.test(entry.sha256)));
    const snapshots = [{ commit: 'a'.repeat(40), version: '1.x' }, { commit: 'b'.repeat(40), version: '1.5' }];
    const identities = listTargets([record('one', 1), record('two', 2)]).identities;
    const key = historyKey(snapshots, identities, code);
    assert.equal(historyKey(snapshots, new Map([...identities].reverse()), code), key);
    assert.notEqual(historyKey([...snapshots].reverse(), identities, code), key);
    assert.notEqual(historyKey([{ ...snapshots[0], version: '2.0' }, snapshots[1]], identities, code), key);
    assert.notEqual(historyKey(snapshots, identities, code.map((value, index) => index ? value : { ...value, sha256: 'c'.repeat(64) })), key);
    assert.notEqual(historyKey(snapshots, listTargets([record('one', 1, 'questitems'), record('two', 2)]).identities, code), key);
    assert.notEqual(historyKey(snapshots, listTargets([record('one', 1)]).identities, code), key);
});
