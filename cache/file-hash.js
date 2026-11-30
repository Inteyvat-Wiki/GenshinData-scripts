const fs = require('node:fs');
const { createHash } = require('node:crypto');

// These reads are synchronous. Reuse one bounded buffer instead of allocating
// and clearing 1 MiB for each of tens of thousands of small input files.
// Only the bytes actually read enter the digest; nothing is cached by path/date.
const buffer = Buffer.allocUnsafe(1024 * 1024);
function fileHash(file) {
    const hash = createHash('sha256'), fd = fs.openSync(file, 'r');
    try {
        let size;
        while ((size = fs.readSync(fd, buffer, 0, buffer.length, null))) hash.update(buffer.subarray(0, size));
    } finally { fs.closeSync(fd); }
    return hash.digest('hex');
}

module.exports = { fileHash };
