'use strict';
const fs = require('fs');
const path = require('path');

const file = path.join(__dirname, '../archplan_bridge.lsp');
const src = fs.readFileSync(file, 'utf8');
let depth = 0;
let inStr = false;
let line = 1;
const stack = [];
for (let i = 0; i < src.length; i++) {
  const ch = src[i];
  if (ch === '\n') {
    line++;
    continue;
  }
  if (inStr) {
    if (ch === '\\') i++;
    else if (ch === '"') inStr = false;
    continue;
  }
  if (ch === ';') {
    while (i < src.length && src[i] !== '\n') i++;
    line++;
    continue;
  }
  if (ch === '"') {
    inStr = true;
    continue;
  }
  if (ch === '(') {
    depth++;
    stack.push(line);
  } else if (ch === ')') {
    depth--;
    stack.pop();
    if (depth < 0) {
      console.error(`Unmatched ')' at line ${line}`);
      process.exit(1);
    }
  }
}
if (inStr) {
  console.error('Unterminated string literal');
  process.exit(1);
}
if (depth !== 0) {
  console.error(`Unclosed '(' (${depth} remaining, opened at lines: ${stack.slice(-5).join(', ')})`);
  process.exit(1);
}
const cmds = [...src.matchAll(/\(defun\s+c:([A-Z0-9_]+)/gi)].map((m) => m[1]);
console.log(`lisp_lint PASSED: ${line} lines, parens/strings balanced, ${cmds.length} commands (${cmds.join(', ')})`);
