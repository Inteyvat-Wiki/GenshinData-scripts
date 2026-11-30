const test = require('node:test');
const assert = require('node:assert/strict');
const { createGitSource, checkSourceCompatibility } = require('./source-compatibility');
const { parse } = require('./cli');

test('compatibility checks read fixed commits, preserve exact IDs, cache only within an input and never write', () => {
    const calls = [], A = 'a'.repeat(40), B = 'b'.repeat(40);
    const git = (root, args) => {
        calls.push(args);
        if (args[0] === 'rev-parse') return args.at(-1) === 'old^{commit}' ? A : B;
        assert.equal(args[0], 'show');
        return args[1].startsWith(A) ? '[{"old":18446744073709551615}]' : '[{"new":18446744073709551615}]';
    };
    const report = checkSourceCompatibility({ sourceRoot: '.', historyRefs: ['old', 'new'] }, { git,
        checks: source => ({ names: () => {
            const one = source.excel('Example'), two = source.excel('Example');
            assert.equal(one, two);
            assert.equal(Object.values(one[0])[0], '18446744073709551615');
            return { field: Object.keys(one[0])[0] };
        } }),
    });
    assert.equal(report.passed, true);
    assert.equal(report.fullExportVerified, false);
    assert.equal(report.resourceCompatibilityVerified, false);
    assert.equal(report.writes, 0);
    assert.deepEqual(report.results.map(result => result.filesRead), [1, 1]);
    assert.deepEqual(report.results[1].checks[0].renamed, ['field']);
    assert.equal(calls.filter(args => args[0] === 'show').length, 2);
    assert(calls.every(args => ['show', 'rev-parse'].includes(args[0])));
    assert.deepEqual(calls[0], ['rev-parse', '--verify', '--end-of-options', 'old^{commit}']);
});

test('all families report failures instead of hiding an unsupported or missing witness', () => {
    const report = checkSourceCompatibility({ sourceRoot: '.', historyRefs: ['HEAD'] }, {
        git: () => 'a'.repeat(40), checks: () => ({ bad: () => { throw new Error('ambiguous witness'); }, good: () => ({ key: 'known' }), empty: () => ({}) }),
    });
    assert.equal(report.passed, false);
    assert.deepEqual(report.results[0].checks.map(check => check.passed), [false, true, false]);
    assert.match(report.results[0].checks[0].error, /ambiguous/);
    assert.match(report.results[0].checks[2].error, /No calibration/);
});

test('invalid CLI inputs and unsafe object paths are rejected without invoking Git', () => {
    assert.throws(() => parse(['check-source']), /requires --source/);
    assert.throws(() => parse(['check-source', '--source', '.', '--force']), /Unsupported check-source/);
    assert.deepEqual(parse(['check-source', '--source', '.', '--history-refs', 'old,new']).options.historyRefs, ['old', 'new']);
    const noGit = () => { throw new Error('Git must not be called'); };
    for (const ref of ['', '--help', 'HEAD\nHEAD', 'HEAD\0']) assert.throws(() => createGitSource('.', ref, noGit), /Invalid source reference/);
    const source = createGitSource('.', 'HEAD', () => 'a'.repeat(40));
    for (const file of ['../secret.json', 'BinOutput/../secret.json', 'BinOutput//secret.json', 'README.md'])
        assert.throws(() => source.read(file), /Invalid source JSON path/);
});
