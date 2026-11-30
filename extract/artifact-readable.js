// Slot suffixes are part of the shipped Readable file names.
const slots = { EQUIP_BRACER: 4, EQUIP_NECKLACE: 2, EQUIP_SHOES: 5, EQUIP_RING: 1, EQUIP_DRESS: 3 };

function artifactReadableName(setId, type, language) {
    return Object.hasOwn(slots, type) ? `Relic${setId}_${slots[type]}${language === 'CHS' ? '' : '_' + language}` : undefined;
}

module.exports = { artifactReadableName };
