const { resolveDocumentField, localizationIds, readablePath } = require('./readable');

function equipmentPathKind(file) {
    const name = file.split('/').at(-1);
    if (/^Weapon\d+(?:_[A-Z]{2,3})?(?:\.txt)?$/i.test(name)) return 'weapon';
    if (/^Relic\d+_\d+(?:_[A-Z]{2,3})?(?:\.txt)?$/i.test(name)) return 'artifact';
    return undefined;
}

/** Identify other publication categories from source references, never document titles. */
function createDocumentKind(documents, localizations, weapons, books, materials) {
    const field = resolveDocumentField(documents);
    const documentById = new Map(documents.map(row => [row.id, row]));
    const localizationById = new Map(localizations.map(row => [row.id, row]));
    const weaponIds = new Set(weapons.map(row => row.storyId));
    const bookByDocument = new Map(books.map(row => [row.materialId, row]));
    const materialById = new Map(materials.map(row => [row.id, row]));
    const bookSignatures = new Set(), sets = new Map();
    const signature = ids => ids.join(',');
    for (const [id, book] of bookByDocument) {
        const ids = localizationIds(documentById.get(id), field);
        if (ids.length) bookSignatures.add(signature(ids));
        const setId = materialById.get(id)?.setID;
        if (!Number.isSafeInteger(setId) || setId <= 0) continue;
        const set = sets.get(setId) || [];
        set.push({ids, order: book.sortOrder});
        sets.set(setId, set);
    }
    for (const set of sets.values()) {
        if (set.length > 1 && set.every(row => row.ids.length && Number.isSafeInteger(row.order))
            && new Set(set.map(row => row.order)).size === set.length) {
            // Only a complete ordered collection is a collected-edition match.
            bookSignatures.add(signature(set.sort((a, b) => a.order - b.order).flatMap(row => row.ids)));
        }
    }
    return document => {
        if (weaponIds.has(document.id)) return 'weapon';
        const ids = localizationIds(document, field);
        // Some unused weapons have no storyId mapping. Both language paths
        // are checked together so classification cannot depend on query language.
        const kinds = ids.map(id => {
            const row = localizationById.get(id);
            const paths = ['CHS', 'EN'].map(lang => readablePath(row, lang)).filter(Boolean);
            const kind = paths[0] && equipmentPathKind(paths[0]);
            return kind && paths.every(file => equipmentPathKind(file) === kind) ? kind : undefined;
        });
        if (kinds[0] && kinds.every(kind => kind === kinds[0])) return kinds[0];
        if (bookByDocument.has(document.id) || ids.length && bookSignatures.has(signature(ids))) return 'book';
        return 'standalone';
    };
}

module.exports = { createDocumentKind };
