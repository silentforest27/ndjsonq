'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const BIN = path.join(__dirname, '..', 'bin', 'ndjsonq.js');

function runCli(args, input) {
  return spawnSync(process.execPath, [BIN, ...args], {
    input,
    encoding: 'utf8'
  });
}

function records(values) {
  return values.map((value) => JSON.stringify(value)).join('\n') + '\n';
}

test('sorts records in ascending order', () => {
  const input = records([{ id: 3 }, { id: 1 }, { id: 2 }]);
  const result = runCli(['--sort', 'id'], input);
  assert.equal(result.status, 0);
  assert.equal(result.stdout, '{"id":1}\n{"id":2}\n{"id":3}\n');
});

test('sorts records in descending order with a suffix', () => {
  const input = records([{ id: 3 }, { id: 1 }, { id: 2 }]);
  const result = runCli(['--sort', 'id desc'], input);
  assert.equal(result.status, 0);
  assert.equal(result.stdout, '{"id":3}\n{"id":2}\n{"id":1}\n');
});

test('sorts records in descending order with --reverse', () => {
  const input = records([{ id: 3 }, { id: 1 }, { id: 2 }]);
  const result = runCli(['--sort', 'id', '--reverse'], input);
  assert.equal(result.status, 0);
  assert.equal(result.stdout, '{"id":3}\n{"id":2}\n{"id":1}\n');
});

test('sorts by multiple keys', () => {
  const input = records([
    { group: 'b', id: 2 },
    { group: 'a', id: 1 },
    { group: 'b', id: 1 }
  ]);
  const result = runCli(['--sort', 'group, id'], input);
  assert.equal(result.status, 0);
  assert.equal(
    result.stdout,
    '{"group":"a","id":1}\n{"group":"b","id":1}\n{"group":"b","id":2}\n'
  );
});

test('sorts by multiple keys with mixed directions', () => {
  const input = records([
    { score: 10, id: 2 },
    { score: 5, id: 3 },
    { score: 10, id: 1 }
  ]);
  const result = runCli(['--sort', 'score desc, id'], input);
  assert.equal(result.status, 0);
  assert.equal(
    result.stdout,
    '{"score":10,"id":1}\n{"score":10,"id":2}\n{"score":5,"id":3}\n'
  );
});

test('supports the --sort-by alias and colon syntax', () => {
  const input = records([{ id: 3 }, { id: 1 }, { id: 2 }]);
  const result = runCli(['--sort-by', 'id : desc'], input);
  assert.equal(result.status, 0);
  assert.equal(result.stdout, '{"id":3}\n{"id":2}\n{"id":1}\n');
});

test('applies offset and limit after sorting', () => {
  const input = records([{ id: 3 }, { id: 1 }, { id: 2 }, { id: 4 }]);
  const result = runCli(['--sort', 'id', '--offset', '1', '--limit', '2'], input);
  assert.equal(result.status, 0);
  assert.equal(result.stdout, '{"id":2}\n{"id":3}\n');
});

test('collects sorted records into an array', () => {
  const input = records([{ id: 3 }, { id: 1 }, { id: 2 }]);
  const result = runCli(['--array', '--sort', 'id'], input);
  assert.equal(result.status, 0);
  assert.equal(result.stdout, '[{"id":1},{"id":2},{"id":3}]\n');
});

test('rejects an empty sort specification', () => {
  const result = runCli(['--sort', ''], '{"id":1}\n');
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Invalid --sort value/);
});

test('keeps equal sort keys in input order', () => {
  const input = records([{ id: 1, value: 'a' }, { id: 1, value: 'b' }]);
  const result = runCli(['--sort', 'id'], input);
  assert.equal(result.status, 0);
  assert.equal(
    result.stdout,
    '{"id":1,"value":"a"}\n{"id":1,"value":"b"}\n'
  );
});
