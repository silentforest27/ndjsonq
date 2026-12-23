# ndjsonq

`ndjsonq` is a dependency-free Node.js command-line tool for filtering,
projecting, and formatting newline-delimited JSON records. It streams
input line by line, so it can handle large files without loading them entirely
into memory.

## Features

- Filter records with a small expression language.
- Transform matching records with `--map`.
- Select a subset of fields from each record.
- Omit selected fields from each record with `--omit`.
- Sort matching records with `--sort` or `--sort-by`, including multiple comma-separated keys.
- Skip and limit matching records.
- Count matching records.
- Output matching records as a JSON array.
- Output as JSON Lines, compact JSON, or pretty-printed JSON.
- Pretty-print JSON with configurable indentation using `--indent`.
- Output raw string records without JSON quotes with `--raw`.
- Sort object keys in JSON output with `--sort-keys`.
- Omit duplicate output records with `--unique`.
- Return a failing exit status when no records match with `--exit-status`.
- Read from one or more files, or standard input.

## Requirements

- Node.js 18 or newer.

## Installation

```sh
npm install -g .
```

Or run directly from the repository:

```sh
node bin/ndjsonq.js --help
```

## Usage

```sh
# Keep active users who are at least 18 years old
ndjsonq data.ndjson 'age >= 18 && status == "active"'

# Combine several input files
ndjsonq a.ndjson b.ndjson 'id > 1'

# Transform matching records
ndjsonq --map 'id * 10' data.ndjson 'id > 1'

# Select only a few fields
ndjsonq --select id,name,status data.ndjson

# Omit sensitive fields
ndjsonq --omit password,secret data.ndjson

# Sort matching records by a field
ndjsonq --sort-by id data.ndjson

# Sort matching records in descending order
ndjsonq --sort-by 'score desc' data.ndjson

# Sort matching records with colon syntax
ndjsonq --sort-by 'id:desc' data.ndjson

# Sort by multiple keys
ndjsonq --sort-by 'score desc, id' data.ndjson

# Count matching records
ndjsonq --count data.ndjson 'role == "admin"'

# Collect matching records into a JSON array
ndjsonq --array --limit 10 data.ndjson 'score > 90'

# Pretty-print the first ten matching records
ndjsonq --format pretty --limit 10 data.ndjson 'score > 90'

# Pretty-print with four-space indentation
ndjsonq --indent 4 data.ndjson

# Output raw string records without JSON quotes
ndjsonq --raw data.ndjson

# Sort object keys in output
ndjsonq --sort-keys data.ndjson

# Omit duplicate output records
ndjsonq --unique data.ndjson

# Fail when no records match
ndjsonq --exit-status data.ndjson 'status == "active"'

# Read from standard input
 cat data.ndjson | ndjsonq 'user.role == "admin"'
```

## Expression language

Paths use dot notation and bracket indexing:

```text
user.name
items[0].name
```

Supported operators:

```text
== != < <= > >= && || ?? ! + - ** * / % ? : ?. in not in
```

Conditional expressions choose between two values:

```text
age >= 18 ? "adult" : "minor"
```

Nullish coalescing chooses the right-hand value only when the left-hand value
is `null` or `undefined`:

```text
value ?? 0
name ?? "unknown"
```

Optional chaining safely reads a nested property or index. It yields
`undefined` when an intermediate value is `null` or `undefined`:

```text
user?.name
items?.[0]?.name
user?.profile?.name
```

Membership tests use `in` and `not in`:

```text
"admin" in roles
name in user
text in body
"admin" not in roles
```

Literals include numbers, strings, booleans, `null`, and arrays:

```text
42
"hello"
true
false
null
[1, 2, 3]
```

Available functions:

```text
length, size, lower, upper, trim, trimStart, trimEnd, trimLeft, trimRight,
exists, type, number, string, abs, floor, ceil, round, pow, sqrt, sign,
trunc, clamp, min, max, keys, values, entries, get, has, merge, omit, pick,
contains, includes, indexOf, startsWith, endsWith, replace, replaceAll,
repeat, padStart, padEnd, join, split, slice, reverse, sort, sortBy, orderBy,
unique, distinct, uniq, uniqBy, flatten, flattenDeep, first, head, last, tail,
concat, range, sum, avg, mean, sumBy, avgBy, meanBy, minBy, maxBy, coalesce,
groupBy, countBy, keyBy, chunk, zip, compact, difference, intersection, union,
take, drop, takeRight, dropRight, initial, nth, pluck, filter, reject, find,
findLast, some, every, isEmpty
```

Aggregate helpers accept either an array or multiple arguments.

## Examples

```sh
ndjsonq events.ndjson 'type == "login" && user.active'
ndjsonq events.ndjson 'contains(tags, "urgent")'
ndjsonq events.ndjson --select user.id,user.name 'user.age >= 21'
ndjsonq events.ndjson 'score > 90 ? "pass" : "fail"'
```

## Development

```sh
npm test
```

## License

MIT
