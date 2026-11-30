const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

function withInteractionFixture(check) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'inteyvat-interaction-test-'));
    try {
        const source = path.join(root, 'input');
        const input = path.join(source, 'BinOutput/InterAction/sub/example.json');
        fs.mkdirSync(path.dirname(input), { recursive: true });
        const write = (text, time) => {
            fs.writeFileSync(input, text);
            fs.utimesSync(input, time, time);
        };
        const timestamp = new Date('2020-01-01T00:00:00Z');
        const targets = [path.join(root, 'export'), path.join(root, 'output')];
        const config = { GenshinData_folder: source, genshin_export_folder: targets[0], genshin_output_folder: targets[1] };
        const context = { module: { exports: {} }, console: { log() {} }, require: name => {
            if (name === '../runtime-config') return config;
            if (name.endsWith('GivingExcelConfigData.json') || name.endsWith('GivingGroupExcelConfigData.json')) return [];
            return require(name);
        } };
        vm.runInNewContext(fs.readFileSync(require.resolve('./extractInteraction'), 'utf8'), context);
        const run = context.module.exports;
        const outputs = targets.map(target => path.join(target, 'interactions/sub/example.json'));
        check({ write, timestamp, source, run, outputs });
    } finally {
        assert.equal(path.dirname(root), os.tmpdir());
        assert.ok(path.basename(root).startsWith('inteyvat-interaction-test-'));
        fs.rmSync(root, { recursive: true, force: true });
    }
}

test('interaction re-export upgrades raw files and detects changes across restored and older input timestamps', () =>
    withInteractionFixture(({ write, timestamp, run, outputs }) => {
        const sourceDialog = id => JSON.stringify({ group: [[{ type: 'DIALOG', dialogID: id }]] });
        const check = id => {
            for (const output of outputs) assert.deepEqual(JSON.parse(fs.readFileSync(output, 'utf8')),
                { dialogIds: [id], ...JSON.parse(sourceDialog(id)) });
        };
        for (const output of outputs) {
            fs.mkdirSync(path.dirname(output), { recursive: true });
            fs.writeFileSync(output, sourceDialog(1));
        }
        write(sourceDialog(1), timestamp); run(); check(1);

        write(sourceDialog(2), timestamp); run(); check(2);
        write(sourceDialog(3), new Date('2010-01-01T00:00:00Z')); run(); check(3);

        const unchanged = outputs.map(output => fs.statSync(output).mtimeMs);
        write(sourceDialog(3), new Date('2030-01-01T00:00:00Z')); run();
        assert.deepEqual(outputs.map(output => fs.statSync(output).mtimeMs), unchanged, 'identical content does not rewrite output');
        write(sourceDialog(100), timestamp); run(); check(100);
    }));

test('calibrates dialog and option IDs without indexing action/branch IDs or changing raw numbers', () =>
    withInteractionFixture(({ write, timestamp, source, run, outputs }) => {
        const anchor = path.join(source, 'BinOutput/InterAction/QuestDialogue/AQ/Mengde1_306/Q30610.json');
        fs.mkdirSync(path.dirname(anchor), { recursive: true });
        const script = { group: [[
            { _type: 'DIALOG', renamedA: 3061001, actionId: 9 },
            { type: 'DIALOG_SELECT', renamedB: [3061007, 3061008], groupIds: [7, 8] },
        ]] };
        fs.writeFileSync(anchor, JSON.stringify(script));
        const raw = '{"uint64":18446744073709551615,"group":[[{"_type":"DIALOG","renamedA":50,"actionId":77},'
            + '{"type":"DIALOG_SELECT","renamedB":[52,51,50],"groupIds":[1,2,3]},'
            + '{"type":"CAMERA_MOVE","renamedA":99},{"type":"DIALOG","actionId":88},'
            + '{"type":"DIALOG","dialogID":53},{"type":"DIALOG_SELECT","dialogIDList":[54,51]}]]}';
        write(raw, timestamp); run();
        for (const output of outputs) {
            const text = fs.readFileSync(output, 'utf8');
            assert.match(text, /18446744073709551615/);
            assert.deepEqual(JSON.parse(text), { ...JSON.parse(raw), dialogIds: [50, 52, 51, 53, 54] });
        }
        write('{}', timestamp); run();
        for (const output of outputs) assert.deepEqual(JSON.parse(fs.readFileSync(output)), { dialogIds: [] });
        script.group[0][0].ambiguous = 3061001;
        fs.writeFileSync(anchor, JSON.stringify(script));
        assert.throws(run, /cannot resolve DIALOG ID field/);
    }));
