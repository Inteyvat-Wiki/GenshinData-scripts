const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createHash } = require('node:crypto');
const { fileHash } = require('./file-hash');

function fixture(t) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'genshin-file-hash-'));
    t.after(() => fs.rmSync(root, {recursive: true, force: true}));
    return path.join(root, 'input.bin');
}

test('streamed input hashes are exact across empty, partial and repeated buffer reads', t => {
    const file = fixture(t);
    for (const size of [0, 3, 1024 * 1024, 2 * 1024 * 1024 + 17, 1, 0]) {
        const bytes = Buffer.alloc(size, size % 251);
        fs.writeFileSync(file, bytes);
        assert.equal(fileHash(file), createHash('sha256').update(bytes).digest('hex'));
    }
    fs.writeFileSync(file, 'before');
    const prior = fileHash(file), stamp = fs.statSync(file).mtime;
    fs.writeFileSync(file, 'after!');
    fs.utimesSync(file, stamp, stamp);
    assert.notEqual(fileHash(file), prior, 'same size/mtime must not reuse a stale digest');
});

test('input hashing reuses a bounded buffer and closes its handle on read failure', t => {
    const file = fixture(t);
    fs.writeFileSync(file, 'small input');
    const originalRead = fs.readSync, originalClose = fs.closeSync;
    const buffers = new Set();
    let fail = false, closed = 0;
    t.mock.method(fs, 'readSync', (...args) => {
        buffers.add(args[1]);
        if (fail) throw new Error('Injected read failure');
        return originalRead(...args);
    });
    t.mock.method(fs, 'closeSync', fd => { closed++; return originalClose(fd); });
    for (let i = 0; i < 20; i++) fileHash(file);
    assert.equal(buffers.size, 1);
    assert.equal([...buffers][0].length, 1024 * 1024);
    assert.equal(closed, 20);
    fail = true;
    assert.throws(() => fileHash(file), /Injected read failure/);
    assert.equal(closed, 21);
    assert.throws(() => fileHash(file + '.missing'), {code: 'ENOENT'});
    assert.equal(closed, 21);
});
