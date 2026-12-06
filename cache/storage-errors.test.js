const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { publish, openSnapshot, putJSON, canRebuild } = require('./storage');

test('only missing or corrupt cache data is recoverable; publishing preserves I/O failures', t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'snapshot-error-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const files = { 'English/test/a.json': { hash: putJSON(root, { name: 'a' }) } };
    const plan = { key: 'test' }, { snapshotId } = publish(root, files, plan);
    const file = path.join(root, 'snapshots', snapshotId + '.json');
    fs.writeFileSync(file, '{');
    assert.throws(() => openSnapshot({ cacheRoot: root }), e => canRebuild(e) && e.cause instanceof SyntaxError);
    assert.equal(publish(root, files, plan).snapshotId, snapshotId);
    const read = fs.readFileSync, denied = Object.assign(new Error('read denied'), { code: 'EACCES' });
    t.mock.method(fs, 'readFileSync', (target, ...args) => {
        if (target === file) throw denied;
        return read(target, ...args);
    });
    assert.throws(() => publish(root, files, plan), e => e === denied && !canRebuild(e));
});
