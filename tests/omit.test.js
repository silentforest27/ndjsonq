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

test('omits top-level fields with --omit', () => {
  const input = JSON.stringify({ id: 1, secret: 'x', password: 'y' }) + '\n';
  const result = runCli(['--omit', 'secret,password'], input);
  assert.equal(result.status, 0);
  assert.equal(result.stdout, '{"id":1}\n');
});

test('omits nested fields with --omit', () => {
  const input =
    JSON.stringify({ id: 1, user: { name: 'Ada', password: 'y' } }) + '\n';
  const result = runCli(['--omit', 'user.password'], input);
  assert.equal(result.status, 0);
  assert.equal(result.stdout, '{"id":1,"user":{"name":"Ada"}}\n');
});

test('combines --select and --omit', () => {
  const input =
    JSON.stringify({ id: 1, user: { name: 'Ada', password: 'y' } }) + '\n';
  const result = runCli(
    ['--select', 'id,user.name,user.password', '--omit', 'user.password'],
    input
  );
  assert.equal(result.status, 0);
  assert.equal(result.stdout, '{"id":1,"user":{"name":"Ada"}}\n');
});

test('supports the --exclude alias', () => {
  const input = JSON.stringify({ id: 1, secret: 'x' }) + '\n';
  const result = runCli(['--exclude', 'secret'], input);
  assert.equal(result.status, 0);
  assert.equal(result.stdout, '{"id":1}\n');
});

test('omits multiple array elements with --omit', () => {
  const input =
    JSON.stringify({ items: [{ id: 1 }, { id: 2 }, { id: 3 }] }) + '\n';
  const result = runCli(['--omit', 'items[0],items[1]'], input);
  assert.equal(result.status, 0);
  assert.equal(result.stdout, '{"items":[{"id":3}]}\n');
});
