const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

test('unnamed movement skills retain complete source records without leaking another language', () => {
    const tables = {
        AvatarSkillExcelConfigData: [{id: 10, nameTextMapHash: 1, descTextMapHash: 2, skillIcon: 'normal'},
            {id: 20, nameTextMapHash: 3, descTextMapHash: 4, skillIcon: 'jump'},
            {id: 30, nameTextMapHash: 1, descTextMapHash: 2, skillIcon: 'burst'}],
        ProudSkillExcelConfigData: [{costs: [{}]}], MaterialExcelConfigData: [{id: 202, nameTextMapHash: 6}],
    };
    const english = {1: 'Skill', 2: 'Description', 5: 'Character', 6: 'Mora'};
    const chinese = {...english, 3: '特殊跳跃', 4: '说明'};
    const context = {module: {exports: {}}, console, require: name => {
        assert.equal(name, './global.js'); return {};
    }, getExcel: name => tables[name], getLanguage: lang => lang === 'EN' ? english : chinese,
    xplayableAvatar: [{id: 99, nameTextMapHash: 5, skillDepotId: 1}],
    xskilldepot: [{id: 1, skills: [10, 0, 20, 0], energySkill: 30}, {proud: [{proudSkillGroupId: 221, ascension: 1}]}],
    avatarIdToFileName: {99: 'fixture'}, isTraveler: () => false,
    sanitizer: (value, ...transforms) => transforms.reduce((text, transform) => transform(text), value),
    validateString: value => assert.equal(typeof value, 'string'),
    };
    for (const key of ['replaceNewline', 'removeColorHTML', 'removeHashtag', 'replaceGenderM', 'replaceLayoutPC',
        'replaceNonBreakSpace', 'convertBold', 'convertLinkToBold']) context[key] = value => value;
    context.global = context;
    vm.runInNewContext(fs.readFileSync(require.resolve('./extractTalent'), 'utf8'), context);
    const extract = lang => JSON.parse(JSON.stringify(context.module.exports(lang).fixture));
    const en = extract('EN'), zh = extract('CHS');
    assert.deepEqual(en.combatsp, {id: 20, name: '', descriptionRaw: '', description: '', attributes: {labels: []}, proudSkillIds: []});
    assert.deepEqual(en.parameters.combatsp, {});
    assert.equal(en.filename_combatsp, 'jump');
    assert.equal(zh.combatsp.name, '特殊跳跃'); assert.equal(zh.combatsp.descriptionRaw, '说明');
    assert.deepEqual(extract('EN'), en, 'language/call order does not mutate source skills');
});
