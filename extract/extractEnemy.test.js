const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

// Small slices of the 7.2 joins. The previews deliberately have no desc,
// Dream Solvent or fourth item: contents and spelling are not identity keys.
function fixture() {
	const pass = (id, monster, group = false) => ({id, conds:[{condType:group
		? 'DUNGEON_COND_KILL_GROUP_MONSTER' : 'DUNGEON_COND_KILL_MONSTER', param:[monster,0,0]}, {}]});
	const dungeon = (id, passCond, passRewardPreviewID, ...previewMonsterList) => ({id, passCond, passRewardPreviewID,
		previewMonsterList, showLevel:90, type:'DUNGEON_BOSS', subType:'DUNGEON_SUB_BOSS', stateType:'DUNGEON_STATE_RELEASE'});
	const pairs = [[29122000,91220],[29121101,91211],[29121201,91212],[29040102,90401],[29040101,90401],
		[29020101,90201],[29020102,90201],[29010104,90101],[29130202,91302],[999,999]];
	const codex = [[29122000,91220],[29040101,90401],[29020101,90201],[29010101,90101],[29130201,91302],[999,999]];
	const previews = [15062,15018,15022,15010,15005,15066,42];
	return {
		AnimalCodexExcelConfigData:codex.map(([id,describeId])=>({id,describeId,type:'CODEX_MONSTER',subType:'CODEX_SUBTYPE_BOSS'})),
		MonsterExcelConfigData:pairs.map(([id,describeId])=>({id,describeId})),
		MonsterDescribeExcelConfigData:codex.map(([,id])=>({id,nameTextMapHash:id,specialNameLabID:10001})),
		DungeonPassExcelConfigData:[pass(371,29122000),pass(161,29040101),pass(162,29040102),pass(63,220025001,true),pass(394,29130202)],
		DungeonExcelConfigData:[dungeon(168,371,15062,29121101,29121201),dungeon(117,162,15022,29040102),
			dungeon(113,161,15018,29040101),dungeon(2025,63,15005,29010104),dungeon(172,394,15066,29130202),
			{...dungeon(1,394,42,29130202),showLevel:80}, {...dungeon(2,371,42),type:'DUNGEON_PLOT'},
			{...dungeon(3,371,42),stateType:'DUNGEON_STATE_TEST'}],
		InvestigationMonsterConfigData:[{id:9,monsterCategory:'Boss',monsterIdList:[29020102],rewardPreviewId:15010}],
		RewardPreviewExcelConfigData:previews.map(id=>({id,previewItems:[{id}]})),
		MaterialExcelConfigData:previews.map(id=>({id,nameTextMapHash:id})),
	};
}

function extract(tables) {
	const warnings = [];
	const context = {module:{exports:{}}, require(name) { assert.equal(name,'./global.js'); },
		console:{log() {}, warn:message=>warnings.push(message)}, getExcel:name=>tables[name] || [],
		xmanualtext:[{textMapId:'UI_CODEX_ANIMAL_CATEGORY_BOSS'}, {textMapId:'INVESTIGATION_BOSS_MONSTER'}],
		getLanguage:()=>new Proxy({}, {get:(_,key)=>String(key)}), sanitizeDescription:x=>x, makeFileName:x=>x, checkDupeName() {}};
	vm.runInNewContext(fs.readFileSync(require.resolve('./extractEnemy'),'utf8'), context);
	const rows = Object.values(context.module.exports('EN'));
	return {rows:new Map(rows.map(r=>[r.id,r])), warnings};
}

test('weekly previews follow encounter IDs through phase, variant and overworld records, not table order', () => {
	const expected = [[29122000,15062],[29040101,15018],[29020101,15010],[29010101,15005],[29130201,15066]];
	const tables = fixture();
	for (const reverse of [false,true]) {
		if (reverse) for (const rows of Object.values(tables)) rows.reverse();
		const {rows,warnings} = extract(tables);
		for (const [codex,id] of expected) {
			assert.equal(rows.get(codex).rewardPreviewId,id);
			assert.equal(rows.get(codex).rewardPreview[0].id,id);
		}
		assert.equal(rows.get(999).rewardPreviewId,undefined);
		assert.equal(rows.get(999).rewardPreview.length,0);
		assert.equal(warnings.length,1);
		assert.match(warnings[0],/codex:999 describe:999/);
	}
});

test('conflicting, missing or unsupported source evidence never selects another boss or variant', () => {
	const tables = fixture(), dungeons = tables.DungeonExcelConfigData;
	dungeons.push({...dungeons.find(d=>d.id===113),id:501,passRewardPreviewID:42}); // conflicting exact variant
	tables.RewardPreviewExcelConfigData = tables.RewardPreviewExcelConfigData.filter(p=>p.id!==15062);
	dungeons.find(d=>d.id===2025).previewMonsterList.push(29130202); // group is not a MonsterID
	tables.DungeonPassExcelConfigData.find(p=>p.id===394).conds.push({condType:'DUNGEON_COND_FINISH_QUEST'});
	const {rows,warnings} = extract(tables);
	for (const id of [29040101,29122000,29010101,29130201]) {
		assert.equal(rows.get(id).rewardPreviewId,undefined);
		assert.equal(rows.get(id).rewardPreview.length,0);
	}
	assert(warnings.some(w=>w.includes('codex:29040101') && w.includes('dungeon:113') && w.includes('dungeon:501')));
	assert(warnings.some(w=>w.includes('codex:29122000') && w.includes('15062')));
	assert.equal(rows.get(29020101).rewardPreviewId,15010);
});

test('same-description variants need a single preview when the codex identifies no exact variant', () => {
	const tables = fixture();
	const codex = tables.AnimalCodexExcelConfigData.find(c=>c.describeId===90401);
	codex.id = 12345; // Neither of the two monster IDs is authoritative.
	const {rows,warnings} = extract(tables);
	assert.equal(rows.get(codex.id).rewardPreviewId,undefined);
	assert(warnings.some(w=>w.includes('codex:12345') && w.includes('15018') && w.includes('15022')));
	tables.DungeonExcelConfigData.find(d=>d.id===117).passRewardPreviewID = 15018;
	assert.equal(extract(tables).rows.get(codex.id).rewardPreviewId,15018);
});
