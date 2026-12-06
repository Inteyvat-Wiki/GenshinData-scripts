const fs = require('node:fs');
const path = require('node:path');

// Legacy configuration is opt-in. Never discover config in the installed package
// or an adjacent checkout. Child extraction options override this legacy input.
const file = process.env.GENSHIN_DATA_CONFIG;
function readConfig() {
    if (!file) return {};
    const location = path.resolve(file);
    try {
        const config = JSON.parse(fs.readFileSync(location, 'utf8'));
        for (const key of ['GenshinData_folder', 'genshin_export_folder', 'genshin_output_folder', 'vo_file', 'AudioAssets_folder']) {
            if (typeof config[key] === 'string' && config[key].trim()) config[key] = path.resolve(path.dirname(location), config[key]);
        }
        return config;
    }
    catch (error) { throw new Error(`Cannot read GENSHIN_DATA_CONFIG at ${file}: ${error.message}`, { cause: error }); }
}
module.exports = {
    ...readConfig(),
    ...(process.env.GENSHIN_DATA_RUNTIME_CONFIG ? JSON.parse(process.env.GENSHIN_DATA_RUNTIME_CONFIG) : {}),
};
