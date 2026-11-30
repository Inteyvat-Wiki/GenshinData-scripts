const test = require('node:test');
const assert = require('node:assert/strict');
const { createDocumentKind } = require('./document-kind');

test('classifies readable ownership from explicit links and complete localization references', () => {
    const doc = (id, ...pages) => ({ id, inferredKey: pages });
    const documents = [doc(100110, 200001), doc(1, 20), doc(2, 21), doc(3, 22), doc(4, 23),
        doc(5, 24), doc(6, 23, 24), doc(7, 24, 23), doc(8, 23, 99), doc(9, 23), doc(10, 20, 21), doc(11, 25)];
    const paths = (id, chs, en) => ({ id, chs: `ART/UI/Readable/CHS/${chs}`, en: `ART/UI/Readable/EN/${en}` });
    const localizations = [paths(20, 'Weapon11111', 'Weapon11111_EN'), paths(21, 'Relic15001_4', 'Relic15001_4_EN'),
        paths(22, 'Book22', 'Book22_EN'), paths(23, 'Book23', 'Book23_EN'), paths(24, 'Book24', 'Book24_EN'),
        paths(25, 'Book25', 'Weapon11112_EN')];
    const classify = createDocumentKind(documents, localizations, [{storyId: 3}],
        [{materialId: 5, sortOrder: 2}, {materialId: 4, sortOrder: 1}], [{id: 4, setID: 10}, {id: 5, setID: 10}]);
    assert.deepEqual(documents.map(classify), ['standalone', 'weapon', 'artifact', 'weapon', 'book',
        'book', 'book', 'standalone', 'standalone', 'book', 'standalone', 'standalone']);
});
