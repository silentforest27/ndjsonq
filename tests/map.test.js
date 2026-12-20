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

test('transforms matching records with --map', () => {
  const input = [
    JSON.stringify({ id: 1 }),
    JSON.stringify({ id: 2 }),
    JSON.stringify({ id: 3 })
  ].join('\n');
  const result = runCli(['--map', 'id * 10'], input);
  assert.equal(result.status, 0);
  assert.equal(result.stdout, '10\n20\n30\n');
});

test('combines --map with a filter expression', () => {
  const input = [
    JSON.stringify({ id: 1, value: 5 }),
    JSON.stringify({ id: 2, value: 7 })
  ].join('\n');
  const result = runCli(['id > 1', '--map', 'value + id'], input);
  assert.equal(result.status, 0);
  assert.equal(result.stdout, '9\n');
});

test('supports the --transform alias', () => {
  const input = JSON.stringify({ name: 'ada' }) + '\n';
  const result = runCli(['--transform', 'upper(name)'], input);
  assert.equal(result.status, 0);
  assert.equal(result.stdout, 'ADA\n');
});

test('deduplicates transformed records with --unique', () => {
  const input = [
    JSON.stringify({ id: 1 }),
    JSON.stringify({ id: 2 }),
    JSON.stringify({ id: 1 })
  ].join('\n');
  const result = runCli(['--map', 'id * 10', '--unique'], input);
  assert.equal(result.status, 0);
  assert.equal(result.stdout, '10\n20\n');
});

test('collects transformed records into an array', () => {
  const input = [JSON.stringify({ id: 1 }), JSON.stringify({ id: 2 })].join('\n');
  const result = runCli(['--array', '--map', 'id'], input);
  assert.equal(result.status, 0);
  assert.equal(result.stdout, '[1,2]\n');
});
