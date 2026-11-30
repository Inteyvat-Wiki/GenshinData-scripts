const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function taskFixture(bins = {}) {
    const context = {
        module: {exports: {}}, console,
        config: {GenshinData_folder: '/fixture'}, getExcel: () => [], getBin: file => bins[file],
        getLanguage: () => ({11: '花于何处醒来', 12: '在挪德卡莱度过了一段安宁的时光。去问问凯瑟琳最近有没有什么值得注意的事情吧。', 13: '与凯瑟琳对话'}),
        require: name => {
            if (name === './global.js' || name === './dialogue.js') return {};
            if (name === './field-inference') return require(name);
            if (name === 'fs') return fs;
            if (name === 'path') return path;
            throw new Error(`Unexpected test dependency: ${name}`);
        },
    };
    vm.runInNewContext(fs.readFileSync(require.resolve('./extractTask'), 'utf8'), context);
    return context;
}

test('only exact quest-step state comparisons produce step identities', () => {
    const value = taskFixture().makeConditionValue;
    for (const type of ['QUEST_COND_STATE_EQUAL', 'QUEST_COND_STATE_NOT_EQUAL',
        'QUEST_COND_QUEST_STATE_EQUAL', 'QUEST_COND_QUEST_STATE_NOT_EQUAL']) {
        assert.equal(value(type, '303401', 0).stepId, 303401);
        assert.equal(value(type, '3', 1).stateName, 'QUEST_STATE_FINISHED');
    }
    for (const type of ['QUEST_COND_OPEN_STATE_EQUAL', 'QUEST_COND_GROUP_GADGET_STATE_EQUALS',
        'QUEST_COND_GADGET_TALK_STATE_EQUAL', 'QUEST_COND_EVENT_ITEM_SUBMIT_STATE_EQUAL',
        'QUEST_COND_EVENT_ITEM_LOCK_STATE_EQUAL', 'QUEST_COND_STATE_INTERVAL',
        'QUEST_COND_FUTURE_STATE_EQUAL']) {
        assert.equal(value(type, '123', 0).value, '123');
        assert.equal(value(type, '201', 1).value, '201');
        assert.equal(value(type, '123', 0).stepId, undefined);
    }
    assert.equal(value('QUEST_CONTENT_COMPLETE_TALK', '303401', 0).talkId, 303401);
});

test('task talk calibration rejects duplicate evidence and reads renamed, reordered optional fields', () => {
    for (const reverse of [false, true]) {
        const row = obj => Object.fromEntries(reverse ? Object.entries(obj).reverse() : Object.entries(obj));
        const first = row({ i: 303401, n: [7000], b: 'TALK_BEGIN_MANUAL', a: [{t: 'QUEST_COND_STATE_EQUAL', p: ['303401', '2']}],
            f: 'QuestDialogue/AQ/NodKrai_3034/Q303401', pre: 'QuestDialogue/Other', x: ['[3_16769:1,2,3]'] });
        const second = row({ i: 303450, f: 'QuestDialogue/Q303450', l: 'LOGIC_OR' });
        const list = reverse ? [second, first] : [first, second];
        const next = row({ i: 7710404, f: 'QuestDialogue/Q7710404', s: [7710412, 7710413] });
        const bins = {
            'Quest/3034': row({ q: 3034, title: 11, desc: 12, ch: 1609, st: [{i: 303401, d: 13}], z: list }),
            'Quest/79022': { z: [{ i: 7902201, f: 'QuestDialogue/Q7902201', m: 'TALK_MARK_COMMON' }] },
            'Quest/77104': { z: [next] },
            'Quest/76682': { z: Array.from({ length: 6 }, (_, i) => row({ i: 7668201 + i, p: 10 - i, other: 10 })).reverse() },
        };
        const task = taskFixture(bins);
        assert.deepEqual({ ...task.getTalkConfigKeys() }, { talkId: 'i', priority: 'p', npcIds: 'n',
            beginConditions: 'a', beginLogic: 'l', beginWay: 'b', nextTalks: 's', mark: 'm', points: 'x', performCfg: 'f' });
        assert.equal(task.getTalkConfigPoints(first)[0].pointId, 16769);
        assert.throws(() => task.getTalkConfigPoints(row({ y: ['[1:0,0,0]'], z: ['[2:0,0,0]'] })), /talk points: ambiguous/);
        next.decoy = [...next.s];
        assert.throws(() => taskFixture(bins).getTalkConfigKeys(), /next talks: ambiguous/);
        delete next.decoy;
        list.push({ ...first });
        assert.throws(() => taskFixture(bins).getTalkConfigKeys(), /quest talk:303401: ambiguous witness/);
    }
});
