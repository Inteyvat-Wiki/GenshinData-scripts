const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function extract(language, ordinaryRank, specialtyRank) {
    const output = (id, quality, rank, name) => ({id, foodQuality: quality, rank, nameTextMapHash: name,
        rankLevel: 1, descTextMapHash: 10, effectDescTextMapHash: 11, icon: `UI_Test_${id}`});
    const tables = {
        CookRecipeExcelConfigData: [{id: 1004, nameTextMapHash: 1, descTextMapHash: 10, rankLevel: 1,
            foodType: 'COOK_FOOD_HEAL', effectDesc: [11], icon: 'UI_Recipe',
            // Ordinary quality is deliberately last, not index 1.
            qualityOutputVec: [{id: 108013}, {id: 108011}, {id: 108012}],
            inputVec: [{id: 99, count: 1}, {}, {}, {}, {}]}],
        CookBonusExcelConfigData: [{avatarId: 10000021, recipeId: 1004, paramVec: [108010, 0]}],
        AvatarExcelConfigData: [{id: 10000021, nameTextMapHash: 3}],
        MaterialExcelConfigData: [output(108013, 'FOOD_QUALITY_DELICIOUS', 999, 1),
            output(108011, 'FOOD_QUALITY_STRANGE', 998, 1),
            output(108012, 'FOOD_QUALITY_ORDINARY', ordinaryRank, 1),
            output(108010, undefined, specialtyRank, 2), {id: 99, nameTextMapHash: 4}],
    };
    const identity = value => value;
    const module = {exports: {}};
    const context = vm.createContext({module, console, getExcel: name => structuredClone(tables[name]),
        getLanguage: () => ({1: 'Normal Dish', 2: 'Special Dish', 3: 'Character', 4: 'Ingredient', 10: 'Description', 11: 'Effect', 12: 'Healing'}),
        xmanualtext: [{textMapId: 'COOK_FOOD_HEAL', textMapContentTextMapHash: 12}],
        sanitizer: identity, replaceLayout: identity, stripHTML: identity, removeHashtag: identity,
        replaceGenderM: identity, replaceNonBreakSpace: identity, replaceNewline: identity,
        validateString() {}, checkDupeName() {}, makeFileName: name => name.toLowerCase().replaceAll(' ', '_'),
        require(name) { if (name === './global.js') return {}; throw new Error(`Unexpected dependency: ${name}`); },
    });
    vm.runInContext(fs.readFileSync(require.resolve('./extractFood'), 'utf8'), context);
    return module.exports(language);
}

test('food rank follows the ordinary output quality and the specialty material, not IDs or array positions', () => {
    for (const language of ['CHS', 'EN']) for (const [ordinary, specialty] of [[20, 20], [0, 57]]) {
        const result = extract(language, ordinary, specialty);
        assert.equal(result.normal_dish.sortRank, ordinary);
        assert.equal(result.special_dish.sortRank, specialty);
        assert.equal(result.normal_dish.id, 1004);
        assert.equal(result.special_dish.id, 10000021);
        assert.equal(result.special_dish.baseDishId, 1004);
        assert.equal(result.normal_dish.foodtype, 'NORMAL');
        assert.equal(result.special_dish.foodtype, 'SPECIALTY');
    }
});

test('missing food ranks remain absent instead of using recipe IDs, character IDs or rarity', () => {
    const result = extract('EN', undefined, undefined);
    assert(!Object.hasOwn(result.normal_dish, 'sortRank'));
    assert(!Object.hasOwn(result.special_dish, 'sortRank'));
});
