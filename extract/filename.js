function englishFilename(name) {
    return name.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9\s]+/g, '')
        .replace(/\s+/g, '_')
        .replace(/^_+|_+$/g, '');
}

module.exports = englishFilename;
