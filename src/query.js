#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const readline = require('node:readline');

const { parseExpression } = require('./parser');
const { evaluate, truthy, project, splitPath } = require('./evaluator');
const { version } = require('../package.json');

const USAGE = `Usage: ndjsonq [options] [file...] [expression]

Filter, project, and format newline-delimited JSON records.

Options:
  --select FIELDS   Comma-separated fields to include in output
  --omit FIELDS     Comma-separated fields to exclude from output
  --exclude FIELDS  Alias for --omit
  --map EXPR        Transform each matching record with an expression
  --transform EXPR  Alias for --map
  --format FORMAT   Output format: json, compact, or pretty
  --limit N         Maximum number of matching records to output
  --offset N        Number of matching records to skip
  --skip N          Alias for --offset
  --array           Output matching records as a JSON array
  --slurp           Alias for --array
  --count           Count matching records instead of printing them
  -r, --raw, --raw-output
                    Output string values without JSON quotes
  -p, --pretty      Pretty-print JSON (alias for --format pretty)
  -I, --indent N    Pretty-print JSON with N-space indentation
  -S, --sort-keys   Sort object keys in JSON output
  -u, --unique, --distinct, --dedup
                    Omit duplicate output records
  -e, --exit-status Set exit status to 1 when no records match
  -V, --version     Show version number
  -h, --help        Show help message

Reads from standard input when no file is given or when file is "-".
Multiple files are read in order and their records are processed together.
`;

function takeValue(argv, index, name) {
  if (index + 1 >= argv.length) {
    throw new Error(`Missing value for ${name}`);
  }
  return argv[index + 1];
}

function parseNonNegativeInteger(name, value) {
  if (typeof value !== 'string' || !/^\s*\d+\s*$/.test(value)) {
    throw new Error(`Invalid ${name} value`);
  }
  const number = Number(value);
  if (!Number.isInteger(number) || number < 0) {
    throw new Error(`Invalid ${name} value`);
  }
  return number;
}

function splitSelect(input) {
  const fields = [];
  let current = '';
  let depth = 0;
  let parenDepth = 0;
  let quote = null;

  for (let i = 0; i < input.length; i += 1) {
    const char = input[i];

    if (quote) {
      current += char;
      if (char === '\\' && i + 1 < input.length) {
        current += input[i + 1];
        i += 1;
      } else if (char === quote) {
        quote = null;
      }
      continue;
    }

    if (char === '"' || char === "'") {
      quote = char;
      current += char;
      continue;
    }

    if (char === '[') {
      depth += 1;
      current += char;
      continue;
    }

    if (char === ']' && depth > 0) {
      depth -= 1;
      current += char;
      continue;
    }

    if (char === '(') {
      parenDepth += 1;
      current += char;
      continue;
    }

    if (char === ')' && parenDepth > 0) {
      parenDepth -= 1;
      current += char;
      continue;
    }

    if (char === ',' && depth === 0 && parenDepth === 0) {
      if (current.trim() !== '') {
        fields.push(current.trim());
      }
      current = '';
      continue;
    }

    current += char;
  }

  if (current.trim() !== '') {
    fields.push(current.trim());
  }

  return fields;
}

function removePath(target, segments) {
  if (!segments || segments.length === 0 || target === null || typeof target !== 'object') {
    return;
  }

  if (Array.isArray(target)) {
    const index = Number(segments[0]);
    if (Number.isInteger(index) && index >= 0 && index < target.length) {
      if (segments.length === 1) {
        target.splice(index, 1);
      } else {
        removePath(target[index], segments.slice(1));
      }
      return;
    }

    for (const item of target) {
      removePath(item, segments);
    }
    return;
  }

  const head = segments[0];
  if (!Object.prototype.hasOwnProperty.call(target, head)) {
    return;
  }

  if (segments.length === 1) {
    delete target[head];
  } else {
    removePath(target[head], segments.slice(1));
  }
}

function omitFromValue(value, fields) {
  if (value === null || typeof value !== 'object') {
    return value;
  }

  const clone = structuredClone(value);
  for (const field of fields) {
    removePath(clone, splitPath(field));
  }
  return clone;
}

function parseArgs(argv) {
  const options = {
    select: null,
    omit: null,
    map: null,
    format: 'json',
    limit: null,
    offset: 0,
    count: false,
    array: false,
    raw: false,
    sortKeys: false,
    unique: false,
    exitStatus: false,
    indent: null,
    version: false,
    help: false
  };
  const positionals = [];
  let formatExplicit = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];

    if (arg === '--') {
      positionals.push(...argv.slice(i + 1));
      break;
    }

    if (arg === '-') {
      positionals.push(arg);
      continue;
    }

    if (arg === '-h' || arg === '--help') {
      options.help = true;
      continue;
    }

    if (arg === '-V' || arg === '--version') {
      options.version = true;
      continue;
    }

    if (arg === '-c' || arg === '--count') {
      options.count = true;
      continue;
    }

    if (arg === '--array' || arg === '--slurp') {
      options.array = true;
      continue;
    }

    if (arg === '-r' || arg === '--raw' || arg === '--raw-output') {
      options.raw = true;
      continue;
    }

    if (arg === '-p' || arg === '--pretty') {
      options.format = 'pretty';
      formatExplicit = true;
      continue;
    }

    if (arg === '-S' || arg === '--sort-keys') {
      options.sortKeys = true;
      continue;
    }

    if (
      arg === '-u' ||
      arg === '--unique' ||
      arg === '--distinct' ||
      arg === '--dedup'
    ) {
      options.unique = true;
      continue;
    }

    if (arg === '-e' || arg === '--exit-status') {
      options.exitStatus = true;
      continue;
    }

    if (arg === '-s' || arg === '--select') {
      options.select = takeValue(argv, i, '--select');
      i += 1;
      continue;
    }

    if (arg.startsWith('--select=')) {
      options.select = arg.slice('--select='.length);
      continue;
    }

    if (arg === '--omit' || arg === '--exclude') {
      options.omit = takeValue(argv, i, '--omit');
      i += 1;
      continue;
    }

    if (arg.startsWith('--omit=') || arg.startsWith('--exclude=')) {
      const prefix = arg.startsWith('--omit=') ? '--omit=' : '--exclude=';
      options.omit = arg.slice(prefix.length);
      continue;
    }

    if (arg === '--map' || arg === '--transform') {
      options.map = takeValue(argv, i, '--map');
      i += 1;
      continue;
    }

    if (arg.startsWith('--map=') || arg.startsWith('--transform=')) {
      const prefix = arg.startsWith('--map=') ? '--map=' : '--transform=';
      options.map = arg.slice(prefix.length);
      continue;
    }

    if (arg === '-f' || arg === '--format') {
      options.format = takeValue(argv, i, '--format');
      formatExplicit = true;
      i += 1;
      continue;
    }

    if (arg.startsWith('--format=')) {
      options.format = arg.slice('--format='.length);
      formatExplicit = true;
      continue;
    }

    if (arg === '-l' || arg === '--limit') {
      options.limit = parseNonNegativeInteger(
        '--limit',
        takeValue(argv, i, '--limit')
      );
      i += 1;
      continue;
    }

    if (arg.startsWith('--limit=')) {
      options.limit = parseNonNegativeInteger(
        '--limit',
        arg.slice('--limit='.length)
      );
      continue;
    }

    if (arg === '-o' || arg === '--offset' || arg === '--skip') {
      options.offset = parseNonNegativeInteger(
        arg.startsWith('--skip') ? '--skip' : '--offset',
        takeValue(argv, i, arg)
      );
      i += 1;
      continue;
    }

    if (arg.startsWith('--offset=') || arg.startsWith('--skip=')) {
      const name = arg.startsWith('--offset=') ? '--offset' : '--skip';
      options.offset = parseNonNegativeInteger(
        name,
        arg.slice(name.length + 1)
      );
      continue;
    }

    if (arg === '-I' || arg === '--indent') {
      options.indent = parseNonNegativeInteger(
        '--indent',
        takeValue(argv, i, '--indent')
      );
      if (!formatExplicit) {
        options.format = 'pretty';
      }
      i += 1;
      continue;
    }

    if (arg.startsWith('--indent=')) {
      options.indent = parseNonNegativeInteger(
        '--indent',
        arg.slice('--indent='.length)
      );
      if (!formatExplicit) {
        options.format = 'pretty';
      }
      continue;
    }

    if (arg.startsWith('-')) {
      throw new Error(`Unknown option: ${arg}`);
    }

    positionals.push(arg);
  }

  if (positionals.length > 2) {
    // Allow multiple files, but only one expression.
    const nonFiles = positionals.filter(
      (value) => value !== '-' && !fs.existsSync(value)
    );
    if (nonFiles.length > 1) {
      throw new Error('Too many positional arguments');
    }
  }

  return { options, positionals };
}

function resolvePositionals(positionals) {
  const filePaths = [];
  let expression = null;

  for (const positional of positionals) {
    if (positional === '-' || fs.existsSync(positional)) {
      filePaths.push(positional);
    } else {
      if (expression !== null) {
        throw new Error('Too many positional arguments');
      }
      expression = positional;
    }
  }

  return { filePaths, expression };
}

function indentLines(text, prefix) {
  return text
    .split('\n')
    .map((line) => `${prefix}${line}`)
    .join('\n');
}

function sortJsonValue(value) {
  if (Array.isArray(value)) {
    return value.map(sortJsonValue);
  }
  if (value !== null && typeof value === 'object') {
    const sorted = {};
    for (const key of Object.keys(value).sort()) {
      sorted[key] = sortJsonValue(value[key]);
    }
    return sorted;
  }
  return value;
}

async function run(argv) {
  try {
    const { options, positionals } = parseArgs(argv);

    if (options.help) {
      process.stdout.write(USAGE);
      return 0;
    }

    if (options.version) {
      process.stdout.write(`${version}\n`);
      return 0;
    }

    if (
      options.format !== 'json' &&
      options.format !== 'compact' &&
      options.format !== 'pretty'
    ) {
      throw new Error('Invalid --format value');
    }

    const { filePaths, expression } = resolvePositionals(positionals);
    const filter = expression ? parseExpression(expression) : null;
    const mapNode = options.map === null ? null : parseExpression(options.map);
    const fields =
      options.select === null ? null : splitSelect(options.select);
    const omitFields =
      options.omit === null ? null : splitSelect(options.omit);

    if (options.select !== null && (!fields || fields.length === 0)) {
      throw new Error('Invalid --select value');
    }

    if (options.omit !== null && (!omitFields || omitFields.length === 0)) {
      throw new Error('Invalid --omit value');
    }

    const inputs =
      filePaths.length === 0
        ? [process.stdin]
        : filePaths.map((positional) =>
            positional === '-' ? process.stdin : fs.createReadStream(positional, { encoding: 'utf8' })
          );

    let count = 0;
    let matched = 0;
    let outputCount = 0;
    let arrayStarted = false;
    const jsonIndent = options.indent === null ? 2 : options.indent;
    const seen = new Set();

    outer: for (const input of inputs) {
      const rl = readline.createInterface({
        input,
        crlfDelay: Infinity
      });
      let isFirstLine = true;
      let lineNumber = 0;

      try {
        for await (const rawLine of rl) {
          lineNumber += 1;
          const line = isFirstLine
            ? rawLine.replace(/^\uFEFF/, '')
            : rawLine;
          isFirstLine = false;

          if (line.trim() === '') {
            continue;
          }

          let record;
          try {
            record = JSON.parse(line);
          } catch {
            throw new Error(`invalid JSON on line ${lineNumber}`);
          }

          const isMatch = filter ? truthy(evaluate(filter, record)) : true;
          if (!isMatch) {
            continue;
          }

          let output = mapNode
            ? evaluate(mapNode, record)
            : fields
            ? project(record, fields)
            : record;
          if (omitFields) {
            output = omitFromValue(output, omitFields);
          }
          const outputValue = options.sortKeys
            ? sortJsonValue(output)
            : output;
          const outputKey =
            options.raw && typeof outputValue === 'string'
              ? outputValue
              : JSON.stringify(outputValue);

          if (options.unique && seen.has(outputKey)) {
            continue;
          }
          if (options.unique) {
            seen.add(outputKey);
          }

          count += 1;

          if (options.count) {
            continue;
          }

          matched += 1;
          if (matched <= options.offset) {
            if (
              options.limit !== null &&
              matched >= options.offset + options.limit
            ) {
              break outer;
            }
            continue;
          }

          if (options.limit !== null && outputCount >= options.limit) {
            break outer;
          }

          if (options.array) {
            if (options.format === 'pretty') {
              const element = indentLines(
                JSON.stringify(outputValue, null, jsonIndent),
                ' '.repeat(jsonIndent)
              );
              if (!arrayStarted) {
                process.stdout.write(`[\n${element}`);
              } else {
                process.stdout.write(`,\n${element}`);
              }
            } else {
              const element = JSON.stringify(outputValue);
              if (!arrayStarted) {
                process.stdout.write(`[${element}`);
              } else {
                process.stdout.write(`,${element}`);
              }
            }
            arrayStarted = true;
          } else {
            let text;
            if (options.raw && typeof outputValue === 'string') {
              text = outputValue;
            } else {
              text =
                options.format === 'pretty'
                  ? JSON.stringify(outputValue, null, jsonIndent)
                  : JSON.stringify(outputValue);
            }
            process.stdout.write(`${text}\n`);
          }
          outputCount += 1;

          if (options.limit !== null && outputCount >= options.limit) {
            break outer;
          }
        }
      } finally {
        rl.close();
        if (input !== process.stdin) {
          input.destroy();
        }
      }
    }

    if (options.count) {
      process.stdout.write(`${count}\n`);
    } else if (options.array) {
      if (arrayStarted) {
        process.stdout.write('\n]\n');
      } else {
        process.stdout.write('[]\n');
      }
    }

    if (options.exitStatus && count === 0) {
      return 1;
    }

    return 0;
  } catch (error) {
    process.stderr.write(
      `ndjsonq: ${error && error.message ? error.message : error}\n`
    );
    return 1;
  }
}

module.exports = { run };
