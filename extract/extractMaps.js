const { buildMaps } = require('./maps/catalogue');
const { createSource } = require('./maps/source');
let source;
function collateMaps(language) {
    require('./global');
    source ||= createSource(config.GenshinData_folder, (lang, hash) => getLanguage(lang)[String(hash)] || '');
    const records = buildMaps(language, source);
    Object.assign(records, require('./maps/cross-scenes').crossSceneRecords(source, language));
    return records;
}
module.exports = collateMaps;
