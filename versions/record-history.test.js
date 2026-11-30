const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { git, releases } = require('./releases');
const { collectHistory } = require('./record-history');

function fixture(t) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'record-history-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const run = (...args) => git(root, ['-c', 'core.autocrlf=false', '-c', 'commit.gpgsign=false',
        '-c', 'user.name=Test', '-c', 'user.email=fixture@example.invalid', ...args], { encoding: 'utf8' }).trim();
    run('init', '-q');
    const file = (name, value) => {
        const target = path.join(root, name);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, typeof value === 'string' ? value : JSON.stringify(value));
    };
    const excel = (name, rows) => file(`ExcelBinOutput/${name}ExcelConfigData.json`, rows);
    const texts = (chs, en) => { file('TextMap/TextMapCHS.json', chs); file('TextMap/TextMapEN.json', en); };
    const commit = label => { run('add', '--all'); run('commit', '-qm', label); return run('rev-parse', 'HEAD'); };
    return { root, file, excel, texts, commit };
}

test('source IDs establish appearance independently of repeated texts; only linked resolved content establishes updates', t => {
    const { root, excel, texts, commit } = fixture(t);
    excel('Material', [{ Id: 1, NameTextMapHash: 11, DescTextMapHash: 12, Rank: 1 }]);
    texts({ 11: '旧名', 12: '旧正文' }, { 11: 'Old title', 12: 'Old body' });
    commit('[04-16-2021] OSRELWin1.4.0_D2563827_S2563827');
    excel('Material', [{ id: 1, nameTextMapHash: 21, descTextMapHash: 12, rank: 4 }, { id: 2, nameTextMapHash: 11, descTextMapHash: 12 }]);
    texts({ 11: '旧名', 12: '旧正文', 21: '旧名', 99: '不相干' }, { 11: 'Old title', 12: 'Old body', 21: 'Old title', 99: 'Unrelated' });
    commit('OSRELWin1.5.0_D2762856');
    excel('Material', [{ id: 1, nameTextMapHash: 21, descTextMapHash: 99 }, { id: 2, nameTextMapHash: 11, descTextMapHash: 12 }]);
    commit('game_1.5.1_1.6.0_diff_jVasZSurGCqb1PYx'); // Table-only change.
    texts({ 11: '旧名', 12: '旧正文', 21: '旧名', 99: '不相干' }, { 11: 'Old title', 12: 'Revised body', 21: 'Old title', 99: 'Unrelated' });
    commit('CNRELWin2.0.0_R3617618');
    const record = (key, id) => ({ folder: 'materials', key, data: { id } });
    const history = collectHistory(root, releases(root, ['HEAD']), [record('one-renamed', 1), record('two', 2), record('not-observed', 3)]);
    assert.deepEqual(history.materials, {
        'one-renamed': { introducedVersion: '1.x', updatedVersion: '1.6' },
        two: { introducedVersion: '1.5', updatedVersion: '2.0' },
        'not-observed': { introducedVersion: null, updatedVersion: null },
    });
});

test('the same document links across scalar and renamed-array schemas; updates follow the actual ordered text', t => {
    const { root, file, excel, texts, commit } = fixture(t);
    texts({ 11: '诗' }, { 11: 'Poem' });
    excel('Document', [{ Id: 100110, TitleTextMapHash: 11, ContentLocalizedId: 200001 }]);
    excel('Localization', [{ Id: 200001, ScPath: 'ART/UI/Readable/CHS/Poem', EnPath: 'ART/UI/Readable/EN/Poem_EN' }]);
    file('Readable/CHS/Poem.txt', '正文\r\n'); file('Readable/EN/Poem_EN.txt', 'Body');
    commit('1.4.0');
    excel('Document', [{ id: 100110, titleTextMapHash: 11, PRIVATE: [200001] }]);
    excel('Localization', [{ id: 200001, ZH_FIELD: 'ART/UI/Readable/CHS/Moved', EN_FIELD: 'ART/UI/Readable/EN/Poem_EN' }]);
    file('Readable/CHS/Moved.txt', '正文\n'); commit('1.5.0');
    const records = [{ folder: 'documents', key: 'poem', data: { id: 100110 } }];
    const index = () => collectHistory(root, releases(root, ['HEAD']), records).documents.poem;
    assert.deepEqual(index(), { introducedVersion: '1.x', updatedVersion: null });
    file('Readable/CHS/Moved.txt', '改写的正文\n'); commit('1.6.0');
    assert.deepEqual(index(), { introducedVersion: '1.x', updatedVersion: '1.6' });
});

test('linked task steps and scene-qualified map points use their own source identities', t => {
    const { root, file, excel, texts, commit } = fixture(t);
    const point = scene => `BinOutput/Scene/Point/scene${scene}_point.json`;
    const manual = (hash) => file('ExcelBinOutput/ManualTextMapConfigData.json',
        [{ textMapId: 'MAP_NAME', textMapContentTextMapHash: hash }]);
    texts({ 11: '旧地名', 12: '新地名' }, { 11: 'Old name', 12: 'New name' });
    manual(11);
    excel('Quest', [{ MainId: 201, SubId: 20101, StepDescTextMapHash: 0 }]);
    file(point(3), { points: { 7: { titleTextID: 'MAP_NAME' } } });
    commit('2.0.0');
    excel('Quest', [{ mainId: 201, subId: 20101, stepDescTextMapHash: 12 }]);
    manual(12);
    file(point(5), { points: { 7: { titleTextID: 'MAP_NAME' } } });
    commit('2.1.0');
    const records = [{ folder: 'tasks', key: 'quest', data: { id: 201 } },
        ...[3, 5].map(scene => ({ folder: 'maps', key: String(scene), data: {kind: 'point', source: { file: point(scene), id: '7' }} }))];
    assert.deepEqual(collectHistory(root, releases(root, ['HEAD']), records), {
        tasks: { quest: { introducedVersion: '2.0', updatedVersion: '2.1' } },
        maps: { 3: { introducedVersion: '2.0', updatedVersion: '2.1' }, 5: { introducedVersion: '2.1', updatedVersion: null } },
    });
});

test('only verified placeholder incarnations are skipped and their replacement is not a text update', t => {
    const { root, excel, texts, commit } = fixture(t);
    excel('MainQuest', [
        { id: 77114, titleTextMapHash: 11 },
        { id: 77115, titleTextMapHash: 11 },
    ]);
    texts({ 11: '(test)隐藏$HIDDEN' }, { 11: 'Hidden quest' });
    commit('7.1.0');
    const records = [77114, 77115].map(id => ({ folder: 'tasks', key: String(id), data: {id} }));
    const history = () => collectHistory(root, releases(root, ['HEAD']), records).tasks;
    assert.deepEqual(history()['77114'], { introducedVersion: null, updatedVersion: null });

    texts({ 11: '正式标题' }, { 11: 'Published title' });
    commit('7.2.0');
    assert.deepEqual(history(), {
        77114: { introducedVersion: '7.2', updatedVersion: null },
        77115: { introducedVersion: '7.1', updatedVersion: '7.2' },
    });

    texts({ 11: '正式标题' }, { 11: 'Revised published title' });
    commit('7.3.0');
    assert.deepEqual(history()['77114'], { introducedVersion: '7.2', updatedVersion: '7.3' });
});
