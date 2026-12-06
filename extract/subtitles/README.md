# Task subtitle table inputs

`tasksubtitles` contains 64 fixed transport shards per language (CHS, EN).
Look up a table ID or TextMap hash in shard `1 + floor(id / 1000) % 64`.
The shards contain source dialogue candidates and their file/list position,
group membership, reminders, NPC name hashes and verbatim referenced TextMap
strings. Missing translations are absent; rows and colliding source IDs are
not selected by language, quest or script coverage.

The Wiki assembles events from these records and its configured bytecode input.
Older quest-keyed subtitle exports are not compatible with this schema; prepare
a new snapshot without removing historical data.
