require('./global.js');
const fs = require('fs');

const xmat = getExcel('MaterialExcelConfigData');
const xfetter = getExcel('FettersExcelConfigData');
let mycharacter;

const skipdupelog = new Set();
function collateVoiceover(lang) {
	const language = getLanguage(lang);

	const characters = require(`${config.genshin_export_folder}/${lang}/characters.json`);
	loadVoiceMap();
	// console.log(voiceMap);
	return Object.entries(characters).reduce((accum, [filename, charObj]) => {
		let data = {};
		data.id = charObj.id;
		data.name = charObj.name;

		let xvoices = xfetter.filter(ele => ele.avatarId === data.id);

		data.friendLines = [];
		data.actionLines = [];

		xvoices.forEach(fetterObj => {
			// sethos and clorinde. mihoyo really likes to surprise us
			if (voiceMap[data.id] !== undefined && voiceMap[data.id][fetterObj.voiceFile] === undefined && fetterObj.voiceFile.includes(',')) {
				const madge = fetterObj.voiceFile.split(',');
				voiceMap[data.id][madge[0]][0].gender = 2;
				voiceMap[data.id][madge[1]][0].gender = 1;
				voiceMap[data.id][fetterObj.voiceFile] = [voiceMap[data.id][madge[0]][0], voiceMap[data.id][madge[1]][0]];
			}

			let voiceMapData;
			try {
				voiceMapData = voiceMap[data.id][fetterObj.voiceFile].sort((a,b) => a.gender-b.gender);
			} catch(e) {
				voiceMapData = null;
				// console.log(`Could not find voice data for character ${data.id} fetterId ${fetterObj.fetterId} voiceFile ${fetterObj.voiceFile}`);
				// return;
				// console.log(voiceMap[data.id])
				// console.log('data.id: ' + data.id);
				// console.log('fetterid: ' + fetterObj.fetterId)
				// console.log('voicefile: ' + fetterObj.voiceFile);
				// throw e;
			}

			const voiceData = {
				voicelineId: fetterObj.fetterId,
				title: language[fetterObj.voiceTitleTextMapHash],
				voicelineType: fetterObj.voiceFile,
				description: sanitizeDescription(language[fetterObj.voiceFileTextTextMapHash]),
				voicefile: voiceMapData ? voiceMapData[0].sourceFileName.replaceAll('\\', '/') : null,
			};
			if (voiceData.voicefile) voiceData.voicefile = voiceData.voicefile.substring(0, voiceData.voicefile.lastIndexOf('.')); // remove .wem

			if (voiceMapData && voiceMapData.length > 1) { // has two voicelines for lumine and aether
				voiceData.voicefile_male = voiceMapData[1].sourceFileName.replaceAll('\\', '/');
				voiceData.voicefile_male = voiceData.voicefile_male.substring(0, voiceData.voicefile_male.lastIndexOf('.')); // remove .wem
				voiceData.hasGenderedVoicefile = true;
			}

			// check unlock conditions
			for (let i = 0; i < fetterObj.openConds.length; i++) {
				if (fetterObj.openConds[i].condType && fetterObj.openConds[i].condType !== 'FETTER_COND_NONE') {
					voiceData.hasUnlockConditions = true;
					if (!voiceData.unlockConditions) voiceData.unlockConditions = [];
					voiceData.unlockConditions.push({
						unlockText: language[fetterObj.tips[i]],
						conditionType: fetterObj.openConds[i].condType,
						paramList: fetterObj.openConds[i].paramList
					});
				}
			}

			if (fetterObj.type === 1)
				data.friendLines.push(voiceData);
			else if (fetterObj.type === 2)
				data.actionLines.push(voiceData);
			else {
				console.log(`unknown voiceline tab type ${fetterObj.type} for ${data.name}`);
				console.log(voiceData);
			}
		});

		accum[filename] = data;

		return accum;
	}, {});

	// xv.voiceFile maps to
	// GameTrigger: Fetter
	// gameTriggerArgs: 6011
}

let iconMap; // maps the last part of a characters icon to their avatar id
const switchMap = {
	// 'Switch_qin': 10000003,
	// 'Switch_ayaka': 10000002,
	'Switch_heroine': 10000007,
	'Switch_hero': 10000005,
	'Switch_heizou': 10000059,
	'Switch_emelie': 10000099,
	'Switch_olorun': 10000105
};
function mapAvatarNameToAvatarId(avatarName) {
	if (switchMap[avatarName]) return switchMap[avatarName];
	
	if (!mycharacter) mycharacter = require(`${config.genshin_export_folder}/EN/characters.json`);
	// Character exports move filename_* into the shared image table. Resolve
	// voice switches from the source avatar icon instead of that stripped field.
	if (!iconMap) iconMap = xplayableAvatar.reduce((accum, curr) => {
		const iconname = curr.iconName.substring(curr.iconName.lastIndexOf('_')+1).toLowerCase();
		accum[iconname] = curr.id;
		return accum;
	}, {});

	const fname = avatarName.substring(avatarName.indexOf('_')+1).toLowerCase();
	if (Object.hasOwn(mycharacter, fname)) {
		switchMap[avatarName] = mycharacter[fname].id;
		return switchMap[avatarName];
	}
	// Export keys are snake_case, while voice switches use camelCase. Only
	// discard the key separator; an ambiguous match must not select an avatar.
	const filenameIds = new Set(Object.entries(mycharacter)
		.filter(([filename]) => filename.replaceAll('_', '').toLowerCase() === fname.replaceAll('_', ''))
		.map(([, character]) => character.id));
	if (filenameIds.size > 1) throw new Error(`Ambiguous voice avatar switch: ${avatarName}`);
	if (filenameIds.size === 1) {
		switchMap[avatarName] = [...filenameIds][0];
		return switchMap[avatarName];
	} else if (iconMap[fname]) {
		switchMap[avatarName] = iconMap[fname];
		return switchMap[avatarName];
	}

	if (!skipdupelog.has(avatarName)) {
		console.log(`Error mapAvatarNameToAvatarId is missing a manual map for ${avatarName} to an avatarId`);
		skipdupelog.add(avatarName);
	}
	return switchMap[avatarName];
}

/**
 * {
 *   [avatarId]: {
 * 	   [voiceItemId]: [sourceFileName]
 *   }
 * }
 */
const voiceMap = {};
function loadVoiceMap() {
	if (voiceMap.loaded) return voiceMap;
	const starttime = Date.now();
	const filelist = fs.readdirSync(`${config.GenshinData_folder}/BinOutput/Voice/Items`);
	for (const voiceitemfile of filelist) {
		if (!voiceitemfile.endsWith('.json')) continue;

		const fileObj = require(`${config.GenshinData_folder}/BinOutput/Voice/Items/${voiceitemfile}`);

		const fetterObjList = Object.values(fileObj).filter(value => (value.GameTrigger||value.gameTrigger) === "Fetter");
		for (const fetterObj of fetterObjList) {
			for (const source of fetterObj.sourceNames||fetterObj.SourceNames||[]) {
				const avatarId = mapAvatarNameToAvatarId(source.avatarName);
				if (!voiceMap[avatarId]) voiceMap[avatarId] = {};
				if (!voiceMap[avatarId][fetterObj.gameTriggerArgs]) voiceMap[avatarId][fetterObj.gameTriggerArgs] = [];

				// delete unneeded properties
				if (source.rate === 1) delete source.rate;
				else console.log(`loadVoiceMap source.rate = ${source.rate}`);
				if (source.emotion === '') delete source.emotion;
				else console.log(`loadVoiceMap source.emotion = ${source.emotion}`);

				if (Object.keys(source).length > 2 && !Object.keys(source).includes('gender'))
					console.log(`loadVoiceMap source has extra keys: ${Object.keys(source).join(', ')}`);

				voiceMap[avatarId][fetterObj.gameTriggerArgs].push(source);
				// if (voiceMap[avatarId][fetterObj.gameTriggerArgs].length > 1) console.log(`Error loadVoiceMap filename:${voiceitemfile} gameTriggerArgs:${fetterObj.gameTriggerArgs} has multiple of the same avatarName:${source.avatarName}`);
			}
		}
	}

	voiceMap.loaded = true;
	// console.log(`loadVoiceMap elapsed time ${(Date.now()-starttime) / 1000} seconds`)
	return voiceMap;
}

module.exports = collateVoiceover;
