const { regionIntroRecords } = require('./region-intros');
const { attachRegionIntroImages } = require('../resources/region-intro-images');

module.exports = function collateRegionIntroductions(language) {
    require('./global');
    const records = regionIntroRecords(language, {
        excel: getExcel,
        text: (locale, hash) => getLanguage(locale)[hash],
    });
    attachRegionIntroImages(records);
    return records;
};
