const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { parseSource } = require('../extract/maps/source');
const maps = require('../extract/maps/schema');
const archives = require('../extract/archives/fields');
const misc = require('../extract/misc/schema');
const { resolveGraeaeFields } = require('../extract/misc/graeae-schema');

function runGit(root, args) {
    return execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', windowsHide: true,
        timeout: 30000, maxBuffer: 128 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } });
}

// Read committed objects directly: never checkout, create a worktree, extract
// game files, mutate a cache, or invoke any resource tool.
function createGitSource(root, ref, git = runGit) {
    if (typeof root !== 'string' || !root) throw new Error('check-source requires --source PATH');
    if (typeof ref !== 'string' || !ref || ref.startsWith('-') || /[\r\n\0]/.test(ref)) throw new Error('Invalid source reference');
    const sourceRoot = path.resolve(root);
    const commit = git(sourceRoot, ['rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`]).trim();
    if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(commit)) throw new Error('Invalid source commit');
    const cache = new Map();
    function read(file) {
        if (!/^(ExcelBinOutput|BinOutput)\/[A-Za-z0-9_./-]+\.json$/.test(file)
            || file.split('/').some(part => !part || part === '.' || part === '..')) throw new Error('Invalid source JSON path');
        if (!cache.has(file)) {
            let json;
            try { json = git(sourceRoot, ['show', `${commit}:${file}`]); }
            catch (cause) { throw new Error(`Cannot read committed source file: ${file}`, { cause }); }
            cache.set(file, parseSource(json));
        }
        return cache.get(file);
    }
    return { commit, read,
        excel: name => {
            const rows = read(`ExcelBinOutput/${name}.json`);
            if (!Array.isArray(rows) || !rows.length) throw new Error(`Missing or empty calibration table: ${name}`);
            return rows;
        },
        bin: file => read(`BinOutput/${file.endsWith('.json') ? file : `${file}.json`}`),
        filesRead: () => cache.size,
    };
}

function calibrationChecks(source) {
    return {
        'map.world-area': () => maps.worldAreaFields(source.excel('WorldAreaConfigData')),
        'map.groups': () => maps.groupFields(source.excel('MapLayerGroupExcelConfigData')),
        'map.floors': () => maps.floorFields(source.excel('MapLayerFloorExcelConfigData')),
        'map.layers': () => maps.layerFields(source.excel('MapLayerExcelConfigData')),
        'map.points': () => maps.pointFields(source),
        'map.point-classes': () => Object.fromEntries(Object.entries(maps.pointClasses(source)).map(([key, value]) => [value, key])),
        'map.quests': () => maps.questFields(source),
        'map.regions': () => maps.regionFields(source),
        'map.npc-conditions': () => maps.npcConditionFields(source),
        'archive.miliastra': () => archives.resolveMiliastraFields(source.excel),
        'archive.tcg-portraits': () => ({ portrait: archives.resolveTcgPortraitField(source.excel('GCGTalkDetailIconExcelConfigData')) }),
        'archive.furniture-layout': () => ({ components: archives.resolveSereniteaLayoutField(source.bin) }),
        'archive.furniture-order': () => ({ order: archives.resolveFurnitureTypeOrderField(source.excel('HomeWorldFurnitureTypeExcelConfigData')) }),
        'misc.material-sources': () => misc.resolveMaterialSourceFields(source.excel('MaterialSourceDataExcelConfigData')),
        'misc.profile-pictures': () => misc.resolveProfilePictureFields(source.excel('ProfilePictureExcelConfigData')),
        'misc.local-legends': () => misc.resolveLocalLegendFields(source.excel('LocalLegendExcelConfigData')),
        'misc.loading-situations': () => misc.resolveLoadingSituationFields(source.excel('LoadingSituationExcelConfigData')),
        ...Object.fromEntries(['Topic', 'Message', 'Option', 'Character'].map(kind => [
            `misc.graeae-${kind.toLowerCase()}`,
            () => resolveGraeaeFields(kind, source.excel(`TpsGlassesChat${kind}ExcelConfigData`)),
        ])),
    };
}

function flattenFields(value, prefix = '', output = {}) {
    for (const [key, field] of Object.entries(value)) {
        const label = prefix ? `${prefix}.${key}` : key;
        if (field && typeof field === 'object') flattenFields(field, label, output);
        else if (typeof field === 'string') output[label] = field;
        else throw new Error(`Invalid resolved field: ${label}`);
    }
    return output;
}

function checkSourceCompatibility(options, dependencies = {}) {
    const refs = options.historyRefs || ['HEAD'];
    if (!Array.isArray(refs) || !refs.length || refs.length > 32) throw new Error('check-source requires 1–32 references');
    const results = [];
    const baseline = new Map();
    for (const ref of refs) {
        const source = createGitSource(options.sourceRoot, ref, dependencies.git);
        const checks = [];
        for (const [name, check] of Object.entries((dependencies.checks || calibrationChecks)(source))) {
            try {
                const fields = flattenFields(check());
                if (!Object.keys(fields).length) throw new Error('No calibration fields resolved');
                const before = baseline.get(name);
                const renamed = before ? Object.keys(fields).filter(key => before[key] !== fields[key]) : [];
                if (!before) baseline.set(name, fields);
                checks.push({ name, passed: true, fields, renamed });
            } catch (error) {
                checks.push({ name, passed: false, error: error.message });
            }
        }
        results.push({ ref, commit: source.commit, passed: checks.every(check => check.passed), filesRead: source.filesRead(), checks });
    }
    return { scope: 'source-field-calibration', passed: results.every(result => result.passed),
        fullExportVerified: false, resourceCompatibilityVerified: false, writes: 0, results };
}

module.exports = { createGitSource, checkSourceCompatibility };
