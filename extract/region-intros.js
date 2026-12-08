const history = require('./region-intro-history');
const englishFilename = require('./filename');

// The preview table supplies the current text. Use the release of the activity
// itself, since many old rows were added to that table retroactively.
const previewVersions = {
    5241: '5.1', 5239: '5.2', 5258: '5.5', 5282: '5.8', 5284: '6.0',
    5306: '6.3', 5321: '6.5', 5332: '6.7', 5340: '7.0', 5354: '7.2',
};

const { languages: supportedLanguages } = require('../cache/registry');

function regionIntroRecords(language, source) {
    if (!Object.hasOwn(supportedLanguages, language)) throw new Error(`Unsupported region introduction language: ${language}`);
    const activities = new Map(source.excel('NewActivityExcelConfigData').map(row => [row.activityId, row]));
    const banners = source.excel('ActivityRewardAreaBannerExcelConfigData');
    const previews = new Map(source.excel('NewActivityPreviewConfigData').map(row => [row.activityID, row]));
    const manual = new Map(source.excel('ManualTextMapConfigData').map(row => [row.textMapId, row.textMapContentTextMapHash]));
    const records = new Map();

    function add(id, releaseVersion, file, fields, load) {
        const english = load('EN', 'title');
        const title = language === 'EN' ? english : load(language, 'title');
        const description = load(language, 'description');
        const base = englishFilename(english.text);
        if (!base || !title.text.trim() || !description.text.trim())
            throw new Error(`Missing region introduction text: ${language}/${id}`);
        if (records.has(id)) throw new Error(`Duplicate region introduction activity: ${id}`);
        records.set(id, { base, data: { id, name: title.text, description: description.text, releaseVersion,
            source: { file, hashes: [...new Set([title.hash, description.hash].filter(Boolean).map(String))], fields } } });
    }

    const lookup = (locale, hash) => ({ hash, text: hash ? source.text(locale, String(hash)) || '' : '' });
    for (const [id, saved] of Object.entries(history)) {
        const activity = activities.get(Number(id));
        if (!activity) continue;
        const load = (locale, role) => {
            const current = lookup(locale, manual.get(saved.keys[role]));
            return current.text ? current : { hash: saved.hashes[role], text: saved[locale]?.[role] || saved.EN[role] };
        };
        add(Number(id), saved.version, 'ExcelBinOutput/ManualTextMapConfigData.json', Object.values(saved.keys), load);
    }
    for (const banner of banners) {
        const id = banner.activityId;
        const version = previewVersions[id];
        if (!version) continue;
        const activity = activities.get(id);
        const preview = previews.get(id);
        if (!activity || !preview) continue;
        add(id, version, 'ExcelBinOutput/NewActivityPreviewConfigData.json', ['introTitleTextMapHash', 'descTextMapHash'],
            (locale, role) => {
                if (role === 'description') return lookup(locale, preview.descTextMapHash);
                const title = lookup(locale, preview.introTitleTextMapHash);
                return title.text ? title : lookup(locale, activity.nameTextMapHash);
            });
    }

    // English filenames stay identical across languages. Keep the earliest
    // edition at the bare title; later homonyms append the source release.
    const ordered = [...records.values()].sort((a, b) =>
        a.data.releaseVersion.localeCompare(b.data.releaseVersion, 'en', { numeric: true }) || a.data.id - b.data.id);
    const titles = new Set(ordered.map(({ base }) => base));
    const output = new Map();
    for (const { base, data } of ordered) {
        const repeated = output.has(base);
        const filename = repeated ? `${base}_${data.releaseVersion.replace('.', '_')}` : base;
        if (output.has(filename) || (repeated && titles.has(filename)))
            throw new Error(`Region introduction filename collision: ${filename}`);
        output.set(filename, data);
    }
    return Object.fromEntries(output);
}

module.exports = { regionIntroRecords };
