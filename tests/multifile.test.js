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

test('concatenates multiple input files', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ndjsonq-'));
  const first = path.join(directory, 'a.ndjson');
  const second = path.join(directory, 'b.ndjson');
  fs.writeFileSync(first, [JSON.stringify({ id: 1 }), JSON.stringify({ id: 2 })].join('\n') + '\n');
  fs.writeFileSync(second, [JSON.stringify({ id: 3 })].join('\n') + '\n');
  const result = runCli([first, second]);
  assert.equal(result.status, 0);
  assert.equal(result.stdout, '{"id":1}\n{"id":2}\n{"id":3}\n');
  fs.rmSync(directory, { recursive: true, force: true });
});

test('applies an expression across multiple files', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ndjsonq-'));
  const first = path.join(directory, 'a.ndjson');
  const second = path.join(directory, 'b.ndjson');
  fs.writeFileSync(first, JSON.stringify({ id: 1 }) + '\n');
  fs.writeFileSync(second, JSON.stringify({ id: 2 }) + '\n');
  const result = runCli([first, second, 'id > 1']);
  assert.equal(result.status, 0);
  assert.equal(result.stdout, '{"id":2}\n');
  fs.rmSync(directory, { recursive: true, force: true });
});
