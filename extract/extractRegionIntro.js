const { regionIntroRecords } = require('./region-intros');

module.exports = function collateRegionIntroductions(language) {
    require('./global');
    return regionIntroRecords(language, {
        excel: getExcel,
        text: (locale, hash) => getLanguage(locale)[hash],
    });
};
