const fs = require('node:fs');
const path = require('node:path');
const { resolveDialogFields } = require('../dialogue-fields');
const { resolveField, resolveRow } = require('../field-inference');

const json = file => JSON.parse(fs.readFileSync(file, 'utf8'));
function readTextMap(root, language) {
    const dir = path.join(root, 'TextMap');
    const names = fs.readdirSync(dir).filter(name =>
        new RegExp('^TextMap(?:_Medium)?' + language + '(?:_\\d+)?\\.json$').test(name)).sort();
    if (!names.length) throw new Error('Missing subtitle TextMap: ' + language);
    return Object.assign({}, ...names.map(name => json(path.join(dir, name))));
}
function* files(root, relative) {
    for (const name of fs.readdirSync(path.join(root, relative)).sort()) {
        const file = relative + '/' + name;
        if (fs.statSync(path.join(root, file)).isDirectory()) yield* files(root, file);
        else if (file.endsWith('.json')) yield file;
    }
}
function* objects(value) {
    if (!value || typeof value !== 'object') return;
    if (!Array.isArray(value)) yield value;
    for (const child of Object.values(value)) yield* objects(child);
}

// Transport shards, not quest IDs. The same layout addresses table IDs and text hashes.
// No selection depends on script coverage or on the availability of a translation.
const shard = id => 1 + Math.floor(id / 1000) % 64;
const positive = value => Number.isSafeInteger(value) && value > 0;
function collectTables(root, chinese) {
    const read = file => json(path.join(root, file));
    const schema = resolveDialogFields(file => read('BinOutput/' + file + '.json'), chinese);
    const reminders = read('ExcelBinOutput/ReminderExcelConfigData.json');
    const reminder = resolveRow(reminders, 'reminder:1004360000', row => row.id === 1004360000);
    const narrator = resolveRow(read('BinOutput/Talk/FreeGroup/7620203.json')[schema.dialogList],
        'narrator:762029906', row => row[schema.dialogId] === 762029906);
    const textKey = (label, row, text) => resolveField(label, [{row, match: hash => chinese[hash] === text}]);
    const contentKeys = [...new Set(['talkContentTextMapHash', schema.content,
        textKey('narrator.content', narrator, '…茶还是温的呢。嗯，真美味。')])];
    const reminderContent = textKey('reminder.content', reminder, '快看！前面好像出现了一座岛？');
    const reminderSpeaker = textKey('reminder.speaker', reminder, '派蒙');
    const tables = Array.from({length: 64}, (_, i) => ({
        id: i + 1, name: 'subtitle-tables-' + (i + 1), kind: 'subtitle_tables',
        dialogs: {}, groups: {}, reminders: {}, npcNameHashes: {},
    }));
    const table = id => tables[shard(id) - 1];
    const hashes = new Set();
    function hash(value) {
        if (positive(value)) { hashes.add(value); return value; }
    }
    function addDialog(id, raw, source, listIndex) {
        if (!positive(id)) return;
        const contentHashes = contentKeys.map(key => hash(raw[key])).filter(Boolean);
        const role = raw[schema.speaker] ?? raw.talkRole;
        if (listIndex === undefined && !contentHashes.length && !role?.type?.startsWith('TALK_ROLE_')) return;
        (table(id).dialogs[id] ??= []).push({source, listIndex, contentHashes,
            role: role?.type ? {type: role.type, id: role.id} : undefined,
            speakerTitleHash: hash(raw[schema.speakerTitle])});
    }
    for (const source of files(root, 'BinOutput/Talk')) {
        const data = read(source);
        const list = Array.isArray(data) ? data : data[schema.dialogList] || [];
        const indices = new Map(list.map((row, index) => [row, index]));
        // A decimal resource filename can be a uint64 rather than its table ID.
        // Preserve the exact filename as provenance and use the calibrated talkId.
        const id = data[schema.talkId];
        if (positive(id) && list.length) {
            (table(id).groups[id] ??= []).push({source, type: data.type, dialogIds: list.map(row => row[schema.dialogId])});
        }
        for (const row of objects(data)) addDialog(row[schema.dialogId], row, source, indices.get(row));
    }
    const source = 'ExcelBinOutput/DialogExcelConfigData.json';
    const excel = read(source);
    const sample = resolveRow(excel, 'DialogExcel:20179902', row => Object.values(row).includes(20179902)
        && Object.values(row).some(role => role?.type === 'TALK_ROLE_NPC' && String(role.id) === '12139'));
    const idKey = resolveField('DialogExcel.id', [{row: sample, value: 20179902}]);
    for (const row of excel) addDialog(row[idKey], row, source);
    for (const row of reminders) table(row.id).reminders[row.id] = {contentHash: hash(row[reminderContent]),
        speakerHash: hash(row[reminderSpeaker]), nextReminderId: row.nextReminderId, showTime: row.showTime};
    for (const row of read('ExcelBinOutput/NpcExcelConfigData.json')) {
        const name = hash(row.nameTextMapHash);
        if (name !== undefined) table(row.id).npcNameHashes[row.id] = name;
    }
    return {tables, hashes};
}
function localize({tables, hashes}, texts) {
    const result = Object.fromEntries(tables.map(row => [row.name, {...row, textMap: {}}]));
    for (const hash of hashes) {
        if (Object.hasOwn(texts, hash)) result[tables[shard(hash) - 1].name].textMap[hash] = texts[hash];
    }
    return result;
}
module.exports = { collectTables, localize, readTextMap };
