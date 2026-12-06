const fs = require('node:fs');
const path = require('node:path');
const childProcess = require('node:child_process');
const { cacheDirectory, digest, readPointer, canRebuild, atomicJSON, openSnapshot, captureDirectory, putJSON, publish } = require('./storage');
const { releases } = require('../versions/releases');
const { method: recordVersionMethod } = require('../versions/record-history');
const { collectCachedHistory } = require('../versions/history-cache');
const { select } = require('./registry');
const { fileHash } = require('./file-hash');
const { sourceDirectory } = require('../runtime-paths');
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
    return digest(JSON.stringify(paths.map(file => [path.relative(project, file).replaceAll('\\', '/'), fileHash(file)])));
}
function sourceState(sourceRoot) {
    if (path.relative(fs.realpathSync.native(git(sourceRoot, ['rev-parse', '--show-toplevel']).trim()), fs.realpathSync.native(sourceRoot)) !== '') throw new Error('sourceRoot must be the root of the game-data Git repository');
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
            env: { ...process.env, GENSHIN_DATA_CACHE: config.cacheRoot, GENSHIN_DATA_RUNTIME_CONFIG: JSON.stringify(config) },
        });
        if (log) for (const stream of [child.stdout, child.stderr].filter(Boolean)) {
            require('node:readline').createInterface({ input: stream, crlfDelay: Infinity }).on('line', log);
        }
        child.on('error', reject);
        child.on('close', code => code === 0 ? resolve() : reject(new Error(`Extraction failed (${code}); previous snapshot retained`)));
    });
}
function priorSnapshot(root) {
    if (!fs.statSync(path.join(root, 'current.json'), { throwIfNoEntry: false })) return undefined;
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
    if (!fs.statSync(sourceRoot, { throwIfNoEntry: false })?.isDirectory())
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
    catch (cause) { if (cause.code === 'EEXIST') throw new Error(`Cache preparation is locked: ${lock}`, { cause }); throw cause; }
    let stage;
    try {
        progress('Checking committed source and extractor code...');
        const source = sourceState(sourceRoot), code = codeHash();
        const extractKey = digest(JSON.stringify({ ...selection, code, sourceTree: source.tree }));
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
        const plan = { dataset: 'source-tables-v1', key, extractKey, historyId, history, versionMethod: snapshots ? recordVersionMethod : 'disabled', source, ...selection };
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
        if (!options.force && fs.statSync(cached, { throwIfNoEntry: false })) {
            let snapshot;
            try {
                snapshot = openSnapshot({ cacheRoot: root, snapshotId: readPointer(cached) });
                progress(`Verifying cached snapshot ${snapshot.snapshotId}...`);
                snapshot.verify();
            } catch (error) {
                if (!canRebuild(error)) throw error;
                damaged = true;
                progress(`Rebuilding damaged export cache: ${error.message}`);
            }
            if (!damaged) {
                atomicJSON(path.join(root, 'current.json'), { snapshotId: snapshot.snapshotId });
                progress(`Reusing verified snapshot ${snapshot.snapshotId}`);
                return snapshot;
            }
        }
        let previous;
        try { previous = priorSnapshot(root); }
        catch (error) {
            if (!canRebuild(error)) throw error;
            progress(`Cannot reuse previous snapshot: ${error.message}`);
        }
        const previousPlan = previous?.manifest().plan;
        // Resource-enriched snapshots deliberately change plan.key while retaining
        // their extraction ancestry. Their extra records are not outputs of this
        // ordinary extraction plan and must never be reused as its source bodies.
        const sameExtraction = !options.force && !damaged && previousPlan?.extractKey === extractKey
            && previousPlan.key === extractionPlanKey(previousPlan);
        if (sameExtraction) {
            progress('Verifying reusable extraction before updating record history...');
            try { previous.verify(); }
            catch (error) {
                if (!canRebuild(error)) throw error;
                damaged = true;
                progress(`Rebuilding damaged export cache: ${error.message}`);
            }
        }
        if (sameExtraction && !damaged) {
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
        await runExtractor({ GenshinData_folder: sourceRoot, cacheRoot: root,
            genshin_output_folder: path.join(stage, 'data'), genshin_export_folder: path.join(stage, 'export'),
            cache_selection: selection }, options.log);
        progress('Rechecking inputs before publishing the extracted snapshot...');
        const after = sourceState(sourceRoot);
        if (after.head !== source.head || after.tree !== source.tree || codeHash() !== code)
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
