const fs = require('node:fs');
const path = require('node:path');
const { validatePng } = require('@inteyvat-wiki/resource-tools');

// Archive paths are pinned independently of the text source. The 5.0 and 5.1
// activities reference the same sprite. The two 5.8 sprite references are kept.
const byActivity = {
    5064: ['UI_Activity_Michiae_Bg'],
    5075: ['UI_Activity_Chasm_Bg'],
    5093: ['UI_Activity_Sumeru_Bg'],
    5102: ['UI_Activity_Sumeru_CWSM_Bg'],
    5126: ['UI_Activity_Sumeru_QHSD_Bg'],
    5131: ['UI_Activity_Sumeru_TMHY_Bg'],
    5158: ['UI_Activity_Fontaine_Panorama'],
    5163: ['UI_Activity_Fountaine_FDKXY_Bg'],
    5168: ['UI_Activity_Fountaine_FDFYT_Bg'],
    5180: ['UI_Activity_ChenyuValley_Bg'],
    5196: ['UI_Activity_Deep_Bg'],
    5226: ['UI_Activity_Natlan_Bg'],
    5241: ['UI_Activity_Natlan_Bg'],
    5239: ['UI_Activity_HJC_Bg'],
    5258: ['UI_Activity_Natlan_5_5_Bg'],
    5282: ['UI_Activity_ConfigTheNatlan_5_8_Bg', 'UI_Activity_ConfigTheNatlan_5_8_Bg02'],
    5284: ['UI_Activity_ConfigTheNodKrai_6_0_Bg'],
    5306: ['UI_Activity_ConfigTheNodKrai_6_3_Bg'],
    5321: ['UI_Activity_ConfigTheFirmament_6_5_Bg'],
    5332: ['UI_Activity_ConfigTheNodKrai_6_7Bg'],
    5340: ['UI_Activity_ConfigTheSnezhnaya_7_0_Bg'],
    5354: ['UI_Activity_ConfigTheSnezhnaya_7_2_Bg'],
};

const imagePath = name => path.join(__dirname, 'region-intro-images', name + '.png');
const imageFiles = () => [...new Set(Object.values(byActivity).flat())].sort().map(imagePath);

function attachRegionIntroImages(records) {
    for (const record of Object.values(records)) {
        const names = byActivity[record.id] || [];
        record.backgroundImages = names.map(name => {
            const file = imagePath(name);
            const { sha256, width, height } = validatePng(fs.readFileSync(file));
            return { file, sha256, width, height };
        });
    }
}

module.exports = { attachRegionIntroImages, imageFiles };
