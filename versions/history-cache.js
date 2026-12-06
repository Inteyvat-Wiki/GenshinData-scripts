const fs = require('node:fs');
const path = require('node:path');
const { atomicJSON, digest, readJSON, InvalidCacheData, canRebuild } = require('../cache/storage');
const { parserCode } = require('../cache/parser-code');
const { method, listTargets, collectIdentityHistory, mapOutputs } = require('./record-history');

function historyCode() {
    // Include every implementation dependency of the history calculation, but
    // not unrelated extraction/rendering code or the package installation path.
    return parserCode([__filename, require.resolve('./record-history'), require.resolve('./record-schema'),
        require.resolve('./record-starts'), require.resolve('./releases'), require.resolve('../extract/artifact-readable')]);
}

function historyKey(snapshots, identities, code = historyCode()) {
    const targets = [...identities].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
    return digest(JSON.stringify({ schema: 1, method, code, snapshots: snapshots.map(({ commit, version }) => ({ commit, version })), targets }));
}

function readVersions(file, key, identities, snapshots) {
    const cache = readJSON(file);
    if (cache?.schema !== 1 || cache.key !== key || !Array.isArray(cache.values)
        || !cache.values.every(row => Array.isArray(row) && row.length === 2 && typeof row[0] === 'string')
        || digest(JSON.stringify(cache.values)) !== cache.checksum) throw new InvalidCacheData('Invalid history cache checksum or identity');
    const versions = new Map(cache.values), labels = new Set(snapshots.map(({ version }) => version));
    if (versions.size !== cache.values.length || versions.size !== identities.size) throw new InvalidCacheData('Incomplete history cache');
    for (const identity of identities.keys()) {
        const value = versions.get(identity);
        if (!value || Object.keys(value).sort().join(',') !== 'introducedVersion,updatedVersion'
            || ![value.introducedVersion, value.updatedVersion].every(version => version === null || labels.has(version)))
            throw new InvalidCacheData('Invalid history cache version');
    }
    return versions;
}

function collectCachedHistory(root, snapshots, records, { cacheRoot, force = false, log = () => {} }) {
    const { identities, outputs } = listTargets(records);
    const key = historyKey(snapshots, identities), file = path.join(cacheRoot, 'history', `${key}.json`);
    if (!force && fs.statSync(file, { throwIfNoEntry: false })) {
        let versions;
        try { versions = readVersions(file, key, identities, snapshots); }
        catch (error) {
            if (!canRebuild(error)) throw error;
            log(`Rebuilding damaged source record history: ${error.message}`);
        }
        if (versions) {
            log(`Reusing source record history: ${identities.size} identities, ${snapshots.length} snapshots`);
            return mapOutputs(outputs, versions);
        }
    }
    const observed = collectIdentityHistory(root, snapshots, identities, log);
    // Persist unknown identities too, so missing cache entries cannot be mistaken
    // for an intentional unknown version. Derived output names are never cached.
    const values = [...identities.keys()].sort().map(identity => [identity,
        observed.get(identity) ?? { introducedVersion: null, updatedVersion: null }]);
    atomicJSON(file, { schema: 1, key, checksum: digest(JSON.stringify(values)), values });
    return mapOutputs(outputs, new Map(values));
}

module.exports = { collectCachedHistory, historyCode, historyKey };
