const test = require('node:test'), assert = require('node:assert/strict');
const { annotateLevelTagStates, decodeLevelTagGroups, decodeLevelTagGroups72, profileForPayload,
    PROFILE, SHA256, PROFILE_72, SHA256_72 } = require('./level-tag-groups');
function fixture() {
    const records = {};
    for (const [index, tag] of [108,109,110].entries()) {
        const area = 51+index;
        records[`map-area-${area}`] = {id:`map-area-${area}`,kind:'map_area',relations:[],data:{area_id:area,state_model:{mode:'level-tag',initial_open:true}}};
        records[`level-tag-${tag}`] = {id:`level-tag-${tag}`,kind:'level_tag',relations:[],data:{tag_id:tag,map_areas:[{area_id:area}]}};
        records[`image-${area}`] = {id:`image-${area}`,kind:'resource',relations:[{role:'map_area',id:`map-area-${area}`},{role:'variant_controller',id:`controller-${area}`}],
            data:{category:'atlas-image',area_variants:[{area_id:area,index:0}]}};
    }
    for (const [step,tag] of [[7405349,109],[7405369,110]]) records[`quest-event-${step}-finish-4`] = {id:`quest-event-${step}-finish-4`,kind:'quest_event',
        relations:[{role:'target',category:'maps',id:`level-tag-${tag}`}],data:{action:'QUEST_EXEC_CHANGE_SCENE_LEVEL_TAG',quest_id:step,phase:'finish',parameters:[String(tag)],target_ids:[tag]}};
    return records;
}
const cache = {source:{sha256:SHA256},groups:[{id:45,groups:[[108,109,110]],initial:[108]}]};
test('native level series supplies initial and sibling state writes without guessing missing indices', () => {
    const records = fixture(); annotateLevelTagStates(records,cache);
    assert.deepEqual([51,52,53].map(id => records[`map-area-${id}`].data.level_tag_state.initial_visible),[true,false,false]);
    assert.deepEqual(records['map-area-51'].data.level_tag_state.members,[108,109,110]);
    assert.equal(records['quest-event-7405349-finish-4'].data.level_tag_change.tag_id,109);
    assert.equal(records['quest-event-7405369-finish-4'].data.level_tag_change.execution_order,4);
    assert.equal(records['level-tag-108'].data.map_areas[0].index,undefined); // original omission preserved
    const before = JSON.stringify(records); annotateLevelTagStates(records,cache); assert.equal(JSON.stringify(records),before);
    records['image-51'].data.area_variants.push({area_id:51,index:1}); annotateLevelTagStates(records,cache);
    assert.equal(records['map-area-51'].data.level_tag_state,undefined);
    records.extra = {kind:'map_trigger',relations:[{role:'target',id:'level-tag-109'}],data:{}}; annotateLevelTagStates(records,cache);
    assert.equal(records['map-area-52'].data.level_tag_state,undefined);
    assert.throws(()=>decodeLevelTagGroups(Buffer.alloc(4)),/Unsupported/);
});
test('numeric quest target whitespace is normalized without rewriting raw parameters', () => {
    const records=fixture(), event=records['quest-event-7405349-finish-4'];
    event.data.parameters=[' 109'];event.data.target_ids=[];event.relations=[];
    annotateLevelTagStates(records,cache);
    assert.deepEqual(event.data.parameters,[' 109']);assert.deepEqual(event.data.target_ids,[109]);
    assert.equal(event.data.level_tag_change.profile,PROFILE);assert.equal(event.relations[0].id,'level-tag-109');
});

test('7.2 level tag groups keep tag membership, initial values and cooldown', () => {
    const u32 = n => { const bytes = Buffer.alloc(4); bytes.writeUInt32LE(n >>> 0); return bytes; };
    const bytes = Buffer.concat([u32(0xb4d296b6), ...Array.from({ length: 76 }, (_, i) => {
        const first = 100000 + 2 * i;
        return Buffer.concat([Buffer.of(0x21, 0x8b), u32((7 + 3) ^ 0xdd843e5d),
            u32(0xf6ecbdea), u32(0x2659b0da + first), u32(0x3d1baa33), Buffer.of(0x62),
            u32(0x3f83685e ^ 2), ...[first, first + 1].map(id => u32((id ^ 0x18d0f) + 0xab294107)),
            Buffer.of(0x63, 0x63), u32(((i + 1) ^ 0x17) + 0xd64b3f00)]);
    })]);
    const rows = decodeLevelTagGroups72(bytes);
    assert.deepEqual(rows[0], { id: 1, groups: [[100000, 100001]], initial: [100000], cooldown: 3, offset: 4, bytes: 37 });
    assert.equal(rows.at(-1).id, 76);
    assert.throws(() => decodeLevelTagGroups72(bytes.subarray(0, -1)));
    assert.throws(() => decodeLevelTagGroups(bytes), /Unsupported LevelTagGroups payload/);
    assert.equal(profileForPayload(SHA256_72), PROFILE_72);
    assert.equal(profileForPayload(SHA256), PROFILE);
    const records = fixture();
    annotateLevelTagStates(records, { ...cache, parser: PROFILE_72 });
    assert.equal(records['map-area-51'].data.level_tag_state.profile, PROFILE_72);
});
