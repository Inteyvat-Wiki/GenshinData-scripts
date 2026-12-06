const test = require('node:test');
const assert = require('node:assert/strict');
const schema = require('./schema');
const { buildMaps } = require('./catalogue');
const { FIELDS, tables, bins, fixture } = require('./fixtures/field-inference');

function input() { return { ...fixture(tables, bins), extended: true }; }
function visit(value, fn) {
    if (!value || typeof value !== 'object') return;
    fn(value);
    for (const child of Object.values(value)) visit(child, fn);
}
function infer(source) {
    return { ...schema.worldAreaFields(source.excel('WorldAreaConfigData')),
        ...schema.groupFields(source.excel('MapLayerGroupExcelConfigData')),
        ...schema.floorFields(source.excel('MapLayerFloorExcelConfigData')),
        ...schema.layerFields(source.excel('MapLayerExcelConfigData')),
        ...schema.pointFields(source), ...schema.questFields(source), ...schema.regionFields(source), ...schema.npcConditionFields(source) };
}
function renamed(source, prefix) {
    const mapping = Object.fromEntries(Object.values(FIELDS).map((key, i) => [key, `${prefix}_field_${i}`]));
    visit(source.tables, change); visit(source.bins, change);
    function change(row) {
        for (const key of Object.keys(row)) if (mapping[key]) { row[mapping[key]] = row[key]; delete row[key]; }
    }
    return mapping;
}
function normalize(value, mapping) {
    if (typeof value === 'string') return mapping[value] || value;
    if (Array.isArray(value)) return value.map(child => normalize(child, mapping));
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, normalize(child, mapping)]));
    return value;
}

test('all map fields infer after arbitrary renaming, without cross-source cached keys', () => {
    const original = input(), expected = buildMaps('EN', original);
    assert.deepEqual(infer(original), FIELDS);
    for (const prefix of ['first-source', 'different-source']) {
        const source = input(), names = renamed(source, prefix);
        assert.deepEqual(infer(source), Object.fromEntries(Object.entries(FIELDS).map(([label, key]) => [label, names[key]])));
        const reverse = Object.fromEntries(Object.entries(names).map(([a, b]) => [b, a]));
        assert.deepEqual(normalize(buildMaps('EN', source), reverse), expected);
    }
    assert.equal(expected['layer-region-31101-3110101-0'].data.layer_id, 3110101);
    const npc = Object.values(expected).find(row => row.kind === 'npc_instance');
    assert.deepEqual(npc.data.conditions[0][0].parameters, [108502]);
    assert.equal(npc.data.conditions[0][0].type, 'unresolved');
});

for (const [label, key] of Object.entries(FIELDS)) {
    test(`missing and ambiguous map field ${label} fail closed`, () => {
        const missing = input(), ambiguous = input();
        for (const container of [missing.tables, missing.bins]) visit(container, row => { delete row[key]; });
        assert.throws(() => infer(missing), /Cannot resolve (field|row)/);
        for (const container of [ambiguous.tables, ambiguous.bins]) visit(container, row => {
            if (Object.hasOwn(row, key)) row.extraCandidate = structuredClone(row[key]);
        });
        assert.throws(() => infer(ambiguous), /Cannot resolve (field|row).*ambiguous/);
    });
}

test('multiple point witnesses disambiguate identical values and reject inconsistent spellings', () => {
    const source = input(), points = source.bins['Scene/Point/scene3_point'].points;
    points[45].decoy = 205; points[48].decoy = 205;
    assert.equal(schema.pointFields(source).pointArea, FIELDS.pointArea);
    points[48].anotherKey = points[48][FIELDS.pointArea]; delete points[48][FIELDS.pointArea];
    assert.throws(() => schema.pointFields(source), /inconsistent/);
});

test('missing or duplicate calibration rows are errors, not optional-field fallbacks', () => {
    assert.throws(() => schema.groupFields([{ id: 7 }]), /missing witness/);
    assert.throws(() => schema.groupFields([...tables.MapLayerGroupExcelConfigData, ...tables.MapLayerGroupExcelConfigData]), /ambiguous witness/);
    const source = input(); delete source.bins['Quest/353'];
    assert.throws(() => schema.questFields(source), /Cannot resolve/);
});

test('point class values calibrate independently of their spelling, with verified identity', () => {
    const source = input(), before = buildMaps('EN', source), kinds = schema.pointClasses(source);
    const renamedTypes = Object.fromEntries(Object.keys(kinds).map((type, i) => [type, `arbitrary-class-${i}`]));
    visit(source.bins, row => { if (renamedTypes[row.$type]) row.$type = renamedTypes[row.$type]; });
    const reverse = Object.fromEntries(Object.entries(renamedTypes).map(([a, b]) => [b, a]));
    assert.deepEqual(normalize(buildMaps('EN', source), reverse), before);
    const points = source.bins['Scene/Point/scene3_point'].points;
    points[45].$type = points[21].$type;
    assert.throws(() => schema.pointClasses(source), /ambiguous map point class/);
    delete points[45].$type;
    assert.throws(() => schema.pointClasses(source), /Missing or ambiguous/);
    points[45].gadgetId = 0;
    assert.throws(() => schema.pointClasses(source), /Cannot resolve field maps.point.dictionary/);
});

test('nested point and quest execution keys reach real catalogue consumers after arbitrary renaming', () => {
    const original = input();
    original.bins['Quest/353'][FIELDS.quests][1].finishCond = [{ type: 'QUEST_CONTENT_QUEST_STATE_EQUAL', param: [35302, 3], count: 1 }];
    const expected = buildMaps('EN', original);
    for (const prefix of ['nested_a', 'nested_b']) {
        const source = input();
        source.bins = structuredClone(original.bins);
        // input() accessors close over its original bins object.
        source.bin = file => source.bins[file] || {};
        const names = Object.fromEntries(['points', 'gadgetId', 'pos', 'x', 'y', 'z', 'type', 'param', 'id', 'finishCond', 'failCond', 'count'].map((key, i) => [key, `${prefix}_${i}`]));
        for (const [file, bin] of Object.entries(source.bins)) if (/^(Scene\/Point|Quest)\//.test(file)) visit(bin, row => {
            for (const key of Object.keys(row)) if (names[key]) { row[names[key]] = row[key]; delete row[key]; }
        });
        const reverse = Object.fromEntries(Object.entries(names).map(([a, b]) => [b, a]));
        assert.deepEqual(normalize(buildMaps('EN', source), reverse), expected);
        const event = buildMaps('EN', source)['quest-event-35311-finish-0'];
        assert.equal(event.data.parent_quest_id, 353);
        assert.deepEqual(event.data.target_ids, [2]);
        assert.equal(event.data.state_dependencies[0].quest_id, 35302);
        assert.equal(event.data.condition_evidence[0].phase, 'finish');
        assert.deepEqual(buildMaps('EN', source)['point-3-45'].data.position, { x: 1638.538, y: 194.375, z: -2666.921 });
    }
});

const negativeNested = {
    'duplicate point dictionary': source => { for (const file of ['Scene/Point/scene3_point', 'Scene/Point/scene1006_point']) source.bins[file].duplicate = source.bins[file].points; },
    'missing point witness': source => { delete source.bins['Scene/Point/scene3_point'].points[45]; },
    'duplicate point axis': source => { visit(source.bins, row => { if (Object.hasOwn(row, 'x')) row.duplicate = row.x; }); },
    'duplicate class discriminator': source => { const points = source.bins['Scene/Point/scene3_point'].points; points[45].$type = points[21].$type; },
    'duplicate execution list': source => { const step = source.bins['Quest/353'][FIELDS.quests][0]; step.duplicate = step[FIELDS.fail]; },
    'missing execution parameters': source => { delete source.bins['Quest/353'][FIELDS.quests][0][FIELDS.fail][0].param; },
};
for (const [label, mutate] of Object.entries(negativeNested)) test(`nested negative probe: ${label}`, () => {
    const source = input(); mutate(source);
    assert.throws(() => buildMaps('EN', source), /Cannot resolve|ambiguous map point class/);
});
