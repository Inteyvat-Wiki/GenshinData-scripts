const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

test('talent card relations use the GCG character-card namespace, independent of table order', () => {
    const tables = {
        GCGDeckCardExcelConfigData: [{id: 211011, relatedCharacterId: 1101}, {id: 1101},
            {id: 211012, relatedCharacterId: 10000037}, {id: 211013, relatedCharacterId: 211011}],
        GCGCardExcelConfigData: [{id: 211011, cardType: 'GCG_CARD_MODIFY', nameTextMapHash: 21},
            {id: 211012, cardType: 'GCG_CARD_MODIFY', nameTextMapHash: 22},
            {id: 211013, cardType: 'GCG_CARD_MODIFY', nameTextMapHash: 23}],
        GCGCharExcelConfigData: [{id: 1101, cardType: 'GCG_CARD_CHARACTER', nameTextMapHash: 11}],
        ManualTextMapConfigData: [{textMapId: 'UI_GCG_CARD_TYPE_CHAR', textMapContentTextMapHash: 1},
            {textMapId: 'UI_GCG_CARD_TYPE_EQUIP', textMapContentTextMapHash: 2}],
    };
    const source = {
        source_excel: name => tables[name] || [], source_text: (_lang, hash) => hash ? `Text ${hash}` : '',
        group_talks: () => [], archive_image: () => undefined,
        archive_external_relation: () => { throw new Error('Must not query Avatar for a card relationship'); },
        make_archive_item: (table, id, type) => ({type, name: '', description: '', sections: [], images: [], relations: [],
            talks: {}, entry_talks: [], source: {table, id: String(id), hashes: []}}),
        archive_export: files => ({files, list: files.map(({id, data}) => ({id, type: data.type}))}),
    };
    const module = {exports: {}};
    vm.runInNewContext(fs.readFileSync(require.resolve('./tcg'), 'utf8'), {module, require: name => {
        if (name === './archiveSource') return source;
        if (name === './fields') return {resolveTcgPortraitField: () => 'portrait'};
        if (name === './tcg_work_time') return {};
        if (name === '../source-order') return require('../source-order');
        throw new Error(`Unexpected dependency: ${name}`);
    }});
    const files = new Map(module.exports.get_tcg_export('en').files.map(({id, data}) => [id, JSON.parse(JSON.stringify(data))]));
    assert.deepEqual(files.get('card-211011').relations, [{category: 'tcg', id: 'card-1101', name: 'Text 11', role: 'character'}]);
    assert.deepEqual(files.get('card-211012').relations, []);
    assert.deepEqual(files.get('card-211012').diagnostics, ['missing_related_character_card:10000037']);
    assert.deepEqual(files.get('card-211013').diagnostics, ['missing_related_character_card:211011']);
});
