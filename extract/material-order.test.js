const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

test('material archive order is exported without substituting inventory rank or ID', () => {
    const materials = [1, 2, 3].map(id => ({id, rank: 300, materialType: 'MATERIAL_EXCHANGE',
        nameTextMapHash: id, descTextMapHash: 10, typeDescTextMapHash: 11, icon: `UI_Test_${id}`}));
    const tables = {
        MaterialExcelConfigData: materials,
        MaterialSourceDataExcelConfigData: materials.map(row => ({id: row.id, dungeonList: [], textList: [], jumpList: []})),
        MaterialCodexExcelConfigData: [{materialId: 1, sortOrder: 50, descTextMapHash: 10},
            {materialId: 2, sortOrder: 0, descTextMapHash: 10}],
        DungeonExcelConfigData: [], FishExcelConfigData: [], FishStockExcelConfigData: [], FishPoolExcelConfigData: [],
    };
    for (const language of ['CHS', 'EN']) {
        const module = {exports: {}};
        const context = vm.createContext({module, getExcel: name => structuredClone(tables[name]),
            getLanguage: () => ({1: 'First', 2: 'Second', 3: 'Third', 10: 'Description', 11: 'Material'}),
            sanitizeDescription: value => value, checkDupeName() {},
            makeUniqueFileName: (_hash, _accum, data) => String(data.id),
            require(name) {
                if (name === './global.js') return {};
                if (name === './misc/schema') return {resolveMaterialSourceFields: () => ({jumpDescs: 'jumpDescs'})};
                throw new Error(`Unexpected dependency: ${name}`);
            },
        });
        vm.runInContext(fs.readFileSync(require.resolve('./extractMaterial'), 'utf8'), context);
        const result = module.exports(language);
        assert.equal(result['1'].sortOrder, 50);
        assert.equal(result['2'].sortOrder, 0);
        assert(!Object.hasOwn(result['3'], 'sortOrder'));
        assert.equal(result['3'].sortRank, 300);
    }
});
