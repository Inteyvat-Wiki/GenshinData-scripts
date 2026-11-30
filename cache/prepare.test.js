const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const child = require('node:child_process');
const { EventEmitter } = require('node:events');
const realSpawn = child.spawn.bind(child);

test('preparation reuses verified snapshots, repairs missing blobs and retains current on failed extraction', async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'genshin-prepare-test-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const source = path.join(root, 'source'); fs.mkdirSync(path.join(source, 'TextMap'), { recursive: true });
    const git = (...args) => child.execFileSync('git', ['-c', `safe.directory=${source.replaceAll('\\', '/')}`, '-c', 'commit.gpgsign=false', '-C', source, ...args], { encoding: 'utf8' });
    git('init', '-q');
    fs.writeFileSync(path.join(source, 'TextMap/TextMapEN.json'), '{}\n');
    git('add', 'TextMap'); git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', '1.4.0');
    let calls = 0, fail = false;
    t.mock.method(child, 'spawn', (command, args, options) => {
        if (command !== process.execPath) return realSpawn(command, args, options);
        calls++;
        const emitter = new EventEmitter();
        queueMicrotask(() => {
            if (fail) { emitter.emit('close', 1); return; }
            const config = JSON.parse(options.env.GENSHIN_DATA_RUNTIME_CONFIG);
            const folder = path.join(config.genshin_output_folder, 'English/misc');
            fs.mkdirSync(folder, { recursive: true });
            fs.writeFileSync(path.join(folder, 'one.json'), JSON.stringify({ id: 1, name: 'One' }));
            emitter.emit('close', 0);
        });
        return emitter;
    });
    const provider = require('./provider');
    const messages = [];
    const options = { sourceRoot: source, cacheRoot: path.join(root, 'cache'), folders: ['misc'], versions: false, log: message => messages.push(message) };
    const first = await provider.prepare(options);
    assert.equal(calls, 1);
    assert(messages.some(message => message === 'Extracting a new snapshot...'));
    assert(messages.some(message => message === 'Rechecking inputs before publishing the extracted snapshot...'));
    messages.length = 0;
    assert.equal((await provider.prepare(options)).snapshotId, first.snapshotId);
    assert.equal(calls, 1);
    assert(messages.includes(`Verifying cached snapshot ${first.snapshotId}...`));
    assert(messages.includes(`Reusing verified snapshot ${first.snapshotId}`));
    assert(!messages.includes('Extracting a new snapshot...'));
    const hash = first.manifest().files['English/misc/one.json'].hash;
    fs.unlinkSync(path.join(options.cacheRoot, 'objects', hash.slice(0, 2), hash + '.json'));
    const repaired = await provider.prepare(options);
    assert.equal(calls, 2);
    assert.equal(repaired.getRecord('English', 'misc', 1).name, 'One');
    fail = true;
    await assert.rejects(provider.prepare({ ...options, force: true }), /Extraction failed/);
    assert.equal(provider.openSnapshot({ cacheRoot: options.cacheRoot }).snapshotId, repaired.snapshotId);
    assert.equal(fs.existsSync(path.join(options.cacheRoot, 'prepare.lock')), false);
    fs.writeFileSync(path.join(source, 'TextMap/TextMapEN.json'), '{"1":"dirty"}\n');
    await assert.rejects(provider.prepare(options), /uncommitted/);
    fs.mkdirSync(path.join(options.cacheRoot, 'prepare.lock'));
    await assert.rejects(provider.prepare(options), /locked/);
    assert.equal(fs.existsSync(path.join(options.cacheRoot, 'prepare.lock')), true);
});

test('pinned history ignores unrelated branches and recalculates versions without extracting unchanged bodies', async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'genshin-history-cache-test-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const source = path.join(root, 'source'); fs.mkdirSync(path.join(source, 'TextMap'), { recursive: true });
    const git = (...args) => child.execFileSync('git', ['-c', `safe.directory=${source.replaceAll('\\', '/')}`, '-c', 'core.autocrlf=false', '-c', 'commit.gpgsign=false', '-C', source, ...args], { encoding: 'utf8' }).trim();
    git('init', '-q');
    fs.mkdirSync(path.join(source, 'ExcelBinOutput'));
    fs.writeFileSync(path.join(source, 'ExcelBinOutput/MaterialExcelConfigData.json'), '[{"id":1,"nameTextMapHash":11}]');
    function commit(version, data) {
        fs.writeFileSync(path.join(source, 'TextMap/TextMapEN.json'), JSON.stringify(data, null, 2) + '\n');
        git('add', 'TextMap', 'ExcelBinOutput'); git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', version);
    }
    commit('1.4.0', { 11: 'One' });
    const branch = git('branch', '--show-current');
    git('switch', '-qc', 'unrelated'); commit('9.0.0', { 11: 'Unrelated' }); git('switch', '-q', branch);
    let calls = 0;
    t.mock.method(child, 'spawn', (command, args, options) => {
        if (command !== process.execPath) return realSpawn(command, args, options);
        calls++;
        const emitter = new EventEmitter();
        queueMicrotask(() => {
            const config = JSON.parse(options.env.GENSHIN_DATA_RUNTIME_CONFIG), output = config.genshin_output_folder;
            for (const [file, data] of Object.entries({ 'English/materials/one.json': { id: 1, name: 'One' } })) {
                fs.mkdirSync(path.dirname(path.join(output, file)), { recursive: true });
                fs.writeFileSync(path.join(output, file), JSON.stringify(data));
            }
            emitter.emit('close', 0);
        });
        return emitter;
    });
    const provider = require('./provider');
    const options = { sourceRoot: source, cacheRoot: path.join(root, 'cache'), folders: ['materials'], log: () => {} };
    const first = await provider.prepare(options);
    assert.deepEqual(first.getRecordVersions('materials', 'one'), { introducedVersion: '1.x', updatedVersion: null });
    commit('1.5.0', { 11: 'A revised name', 12: 'One' });
    commit('1.6.0', { 11: 'One' });
    const second = await provider.prepare(options);
    assert.equal(calls, 1);
    assert.deepEqual(second.getRecordVersions('materials', 'one'), { introducedVersion: '1.x', updatedVersion: '1.6' });
    assert.deepEqual(first.getRecordVersions('materials', 'one'), { introducedVersion: '1.x', updatedVersion: null });
    assert.deepEqual(second.manifest().changes.modified, ['recordVersions/materials.json']);

    const {publish, putJSON, digest} = require('./storage');
    let previous = second;
    const additions = ['mapBaseAddition', 'mapEffects', 'mapSurfaceLabels', 'mapLevelTagSemantics',
        'mapLimitOutlines', 'mapStateSemantics'];
    for (const [index, addition] of additions.entries()) {
        const manifest = previous.manifest();
        const extra = {id: 2, name: 'Added outside ordinary extraction'};
        manifest.files['English/materials/extra.json'] = {hash: putJSON(options.cacheRoot, extra), id: extra.id};
        const plan = {...manifest.plan, [addition]: {parent: previous.snapshotId, resource: 'verified-test-resource'}};
        plan.key = digest(JSON.stringify(plan));
        const enriched = publish(options.cacheRoot, manifest.files, plan, previous);
        const changedHistory = {...options, versionOverrides: {[git('rev-parse', 'HEAD')]: `2.${index}`}};
        previous = await provider.prepare(changedHistory);
        assert.equal(calls, 2 + index * 2, `${addition} must not pollute ordinary preparation`);
        assert.equal(previous.getRecord('English', 'materials', 2), undefined);
        assert.deepEqual(enriched.getRecord('English', 'materials', 2), extra);
        assert.deepEqual(enriched.manifest().plan[addition], plan[addition], 'Pinned provenance is preserved');
        assert.equal((await provider.prepare({...changedHistory, force: true})).snapshotId, previous.snapshotId,
            'Cached and forced preparation must agree');
    }
});
