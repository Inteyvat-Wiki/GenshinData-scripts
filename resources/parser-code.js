const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const root = path.resolve(__dirname, '..');

// Package-relative identities survive npm packing and a different install path.
// External inputs remain in cache.inputs and still require exact byte validation.
function parserCode(files) {
    return [...new Set([...files, __filename].map(file => path.resolve(file)))].map(file => {
        const relative = path.relative(root, file).replaceAll('\\', '/');
        assert(relative && !relative.startsWith('../') && !path.isAbsolute(relative), 'Parser code must be inside this package');
        assert(fs.lstatSync(file).isFile() && !fs.lstatSync(file).isSymbolicLink(), 'Regular parser code file required');
        const bytes = fs.readFileSync(file);
        return { path: relative, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
    }).sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
}

function verifyParserCode(cache, files, label) {
    assert.deepEqual(cache.parserCode, parserCode(files),
        `Rebuild ${label} cache for current parser (package-relative parser evidence required)`);
}

module.exports = { parserCode, verifyParserCode };
