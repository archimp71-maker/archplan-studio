'use strict';
const fs = require('fs');
const path = require('path');
const { sceneToLisp } = require('../../../electron/bridgeLisp.cjs');

// Minimal s-expression reader supporting strings, numbers, symbols, lists, and dotted pairs.
function parseSexp(src) {
  let i = 0;
  const n = src.length;
  const ws = () => {
    while (i < n) {
      if (/\s/.test(src[i])) i++;
      else if (src[i] === ';') {
        while (i < n && src[i] !== '\n') i++;
      } else break;
    }
  };
  const read = () => {
    ws();
    if (i >= n) throw new Error('unexpected EOF');
    if (src[i] === '"') {
      i++;
      let out = '';
      while (i < n && src[i] !== '"') {
        if (src[i] === '\\') {
          i++;
          out += src[i++];
        } else out += src[i++];
      }
      if (src[i] !== '"') throw new Error('unterminated string');
      i++;
      return out;
    }
    if (src[i] === '(') {
      i++;
      const arr = [];
      ws();
      while (i < n && src[i] !== ')') {
        if (src[i] === '.' && /\s/.test(src[i + 1] || ' ')) {
          i++;
          const cdr = read();
          ws();
          if (src[i] !== ')') throw new Error('expected ) after dotted pair');
          i++;
          return { car: arr[0], cdr };
        }
        arr.push(read());
        ws();
      }
      if (src[i] !== ')') throw new Error('unterminated list');
      i++;
      return arr;
    }
    let tok = '';
    while (i < n && !/[\s()";]/.test(src[i])) tok += src[i++];
    if (/^-?\d+(\.\d+)?$/.test(tok)) return Number(tok);
    return tok;
  };
  const v = read();
  ws();
  if (i !== n) throw new Error('trailing content at ' + i);
  return v;
}

const sample = JSON.parse(fs.readFileSync(path.join(__dirname, '../../sample_scene.json'), 'utf8'));
const lisp = sceneToLisp(sample);
const parsed = parseSexp(lisp);
const revPair = parsed.find((x) => x && x.car === 'revision');
const projPair = parsed.find((x) => x && x.car === 'project');
const groupsEntry = parsed.find((x) => Array.isArray(x) && x[0] === 'groups');
if (!revPair || revPair.cdr !== 1) throw new Error('bad revision');
if (!projPair || projPair.cdr !== '샘플 프로젝트') throw new Error('bad Korean project name');
const groups = groupsEntry.slice(1);
if (groups.length !== 6) throw new Error('expected 6 groups, got ' + groups.length);
if (groups[0][0] !== 'site' || groups[0][1] !== '대지분석') throw new Error('bad first group');

// Test group filtering
const onlyMass = parseSexp(sceneToLisp(sample, ['mass']));
const massGroups = onlyMass.find((x) => Array.isArray(x) && x[0] === 'groups').slice(1);
if (massGroups.length !== 1 || massGroups[0][0] !== 'mass') throw new Error('group filter failed');

console.log(`bridgeLisp.test PASSED: 6 groups round-tripped (${lisp.length} bytes), filter OK`);
