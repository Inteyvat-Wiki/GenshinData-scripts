const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

for (const extractor of ['extractStory', 'extractVoiceover']) {
    test(`${extractor} keeps stable keys and localized names regardless of language order`, () => {
        const names = {EN: 'Fixture Name', CHS: '测试角色'};
        for (const order of [['CHS', 'EN', 'CHS'], ['EN', 'CHS', 'EN']]) {
            const context = {
                module: {exports: {}}, console,
                config: {genshin_export_folder: '/export', GenshinData_folder: '/source'},
                getExcel: () => [], getLanguage: () => ({}),
                require: name => {
                    if (name === './global.js') return {};
                    if (name === 'fs') return {readdirSync: () => []};
                    for (const [lang, title] of Object.entries(names)) {
                        if (name === `/export/${lang}/characters.json`)
                            return {stable_key: Object.freeze({id: 10000002, name: title})};
                    }
                    throw new Error(`Unexpected fixture dependency: ${name}`);
                },
            };
            vm.runInNewContext(fs.readFileSync(require.resolve(`./${extractor}`), 'utf8'), context);
            for (const lang of order) {
                const result = context.module.exports(lang);
                assert.deepEqual(Object.keys(result), ['stable_key']);
                assert.equal(result.stable_key.name, names[lang]);
                assert.equal(result.stable_key.id, 10000002);
            }
        }
    });
}

test('voice switches resolve snake_case keys without language-specific names or guessed IDs', () => {
    const characters = {
        kujou_sara: {id: 10000056}, raiden_shogun: {id: 10000052},
        yae_miko: {id: 10000058}, fi_xture: {id: 1}, fix_ture: {id: 2},
    };
    const messages = [];
    const context = {
        module: {exports: {}}, console: {log: message => messages.push(message)},
        config: {genshin_export_folder: '/export'}, getExcel: () => [],
        xplayableAvatar: [{id: 10000003, iconName: 'UI_AvatarIcon_Qin'}],
        require: name => {
            if (name === './global.js' || name === 'fs') return {};
            if (name === '/export/EN/characters.json') return characters;
            throw new Error(`Unexpected fixture dependency: ${name}`);
        },
    };
    vm.runInNewContext(fs.readFileSync(require.resolve('./extractVoiceover'), 'utf8'), context);
    for (const [name, id] of Object.entries({
        Switch_kujouSara: 10000056, Switch_raidenShogun: 10000052,
        Switch_yaeMiko: 10000058, Switch_qin: 10000003, Switch_kujou_sara: 10000056,
        Switch_fi_xture: 1,
    })) {
        assert.equal(context.mapAvatarNameToAvatarId(name), id);
        assert.equal(context.mapAvatarNameToAvatarId(name), id);
    }
    assert.throws(() => context.mapAvatarNameToAvatarId('Switch_fixture'), /Ambiguous voice avatar switch/);
    assert.equal(context.mapAvatarNameToAvatarId('Switch_unknown'), undefined);
    assert.equal(context.mapAvatarNameToAvatarId('Switch_unknown'), undefined);
    assert.equal(messages.length, 1);
});
