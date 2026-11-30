// Keep out-of-range integer IDs exact, without turning float sentinels into IDs.
function parseSource(json) {
    return JSON.parse(json, (_key, value, context) => {
        if (!Number.isInteger(value) || Number.isSafeInteger(value)) return value;
        if (!context?.source) throw new Error('Exact source integers require Node 22+');
        return /^-?\d+$/.test(context.source) ? context.source : value;
    });
}

module.exports = { parseSource };
