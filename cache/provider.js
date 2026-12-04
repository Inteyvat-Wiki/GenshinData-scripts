const fs = require('node:fs');
const path = require('node:path');
const childProcess = require('node:child_process');
const { cacheDirectory, digest, readJSON, atomicJSON, openSnapshot, captureDirectory, putJSON, publish } = require('./storage');
const { releases } = require('../versions/releases');
const { method: recordVersionMethod } = require('../versions/record-history');
const { collectCachedHistory } = require('../versions/history-cache');
const { select } = require('./registry');
const { fileHash } = require('./file-hash');
const { sourceDirectory, luaDirectory, resourceCachePath, resourcePaths } = require('../runtime-paths');
const project = path.resolve(__dirname, '..');

// Do not retain full dialogue bodies, stats or image metadata while indexing history.
function versionRecord(folder, key, value) {
    const { id, foodtype, codexId, kind, source } = value;
    return { folder, key, data: { id, foodtype, codexId, kind,
        source: source && { table: source.table, file: source.file, id: source.id } } };
}

function git(root, args) { return childProcess.execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, windowsHide: true }); }
function files(root) {
    return fs.readdirSync(root, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name)).flatMap(entry => {
        const file = path.join(root, entry.name);
        if (entry.isSymbolicLink()) throw new Error(`Symlink in cache input: ${file}`);
        return entry.isDirectory() ? files(file) : entry.isFile() ? [file] : [];
    });
}
function codeHash() {
    const paths = ['extract', 'versions', 'cache'].flatMap(dir => files(path.join(project, dir)))
        .filter(file => file.endsWith('.js') && !file.endsWith('.test.js'));
    paths.push(path.join(project, 'runtime-config.js'), path.join(project, 'runtime-paths.js'));
    // Match the package's resources/*.js boundary, including new resource decoders.
    // Never traverse resource inputs, compiled helpers or extraction caches.
    for (const entry of fs.readdirSync(path.join(project, 'resources'), { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
        if (!entry.name.endsWith('.js') || entry.name.endsWith('.test.js')) continue;
        if (!entry.isFile()) throw new Error(`Invalid resource code input: ${entry.name}`);
        paths.push(path.join(project, 'resources', entry.name));
    }
    return digest(JSON.stringify(paths.map(file => [path.relative(project, file).replaceAll('\\', '/'), fileHash(file)])));
}
function sourceState(sourceRoot) {
    if (path.resolve(git(sourceRoot, ['rev-parse', '--show-toplevel']).trim()) !== sourceRoot) throw new Error('sourceRoot must be the root of the game-data Git repository');
    const inputs = ['ExcelBinOutput', 'BinOutput', 'Readable', 'TextMap'];
    if (git(sourceRoot, ['status', '--porcelain', '--untracked-files=all', '--', ...inputs]).trim())
        throw new Error('Source inputs have uncommitted changes; snapshot preparation requires committed inputs');
    if (git(sourceRoot, ['ls-files', '--others', '--ignored', '--exclude-standard', '--', ...inputs]).trim().split('\n').some(file => /\.(json|txt)$/i.test(file)))
        throw new Error('Source inputs include ignored JSON/text files that are not covered by the Git snapshot');
    const tree = git(sourceRoot, ['ls-tree', '-r', 'HEAD', '--', ...inputs]);
    if (/^120000 /m.test(tree)) throw new Error('Source input symlinks are not supported by snapshot preparation');
    return { head: git(sourceRoot, ['rev-parse', 'HEAD']).trim(), tree: digest(tree) };
}
function runExtractor(config, log) {
    return new Promise((resolve, reject) => {
        const child = childProcess.spawn(process.execPath, [path.join(__dirname, 'extract.js')], {
            cwd: project, windowsHide: true, stdio: ['ignore', log ? 'pipe' : 'inherit', log ? 'pipe' : 'inherit'],
            env: { ...process.env, ...config.resource_caches, GENSHIN_DATA_CACHE: config.cacheRoot, GENSHIN_LUA_PATH: config.Lua_folder || '', GENSHIN_DATA_RUNTIME_CONFIG: JSON.stringify(config) },
        });
        if (log) for (const stream of [child.stdout, child.stderr].filter(Boolean)) {
            require('node:readline').createInterface({ input: stream, crlfDelay: Infinity }).on('line', log);
        }
        child.on('error', reject);
        child.on('close', code => code === 0 ? resolve() : reject(new Error(`Extraction failed (${code}); previous snapshot retained`)));
    });
}
function priorSnapshot(root) {
    if (!fs.existsSync(path.join(root, 'current.json'))) return undefined;
    return openSnapshot({ cacheRoot: root });
}
function extractionPlanKey({ extractKey, historyId, history }) {
    return digest(JSON.stringify({ extractKey, historyId, history }));
}
async function prepare(options = {}) {
    const selection = select(options), root = cacheDirectory(options.cacheRoot);
    const progress = options.log || console.warn;
    const runtime = require('../runtime-config');
    const sourceRoot = sourceDirectory(options.sourceRoot, runtime);
    if (!fs.existsSync(sourceRoot) || !fs.statSync(sourceRoot).isDirectory())
        throw new Error(`sourceRoot directory does not exist: ${sourceRoot}. Set sourceRoot to the game-data Git repository.`);
    const legacy = runtime.GenshinData_folder && path.resolve(runtime.GenshinData_folder) === sourceRoot ? runtime : {};
    const configuredRefs = legacy.textmap_history_refs || (legacy.textmap_history_ref && [].concat(legacy.textmap_history_ref));
    const historyRefs = options.historyRefs || configuredRefs || ['HEAD'];
    if (!Array.isArray(historyRefs) || !historyRefs.length || historyRefs.some(ref => typeof ref !== 'string' || !ref || ref.startsWith('-')))
        throw new Error('historyRefs must be a non-empty ordered list of Git refs');
    const overrides = options.versionOverrides || legacy.textmap_version_overrides || {};
    for (const [ref, version] of Object.entries(overrides)) {
        if (!/^[a-f0-9]{40}$/.test(ref) || typeof version !== 'string' || !/^\d+\.\d+$/.test(version))
            throw new Error('Version overrides must map full commit SHA values to major.minor versions');
    }
    fs.mkdirSync(root, { recursive: true });
    const lock = path.join(root, 'prepare.lock');
    try { fs.mkdirSync(lock); }
    catch (error) { if (error.code === 'EEXIST') throw new Error(`Cache preparation is locked: ${lock}`); throw error; }
    let stage;
    try {
        progress('Checking committed source, extractor code and Lua inputs...');
        const source = sourceState(sourceRoot), code = codeHash();
        const luaRoot = selection.folders.includes('tasksubtitles') ? luaDirectory(options.luaRoot, root, runtime) : undefined;
        if (luaRoot && (!fs.existsSync(luaRoot) || !fs.statSync(luaRoot).isDirectory()))
            throw new Error(`Task subtitles require Lua bytecode at ${luaRoot}. Prepare Lua resources, then pass luaRoot or set GENSHIN_LUA_PATH.`);
        const luaState = () => luaRoot ? files(luaRoot).filter(file => /\.(luac|lua|bin|bytes)$/i.test(file)).map(file => [path.relative(luaRoot, file).replaceAll('\\', '/'), fileHash(file)]) : [];
        const lua = luaState();
        if (luaRoot && !lua.length) throw new Error(`No task Lua bytecode inputs found at ${luaRoot}; pass luaRoot or set GENSHIN_LUA_PATH to a prepared Lua directory.`);
        const resourceCaches = {};
        if (selection.folders.includes('maps')) {
            resourceCaches.MAP_WORLD_AREA_RESOURCE_CACHE = resourceCachePath('worldAreas', options.resourceCaches?.worldAreas, root);
            resourceCaches.MAP_AREA_CONFIG_RESOURCE_CACHE = resourceCachePath('mapAreaConfigs', options.resourceCaches?.mapAreaConfigs, root);
        }
        if (selection.folders.includes('miliastra') && fs.existsSync(path.join(sourceRoot, 'ExcelBinOutput/BeyondCostumeExcelConfigData.json')))
            resourceCaches.MILIASTRA_RESOURCE_CACHE = resourceCachePath('miliastra', options.resourceCaches?.miliastra, root);
        if (selection.folders.includes('misc') && fs.existsSync(path.join(sourceRoot, 'ExcelBinOutput/ProfileFrameExcelConfigData.json')))
            resourceCaches.PROFILE_FRAME_RESOURCE_CACHE = resourceCachePath('profileFrames', options.resourceCaches?.profileFrames, root);
        if (selection.folders.includes('maps') && (options.resourceCaches?.maps || process.env.MAP_RESOURCE_CACHE))
            resourceCaches.MAP_RESOURCE_CACHE = path.resolve(options.resourceCaches?.maps || process.env.MAP_RESOURCE_CACHE);
        if (selection.folders.includes('maps') && (options.resourceCaches?.mapIcons || process.env.MAP_ICON_RESOURCE_CACHE))
            resourceCaches.MAP_ICON_RESOURCE_CACHE = path.resolve(options.resourceCaches?.mapIcons || process.env.MAP_ICON_RESOURCE_CACHE);
        if (selection.folders.includes('maps') && (options.resourceCaches?.mapCrossScenes || process.env.MAP_CROSS_SCENE_RESOURCE_CACHE))
            resourceCaches.MAP_CROSS_SCENE_RESOURCE_CACHE = resourceCachePath('mapCrossScenes', options.resourceCaches?.mapCrossScenes, root);
        if (selection.folders.includes('maps') && (options.resourceCaches?.mapBase || process.env.MAP_BASE_RESOURCE_CACHE))
            resourceCaches.MAP_BASE_RESOURCE_CACHE = path.resolve(options.resourceCaches?.mapBase || process.env.MAP_BASE_RESOURCE_CACHE);
        if (selection.folders.includes('maps') && (options.resourceCaches?.mapFog || process.env.MAP_FOG_RESOURCE_CACHE))
            resourceCaches.MAP_FOG_RESOURCE_CACHE = path.resolve(options.resourceCaches?.mapFog || process.env.MAP_FOG_RESOURCE_CACHE);
        if (selection.folders.includes('maps') && (options.resourceCaches?.mapEffects || process.env.MAP_EFFECT_RESOURCE_CACHE))
            resourceCaches.MAP_EFFECT_RESOURCE_CACHE = resourceCachePath('mapEffects', options.resourceCaches?.mapEffects, root);
        if (selection.folders.includes('maps') && (options.resourceCaches?.mapLimitOutlines || process.env.MAP_LIMIT_OUTLINE_RESOURCE_CACHE))
            resourceCaches.MAP_LIMIT_OUTLINE_RESOURCE_CACHE = resourceCachePath('mapLimitOutlines', options.resourceCaches?.mapLimitOutlines, root);
        if (selection.folders.includes('maps') && (options.resourceCaches?.levelTags || process.env.MAP_LEVEL_TAG_RESOURCE_CACHE))
            resourceCaches.MAP_LEVEL_TAG_RESOURCE_CACHE = path.resolve(options.resourceCaches?.levelTags || process.env.MAP_LEVEL_TAG_RESOURCE_CACHE);
        for (const [name, [env]] of Object.entries(resourcePaths)) {
            const file = resourceCaches[env];
            if (file && (!fs.existsSync(file) || !fs.statSync(file).isFile()))
                throw new Error(`Missing resourceCaches.${name}: ${file}. Prepare it via @inteyvat-wiki/genshin-data-scripts/resources, then pass resourceCaches.${name} or set ${env}.`);
        }
        progress('Verifying prepared resource caches and input hashes...');
        if (selection.folders.includes('maps')) {
            require('../resources/world-areas').readResourceCache(resourceCaches.MAP_WORLD_AREA_RESOURCE_CACHE);
            require('../resources/map-area-configs').readResourceCache(resourceCaches.MAP_AREA_CONFIG_RESOURCE_CACHE);
        }
        const regionIntroImages = selection.folders.includes('regionintros') ? require('../resources/region-intro-images').imageFiles() : [];
        const resourceState = () => [
            ...Object.entries(resourceCaches).map(([name, file]) => {
                const cache = readJSON(file);
                for (const input of cache.inputs || []) if (fileHash(input.file) !== input.sha256) throw new Error(`Stale resource lookup input: ${input.file}`);
                return [name, fileHash(file)];
            }),
            ...regionIntroImages.map(file => [path.relative(project, file).replaceAll('\\', '/'), fileHash(file)]),
        ];
        const resources = resourceState();
        const extractKey = digest(JSON.stringify({ ...selection, code, sourceTree: source.tree, lua, resources }));
        let snapshots, historyId = null;
        let history;
        if (options.versions !== false) {
            const resolvedRefs = historyRefs.map(ref => git(sourceRoot, ['rev-parse', '--verify', `${ref}^{commit}`]).trim());
            if (!resolvedRefs.includes(source.head)) resolvedRefs.push(source.head);
            snapshots = releases(sourceRoot, resolvedRefs, overrides, options.log || console.warn);
            if (!snapshots.length) (options.log || console.warn)('No labelled source snapshots; record versions will be unknown.');
            historyId = digest(JSON.stringify(snapshots));
            history = { refs: resolvedRefs, snapshots: snapshots.length, firstVersion: snapshots[0]?.version, lastVersion: snapshots.at(-1)?.version };
        }
        const key = extractionPlanKey({ extractKey, historyId, history });
        const plan = { key, extractKey, historyId, history, versionMethod: snapshots ? recordVersionMethod : 'disabled', source, ...selection };
        const augment = (files, records) => {
            // Re-indexing a pinned extraction must not carry its prior history
            // or expose the retired text-count heuristic as a version.
            for (const key of Object.keys(files)) if (/^(recordVersions|version|dependencies)\//.test(key)) delete files[key];
            if (!snapshots) return;
            const annotations = collectCachedHistory(sourceRoot, snapshots, records,
                { cacheRoot: root, force: options.force, log: options.log || console.log });
            for (const [folder, versions] of Object.entries(annotations))
                files[`recordVersions/${folder}.json`] = { hash: putJSON(root, versions) };
        };
        const cached = path.join(root, 'plans', `${key}.json`);
        let damaged = false;
        if (!options.force && fs.existsSync(cached)) {
            try {
                const snapshot = openSnapshot({ cacheRoot: root, snapshotId: readJSON(cached).snapshotId });
                progress(`Verifying cached snapshot ${snapshot.snapshotId}...`);
                snapshot.verify();
                atomicJSON(path.join(root, 'current.json'), { snapshotId: snapshot.snapshotId });
                progress(`Reusing verified snapshot ${snapshot.snapshotId}`);
                return snapshot;
            } catch (error) { damaged = true; (options.log || console.warn)(`Rebuilding damaged export cache: ${error.message}`); }
        }
        let previous;
        try { previous = priorSnapshot(root); }
        catch (error) { (options.log || console.warn)(`Cannot reuse previous snapshot: ${error.message}`); }
        const previousPlan = previous?.manifest().plan;
        // Resource-enriched snapshots deliberately change plan.key while retaining
        // their extraction ancestry. Their extra records are not outputs of this
        // ordinary extraction plan and must never be reused as its source bodies.
        if (!options.force && !damaged && previousPlan?.extractKey === extractKey
            && previousPlan.key === extractionPlanKey(previousPlan)) {
            progress('Verifying reusable extraction before updating record history...');
            previous.verify();
            const files = previous.manifest().files;
            function* records() {
                for (const { folder, language } of previous.catalog()) {
                    if (!['English', 'ChineseSimplified'].includes(language)) continue;
                    for (const { key, data } of previous.entries(language, folder)) yield versionRecord(folder, key, data);
                }
            }
            augment(files, records());
            return publish(root, files, plan, previous);
        }
        const stagingRoot = path.join(root, 'staging');
        fs.mkdirSync(stagingRoot, { recursive: true });
        stage = fs.mkdtempSync(path.join(stagingRoot, 'build-'));
        progress('Extracting a new snapshot...');
        await runExtractor({ GenshinData_folder: sourceRoot, Lua_folder: luaRoot, cacheRoot: root,
            genshin_output_folder: path.join(stage, 'data'), genshin_export_folder: path.join(stage, 'export'),
            resource_caches: resourceCaches,
            cache_selection: selection }, options.log);
        progress('Rechecking inputs before publishing the extracted snapshot...');
        const after = sourceState(sourceRoot);
        if (after.head !== source.head || after.tree !== source.tree || codeHash() !== code || JSON.stringify(luaState()) !== JSON.stringify(lua) || JSON.stringify(resourceState()) !== JSON.stringify(resources))
            throw new Error('Inputs changed during extraction; previous snapshot retained');
        const records = [];
        progress('Capturing and validating snapshot records...');
        return captureDirectory(root, path.join(stage, 'data'), plan, previous, {
            onRecord: snapshots && ((file, data) => {
                const match = /^(English|ChineseSimplified)\/([^/]+)\/([^/]+)\.json$/.exec(file);
                if (match) records.push(versionRecord(match[2], match[3], data));
            }),
            augment: files => augment(files, records),
        });
    } finally {
        // Only delete the unique work directory created by this invocation.
        if (stage && path.dirname(stage) === path.join(root, 'staging')) fs.rmSync(stage, { recursive: true, force: true });
        fs.rmdirSync(lock);
    }
}
module.exports = { prepare, openSnapshot, cacheDirectory };
