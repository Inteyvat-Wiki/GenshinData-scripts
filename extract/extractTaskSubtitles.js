const { GenshinData_folder } = require('../runtime-config');
const { collectTables, localize, readTextMap } = require('./subtitles/tables');

let tables;
module.exports = function collateTaskSubtitles(language) {
    if (!['CHS', 'EN'].includes(language)) throw new Error('Unsupported task subtitle language: ' + language);
    const texts = readTextMap(GenshinData_folder, language);
    tables ??= collectTables(GenshinData_folder, language === 'CHS' ? texts : readTextMap(GenshinData_folder, 'CHS'));
    return localize(tables, texts);
};
