// Manually verified boundaries, not a rule for filtering all "(test)" rows.
// A hidden quest can contain genuine content. Only use this list when the
// older incarnation is not the same content as the current exported entry.
const firstContent = {
    MainQuestExcelConfigData: {
        2016: '2.1', // 2.0: unreleased island-escape placeholder.
        // 4.2 titles/descriptions are UNRELEASED and have no English text.
        74149: '4.3', 74150: '4.3', 74151: '4.3', 74153: '4.3',
        74154: '4.3', 74156: '4.3', 74157: '4.3',
        76058: '6.5', // 6.0–6.4: generic hidden test, not the published afterword.
        77114: '7.2', // 7.0–7.1: unreleased hidden prerequisite for a different quest.
    },
    MaterialExcelConfigData: {
        // 4.2: the Chinese title and description are both test strings.
        120715: '4.3', 120716: '4.3',
    },
    DocumentExcelConfigData: {
        121456: '6.3', // 6.2: test title, without any resolvable CHS or EN pages.
    },
};

function firstContentVersion({ table, id }) {
    return firstContent[table]?.[id];
}

module.exports = { firstContentVersion };
