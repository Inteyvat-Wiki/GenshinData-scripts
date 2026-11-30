const { resolveField, resolveRow } = require('./field-inference');

function resolveDialogFields(getBin, chinese) {
	const textIs = text => value => chinese[value] === text;
	const samples = [
		[303401, 30340101, textIs('#{NICKNAME}、派蒙，好久不见。')],
		[4024526, 402452601, textIs('内心的「错谬」')],
		[7504417, 750441701, textIs('依稀可以辨认的布告')],
		[7715404, 771540406, value => value === 'TALK_SHOW_FORCE_SELECT'],
	].map(([talkId, id, match]) => ({
		talk: getBin(`Talk/Quest/${talkId}`), talkId, id, match,
		isDialog: row => row && Object.values(row).includes(id) && Object.values(row).some(match),
	}));
	const dialogList = resolveField('talk.dialogList', samples.map(({ talk, isDialog }) => ({
		row: talk, match: value => Array.isArray(value) && value.some(isDialog),
	})));
	const dialogs = samples.map(({ talk, id, isDialog }) =>
		resolveRow(talk[dialogList], `dialog:${id}`, isDialog));
	const field = (name, index) => resolveField(`dialog.${name}`, [{ row: dialogs[index], match: samples[index].match }]);
	return {
		talkId: resolveField('talk.id', samples.map(s => ({ row: s.talk, value: s.talkId }))),
		dialogList,
		dialogId: resolveField('dialog.id', samples.map((s, i) => ({ row: dialogs[i], value: s.id }))),
		content: field('content', 0),
		next: resolveField('dialog.next', samples.map((s, i) => ({ row: dialogs[i], value: [s.id + 1] }))),
		speaker: resolveField('dialog.speaker', [
			{ row: dialogs[0], match: v => v?.type === 'TALK_ROLE_NPC' && String(v.id) === '7000' },
			{ row: dialogs[3], match: v => v?.type === 'TALK_ROLE_PLAYER' },
		]),
		subtitle: field('subtitle', 1),
		speakerTitle: field('speakerTitle', 2),
		showType: field('showType', 3),
	};
}

module.exports = { resolveDialogFields };
