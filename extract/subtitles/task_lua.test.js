const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function fixture(roots) {
    class Inspector {
        constructor(source, root, _configs, _shares, bubble) {
            this.root = root; this.source = source; this.bubble = bubble;
            this.owner = 123; this.actor = {OnSubStart12301: true};
        }
        load() {
            if (this.root.failLoad || this.bubble && this.root.failBubble) throw new Error('unsupported actor');
            return this.root.config || {};
        }
        inspect(_method, kind) {
            if (this.root.failInspect) throw new Error('unsupported opcode');
            return kind === 'narration' ? [{id: this.source, method: 'QuestNarratorTask'}] : [];
        }
    }
    const context = {module: {exports: {}}, console: {log() {}}, require: name => {
        if (name === 'node:path') return path;
        if (name === 'node:fs') return {existsSync: () => true, readdirSync: () =>
            Object.keys(roots).map(name => ({name, isDirectory: () => false}))};
        if (name === '../../runtime-config') return {};
        if (name === '../../runtime-paths') return {luaDirectory: () => '/lua'};
        if (name === './lua_bubble_rules') return {bubble_call_identity: call => call.id};
        if (name === './lua') return {lua_bubble_methods: new Set(['CreateSpeechBubbleTask']), LuaInspector: Inspector,
            read_lua(file) { const root = roots[path.basename(file)]; if (root.failRead) throw new Error('truncated'); return root; },
            read_lua_share_config(_file, root) { if (root.failShare) throw new Error('bad share'); return root.share; },
        };
        throw new Error(`Unexpected dependency: ${name}`);
    }};
    vm.runInNewContext(fs.readFileSync(require.resolve('./task_lua'), 'utf8'), context);
    return context.module.exports.get_task_lua_placements;
}
const root = extras => ({constants: [], children: [], ...extras});

test('one malformed Lua file cannot silently yield a partial or memoized-success subtitle result', () => {
    for (const [failure, pattern] of [
        [{failRead: true}, /bytecode.*bad.lua.*truncated/],
        [{constants: ['MainID'], failLoad: true}, /quest config.*bad.lua/],
        [{failShare: true}, /share config.*bad.lua/],
        [{failLoad: true}, /actor.*bad.lua/],
        [{constants: ['CreateSpeechBubbleTask'], failBubble: true}, /speech bubble.*bad.lua/],
        [{failInspect: true}, /bad.lua:OnSubStart12301:narration/],
    ]) {
        const roots = {'a-good.lua': root(), 'bad.lua': root(failure)};
        const get = fixture(roots);
        assert.throws(() => get('narration'), pattern);
        assert.throws(() => get('speech_bubble'), pattern, 'failure cannot leave the other mode apparently complete');
        roots['bad.lua'] = root();
        assert.equal(get('narration').get(123).length, 2, 'corrected inputs can be retried without a partial cache');
        assert.equal(get('narration').get(123).length, 2);
    }
});

test('ambiguous quest/share configs fail rather than dropping their subtitles', () => {
    for (const [extras, pattern] of [
        [{constants: ['MainID'], config: {MainID: 123}}, /ambiguous config for Quest 123/],
        [{share: {id: 123, data: {}}}, /ambiguous share config for Quest 123/],
    ]) {
        const get = fixture({'a.lua': root(extras), 'b.lua': root(extras)});
        assert.throws(() => get('narration'), pattern);
        assert.throws(() => get('narration'), pattern);
    }
    assert.throws(() => fixture({})('narration'), /No Lua bytecode/);
    assert.throws(() => fixture({})('unknown'), /Unknown task subtitle mode/);
});
