const path = require('node:path');

function sourceDirectory(sourceRoot, config = require('./runtime-config')) {
    const source = sourceRoot || process.env.GENSHIN_DATA_SOURCE || config.GenshinData_folder;
    if (typeof source !== 'string' || !source.trim())
        throw new Error('sourceRoot is required. Pass prepare({ sourceRoot, ... }), set GENSHIN_DATA_SOURCE, or explicitly select a legacy JSON file with GENSHIN_DATA_CONFIG.');
    return path.resolve(source);
}
module.exports = { sourceDirectory };
