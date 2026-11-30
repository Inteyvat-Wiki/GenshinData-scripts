const assert = require('node:assert/strict');
const path = require('node:path');

// Base and persistent inventories may both contain the same key. Never select
// one by list order; a caller can explicitly constrain the client block tree.
function clientBlockEntries(entries, root) {
    if (!root) return entries;
    const resolved = path.resolve(root);
    return entries.filter(entry => {
        const relative = path.relative(resolved, path.resolve(entry.Source));
        return relative && relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
    });
}

function cachedBlockProfile(source, payload, inputs, profileForBlock) {
    const input = inputs.find(input => input.file === payload.block_file);
    assert(input && path.basename(input.file) === source.block, 'Missing verified client block in map resource cache');
    const profile = profileForBlock(input.sha256);
    assert.equal(source.decoder, profile, 'Map resource decoder does not match verified client block');
    return profile;
}

function clientDesignIndex(entries, root) {
    const candidates = entries.filter(entry => entry.Type === 'MiHoYoBinData' && path.basename(entry.Source) === '31049741.blk'
        && entry.PathID === '3' && entry.Offset === 0 && entry.Name === '0000006f');
    // The patch tree need not carry an index; the client may use the sole base index.
    const selected = candidates.length === 1 ? candidates : clientBlockEntries(candidates, root);
    assert.equal(selected.length, 1, 'Ambiguous/missing client design index');
    return selected;
}

module.exports = { clientBlockEntries, cachedBlockProfile, clientDesignIndex };
