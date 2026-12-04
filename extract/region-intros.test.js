const assert = require('node:assert/strict');
const test = require('node:test');
const { regionIntroRecords } = require('./region-intros');

test('historical region descriptions and live preview text use their own text references', () => {
    const tables = {
        NewActivityExcelConfigData: [{ activityId: 5163, nameTextMapHash: 2350449587 }, { activityId: 5354 }],
        ActivityRewardAreaBannerExcelConfigData: [{ activityId: 5354 }],
        NewActivityPreviewConfigData: [{ activityID: 5354, introTitleTextMapHash: 12, descTextMapHash: 13 }],
        ManualTextMapConfigData: [],
    };
    const source = { excel: name => tables[name], text: (_language, hash) => ({ 12: 'Current title', 13: 'Current description' })[hash] };
    const records = regionIntroRecords('EN', source);
    const historical = records.variation_on_debris_and_metal;
    assert.ok(historical.description.length > 0);
    assert(historical.source.hashes.includes('4204603903'));
    assert.equal(records.current_title.description, 'Current description');
    assert.deepEqual(Object.keys(records), ['variation_on_debris_and_metal', 'current_title']);
});

test('English snake case is shared by both languages and later editions get a release suffix', () => {
    const tables = {
        NewActivityExcelConfigData: [{ activityId: 5241 }, { activityId: 5226 }],
        ActivityRewardAreaBannerExcelConfigData: [{ activityId: 5241 }],
        NewActivityPreviewConfigData: [{ activityID: 5241, introTitleTextMapHash: 12, descTextMapHash: 13 }],
        ManualTextMapConfigData: [],
    };
    const source = { excel: name => tables[name], text: (locale, hash) =>
        hash === '12' ? locale === 'EN' ? 'Land of Vibrant Stone and Flaming Springs' : '彩石与焰泉之国'
            : hash === '13' ? 'Original description' : undefined };
    const en = regionIntroRecords('EN', source), zh = regionIntroRecords('CHS', source);
    const title = 'land_of_vibrant_stone_and_flaming_springs', repeated = title + '_5_1';
    assert.deepEqual(Object.keys(en), [title, repeated]);
    assert.deepEqual(Object.keys(zh), Object.keys(en));
    assert.equal(en[title].id, 5226);
    assert.equal(en[repeated].id, 5241);
    assert.equal(zh[repeated].name, '彩石与焰泉之国');
    assert.equal(zh[repeated].releaseVersion, '5.1');
});
