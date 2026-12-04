const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { buildMaps } = require('./catalogue');
const { fixture } = require('./fixtures/field-inference');
const { surfaceLabelRecords } = require('./surface-labels');
const { linkPlaceNameRules } = require('./place-name-rules');
const { putJSON, publish } = require('../../cache/storage');
const { enrichMapLabelRules } = require('../../cache/enrich-map-labels');

const target = 'map-place-sample';
const rules = r => r.relations.filter(ref => ref.role === 'name_rule').map(ref => ref.id);
function catalogue(lang) {
    const condition = { actionType: 'SwitchName', conditionType: 'Quest', conditionParam1: '7305437', conditionParam2: '2' };
    const [original, alternate] = lang === 'CHS' ? ['沙之眼', '圣显厅'] : ['Eye of the Sands', 'Khaj-Nisut'];
    const source = fixture({ MapTagDataConfigData: [{ id: 4, sceneIdList: [3] }, { id: 5, sceneIdList: [3] }],
        ManualTextMapConfigData: [{ textMapId: 'UI_MAP_AREA26_TITLE_2', textMapContentTextMapHash: 364614943 }],
        WorldAreaConfigData: [{ id: 4702, sceneID: 3, areaType: 'LEVEL_2', areaID1: 26, areaID2: 2602, areaNameTextMapHash: 850539830 }],
        PlaceNameConfigData: [
            // The 7.2 rows have a second uint32 beside the user-facing text hash.
            { ...condition, id: 36, type: 'SubArea', subAreaID: 2602, switchNameTextMapHash: 2215081832, NAHACKGMEMA: 3927845559 },
            { ...condition, id: 40, placeNameID: '26_2', switchNameTextMapHash: 2557506272, NAHACKGMEMA: 1890290343 },
        ] }, {}, { 364614943: original, 850539830: original, 2215081832: alternate, 2557506272: alternate });
    const records = buildMaps(lang, source);
    Object.assign(records, surfaceLabelRecords([{ id: 'map-label-sample', sceneId: 3, textKey: 'UI_MAP_AREA26_TITLE_2',
        gameObjectName: '26_2', entry: { PathID: '-3688014165754499514' }, nativeLabel: { group: 0, offset: 5676 } }],
        'verified-base', { source, language: lang }));
    return records;
}
test('scene marker and SubArea follow distinct SwitchName rows, retaining the original and raw quest parameters', () => {
    for (const lang of ['EN', 'CHS']) {
        const c = catalogue(lang), original = structuredClone(c[target]);
        assert.deepEqual(linkPlaceNameRules(c), [c[target]]);
        assert.deepEqual(rules(c[target]), ['label-40']);
        assert.deepEqual(rules(c['world-area-4702']), ['label-36']);
        assert.deepEqual({ ...c[target], relations: original.relations }, original);
        assert.deepEqual(c[target].texts, [{ role: 'name', text: lang === 'CHS' ? '沙之眼' : 'Eye of the Sands', hash: '364614943' }]);
        for (const [id, hash] of [['label-40', '2557506272'], ['label-36', '2215081832']]) {
            assert.deepEqual(c[id].texts, [{ role: 'replacement_name', text: lang === 'CHS' ? '圣显厅' : 'Khaj-Nisut', hash }]);
            assert.deepEqual(c[id].data.condition, { type: 'Quest', parameters: ['7305437', '2'] });
            assert(c[id].relations.some(r => r.role === 'condition_quest' && r.category === 'quest_step' && r.id === '7305437'));
        }
        assert.deepEqual(linkPlaceNameRules(c), []);
    }
});
test('scope exact IDs, reject cross-group ambiguity, and never use SubArea/foreign-tag rules as map targets', () => {
    const c = catalogue('EN'), place = c[target];
    // Real mixed-target rows (e.g. 78) can also carry a placeNameID.
    c['label-36'].data.place_name_id = '26_2';
    c.foreign = { id: 'foreign', kind: 'map_place', data: { ...place.data, scene_id: 5 }, relations: [
        { role: 'name_rule', category: 'maps', id: 'label-40' }] };
    c.tag = { kind: 'map_tag', data: { tag_type: 'Abyssalisle', scene_ids: [5] } };
    c.visibility = { id: 'label-open', kind: 'label', data: { target_type: 'Map', map_tag_type: 'Abyssalisle', action: 'Open', place_name_id: '26_2' } };
    linkPlaceNameRules(c);
    assert.deepEqual(rules(place), ['label-40']);
    assert.deepEqual(rules(c.foreign), ['label-open']);
    assert.equal(c.foreign.data.condition, undefined);
    c.same = { ...place, id: 'other-group', data: { ...place.data, native_label: { group: 1 } }, relations: [] };
    linkPlaceNameRules(c);
    assert.deepEqual(rules(c.same), []); assert.deepEqual(rules(place), []);
    delete c.same; c.tag.data.scene_ids.push(3);
    linkPlaceNameRules(c);
    assert.deepEqual(rules(place), []); assert.deepEqual(rules(c.foreign), []);
});
test('rules-only snapshot upgrade changes only marker blobs, is idempotent, and rejects a stale parent', t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'map-name-rule-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const files = {}, expected = [];
    for (const [lang, language] of [['EN', 'English'], ['CHS', 'ChineseSimplified']]) {
        for (const record of Object.values(catalogue(lang))) {
            files[`${language}/maps/${record.id}.json`] = { id: record.id, hash: putJSON(root, record) };
        }
        expected.push(`${language}/maps/${target}.json`);
    }
    const before = publish(root, files, { key: 'fixture' }), after = enrichMapLabelRules(root, before.snapshotId);
    assert.deepEqual(after.manifest().changes, { added: [], modified: expected.sort(), removed: [] });
    assert.deepEqual(rules(before.getRecord('English', 'maps', target)), []);
    assert.deepEqual(rules(after.getRecord('English', 'maps', target)), ['label-40']);
    assert.equal(enrichMapLabelRules(root, after.snapshotId).snapshotId, after.snapshotId);
    assert.throws(() => enrichMapLabelRules(root, before.snapshotId), /not current/);
    assert(!fs.existsSync(path.join(root, 'prepare.lock')));
    const partial = { ...after.manifest().files };
    delete partial['English/maps/map-tag-4.json']; delete partial['English/maps/map-tag-5.json'];
    const incomplete = publish(root, partial, { key: 'partial' }, after);
    assert.throws(() => enrichMapLabelRules(root, incomplete.snapshotId), /Missing name-rule or map-tag/);
    assert.equal(JSON.parse(fs.readFileSync(path.join(root, 'current.json'))).snapshotId, incomplete.snapshotId);
});
