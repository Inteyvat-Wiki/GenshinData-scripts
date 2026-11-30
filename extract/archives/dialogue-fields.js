const { resolveField, resolveRow } = require('../field-inference');

// The same Ayaka talks exist in Excel and NpcGroup. Calibrate each source
// separately: a group override need not use Excel's spelling or array padding.
function ayakaTalk(id) {
    return row => row && Object.values(row).includes(id) && Object.values(row).includes(id * 100 + 1);
}

function resolveGroupList(group) {
    return resolveField('NpcGroup.talks', [{ row: group,
        match: value => Array.isArray(value) && value.some(ayakaTalk(6900201)) }]);
}

function resolveArchiveTalkFields(rows) {
    const [menu, topic, gated] = [6900201, 6900202, 6900203].map(id =>
        resolveRow(rows, `archive talk:${id}`, ayakaTalk(id)));
    const field = (name, witnesses) => resolveField(`archive talk.${name}`, witnesses);
    return {
        id: field('id', [{ row: menu, value: 6900201 }, { row: topic, value: 6900202 }]),
        initDialog: field('initDialog', [{ row: menu, value: 690020101 }, { row: topic, value: 690020201 }]),
        performCfg: field('performCfg', [menu, topic].map((row, i) =>
            ({ row, value: `QuestDialogue/HomeWorld/Ayaka_9002/Q${6900201 + i}` }))),
        nextTalks: field('nextTalks', [{ row: menu, match: value => Array.isArray(value)
            && value.includes(6900220) && value.includes(6900202) }]),
        beginCond: field('beginCond', [{ row: topic, match: value => Array.isArray(value) && value.some(
            c => c?.type === 'QUEST_COND_HOMEWORLD_NPC_NEW_TALK' && c.param?.[1] === '6900207') }]),
        beginCondComb: field('beginCondComb', [{ row: gated, value: 'LOGIC_AND' }]),
        beginWay: field('beginWay', [{ row: menu, value: 'TALK_BEGIN_MANUAL' }]),
    };
}

function normalizeArchiveTalk(row, fields) {
    const talk = { ...row };
    for (const [name, key] of Object.entries(fields)) {
        // An absent group field inherits Excel; an explicit [] or '' overrides it.
        if (Object.hasOwn(row, key)) talk[name] = row[key];
        else delete talk[name];
    }
    return talk;
}

module.exports = { resolveGroupList, resolveArchiveTalkFields, normalizeArchiveTalk };
