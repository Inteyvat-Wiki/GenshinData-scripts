function sourceOrder(value) {
    return Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

function withSortOrder(value) {
    const sortOrder = sourceOrder(value);
    return sortOrder === undefined ? {} : { sortOrder };
}

module.exports = { sourceOrder, withSortOrder };
