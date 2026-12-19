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

test('omits duplicate output records with --unique', () => {
  const input = [
    JSON.stringify({ id: 1 }),
    JSON.stringify({ id: 2 }),
    JSON.stringify({ id: 1 })
  ].join('\n');
  const result = runCli(['--unique'], input);
  assert.equal(result.status, 0);
  assert.equal(result.stdout, '{"id":1}\n{"id":2}\n');
});

test('supports the --distinct alias', () => {
  const input = [
    JSON.stringify({ id: 1 }),
    JSON.stringify({ id: 1 })
  ].join('\n');
  const result = runCli(['--distinct'], input);
  assert.equal(result.status, 0);
  assert.equal(result.stdout, '{"id":1}\n');
});

test('omits duplicate raw string records with --unique', () => {
  const input = [JSON.stringify('hello'), JSON.stringify('hello'), JSON.stringify('world')].join('\n');
  const result = runCli(['--unique', '--raw'], input);
  assert.equal(result.status, 0);
  assert.equal(result.stdout, 'hello\nworld\n');
});
