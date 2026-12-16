'use strict';

const { tokenize } = require('./tokenizer');

class Parser {
  constructor(tokens) {
    this.tokens = tokens;
    this.position = 0;
  }

  get current() {
    return this.tokens[this.position] || { type: 'eof', value: null };
  }

  advance() {
    const token = this.current;
    this.position += 1;
    return token;
  }

  match(type, value) {
    if (
      this.current.type === type &&
      (value === undefined || this.current.value === value)
    ) {
      this.advance();
      return true;
    }
    return false;
  }

  expect(type, value) {
    if (!this.match(type, value)) {
      throw new Error(
        `Expected ${value === undefined ? type : value} but found ${this.current.type} ${this.current.value}`
      );
    }
  }

  parse() {
    const node = this.expression();
    if (this.current.type !== 'eof') {
      throw new Error(`Unexpected token: ${this.current.value}`);
    }
    return node;
  }

  expression() {
    const node = this.or();
    if (this.current.type === 'sym' && this.current.value === '?') {
      this.advance();
      const consequent = this.expression();
      this.expect('sym', ':');
      const alternate = this.expression();
      return {
        type: 'ternary',
        condition: node,
        consequent,
        alternate
      };
    }
    return node;
  }

  or() {
    let node = this.and();
    while (
      this.current.type === 'op' &&
      (this.current.value === '||' || this.current.value === '??')
    ) {
      const operator = this.current.value;
      this.advance();
      const right = this.and();
      if (operator === '??') {
        node = coalesceNodes([node, right]);
      } else {
        node = { type: 'or', left: node, right };
      }
    }
    return node;
  }

  and() {
    let node = this.comparison();
    while (this.current.type === 'op' && this.current.value === '&&') {
      this.advance();
      const right = this.comparison();
      node = { type: 'and', left: node, right };
    }
    return node;
  }

  comparison() {
    let node = this.additive();
    let operator = null;

    if (
      this.current.type === 'op' &&
      ['==', '!=', '<', '<=', '>', '>='].includes(this.current.value)
    ) {
      operator = this.current.value;
      this.advance();
    } else if (
      this.current.type === 'path' &&
      this.current.value === 'in'
    ) {
      operator = 'in';
      this.advance();
    } else if (
      this.current.type === 'path' &&
      this.current.value === 'not' &&
      this.position + 1 < this.tokens.length &&
      this.tokens[this.position + 1].type === 'path' &&
      this.tokens[this.position + 1].value === 'in'
    ) {
      this.advance();
      this.advance();
      operator = 'not in';
    }

    if (operator !== null) {
      const right = this.additive();
      node = { type: 'cmp', op: operator, left: node, right };
    }
    return node;
  }

  additive() {
    let node = this.multiplicative();
    while (
      this.current.type === 'op' &&
      (this.current.value === '+' || this.current.value === '-')
    ) {
      const operator = this.current.value;
      this.advance();
      const right = this.multiplicative();
      node = { type: 'bin', op: operator, left: node, right };
    }
    return node;
  }

  multiplicative() {
    let node = this.unary();
    while (
      this.current.type === 'op' &&
      (this.current.value === '*' ||
        this.current.value === '/' ||
        this.current.value === '%')
    ) {
      const operator = this.current.value;
      this.advance();
      const right = this.unary();
      node = { type: 'bin', op: operator, left: node, right };
    }
    return node;
  }

  unary() {
    if (this.current.type === 'op' && this.current.value === '!') {
      this.advance();
      return { type: 'not', operand: this.unary() };
    }
    if (this.current.type === 'op' && this.current.value === '-') {
      this.advance();
      return { type: 'neg', operand: this.unary() };
    }
    if (this.current.type === 'op' && this.current.value === '+') {
      this.advance();
      return { type: 'pos', operand: this.unary() };
    }
    return this.power();
  }

  power() {
    const base = this.primary();
    if (this.current.type === 'op' && this.current.value === '**') {
      this.advance();
      const exponent = this.unary();
      return {
        type: 'call',
        name: 'pow',
        args: [base, exponent]
      };
    }
    return base;
  }

  primary() {
    const base = this.primaryBase();
    return this.access(base);
  }

  primaryBase() {
    const token = this.current;

    if (
      token.type === 'number' ||
      token.type === 'string' ||
      token.type === 'keyword'
    ) {
      this.advance();
      return { type: 'literal', value: token.value };
    }

    if (token.type === 'sym' && token.value === '(') {
      this.advance();
      const node = this.expression();
      this.expect('sym', ')');
      return node;
    }

    if (token.type === 'sym' && token.value === '[') {
      this.advance();
      const items = [];
      if (!(this.current.type === 'sym' && this.current.value === ']')) {
        do {
          items.push(this.expression());
        } while (
          this.match('sym', ',') &&
          !(this.current.type === 'sym' && this.current.value === ']')
        );
      }
      this.expect('sym', ']');
      return { type: 'array', items };
    }

    if (token.type === 'path') {
      if (
        this.position + 1 < this.tokens.length &&
        this.tokens[this.position + 1].type === 'sym' &&
        this.tokens[this.position + 1].value === '('
      ) {
        const name = token.value;
        this.advance();
        this.expect('sym', '(');
        const args = [];
        if (!(this.current.type === 'sym' && this.current.value === ')')) {
          do {
            args.push(this.expression());
          } while (
            this.match('sym', ',') &&
            !(this.current.type === 'sym' && this.current.value === ')')
          );
        }
        this.expect('sym', ')');
        if (name === 'coalesce') {
          return coalesceNodes(args);
        }
        if (name === 'flattenDeep') {
          return {
            type: 'call',
            name: 'flatten',
            args: args.concat([
              { type: 'literal', value: Infinity }
            ])
          };
        }
        const aliases = {
          uniq: 'unique',
          distinct: 'unique',
          head: 'first',
          mean: 'avg',
          meanBy: 'avgBy',
          includes: 'contains'
        };
        const resolvedName = Object.prototype.hasOwnProperty.call(
          aliases,
          name
        )
          ? aliases[name]
          : name;
        return { type: 'call', name: resolvedName, args };
      }

      this.advance();
      return { type: 'path', value: token.value };
    }

    throw new Error(`Unexpected token: ${token.type} ${token.value}`);
  }

  access(node) {
    while (true) {
      if (this.current.type === 'sym' && this.current.value === '[') {
        this.advance();
        const index = this.expression();
        this.expect('sym', ']');
        node = { type: 'index', target: node, index };
        continue;
      }

      if (this.current.type === 'sym' && this.current.value === '.') {
        this.advance();
        if (
          this.current.type !== 'path' &&
          this.current.type !== 'keyword'
        ) {
          throw new Error(`Expected property name but found ${this.current.type}`);
        }
        const property = String(this.current.value);
        this.advance();
        node = this.memberSegments(node, property);
        continue;
      }

      if (
        this.current.type === 'sym' &&
        this.current.value === '?' &&
        this.position + 1 < this.tokens.length &&
        this.tokens[this.position + 1].type === 'sym' &&
        this.tokens[this.position + 1].value === '.'
      ) {
        this.advance();
        this.advance();

        if (this.current.type === 'sym' && this.current.value === '[') {
          this.advance();
          const index = this.expression();
          this.expect('sym', ']');
          node = {
            type: 'call',
            name: 'get',
            args: [node, index]
          };
          continue;
        }

        if (
          this.current.type !== 'path' &&
          this.current.type !== 'keyword'
        ) {
          throw new Error(`Expected property name but found ${this.current.type}`);
        }

        const property = String(this.current.value);
        this.advance();
        node = this.optionalGet(node, property);
        continue;
      }

      break;
    }

    return node;
  }

  optionalGet(node, property) {
    for (const segment of String(property).split('.')) {
      node = {
        type: 'call',
        name: 'get',
        args: [node, { type: 'literal', value: segment }]
      };
    }
    return node;
  }

  memberSegments(node, property) {
    for (const segment of String(property).split('.')) {
      node = {
        type: 'member',
        target: node,
        property: segment
      };
    }
    return node;
  }
}

function coalesceNodes(args) {
  if (args.length === 0) {
    return { type: 'literal', value: null };
  }
  if (args.length === 1) {
    return args[0];
  }
  const [first, ...rest] = args;
  return {
    type: 'ternary',
    condition: {
      type: 'cmp',
      op: '==',
      left: first,
      right: { type: 'literal', value: null }
    },
    consequent: coalesceNodes(rest),
    alternate: first
  };
}

function parseExpression(input) {
  const tokens = tokenize(input);
  return new Parser(tokens).parse();
}

module.exports = { parseExpression, Parser };
