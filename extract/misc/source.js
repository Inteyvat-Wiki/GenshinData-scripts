const fs = require('node:fs');
const path = require('node:path');

const { parseSource } = require('../source-json');

const cache = new Map();
function excel(table) {
    require('../global');
    const file = path.join(config.GenshinData_folder, 'ExcelBinOutput', `${table}.json`);
    if (!cache.has(file)) cache.set(file, parseSource(fs.readFileSync(file, 'utf8')));
    return cache.get(file);
}
function text(language, hash) {
    require('../global');
    return hash == null ? '' : getLanguage(language)[String(hash)] || '';
}

module.exports = { excel, text, parseSource };
