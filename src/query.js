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
  --sort EXPR       Sort matching records by an expression (comma-separated keys)
  --sort-by EXPR    Alias for --sort
  --order-by EXPR   Alias for --sort
  --orderby EXPR    Alias for --sort
  --order EXPR      Alias for --sort
  --reverse         Reverse sort order
  --desc            Alias for --reverse
  --descending      Alias for --reverse
  --reverse-sort    Alias for --reverse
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

function removePaths(target, paths) {
  if (!target || typeof target !== 'object' || !Array.isArray(paths) || paths.length === 0) {
    return;
  }

  if (Array.isArray(target)) {
    const childPathsByIndex = new Map();
    const directIndices = [];
    const wildcardPaths = [];

    for (const path of paths) {
      if (!Array.isArray(path) || path.length === 0) {
        continue;
      }

      const rawIndex = String(path[0]);
      const index = Number(rawIndex);
      if (rawIndex.trim() !== '' && Number.isInteger(index)) {
        if (index < 0 || index >= target.length) {
          continue;
        }
        if (path.length === 1) {
          directIndices.push(index);
        } else {
          if (!childPathsByIndex.has(index)) {
            childPathsByIndex.set(index, []);
          }
          childPathsByIndex.get(index).push(path.slice(1));
        }
      } else {
        wildcardPaths.push(path);
      }
    }

    for (const [index, childPaths] of childPathsByIndex) {
      if (index >= 0 && index < target.length) {
        removePaths(target[index], childPaths);
      }
    }

    if (wildcardPaths.length > 0) {
      for (const item of target) {
        removePaths(item, wildcardPaths);
      }
    }

    const uniqueIndices = [...new Set(directIndices)].sort((left, right) => right - left);
    for (const index of uniqueIndices) {
      if (index >= 0 && index < target.length) {
        target.splice(index, 1);
      }
    }
    return;
  }

  const childPathsByKey = new Map();
  const directKeys = [];

  for (const path of paths) {
    if (!Array.isArray(path) || path.length === 0) {
      continue;
    }

    const key = path[0];
    if (path.length === 1) {
      directKeys.push(key);
    } else {
      if (!childPathsByKey.has(key)) {
        childPathsByKey.set(key, []);
      }
      childPathsByKey.get(key).push(path.slice(1));
    }
  }

  for (const key of directKeys) {
    delete target[key];
  }

  for (const [key, childPaths] of childPathsByKey) {
    if (Object.prototype.hasOwnProperty.call(target, key)) {
      removePaths(target[key], childPaths);
    }
  }
}

function omitFromValue(value, fields) {
  if (value === null || typeof value !== 'object') {
    return value;
  }

  const clone = structuredClone(value);
  removePaths(clone, fields.map(splitPath));
  return clone;
}

function parseSortSpec(value) {
  const trimmed = String(value).trim();

  try {
    parseExpression(trimmed);
    return { expression: trimmed, reverse: false };
  } catch (error) {
    // The value is not a complete expression; it may end in a sort direction.
  }

  const match = trimmed.match(
    /^(.*?)(?:\s+|:)\s*(asc|desc|ascending|descending)$/i
  );
  if (match) {
    return {
      expression: match[1].trim(),
      reverse: /^desc/i.test(match[2])
    };
  }
  return { expression: trimmed, reverse: false };
}

function compareSortValues(left, right) {
  if (left === right) {
    return 0;
  }

  if (left === null || left === undefined) {
    return right === null || right === undefined ? 0 : 1;
  }
  if (right === null || right === undefined) {
    return -1;
  }

  if (typeof left === 'boolean' || typeof right === 'boolean') {
    const normalizedLeft =
      typeof left === 'boolean' ? (left ? 1 : 0) : left;
    const normalizedRight =
      typeof right === 'boolean' ? (right ? 1 : 0) : right;
    if (
      typeof normalizedLeft === 'number' &&
      typeof normalizedRight === 'number'
    ) {
      if (normalizedLeft < normalizedRight) return -1;
      if (normalizedLeft > normalizedRight) return 1;
      return 0;
    }
    left = normalizedLeft;
    right = normalizedRight;
  }

  if (typeof left === 'number' && typeof right === 'number') {
    if (Number.isNaN(left) || Number.isNaN(right)) {
      const normalizedLeft = Number.isNaN(left) ? 0 : left;
      const normalizedRight = Number.isNaN(right) ? 0 : right;
      if (normalizedLeft < normalizedRight) return -1;
      if (normalizedLeft > normalizedRight) return 1;
      return 0;
    }
    if (left < right) return -1;
    if (left > right) return 1;
    return 0;
  }

  if (typeof left === 'string' && typeof right === 'string') {
    if (left < right) return -1;
    if (left > right) return 1;
    return 0;
  }

  const leftText = JSON.stringify(left);
  const rightText = JSON.stringify(right);
  if (leftText < rightText) return -1;
  if (leftText > rightText) return 1;
  return 0;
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
    sort: null,
    reverse: false,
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
      arg === '--reverse' ||
      arg === '--desc' ||
      arg === '--descending' ||
      arg === '--reverse-sort'
    ) {
      options.reverse = true;
      continue;
    }

    if (
      arg === '--sort' ||
      arg === '--sort-by' ||
      arg === '--order-by' ||
      arg === '--orderby' ||
      arg === '--order'
    ) {
      options.sort = takeValue(argv, i, arg);
      i += 1;
      continue;
    }

    const sortPrefixes = [
      '--sort=',
      '--sort-by=',
      '--order-by=',
      '--orderby=',
      '--order='
    ];
    const sortPrefix = sortPrefixes.find((prefix) =>
      arg.startsWith(prefix)
    );
    if (sortPrefix) {
      options.sort = arg.slice(sortPrefix.length);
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
  if (value === null || typeof value !== 'object') {
    return value;
  }

  const cache = new WeakMap();
  const stack = [{ node: value, visited: false }];

  while (stack.length > 0) {
    const frame = stack.pop();
    const node = frame.node;

    if (node === null || typeof node !== 'object') {
      continue;
    }

    if (frame.visited) {
      if (Array.isArray(node)) {
        cache.set(
          node,
          node.map((item) =>
            item !== null && typeof item === 'object'
              ? cache.get(item)
              : item
          )
        );
      } else {
        const sorted = {};
        for (const key of Object.keys(node).sort()) {
          const child = node[key];
          sorted[key] =
            child !== null && typeof child === 'object'
              ? cache.get(child)
              : child;
        }
        cache.set(node, sorted);
      }
      continue;
    }

    frame.visited = true;
    stack.push(frame);

    const children = Array.isArray(node)
      ? node
      : Object.values(node);
    for (let i = children.length - 1; i >= 0; i -= 1) {
      const child = children[i];
      if (child !== null && typeof child === 'object') {
        stack.push({ node: child, visited: false });
      }
    }
  }

  return cache.get(value);
}

function jsonValue(value) {
  return value === undefined ? null : value;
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
    const sortSpecs =
      options.sort === null
        ? []
        : splitSelect(options.sort)
            .map((spec) => {
              const parsed = parseSortSpec(spec);
              if (parsed.expression.trim() === '') {
                return null;
              }
              return {
                ...parsed,
                node: parseExpression(parsed.expression)
              };
            })
            .filter(Boolean);

    if (options.select !== null && (!fields || fields.length === 0)) {
      throw new Error('Invalid --select value');
    }

    if (options.omit !== null && (!omitFields || omitFields.length === 0)) {
      throw new Error('Invalid --omit value');
    }

    if (options.sort !== null && sortSpecs.length === 0) {
      throw new Error('Invalid --sort value');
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
    const sortedOutputs = sortSpecs.length > 0 && !options.count ? [] : null;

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
              : JSON.stringify(sortJsonValue(jsonValue(outputValue)));

          count += 1;

          if (options.count) {
            continue;
          }

          if (options.unique && seen.has(outputKey)) {
            continue;
          }
          if (options.unique) {
            seen.add(outputKey);
          }

          if (sortSpecs.length > 0) {
            if (sortedOutputs) {
              sortedOutputs.push(outputValue);
            }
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
                JSON.stringify(jsonValue(outputValue), null, jsonIndent),
                ' '.repeat(jsonIndent)
              );
              if (!arrayStarted) {
                process.stdout.write(`[\n${element}`);
              } else {
                process.stdout.write(`,\n${element}`);
              }
            } else {
              const element = JSON.stringify(jsonValue(outputValue));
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
                  ? JSON.stringify(jsonValue(outputValue), null, jsonIndent)
                  : JSON.stringify(jsonValue(outputValue));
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
    } else if (sortSpecs.length > 0) {
      const outputs = sortedOutputs || [];
      outputs.sort((leftValue, rightValue) => {
        for (const spec of sortSpecs) {
          const left = evaluate(spec.node, leftValue);
          const right = evaluate(spec.node, rightValue);
          const result = compareSortValues(left, right);
          if (result === 0) {
            continue;
          }
          return (spec.reverse !== options.reverse) ? -result : result;
        }
        return 0;
      });

      const start = options.offset;
      const end =
        options.limit === null ? undefined : start + options.limit;
      const selected = outputs.slice(start, end);

      if (options.array) {
        if (selected.length === 0) {
          process.stdout.write('[]\n');
        } else if (options.format === 'pretty') {
          const spaces = ' '.repeat(jsonIndent);
          let text = '[';
          selected.forEach((value, index) => {
            const element = indentLines(
              JSON.stringify(jsonValue(value), null, jsonIndent),
              spaces
            );
            text += index === 0 ? `\n${element}` : `,\n${element}`;
          });
          text += '\n]\n';
          process.stdout.write(text);
        } else {
          process.stdout.write(
            `[${selected.map((value) => JSON.stringify(jsonValue(value))).join(',')}]\n`
          );
        }
      } else {
        for (const value of selected) {
          let text;
          if (options.raw && typeof value === 'string') {
            text = value;
          } else {
            text =
              options.format === 'pretty'
                ? JSON.stringify(jsonValue(value), null, jsonIndent)
                : JSON.stringify(jsonValue(value));
          }
          process.stdout.write(`${text}\n`);
        }
      }
    } else if (options.array) {
      if (arrayStarted) {
        if (options.format === 'pretty') {
          process.stdout.write('\n]\n');
        } else {
          process.stdout.write(']\n');
        }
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
