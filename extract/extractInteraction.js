const fs = require('fs');
const path = require('path');

const config = require('../runtime-config');

const sourceRoot = path.join(config.GenshinData_folder, 'BinOutput', 'InterAction');
const targets = [
	{
		root: path.join(config.genshin_export_folder, 'interactions'),
		manifest: path.join(config.genshin_export_folder, 'interactions.json')
	},
	{
		root: path.join(config.genshin_output_folder, 'interactions'),
		manifest: path.join(config.genshin_output_folder, 'interactions.json')
	}
];

function listJsonFiles(directory, relativeDirectory = '') {
	return fs.readdirSync(directory, { withFileTypes: true })
		.sort((a, b) => a.name.localeCompare(b.name))
		.flatMap(entry => {
			const relativePath = relativeDirectory
				? `${relativeDirectory}/${entry.name}`
				: entry.name;
			const absolutePath = path.join(directory, entry.name);

			if (entry.isDirectory()) return listJsonFiles(absolutePath, relativePath);
			if (entry.isFile() && entry.name.endsWith('.json')) return [relativePath];
			return [];
		});
}

function getManifestFiles(manifest) {
	try {
		const data = JSON.parse(fs.readFileSync(manifest, 'utf8'));
		return Array.isArray(data.files) ? data.files : [];
	} catch (e) {
		return [];
	}
}

function getTargetPath(rootPath, relativePath) {
	const root = path.resolve(rootPath);
	const target = path.resolve(root, ...relativePath.split('/'));
	if (target !== root && !target.startsWith(`${root}${path.sep}`)) {
		throw new Error(`interactions: invalid relative path ${relativePath}`);
	}
	return target;
}

function removeStaleFiles(rootPath, previousFiles, currentFiles) {
	const current = new Set(currentFiles.map(file =>
		file.endsWith('.json') ? file.slice(0, -'.json'.length) : file));
	for (const previousFile of previousFiles) {
		const relativePath = previousFile.endsWith('.json') ? previousFile : `${previousFile}.json`;
		const sourcePath = relativePath.endsWith('.json')
			? relativePath.slice(0, -'.json'.length)
			: relativePath;
		if (current.has(sourcePath)) continue;

		const targetPath = getTargetPath(rootPath, relativePath);
		if (fs.existsSync(targetPath) && fs.statSync(targetPath).isFile()) {
			fs.unlinkSync(targetPath);
		}
	}
}

function visitDialogActions(value, visit) {
	if (!value || typeof value !== 'object') return;
	const type = value.type ?? value._type;
	if (type === 'DIALOG' || type === 'DIALOG_SELECT') visit(type, value);
	for (const child of Object.values(value)) visitDialogActions(child, visit);
}

// The same Mondstadt conversation identifies the two payload fields even in
// releases that rename them. Action IDs and branch group IDs are NOT dialog IDs.
function dialogFields() {
	const anchor = path.join(sourceRoot, 'QuestDialogue/AQ/Mengde1_306/Q30610.json');
	if (!fs.existsSync(anchor)) return undefined;
	const candidates = { DIALOG: new Set(), DIALOG_SELECT: new Set() };
	visitDialogActions(JSON.parse(fs.readFileSync(anchor, 'utf8')), (type, action) => {
		for (const [key, value] of Object.entries(action)) {
			if (type === 'DIALOG' ? value === 3061001
				: Array.isArray(value) && value.includes(3061007) && value.includes(3061008)) candidates[type].add(key);
		}
	});
	return Object.fromEntries(Object.entries(candidates).map(([type, keys]) => {
		if (keys.size !== 1) throw new Error(`interactions: cannot resolve ${type} ID field in ${anchor}`);
		return [type, [...keys][0]];
	}));
}

function interactionOutput(source, fields, filename) {
	const record = JSON.parse(source);
	if (!record || typeof record !== 'object' || Array.isArray(record) || Object.hasOwn(record, 'dialogIds'))
		throw new Error(`interactions: expected a raw interaction object in ${filename}`);
	const ids = new Set();
	visitDialogActions(record, (type, action) => {
		const scalar = type === 'DIALOG';
		// Some source trees contain both readable and obfuscated scripts.
		const readableKey = scalar ? 'dialogID' : 'dialogIDList';
		const key = Object.hasOwn(action, readableKey) ? readableKey : fields?.[type] ?? readableKey;
		const value = action[key];
		if (value === undefined && fields) return; // An action may omit its payload.
		const values = scalar ? [value] : value;
		if (!Array.isArray(values) || !values.every(id => Number.isSafeInteger(id) && id >= 0))
			throw new Error(`interactions: unresolved or invalid ${type} ${key} in ${filename}`);
		for (const id of values) if (id > 0) ids.add(id);
	});
	// Add metadata without reserializing source numbers (some exceed JS integer precision).
	return source.replace('{', `{"dialogIds":${JSON.stringify([...ids])}${Object.keys(record).length ? ',' : ''}`);
}

function writeIfChanged(targetPath, content) {
	if (fs.existsSync(targetPath) && fs.readFileSync(targetPath, 'utf8') === content) return false;
	fs.mkdirSync(path.dirname(targetPath), { recursive: true });
	fs.writeFileSync(targetPath, content);
	return true;
}

function writeManifest(manifestPath, files) {
	const givings = require(path.join(config.GenshinData_folder, 'ExcelBinOutput', 'GivingExcelConfigData.json'));
	const groups = new Map(require(path.join(config.GenshinData_folder, 'ExcelBinOutput', 'GivingGroupExcelConfigData.json'))
		.map(group => [group.id, group]));
	const manifest = {
		source: 'BinOutput/InterAction',
		files: files.map(file => file.slice(0, -'.json'.length)),
		givings: Object.fromEntries(givings.map(giving => [giving.id, {
			...(giving.givingGroupIds?.length ? {
				choices: [...new Set(giving.givingGroupIds.flatMap(id => groups.get(id)?.itemIds || []))].map(id => ({ id })),
				count: giving.givingGroupCount
			} : {}),
			items: (giving.exactItems || []).filter(item => item.id)
				.map(item => ({ id: item.id, count: item.count || 1 })),
			remove: giving.isRemoveItem === true
		}]))
	};

	fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
	fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, '\t'));
}

function exportInteraction() {
	const starttime = Date.now();
	if (!fs.existsSync(sourceRoot)) {
		console.log(`interactions source folder does not exist: ${sourceRoot}`);
		return;
	}

	const files = listJsonFiles(sourceRoot);
	const fields = dialogFields();
	let copied = 0;
	for (const file of files) {
		const output = interactionOutput(fs.readFileSync(path.join(sourceRoot, file), 'utf8'), fields, file);
		for (const target of targets) if (writeIfChanged(getTargetPath(target.root, file), output)) copied++;
	}
	for (const target of targets) {
		removeStaleFiles(target.root, getManifestFiles(target.manifest), files);
		writeManifest(target.manifest, files);
	}
	console.log(`done interactions: ${files.length} files, ${copied} updated in ${(Date.now() - starttime) / 1000} seconds`);
}

module.exports = exportInteraction;
