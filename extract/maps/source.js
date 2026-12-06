const fs = require('node:fs');
const path = require('node:path');
const { parseSource } = require('../source-json');

// Reading is separate from semantic parsing so fixtures never load the real game.
function createSource(root, text) {
    const cache = new Map();
    function read(file) {
        if (!cache.has(file)) cache.set(file, parseSource(fs.readFileSync(path.join(root, file), 'utf8')));
        return cache.get(file);
    }
    function walkFiles(directory) {
        return fs.readdirSync(path.join(root, 'BinOutput', directory), { recursive: true, withFileTypes: true })
            .filter(entry => entry.isFile() && entry.name.endsWith('.json'))
            .map(entry => path.relative(path.join(root, 'BinOutput'), path.join(entry.parentPath, entry.name)).replaceAll('\\', '/').slice(0, -5)).sort();
    }
    return {
        extended: true,
        excel: table => read(`ExcelBinOutput/${table}.json`),
        optionalExcel: table => {
            const file = `ExcelBinOutput/${table}.json`;
            return fs.existsSync(path.join(root, file)) ? read(file) : [];
        },
        bin: file => {
            if (/^Scene\/WorldArea(?:\/|$)/i.test(file)) throw new Error('WorldArea geometry must come from client resources');
            if (file === 'Map/MapArea/ConfigMapArea') throw new Error('MapArea configuration must come from client resources');
            return read(`BinOutput/${file}.json`);
        },
        files: directory => {
            if (/^Scene\/WorldArea(?:\/|$)/i.test(directory)) throw new Error('WorldArea geometry must come from client resources');
            return fs.readdirSync(path.join(root, 'BinOutput', directory), { withFileTypes: true })
                .filter(entry => entry.isFile() && entry.name.endsWith('.json')).map(entry => `${directory}/${entry.name.slice(0, -5)}`).sort();
        },
        walkFiles,
        matchingFiles: (directory, needles) => walkFiles(directory).filter(file => {
            const content = fs.readFileSync(path.join(root, 'BinOutput', file + '.json'), 'utf8');
            return needles.some(needle => content.includes(needle));
        }),
        text,
    };
}
module.exports = { createSource, parseSource };
