const assert = require('node:assert/strict');
const { resolveField, resolveRow } = require('../field-inference');

const table = 'MapCrossSceneConfigData';
const tableFile = `ExcelBinOutput/${table}.json`;
// The art keys identify two stable calibration rows. Both description hash
// variants were observed in the source history (5.5–7.2).
const witnesses = [
    { id: 1, scene: 3, tag: 9, description: [2605507365, 2605506853], icon: '14814810693750527722', picture: '16774317981574140244', position: [-710, 92, 1850] },
    { id: 2, scene: 3, tag: 7, description: [2845987677, 2845987165], icon: '1009623070071132630', picture: '11858233346137537767', position: [-3824, 111, -775] },
];

function crossSceneEntries(rows) {
    if (!rows.length) return [];
    const samples = witnesses.map(sample => ({ ...sample, row: resolveRow(rows, `crossScene:${sample.id}`,
        value => Object.values(value).includes(sample.icon)) }));
    const fields = Object.fromEntries(Object.keys(witnesses[0]).map(role => [role, resolveField(`crossScene.${role}`,
        samples.map(sample => role === 'description'
            ? { row: sample.row, match: value => sample.description.includes(value) }
            : { row: sample.row, value: sample[role] }))]));
    const seen = new Set();
    return rows.map(row => {
        const item = Object.fromEntries(Object.entries(fields).map(([role, key]) => [role, row[key]]));
        for (const value of [item.id, item.scene, item.tag, item.description])
            assert(Number.isSafeInteger(value) && value > 0, 'Invalid cross-scene entry identifier');
        assert(!seen.has(item.id), 'Duplicate cross-scene entry identifier');
        seen.add(item.id);
        assert(item.position?.length === 3 && item.position.every(Number.isFinite), 'Invalid cross-scene entry coordinate');
        for (const role of ['icon', 'picture']) {
            const value = item[role];
            const key = Number.isSafeInteger(value) ? String(value) : value;
            assert(typeof key === 'string' && /^[1-9]\d{0,19}$/.test(key) && BigInt(key) <= 0xffffffffffffffffn, 'Invalid cross-scene art key');
            item[role] = key;
        }
        return { ...item, fields };
    });
}

function crossSceneTags(rows) {
    const witnesses = [
        { type: 'TheChasm', id: 9, scenes: [6], title: [297471372, 297471884] },
        { type: 'Abyssalisle', id: 7, scenes: [5], title: [1862653084, 1862653596] },
    ];
    const samples = witnesses.map(sample => ({ ...sample, row: resolveRow(rows, `crossSceneTag:${sample.id}`,
        value => Object.values(value).includes(sample.type)) }));
    const id = resolveField('crossSceneTag.id', samples.map(sample => ({ row: sample.row, value: sample.id })));
    const scenes = resolveField('crossSceneTag.scenes', samples.map(sample => ({ row: sample.row, value: sample.scenes })));
    const title = resolveField('crossSceneTag.title', samples.map(sample => ({ row: sample.row, match: value => sample.title.includes(value) })));
    return new Map(rows.map(row => [row[id], { scenes: row[scenes], title: row[title] }]));
}

function crossSceneRecords(source, language, cache) {
    const rows = crossSceneEntries(source.optionalExcel(table));
    if (!rows.length) return {};
    const tags = crossSceneTags(source.excel('MapTagDataConfigData'));
    return Object.fromEntries(rows.map(row => {
        const tag = tags.get(row.tag), targets = tag?.scenes;
        assert(targets?.length === 1 && Number.isSafeInteger(targets[0]) && targets[0] !== row.scene
            && Number.isSafeInteger(tag.title), `Unresolved destination map tag: ${row.tag}`);
        const [x, y, z] = row.position;
        const id = `cross-scene-entry-${row.id}`;
        const nameHash = String(tag.title), descriptionHash = String(row.description);
        const name = source.text(language, nameHash), description = source.text(language, descriptionHash);
        const icon = cache?.images[row.icon], picture = cache?.images[row.picture];
        if (cache) assert(icon && picture, `Incomplete art for ${id}`);
        return [id, { schema: 1, id, kind: 'cross_scene_entry', name: name || '', description: description || '',
            texts: [{ role: 'name', text: name || '', hash: nameHash }, { role: 'description', text: description || '', hash: descriptionHash }],
            relations: [{ role: 'scene', category: 'maps', id: `scene-${row.scene}` },
                { role: 'target', category: 'maps', id: `scene-${targets[0]}` }],
            data: { scene_id: row.scene, target_scene_id: targets[0], position: { x, y, z }, icon_key: row.icon, picture_key: row.picture,
                ...(icon && picture ? { icon: icon.image, picture: picture.image } : {}) },
            source: { file: tableFile, id: String(row.id), hashes: [nameHash, descriptionHash], fields: Object.values(row.fields) },
            diagnostics: [!name && `missing_text:name:${nameHash}`, !description && `missing_text:description:${descriptionHash}`].filter(Boolean),
        }];
    }));
}

module.exports = { tableFile, crossSceneEntries, crossSceneRecords };
