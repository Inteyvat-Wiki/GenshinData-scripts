// An identity describes the source entity, not the derived filename, display
// name, file number, material reward, or any unrelated dependency.
const { artifactReadableName } = require('../extract/artifact-readable');
const excel = name => `${name}ExcelConfigData`;
const byFolder = {
    characters: 'Avatar', stories: 'Avatar', voiceovers: 'Avatar', talents: 'AvatarSkillDepot', constellations: 'AvatarSkillDepot',
    weapons: 'Weapon', artifacts: 'ReliquarySet', materials: 'Material', questitems: 'Material', namecards: 'Material',
    windgliders: 'AvatarFlycloak', foods: 'CookRecipe', enemies: 'AnimalCodex', animals: 'AnimalCodex', geographies: 'ViewCodex',
    domains: 'Dungeon', dungeons: 'DungeonEntry', books: 'BooksCodex', documents: 'Document', chapters: 'Chapter',
    tasks: 'MainQuest', npcs: 'Npc', achievements: 'Achievement', achievementgroups: 'AchievementGoal',
    outfits: 'AvatarCostume', weaponskins: 'AvatarWeaponSkin', maplayers: 'MapLayerFloor',
    adventureranks: 'PlayerLevel', crafts: 'Combine', emojis: 'EmojiData', emojisets: 'EmojiSetData',
};
const idColumns = {
    AvatarSkillDepot: ['id', 'skillDepotId'], ReliquarySet: ['setId'], EquipAffix: ['affixId'], DungeonEntry: ['dungeonEntryId'],
    AvatarCostume: ['skinId'], AvatarWeaponSkin: ['id', 'skinId'], AvatarFlycloak: ['materialId'],
    AvatarTalent: ['talentId'], PlayerLevel: ['level'], Combine: ['combineId'],
    HomeWorldNPC: ['npcID'], FurnitureSuite: ['suiteID'], GCGGameReward: ['levelId'], GCGGame: ['id', 'levelId'],
    BeyondCostume: ['costumeId'], BeyondCostumeSuit: ['suitId'], BeyondCostumeDrawing: ['drawingId', 'itemId'],
    BeyondHall: ['id', 'hallId'], GCGCardFace: ['itemId'], GCGDeckBack: ['itemId'], GCGCardBox: ['itemId'], GCGDeckField: ['itemId'],
};
const archiveTables = new Set([
    'HomeWorldFurniture', 'HomeworldModule', 'HomeWorldNPC', 'FurnitureSuite', 'GCGDeckCard', 'GCGGameReward',
    'Npc', 'GCGCardFace', 'GCGDeckBack', 'GCGCardBox', 'GCGCardView', 'GCGDeckField', 'Talk',
    'BeyondCostume', 'BeyondCostumeSuit', 'BeyondCostumeDrawing', 'BeyondHall', 'Achievement', 'AchievementGoal',
    'Material', 'ProfilePicture', 'ProfileFrame', 'ExpeditionData', 'LocalLegend', 'LoadingTips', 'Tutorial',
    'TpsGlassesChatTopic', 'Scene', 'MapLayerFloor', 'ViewCodex',
].map(excel));
const mapTables = new Set([
    'SceneExcelConfigData', 'WorldAreaConfigData', 'MapAreaConfigData', 'MapLayerGroupExcelConfigData',
    'MapLayerFloorExcelConfigData', 'MapLayerExcelConfigData', 'PlaceNameConfigData', 'MapTagDataConfigData',
    'LevelTagExcelConfigData', 'SceneTagConfigData', 'LimitRegionExcelConfigData', 'OpenStateConfigData', 'ViewCodexExcelConfigData',
]);
const mapPointFile = /^BinOutput\/Scene\/Point\/scene-?\d+_point\.json$/i;

const semanticFields = {
    name: ['nameTextMapHash', 'titleTextMapHash', 'displayNameTextMapHash', 'chapterTitleTextMapHash', 'levelNameTextMapHash',
        'suiteNameTextMapHash', 'showNameTextMapHash', 'tipsTitleTextMapHash', 'contentTextMapHash'],
    description: ['descTextMapHash', 'descriptionTextMapHash', 'descriptTextMapHash', 'levelDecTextMapHash',
        'suiteDescTextMapHash', 'tipsDescTextMapHash'],
    unlock: ['unlockDescTextMapHash'], chapterNumber: ['chapterNumTextMapHash'], effect: ['effectDescTextMapHash'],
    storyTitle: ['storyTitleTextMapHash'], story: ['storyDescTextMapHash'],
};
const lower = key => key.toLowerCase();
function fields(row) { return new Map(Object.entries(row).map(([key, value]) => [lower(key), value])); }
const get = (row, key) => row?.get(lower(key));
function idString(value) {
    if (typeof value === 'number' && !Number.isSafeInteger(value)) return undefined;
    return (typeof value === 'number' || typeof value === 'string') && /^(?:0|[1-9]\d*)$/.test(String(value)) ? String(value) : undefined;
}
const strip = table => table.replace(/ExcelConfigData$/, '');
function target(folder, row) {
    let table = byFolder[folder] && excel(byFolder[folder]), id = row.id;
    if (folder === 'books') id = row.codexId;
    if (folder === 'foods' && row.foodtype === 'SPECIALTY') { table = excel('CookBonus'); id = row.id; }
    if (folder === 'achievements' && Array.isArray(id)) id = id[0];
    if (folder === 'maps') {
        const file = row.source?.file;
        table = row.kind === 'point' && mapPointFile.test(file) ? file : /^ExcelBinOutput\/([^/]+)\.json$/.exec(file)?.[1];
        id = row.source?.id;
        if (!mapTables.has(table) && !mapPointFile.test(table)) return undefined;
    }
    if (['serenitea', 'tcg', 'miliastra', 'misc'].includes(folder)) {
        table = row.source?.table;
        id = row.source?.id;
        if (!archiveTables.has(table)) return undefined;
    }
    id = idString(id);
    if (!table || id === undefined) return undefined;
    const profile = ['questitems', 'stories', 'voiceovers', 'talents', 'constellations'].includes(folder) ? folder : undefined;
    return { table, id, profile };
}
const groupedBy = { Quest: ['mainId', 'subId'], FetterStory: ['avatarId', 'fetterId'], Fetters: ['avatarId', 'fetterId'] };
function indexTable(table, rows) {
    if (mapPointFile.test(table)) {
        if (!rows?.points || Array.isArray(rows.points)) return undefined;
        return new Map(Object.entries(rows.points).flatMap(([id, row]) =>
            idString(id) && row && typeof row === 'object' ? [[id, fields(row)]] : []));
    }
    if (!Array.isArray(rows)) return undefined;
    const type = strip(table);
    if (groupedBy[type]) {
        const [parentKey, idKey] = groupedBy[type], groups = new Map();
        for (const raw of rows) {
            if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
            const row = fields(raw), parent = idString(get(row, parentKey)), id = idString(get(row, idKey));
            if (parent === undefined || id === undefined) continue;
            if (!groups.has(parent)) groups.set(parent, new Map());
            const group = groups.get(parent);
            group.set(id, group.has(id) ? null : row);
        }
        return groups;
    }
    let column = idColumns[type] || (type === 'CookBonus' || type === 'FetterInfo' ? ['avatarId'] : ['id']);
    // These anchors are also used by the current extractors. If an older
    // schema does not have the witness, only use its documented field name.
    const witness = {
        AvatarCostume: ['itemId', 340001, 200301],
        AvatarWeaponSkin: ['itemId', 341801, 380001],
        AvatarFlycloak: [null, 140001, 140001],
        BeyondCostumeDrawing: ['nameTextMapHash', 2308662065, 270001],
        BeyondHall: [null, 'BeyondHallArchive_1', 1],
        TpsGlassesChatTopic: [null, 562223715, 1001],
    }[type];
    if (witness) {
        const [field, value, id] = witness;
        const samples = rows.filter(row => row && (field ? row[field] === value : Object.values(row).includes(value)));
        const keys = samples.length === 1 ? Object.keys(samples[0]).filter(key => samples[0][key] === id) : [];
        if (keys.length && keys.every(key => rows.every(row => row?.[key] === row?.[keys[0]])))
            column = [keys[0]]; // Identical columns are interchangeable only within this snapshot.
    }
    const result = new Map();
    for (const raw of rows) {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
        const row = fields(raw);
        let id = type === 'ManualTextMapConfigData' ? get(row, 'textMapId')
            : column.map(key => idString(get(row, key))).find(value => value !== undefined);
        if (id === undefined && strip(table) === 'AchievementGoal' && !row.has('id')) id = '0';
        if (id === undefined) continue;
        result.set(id, result.has(id) ? null : row); // Ambiguous identities are not historical evidence.
    }
    return result;
}

function identityKey({ table, id, profile }) { return `${table}/${id}${profile ? '/' + profile : ''}`; }

function addHash(into, role, value) {
    const hash = idString(value);
    if (hash) into.set(role, hash);
}

function hashes(row, into, prefix = '') {
    for (const [role, aliases] of Object.entries(semanticFields)) {
        const values = [...new Set(aliases.map(key => idString(get(row, key))).filter(x => x !== undefined))];
        if (values.length === 1) into.set(prefix + role, values[0]);
    }
}

function provenance(descriptor, indexes) {
    const row = indexes.get(descriptor.table)?.get(descriptor.id);
    const type = strip(descriptor.table);
    const linked = (table, id = descriptor.id) => indexes.get(excel(table))?.get(idString(id));
    const steps = type === 'MainQuest' && linked('Quest');
    if (!row && !steps?.size) return undefined;
    const text = new Map(), documents = new Map(), readables = new Map();
    const doc = id => indexes.get(excel('Document'))?.get(idString(id));
    const addDocument = (label, id) => { const found = doc(id); if (found) documents.set(label, found); };
    hashes(row, text);
    if (mapPointFile.test(type)) for (const [role, field] of [['name', 'titleTextID'], ['description', 'descTextID']]) {
        const key = get(row, field);
        if (typeof key !== 'string') continue;
        const entry = indexes.get('ManualTextMapConfigData')?.get(key);
        addHash(text, role, get(entry, 'textMapContentTextMapHash'));
    }
    switch (type) {
    case 'Document': documents.set('document', row); break;
    case 'Avatar': {
        const info = linked('FetterInfo');
        addHash(text, 'character:title', get(info, 'avatarTitleTextMapHash'));
        addHash(text, 'character:detail', get(info, 'avatarDetailTextMapHash'));
        if (descriptor.profile === 'stories') for (const [id, story] of linked('FetterStory') || []) {
            addHash(text, `story:${id}:title`, get(story, 'storyTitle2TextMapHash') || get(story, 'storyTitleTextMapHash'));
            addHash(text, `story:${id}:body`, get(story, 'storyContext2TextMapHash') || get(story, 'storyContextTextMapHash'));
        }
        if (descriptor.profile === 'voiceovers') for (const [id, line] of linked('Fetters') || []) {
            addHash(text, `voice:${id}:title`, get(line, 'voiceTitleTextMapHash'));
            addHash(text, `voice:${id}:body`, get(line, 'voiceFileTextTextMapHash'));
        }
        break;
    }
    case 'AvatarSkillDepot': {
        const list = key => { const values = get(row, key); return Array.isArray(values) ? values : []; };
        if (descriptor.profile === 'constellations')
            for (const id of list('talents')) if (idString(id) && idString(id) !== '0')
                hashes(linked('AvatarTalent', id), text, `constellation:${id}:`);
        if (descriptor.profile === 'talents')
            for (const id of [...list('skills'), get(row, 'energySkill')]) if (idString(id) && idString(id) !== '0')
                hashes(linked('AvatarSkill', id), text, `skill:${id}:`);
        break;
    }
    case 'MainQuest':
        for (const [id, step] of steps || []) {
            addHash(text, `step:${id}:description`, get(step, 'stepDescTextMapHash'));
            addHash(text, `step:${id}:tip`, get(step, 'guideTipsTextMapHash'));
        }
        break;
    case 'Tutorial':
        for (const id of new Set(['detailIdList', 'mobileDetailIdList', 'joypadDetailIdList'].flatMap(key => get(row, key) || []))) {
            if (idString(id) !== undefined) hashes(linked('TutorialDetail', id), text, `detail:${id}:`);
        }
        break;
    case 'Weapon': addDocument('weaponStory', get(row, 'storyId')); break;
    case 'ReliquarySet': {
        const affix = idString(get(row, 'equipAffixId')), counts = get(row, 'setNeedNum'), pieces = get(row, 'containsList');
        if (affix && Array.isArray(counts)) for (const [index, count] of counts.entries())
            hashes(linked('EquipAffix', String(BigInt(affix) * 10n + BigInt(index))), text, `effect:${count}:`);
        if (Array.isArray(pieces)) for (const id of pieces) {
            if (idString(id) === undefined) continue;
            const piece = linked('Reliquary', id), slot = get(piece, 'equipType');
            if (!slot) continue;
            hashes(piece, text, `piece:${slot}:`);
            for (const language of ['CHS', 'EN']) {
                const name = artifactReadableName(descriptor.id, slot, language);
                if (name) readables.set(`piece:${slot}:story:${language}`, `Readable/${language}/${name}.txt`);
            }
        }
        break;
    }
    case 'BooksCodex':
        hashes(indexes.get(excel('Material'))?.get(idString(get(row, 'materialId'))), text, 'bookItem:');
        addDocument('bookBody', get(row, 'materialId')); break;
    case 'AvatarCostume': addDocument('costumeStory', get(row, 'itemId')); break;
    case 'AvatarFlycloak': addDocument('gliderStory', descriptor.id); break;
    case 'Material': if (descriptor.profile) addDocument('itemBody', descriptor.id); break;
    case 'AnimalCodex': {
        const kind = get(row, 'type');
        const table = kind === 'CODEX_MONSTER' ? 'MonsterDescribe' : 'AnimalDescribe';
        hashes(indexes.get(excel(table))?.get(idString(get(row, 'describeId'))), text, 'descriptionRecord:');
        break;
    }
    case 'GCGDeckCard': {
        const card = indexes.get(excel('GCGCard'))?.get(descriptor.id) ?? indexes.get(excel('GCGChar'))?.get(descriptor.id);
        hashes(card, text, 'card:'); break;
    }
    case 'GCGGameReward':
        addHash(text, 'opponent', get(linked('GCGGame'), 'oppoPlayerNameTextMapHash'));
        break;
    case 'TpsGlassesChatTopic':
        if (!text.has('name')) {
            const sample = indexes.get(descriptor.table).get('1001');
            const keys = sample && [...sample].filter(([, value]) => value === 562223715).map(([key]) => key);
            const value = keys?.length === 1 && idString(get(row, keys[0]));
            if (value && value !== '0') text.set('name', value);
        }
        break;
    }
    return { text, documents, readables };
}

function sourceTables(targets) {
    const primary = new Set(targets.map(entry => entry.table));
    const needs = {
        AnimalCodex: ['AnimalDescribe', 'MonsterDescribe'], GCGDeckCard: ['GCGCard', 'GCGChar'],
        BooksCodex: ['Material', 'Document'], AvatarCostume: ['Document'], AvatarFlycloak: ['Document'],
        Weapon: ['Document'], Material: ['Document'], Avatar: ['FetterInfo', 'FetterStory', 'Fetters'],
        AvatarSkillDepot: ['AvatarSkill', 'AvatarTalent'], MainQuest: ['Quest'], Tutorial: ['TutorialDetail'], GCGGameReward: ['GCGGame'],
        ReliquarySet: ['EquipAffix', 'Reliquary'],
    };
    for (const table of [...primary]) for (const link of needs[strip(table)] || []) primary.add(excel(link));
    if ([...primary].some(table => mapPointFile.test(table))) primary.add('ManualTextMapConfigData');
    if (primary.has(excel('Document'))) primary.add(excel('Localization'));
    return [...primary].sort();
}

function tablePath(table) { return mapPointFile.test(table) ? table : `ExcelBinOutput/${table}.json`; }

module.exports = { target, sourceTables, indexTable, tablePath, identityKey, provenance, get, idString };
