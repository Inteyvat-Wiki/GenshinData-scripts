require('./global.js');
const { resolveDialogFields } = require('./dialogue-fields');

const npcById = new Map(getExcel('NpcExcelConfigData').map(npc => [String(npc.id), npc]));
let talkKeys;

function getTalkKeys() {
	return talkKeys ??= resolveDialogFields(getBin, getLanguage('CHS'));
}

function getText(language, textMapHash) {
	const text = textMapHash && language[textMapHash] ? language[textMapHash] : '';
	return text
		? sanitizer(text, replaceNewline, replaceNonBreakSpace, replaceLayoutPC, removeSprite, removeTimezone)
		: '';
}

function getNpcName(language, npcId) {
	const npc = npcById.get(String(npcId));
	return npc ? getText(language, npc.nameTextMapHash) : '';
}

function getVisibleNpcName(language, npcId) {
	const npc = npcById.get(String(npcId));
	if (!npc || npc.invisiable) return '';
	return getText(language, npc.nameTextMapHash);
}

function makeDialog(language, dialog) {
	const keys = getTalkKeys();
	const speakerInfo = dialog[keys.speaker] || {};
	const roleType = speakerInfo.type || speakerInfo._type || '';
	const speakerName = roleType === 'TALK_ROLE_NPC'
		? getNpcName(language, speakerInfo.id || speakerInfo._id)
		: roleType === 'TALK_ROLE_PLAYER'
			? '#{NICKNAME}'
			: '';
	const speakerTitle = getText(language, dialog[keys.speakerTitle]);
	const speakerSubtitle = getText(language, dialog[keys.subtitle]);
	const data = {
		id: dialog[keys.dialogId],
		content: getText(language, dialog[keys.content]),
		roleType,
		nextDialogs: dialog[keys.next] || []
	};

	if (dialog[keys.showType]) data.showType = dialog[keys.showType];
	if (speakerName) data.speakerName = speakerName;
	if (speakerTitle) data.speakerTitle = speakerTitle;
	if (speakerSubtitle) data.speakerSubtitle = speakerSubtitle;

	return data;
}

module.exports = { getTalkKeys, getText, getNpcName, getVisibleNpcName, makeDialog };
