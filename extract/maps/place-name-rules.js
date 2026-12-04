const { isDeepStrictEqual } = require('node:util');

// PlaceNameConfig: target Map=0, SubArea=1; MapTagType BigWorld=0.
// An omitted enum is its zero value, not a wildcard. Resolve scene membership
// from MapTagData, never from a label's text, ID prefix or prefab filename.
function linkPlaceNameRules(catalogue) {
    const records = Object.values(catalogue), places = records.filter(r => r.kind === 'map_place');
    const tagScenes = new Map(), sceneTags = new Map();
    for (const { data: { tag_type = 'BigWorld', scene_ids = [] } } of records.filter(r => r.kind === 'map_tag')) {
        for (const scene of scene_ids) {
            if (!tagScenes.has(tag_type)) tagScenes.set(tag_type, new Set());
            tagScenes.get(tag_type).add(scene);
            if (!sceneTags.has(scene)) sceneTags.set(scene, new Set());
            sceneTags.get(scene).add(tag_type);
        }
    }
    const byScene = Map.groupBy(places, r => r.data.scene_id);
    const links = new Map();
    for (const rule of records.filter(r => r.kind === 'label')) {
        const { target_type = 'Map', map_tag_type = 'BigWorld', place_name_id } = rule.data;
        if (target_type !== 'Map' || typeof place_name_id !== 'string' || !place_name_id) continue;
        const scenes = tagScenes.get(map_tag_type);
        if (scenes?.size !== 1) continue;
        const [scene] = scenes;
        if (!Number.isSafeInteger(scene) || sceneTags.get(scene).size !== 1) continue;
        // PlaceNames and AreaNames can reuse IDs even within one controller.
        const matches = (byScene.get(scene) || []).filter(r => r.data.place_name_id === place_name_id);
        if (matches.length !== 1) continue;
        const place = matches[0];
        if (!links.has(place)) links.set(place, []);
        links.get(place).push({ role: 'name_rule', category: 'maps', id: rule.id });
    }
    const changed = [];
    for (const place of places) {
        const retained = place.relations.filter(r => r.role !== 'name_rule' || r.category !== 'maps');
        const next = retained.concat(links.get(place) || []);
        if (!isDeepStrictEqual(next, place.relations)) { place.relations = next; changed.push(place); }
    }
    return changed;
}
module.exports = { linkPlaceNameRules };
