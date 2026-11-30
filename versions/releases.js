const { execFileSync } = require('node:child_process');

const known = { '1a6597f5a67382119494beae22a4039a1cefc8e1': '3.3' };
const parts = value => value.split('.').map(part => part === 'x' ? 0 : Number(part));
function compareVersions(a, b) {
    const [am, an] = parts(a), [bm, bn] = parts(b);
    return am - bm || an - bn;
}
function normalizeVersion(value) {
    const [major, minor] = parts(value);
    return major === 1 && minor <= 4 ? '1.x' : `${major}.${minor}`;
}
function git(root, args, options = {}) {
    return execFileSync('git', ['-C', root, ...args], { windowsHide: true, maxBuffer: 256 * 1024 * 1024, ...options });
}
function releases(root, refs, overrides = {}, log = () => {}) {
    if (git(root, ['rev-parse', '--is-shallow-repository'], { encoding: 'utf8' }).trim() === 'true')
        throw new Error('Source record history requires a non-shallow repository');
    const seen = new Map(), result = [];
    let previous;
    for (const ref of refs) {
        let version;
        // Unlike the old index, include revisions that changed source records or
        // readable files without touching any TextMap.
        const lines = git(root, ['log', '--first-parent', '--reverse', '--format=%H%x09%s', ref, '--',
            'ExcelBinOutput', 'BinOutput', 'Readable', 'TextMap'], { encoding: 'utf8' }).trim().split('\n');
        for (const line of lines.filter(Boolean)) {
            const [commit, subject] = line.trimEnd().split('\t', 2);
            if (seen.has(commit)) { version = seen.get(commit); continue; }
            // The version in OSRELWin4.2.0_R… has no word boundaries.
            // Diff subjects carry two labels; the last is the target.
            const label = [...(subject || '').matchAll(/(?<![\d.])(\d+)\.(\d+)\.\d+(?![\d.])/g)].at(-1);
            const current = overrides[commit] || known[commit] || (label && `${Number(label[1])}.${Number(label[2])}`) || version;
            seen.set(commit, current);
            if (!current) continue; // An unlabelled prefix is not version evidence.
            if (previous && compareVersions(current, previous) < 0)
                log(`Source history label regresses ${previous} -> ${current} at ${commit}; check historyRefs and versionOverrides.`);
            version = current;
            previous = current;
            result.push({ commit, version: normalizeVersion(current) });
        }
    }
    return result;
}

module.exports = { git, releases, compareVersions, normalizeVersion };
