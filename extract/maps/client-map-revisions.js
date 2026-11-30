const assert = require('node:assert/strict');

// Only register blocks after resolving the resource by its full design-index key
// and checking its complete payload. Hash changes alone do not prove a new layout.
const BLOCK_REVISIONS = new Map([
    ['71fbe2d10404655fa20e5d612daf5fa2f2336c1d6250ae209b722c894169aff7', '7.1'],
    ['cb1a68de51f3baeba7afc771284d46410a7b6cb993aa3d085a0c8a7813e14768', '7.2'], // base
    ['22d85ebd268b39739563f6e0eb0e184e94f8d4d93a7340d3c34a110f45ec3b0f', '7.2'], // patch
]);
// A repacked block need not change every payload family. Register narrow proof
// without implicitly approving the same block for the other binary decoders.
const KIND_REVISIONS = {
    SimplePolygon: new Map([
        // All 249 selected payloads are byte-identical to the verified 7.2 patch.
        ['b34ff611aa8594587e5846ea1496cc94c863ee7e25e2d85e9372e7e9b53e7e92', '7.2'],
    ]),
};

function mapClientProfile(sha256, kind, profiles) {
    const revision = KIND_REVISIONS[kind]?.get(sha256) || BLOCK_REVISIONS.get(sha256);
    assert(revision, `Unsupported ${kind} client block SHA-256: ${sha256 ?? 'missing'}; verify the decoder before registering it`);
    const profile = profiles[revision];
    assert(profile, `No ${kind} decoder verified for client ${revision}`);
    return profile;
}

// Verified independently in both 7.2 WorldArea and SimplePolygon. Their
// enclosing layouts and count encodings need not be the same.
function decodeVector72(byte, word, float, kind) {
    const fields = byte();
    assert(fields === 0xda || fields === 0xba, `Unsupported ${kind} vector`);
    const z = float(word() ^ 0xf5636099);
    const y = fields === 0xda ? float((word() - 0x01fc97c8) ^ 0x5e4901a6) : undefined;
    const x = float(word() - 0x0278a78d);
    return y === undefined ? { x, z } : { x, y, z };
}

module.exports = { mapClientProfile, decodeVector72 };
