const crypto = require('node:crypto');
const path = require('node:path');
const { git, compareVersions } = require('./releases');
const { firstContentVersion } = require('./record-starts');
const { target, sourceTables, indexTable, tablePath, identityKey, provenance, get, idString } = require('./record-schema');

const method = 'source-id-and-observed-text-v2';
const documentTable = 'DocumentExcelConfigData', localizationTable = 'LocalizationExcelConfigData';
const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');
const normalize = value => value.replaceAll('\r\n', '\n').replace(/^\uFEFF/, '');
const readJson = buffer => JSON.parse(normalize(buffer.toString('utf8')));
const encoding = { encoding: 'utf8' };
const emptyVersion = () => ({ introducedVersion: null, updatedVersion: null });

function tree(root, commit, paths) {
    const output = git(root, ['ls-tree', '-r', '-z', commit, '--', ...paths], encoding);
    const entries = new Map();
    for (const line of output.split('\0').filter(Boolean)) {
        const tab = line.indexOf('\t');
        const [, kind, blob] = line.slice(0, tab).split(' ');
        if (kind === 'blob') entries.set(line.slice(tab + 1), blob);
    }
    return entries;
}

// Git can return many small documents in a single subprocess. Delimit by
// Git's byte count so newlines and multibyte text cannot split a record.
function blobs(root, keys) {
    const unique = [...new Set(keys)], result = new Map();
    for (let start = 0; start < unique.length; start += 128) {
        const list = unique.slice(start, start + 128);
        const output = git(root, ['cat-file', '--batch'], { input: list.join('\n') + '\n' });
        let offset = 0;
        for (const expected of list) {
            const end = output.indexOf(10, offset);
            const [hash, kind, sizeString] = output.toString('ascii', offset, end).split(' ');
            const size = Number(sizeString), next = end + 1 + size;
            if (end < 0 || hash !== expected || kind !== 'blob' || !Number.isSafeInteger(size) || size < 0 || output[next] !== 10)
                throw new Error(`Invalid historical Git blob: ${expected}`);
            result.set(hash, output.subarray(end + 1, next));
            offset = next + 1;
        }
    }
    return result;
}

function textMapFiles(files, language) {
    const matches = [...files].flatMap(([file, blob]) => {
        const match = /^TextMap\/Text(Map)?(_Medium)?(CHS|EN)(?:_(\d+))?\.json$/.exec(file);
        if (match?.[3] !== language) return [];
        return [{ file, blob, modern: Boolean(match[1]), order: (match[2] ? 100 : 0) + (match[4] === undefined ? 0 : Number(match[4]) + 1) }];
    });
    const modern = matches.some(value => value.modern);
    return matches.filter(value => !modern || value.modern).sort((a, b) => a.order - b.order || a.file.localeCompare(b.file));
}

function documentColumn(index) {
    // Both representations are observed on Document 100110. Require a
    // unique witness, as another array on the same row may be unrelated.
    const row = index?.get('100110');
    if (!row) return undefined;
    const candidates = [...row].filter(([, value]) => idString(value) === '200001'
        || Array.isArray(value) && value.length === 1 && idString(value[0]) === '200001');
    return candidates.length === 1 ? candidates[0][0] : undefined;
}

function documentBlobs(row, column, localization, files, language) {
    if (!column || !localization) return undefined;
    const raw = get(row, column), values = Array.isArray(raw) ? raw : [raw];
    if (!values.length) return undefined;
    const result = [];
    for (const value of values) {
        const record = localization.get(idString(value));
        if (!record) return undefined;
        const names = [...new Set([...record.values()].filter(text => typeof text === 'string')
            .map(text => text.replaceAll('\\', '/')).filter(text => text.includes(`/Readable/${language}/`))
            .map(text => `${path.posix.basename(text).replace(/\.txt$/i, '')}.txt`))];
        if (names.length !== 1) return undefined;
        const blob = files.get(`Readable/${language}/${names[0]}`);
        if (!blob) return undefined;
        result.push(blob);
    }
    return result;
}

function compareRecords(prior, current) {
    if (!prior || !current) return false;
    for (const [field, value] of current) if (prior.has(field) && prior.get(field) !== value) return true;
    return false;
}

function listTargets(records) {
    const identities = new Map(), outputs = new Map();
    for (const { folder, key, data } of records) {
        const value = target(folder, data);
        const identity = value && identityKey(value);
        if (value) identities.set(identity, value);
        if (!outputs.has(folder)) outputs.set(folder, new Map());
        const keys = outputs.get(folder);
        // Languages must agree on source identity. Never trust a translated
        // filename collision to connect two different source rows.
        if (!keys.has(key)) keys.set(key, identity);
        else if (keys.get(key) !== identity) keys.set(key, undefined);
    }
    return { identities, outputs };
}

function collectIdentityHistory(root, snapshots, identities, log = () => {}) {
    const contentStarts = new Map([...identities].flatMap(([identity, descriptor]) => {
        const start = firstContentVersion(descriptor);
        return start === undefined ? [] : [[identity, start]];
    }));
    const versions = new Map(), previous = new Map(), tableCache = new Map(), documents = new Map();
    const textCache = new Map();
    const tables = sourceTables([...identities.values()]);
    const paths = ['TextMap', ...new Set(tables.map(table => {
        const file = tablePath(table);
        return file.startsWith('BinOutput/') ? 'BinOutput/Scene/Point' : file;
    }))];
    if (tables.includes(documentTable) || tables.includes('ReliquarySetExcelConfigData')) paths.push('Readable/CHS', 'Readable/EN');
    for (const [offset, { commit, version }] of (identities.size ? snapshots : []).entries()) {
        const files = tree(root, commit, paths);
        const indexes = new Map(), pendingTables = [];
        for (const table of tables) {
            const blob = files.get(tablePath(table));
            if (!blob) continue;
            const cached = tableCache.get(table);
            if (cached?.blob === blob) indexes.set(table, cached.index);
            else pendingTables.push([table, blob]);
        }
        for (let i = 0; i < pendingTables.length; i += 8) {
            const batch = pendingTables.slice(i, i + 8), data = blobs(root, batch.map(([, blob]) => blob));
            for (const [table, blob] of batch) {
                let rows;
                try { rows = readJson(data.get(blob)); }
                catch { log(`Unrecognized historical JSON: ${version}/${table}; leaving its history unknown for this snapshot.`); }
                const index = indexTable(table, rows);
                tableCache.set(table, { blob, index });
                if (index) indexes.set(table, index);
            }
        }
        const docKey = documentColumn(indexes.get(documentTable));
        const known = new Map(), wantedHashes = new Set(), wantedBodies = new Set();
        for (const [identity, descriptor] of identities) {
            const start = contentStarts.get(identity);
            if (start && compareVersions(version, start) < 0) { previous.delete(identity); continue; }
            const result = provenance(descriptor, indexes);
            if (!result) { previous.delete(identity); continue; }
            if (!versions.has(identity)) versions.set(identity, { introducedVersion: version, updatedVersion: null });
            const bodies = new Map();
            for (const [field, row] of result.documents) for (const language of ['CHS', 'EN']) {
                const pages = documentBlobs(row, docKey, indexes.get(localizationTable), files, language);
                if (pages) {
                    bodies.set(`${field}:${language}`, pages);
                    for (const blob of pages) if (!documents.has(blob)) wantedBodies.add(blob);
                }
            }
            for (const [field, file] of result.readables) {
                const blob = files.get(file);
                if (!blob) continue;
                bodies.set(field, [blob]);
                if (!documents.has(blob)) wantedBodies.add(blob);
            }
            for (const hash of result.text.values()) if (hash !== '0') wantedHashes.add(hash);
            known.set(identity, { text: result.text, bodies });
        }
        const list = [...wantedBodies];
        for (let start = 0; start < list.length; start += 128)
            for (const [hash, buffer] of blobs(root, list.slice(start, start + 128)))
                documents.set(hash, sha256(normalize(buffer.toString('utf8')).trim()));
        const languages = new Map();
        for (const language of ['CHS', 'EN']) {
            const maps = textMapFiles(files, language), signature = maps.map(({blob}) => blob).join(',');
            const cached = textCache.get(language);
            const entry = cached?.signature === signature ? cached : { signature, values: new Map(), lookedUp: new Set() };
            const missing = [...wantedHashes].filter(hash => !entry.lookedUp.has(hash));
            if (missing.length) for (const { blob } of maps) {
                let map;
                try { map = readJson(blobs(root, [blob]).get(blob)); }
                catch {
                    log(`Unrecognized ${language} TextMap at ${version}; its text is not evidence for this snapshot.`);
                    entry.values.clear(); entry.lookedUp.clear(); break;
                }
                for (const hash of missing) if (typeof map?.[hash] === 'string') entry.values.set(hash, normalize(map[hash]));
            }
            for (const hash of missing) entry.lookedUp.add(hash);
            textCache.set(language, entry);
            languages.set(language, entry.values);
        }
        for (const [identity, { text, bodies }] of known) {
            const current = new Map();
            for (const [field, hash] of text) for (const [language, values] of languages) {
                if (hash === '0') current.set(`${field}:${language}`, '');
                else if (values.has(hash)) current.set(`${field}:${language}`, values.get(hash));
            }
            for (const [field, pages] of bodies) current.set(field, JSON.stringify(pages.map(blob => documents.get(blob))));
            if (compareRecords(previous.get(identity), current)) versions.get(identity).updatedVersion = version;
            previous.set(identity, current);
        }
        if (offset === 0 || (offset + 1) % 10 === 0 || offset + 1 === snapshots.length)
            log(`Source record history: ${offset + 1}/${snapshots.length} (${version})`);
    }
    return versions;
}

function mapOutputs(outputs, versions) {
    return Object.fromEntries([...outputs].map(([folder, keys]) => [folder,
        Object.fromEntries([...keys].map(([key, identity]) => [key, versions.get(identity) ?? emptyVersion()]))]));
}

function collectHistory(root, snapshots, records, log = () => {}) {
    const { identities, outputs } = listTargets(records);
    return mapOutputs(outputs, collectIdentityHistory(root, snapshots, identities, log));
}

module.exports = { method, collectHistory, collectIdentityHistory, mapOutputs, compareRecords, documentColumn, documentBlobs, listTargets, textMapFiles };
