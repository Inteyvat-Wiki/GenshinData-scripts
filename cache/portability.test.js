const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const child = require('node:child_process');

const project = path.resolve(__dirname, '..');
function fixture(t) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'genshin-portable-test-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    return root;
}
function env(extra = {}) {
    const values = { ...process.env };
    for (const key of Object.keys(values)) if (/^(GENSHIN_|MAP_.*RESOURCE_CACHE$|MILIASTRA_RESOURCE_CACHE$|PROFILE_FRAME_RESOURCE_CACHE$)/.test(key)) delete values[key];
    return { ...values, ...extra };
}
function run(script, extra = {}) {
    return child.execFileSync(process.execPath, ['-e', script], { cwd: project, encoding: 'utf8', env: env(extra), windowsHide: true });
}

test('public imports are read-only and never discover package-local config or resource inputs', () => {
    run(`const fs = require('node:fs'), assert = require('node:assert/strict');
        const original = fs.readFileSync;
        fs.readFileSync = function(file, ...args) {
            const value = String(file).replaceAll('\\\\', '/');
            if (/\\/config(?:\\.(?:example|local))?\\.json$|\\/\\.cache\\//.test(value)) throw new Error('Implicit input read: ' + value);
            return original.call(this, file, ...args);
        };
        for (const name of ['mkdirSync', 'writeFileSync', 'renameSync']) fs[name] = () => { throw new Error('Write on import'); };
        const api = require('@inteyvat-wiki/genshin-data-scripts');
        assert.equal(api.resources, undefined);
        assert.throws(() => require('@inteyvat-wiki/genshin-data-scripts/resources'), {code:'ERR_PACKAGE_PATH_NOT_EXPORTED'});
        assert(!require('./package.json').dependencies['@inteyvat-wiki/resource-tools']);
        assert(!Object.keys(require.cache).some(file => file.includes('resource-tools')));`);
});

test('no sourceRoot fails before creating cache; explicit env and legacy config stay opt-in', t => {
    const root = fixture(t), cache = path.join(root, 'cache');
    run(`const assert = require('node:assert/strict');
        require('./index').prepare({ folders: ['misc'], versions: false, cacheRoot: ${JSON.stringify(cache)} })
            .then(() => { throw new Error('Expected missing source'); }, error => assert.match(error.message, /sourceRoot is required/));`);
    assert.equal(fs.existsSync(cache), false);
    const config = path.join(root, 'legacy.json');
    fs.writeFileSync(config, JSON.stringify({ GenshinData_folder: root, textmap_history_refs: ['older', 'HEAD'] }));
    const check = `const paths = require('./runtime-paths'), config = require('./runtime-config');
        console.log(JSON.stringify({ source: paths.sourceDirectory(), refs: config.textmap_history_refs }));`;
    const legacy = JSON.parse(run(check, { GENSHIN_DATA_CONFIG: config }));
    assert.equal(legacy.source, root);
    assert.deepEqual(legacy.refs, ['older', 'HEAD']);
    const explicit = JSON.parse(run(check, { GENSHIN_DATA_CONFIG: config, GENSHIN_DATA_SOURCE: path.join(root, 'other') }));
    assert.equal(explicit.source, path.join(root, 'other'));
});

test('the base cache root is independent of consumer resource settings', t => {
    const root = fixture(t);
    assert.equal(run(`console.log(require('./index').cacheDirectory())`, {GENSHIN_DATA_CACHE: root, GENSHIN_LUA_PATH: 'unused'}).trim(), root);
    assert.deepEqual(fs.readdirSync(root), []);
});

test('legacy example paths resolve from the explicit configuration file', t => {
    const root = fixture(t);
    const file = path.join(root, 'config.local.json');
    fs.copyFileSync(path.join(project, 'config.example.json'), file);
    const config = JSON.parse(run("console.log(JSON.stringify(require('./runtime-config')))", {GENSHIN_DATA_CONFIG: file}));
    assert.equal(config.GenshinData_folder, path.resolve(root, '../game-data'));
    assert.equal(config.genshin_export_folder, path.join(root, 'export'));
    assert.equal(config.genshin_output_folder, path.join(root, 'legacy-data'));
    assert.equal(config.vo_file, path.join(root, 'voice', 'db-vo.txt'));
    assert.equal(config.AudioAssets_folder, path.resolve(root, '../game-assets/StreamingAssets/AudioAssets'));
    assert.deepEqual(config.textmap_history_refs, ['HEAD']);
    const overridden = JSON.parse(run("console.log(JSON.stringify(require('./runtime-config')))", {
        GENSHIN_DATA_CONFIG: file,
        GENSHIN_DATA_RUNTIME_CONFIG: JSON.stringify({GenshinData_folder: 'runtime-override'}),
    }));
    assert.equal(overridden.GenshinData_folder, 'runtime-override');
});

test('legacy voice list scans the explicitly selected source', t => {
    const root = fixture(t);
    const items = path.join(root, 'BinOutput', 'Voice', 'Items');
    fs.mkdirSync(items, {recursive: true});
    fs.writeFileSync(path.join(items, 'example.json'), '{"voice":{"SourceNames":[{"sourceFileName":"Example"}]}}');
    child.execFileSync(process.execPath, [path.join(project, 'voice/getAllVO.js'), root], {cwd: root, env: env()});
    assert.deepEqual(fs.readFileSync(path.join(root, 'vo.txt'), 'utf8').split('\n'),
        ['English(US)\\Example', 'Japanese\\Example', 'Chinese\\Example', 'Korean\\Example']);
});
