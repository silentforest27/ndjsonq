'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const BIN = path.join(__dirname, '..', 'bin', 'ndjsonq.js');

function runCli(args, input) {
  return spawnSync(process.execPath, [BIN, ...args], {
    input,
    encoding: 'utf8'
  });
}

test('filters and selects records', () => {
  const input = [
    JSON.stringify({ id: 1, age: 17, status: 'active' }),
    JSON.stringify({ id: 2, age: 20, status: 'active' }),
    JSON.stringify({ id: 3, age: 30, status: 'inactive' })
  ].join('\n');
  const result = runCli(['--select', 'id,age', 'age >= 18 && status == "active"'], input);
  assert.equal(result.status, 0);
  assert.equal(result.stdout, '{"id":2,"age":20}\n');
});

test('counts matching records', () => {
  const input = [
    JSON.stringify({ value: 1 }),
    JSON.stringify({ value: 2 }),
    JSON.stringify({ value: 3 })
  ].join('\n');
  const result = runCli(['--count', 'value > 1'], input);
  assert.equal(result.status, 0);
  assert.equal(result.stdout, '2\n');
});

test('reads a file and limits output', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ndjsonq-'));
  const file = path.join(directory, 'data.ndjson');
  fs.writeFileSync(
    file,
    [
      JSON.stringify({ id: 1 }),
      JSON.stringify({ id: 2 }),
      JSON.stringify({ id: 3 })
    ].join('\n') + '\n'
  );
  const result = runCli(['--limit', '2', file]);
  assert.equal(result.status, 0);
  assert.equal(result.stdout, '{"id":1}\n{"id":2}\n');
  fs.rmSync(directory, { recursive: true, force: true });
});

test('reads a file with a trailing expression', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ndjsonq-'));
  const file = path.join(directory, 'data.ndjson');
  fs.writeFileSync(
    file,
    [
      JSON.stringify({ id: 1 }),
      JSON.stringify({ id: 2 }),
      JSON.stringify({ id: 3 })
    ].join('\n') + '\n'
  );
  const result = runCli([file, 'id > 1']);
  assert.equal(result.status, 0);
  assert.equal(result.stdout, '{"id":2}\n{"id":3}\n');
  fs.rmSync(directory, { recursive: true, force: true });
});

test('reads a file when the expression comes first', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ndjsonq-'));
  const file = path.join(directory, 'data.ndjson');
  fs.writeFileSync(
    file,
    [
      JSON.stringify({ id: 1 }),
      JSON.stringify({ id: 2 }),
      JSON.stringify({ id: 3 })
    ].join('\n') + '\n'
  );
  const result = runCli(['id > 1', file]);
  assert.equal(result.status, 0);
  assert.equal(result.stdout, '{"id":2}\n{"id":3}\n');
  fs.rmSync(directory, { recursive: true, force: true });
});

test('reports invalid JSON and exits nonzero', () => {
  const result = runCli([], '{not json}\n');
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /invalid JSON/);
});

test('reports the line number for invalid JSON', () => {
  const input = `${JSON.stringify({ id: 1 })}\n{not json}\n`;
  const result = runCli([], input);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /invalid JSON on line 2/);
});

test('pretty-prints records', () => {
  const input = JSON.stringify({ id: 2, age: 20 });
  const result = runCli(['--format', 'pretty'], input);
  assert.equal(result.status, 0);
  assert.equal(result.stdout, '{\n  "id": 2,\n  "age": 20\n}\n');
});

test('pretty-prints records with custom indentation', () => {
  const input = JSON.stringify({ id: 2, age: 20 });
  const result = runCli(['--indent', '4'], input);
  assert.equal(result.status, 0);
  assert.equal(result.stdout, '{\n    "id": 2,\n    "age": 20\n}\n');
});

test('collects a pretty-printed JSON array with custom indentation', () => {
  const input = JSON.stringify({ id: 1 }) + '\n';
  const result = runCli(['--array', '--indent', '4'], input);
  assert.equal(result.status, 0);
  assert.equal(
    result.stdout,
    '[\n    {\n        "id": 1\n    }\n]\n'
  );
});

test('skips matching records with offset', () => {
  const input = [
    JSON.stringify({ id: 1 }),
    JSON.stringify({ id: 2 }),
    JSON.stringify({ id: 3 })
  ].join('\n');
  const result = runCli(['--offset', '1'], input);
  assert.equal(result.status, 0);
  assert.equal(result.stdout, '{"id":2}\n{"id":3}\n');
});

test('rejects non-integer limits', () => {
  const result = runCli(['--limit', '1.5'], '{"id":1}\n');
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Invalid --limit value/);
});

test('rejects too many positional arguments', () => {
  const result = runCli(['first', 'second', 'third'], '{"id":1}\n');
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Too many positional arguments/);
});

test('reads from stdin when file is -', () => {
  const input = JSON.stringify({ id: 1 }) + '\n';
  const result = runCli(['-', 'id == 1'], input);
  assert.equal(result.status, 0);
  assert.equal(result.stdout, '{"id":1}\n');
});

test('reads from stdin when dash is the trailing positional', () => {
  const input = JSON.stringify({ id: 1 }) + '\n';
  const result = runCli(['id == 1', '-'], input);
  assert.equal(result.status, 0);
  assert.equal(result.stdout, '{"id":1}\n');
});

test('selects fields whose quoted paths contain commas', () => {
  const input = JSON.stringify({ values: { 'a,b': 42 }, x: 7 }) + '\n';
  const result = runCli(['--select', "values['a,b'],x"], input);
  assert.equal(result.status, 0);
  assert.equal(result.stdout, '{"values":{"a,b":42},"x":7}\n');
});

test('strips a leading UTF-8 BOM from input', () => {
  const input = '\uFEFF' + JSON.stringify({ id: 1 }) + '\n';
  const result = runCli([], input);
  assert.equal(result.status, 0);
  assert.equal(result.stdout, '{"id":1}\n');
});

test('prints the version number', () => {
  const result = runCli(['--version']);
  assert.equal(result.status, 0);
  assert.equal(result.stdout, '1.0.0\n');
});

test('collects matching records into a JSON array', () => {
  const input = [
    JSON.stringify({ id: 1 }),
    JSON.stringify({ id: 2 }),
    JSON.stringify({ id: 3 })
  ].join('\n');
  const result = runCli(['--array', '--limit', '2'], input);
  assert.equal(result.status, 0);
  assert.equal(result.stdout, '[{"id":1},{"id":2}]\n');
});

test('collects a pretty-printed JSON array', () => {
  const input = JSON.stringify({ id: 1 }) + '\n';
  const result = runCli(['--array', '--format', 'pretty'], input);
  assert.equal(result.status, 0);
  assert.equal(
    result.stdout,
    '[\n  {\n    "id": 1\n  }\n]\n'
  );
});

test('outputs raw string records without JSON quotes', () => {
  const input = [JSON.stringify('hello'), JSON.stringify(42)].join('\n');
  const result = runCli(['--raw'], input);
  assert.equal(result.status, 0);
  assert.equal(result.stdout, 'hello\n42\n');
});

test('supports the pretty-print shorthand', () => {
  const input = JSON.stringify({ id: 2, age: 20 });
  const result = runCli(['-p'], input);
  assert.equal(result.status, 0);
  assert.equal(result.stdout, '{\n  "id": 2,\n  "age": 20\n}\n');
});

test('sorts object keys in JSON output', () => {
  const input = JSON.stringify({ z: 1, a: 2, m: 3 }) + '\n';
  const result = runCli(['--sort-keys'], input);
  assert.equal(result.status, 0);
  assert.equal(result.stdout, '{"a":2,"m":3,"z":1}\n');
});
