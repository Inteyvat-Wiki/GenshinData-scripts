const test = require('node:test');
const assert = require('node:assert/strict');
const { resolveDialogFields } = require('./dialogue-fields');
const { resolveGroupList, resolveArchiveTalkFields, normalizeArchiveTalk } = require('./archives/dialogue-fields');

// Give every schema column an opaque name and vary insertion order, without
// changing ordered game data (dialog branches and condition parameters).
function columns(values, reverse, prefix = 'x') {
	const entries = Object.entries(values).map(([k, v]) => [prefix + k, v]);
	return Object.fromEntries(reverse ? entries.reverse() : entries);
}
const chinese = { 11: '#{NICKNAME}、派蒙，好久不见。', 22: '内心的「错谬」', 33: '依稀可以辨认的布告' };
function bodies(reverse) {
	return Object.fromEntries([
		[303401, 30340101, { content: 11, speaker: { type: 'TALK_ROLE_NPC', id: '7000' } }],
		[4024526, 402452601, { subtitle: 22 }],
		[7504417, 750441701, { speakerTitle: 33 }],
		[7715404, 771540406, { showType: 'TALK_SHOW_FORCE_SELECT', speaker: { type: 'TALK_ROLE_PLAYER' } }],
	].map(([talkId, id, values]) => {
		const dialog = columns({ dialogId: id, next: [id + 1], ...values }, reverse);
		// An incidental ID on a different row is not the content witness.
		const list = [{ unrelated: id }, dialog];
		const talk = columns({ talkId, dialogList: list,
			decoyList: talkId === 303401 ? list : [], decoyId: talkId === 303401 ? talkId : 0 }, !reverse);
		return [`Talk/Quest/${talkId}`, talk];
	}));
}

for (const reverse of [false, true]) {
	test(`shared dialog fields use the same rows and columns after reordering (reverse=${reverse})`, () => {
		const input = bodies(reverse);
		const keys = resolveDialogFields(file => input[file], chinese);
		for (const name of ['talkId', 'dialogList', 'dialogId', 'next', 'speaker', 'content', 'subtitle', 'speakerTitle', 'showType'])
			assert.equal(keys[name], 'x' + name);
		const sample = input['Talk/Quest/303401'].xdialogList[1];
		sample.otherContent = 11;
		assert.throws(() => resolveDialogFields(file => input[file], chinese), /dialog.content: ambiguous/);
		delete sample.otherContent;
		input['Talk/Quest/303401'].xdialogList.push({ ...sample });
		assert.throws(() => resolveDialogFields(file => input[file], chinese), /dialog:30340101: ambiguous witness/);
		input['Talk/Quest/303401'].xdialogList.length = 0;
		assert.throws(() => resolveDialogFields(file => input[file], chinese), /talk.dialogList: missing match/);
	});
}

function ayakaRows(reverse, prefix) {
	return [1, 2, 3].map(n => {
		const id = 6900200 + n;
		return columns({ id, initDialog: id * 100 + 1, performCfg: `QuestDialogue/HomeWorld/Ayaka_9002/Q${id}`,
			...(n === 1 ? { nextTalks: [6900220, 6900202], beginWay: 'TALK_BEGIN_MANUAL' } : {}),
			...(n === 2 ? { beginCond: [{ type: 'QUEST_COND_HOMEWORLD_NPC_NEW_TALK', param: ['9002', '6900207', '0'] }] } : {}),
			...(n === 3 ? { beginCondComb: 'LOGIC_AND' } : {}),
			npc: [10000123], prePerform: 'QuestDialogue/Other', otherDialog: id * 100 + 2,
		}, reverse, prefix);
	}).reverse();
}

test('archive Excel and group columns are calibrated independently before overrides', () => {
	for (const reverse of [false, true]) {
		const excel = ayakaRows(reverse, 'e'), group = ayakaRows(!reverse, 'g');
		const container = columns({ talks: group, decoy: [{ id: 6900201 }] }, reverse);
		assert.equal(resolveGroupList(container), 'xtalks');
		const e = resolveArchiveTalkFields(excel), g = resolveArchiveTalkFields(group);
		for (const name of Object.keys(e)) {
			assert.equal(e[name], 'e' + name);
			assert.equal(g[name], 'g' + name);
		}
		const base = normalizeArchiveTalk(excel[2], e);
		const override = normalizeArchiveTalk({ gid: base.id, gnextTalks: [], gperformCfg: '', gnpc: [10000123] }, g);
		assert.deepEqual({ ...base, ...override }.nextTalks, []);
		assert.equal({ ...base, ...override }.performCfg, '');
		assert.equal({ ...base, ...override }.initDialog, 690020101);
		assert.equal(normalizeArchiveTalk(group[0], g).nextTalks, undefined, 'NPC IDs do not become successors');

		assert.throws(() => resolveGroupList({ ...container, also: group }), /NpcGroup.talks: ambiguous/);
		assert.throws(() => resolveArchiveTalkFields([...group, group[1]]), /6900202: ambiguous witness/);
		group[2].another = [...group[2].gnextTalks];
		assert.throws(() => resolveArchiveTalkFields(group), /nextTalks: ambiguous/);
	}
});
