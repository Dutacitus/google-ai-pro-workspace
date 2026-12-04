/**
 * 对来自远程规则 / 导入备份的正则做静态安全检查，避免回溯爆炸卡死内容脚本。
 * 这是保守的启发式：宁可拒绝少数安全写法，也不放行嵌套量词。
 */

export const MAX_REGEX_PATTERN_LENGTH = 256;
/** 内容脚本执行正则前对候选文本的截断上限 */
export const MAX_REGEX_INPUT_LENGTH = 8_000;

const MAX_UNBOUNDED_QUANTIFIERS = 10;
const MAX_BROAD_QUANTIFIERS = 2;
const MAX_ADJACENT_UNBOUNDED = 2;
const LARGE_REPEAT = 20;
const MAX_GROUP_DEPTH = 20;

interface Quantifier {
  min: number;
  max: number;
}

interface Term {
  /** 分组时为其各分支；普通原子为 undefined */
  branches?: Term[][];
  /** 是否为可匹配大范围字符的原子（. / [^…] / \S 等） */
  broad: boolean;
  quantifier?: Quantifier;
}

class UnsafePattern extends Error {}

function parsePattern(pattern: string): Term[][] {
  let pos = 0;

  const parseQuantifier = (): Quantifier | undefined => {
    const ch = pattern[pos];
    let result: Quantifier | undefined;
    if (ch === '*') result = { min: 0, max: Infinity };
    else if (ch === '+') result = { min: 1, max: Infinity };
    else if (ch === '?') result = { min: 0, max: 1 };
    if (result) {
      pos += 1;
    } else if (ch === '{') {
      const m = /^\{(\d+)(,(\d*))?\}/.exec(pattern.slice(pos));
      if (!m) return undefined;
      const min = Number(m[1]);
      const max = m[2] === undefined ? min : m[3] ? Number(m[3]) : Infinity;
      result = { min, max };
      pos += m[0].length;
    }
    if (result && pattern[pos] === '?') pos += 1;
    return result;
  };

  const parseClass = (): boolean => {
    pos += 1;
    const negated = pattern[pos] === '^';
    let body = '';
    while (pos < pattern.length && pattern[pos] !== ']') {
      if (pattern[pos] === '\\') {
        body += pattern.slice(pos, pos + 2);
        pos += 2;
        continue;
      }
      body += pattern[pos];
      pos += 1;
    }
    pos += 1;
    return negated || /\\s\\S|\\S\\s|\\d\\D|\\D\\d|\\w\\W|\\W\\w/.test(body);
  };

  const parseAlternation = (depth: number): Term[][] => {
    if (depth > MAX_GROUP_DEPTH) throw new UnsafePattern();
    const branches: Term[][] = [[]];
    while (pos < pattern.length) {
      const ch = pattern[pos];
      if (ch === ')') break;
      if (ch === '|') {
        pos += 1;
        branches.push([]);
        continue;
      }
      const term: Term = { broad: false };
      if (ch === '(') {
        pos += 1;
        const prefix = /^\?(?::|=|!|<=|<!|<[^>]*>)/.exec(pattern.slice(pos));
        if (prefix) pos += prefix[0].length;
        term.branches = parseAlternation(depth + 1);
        pos += 1;
      } else if (ch === '[') {
        term.broad = parseClass();
      } else if (ch === '\\') {
        const next = pattern[pos + 1] ?? '';
        // 反向引用会让匹配代价难以估计
        if (/[1-9k]/.test(next)) throw new UnsafePattern();
        term.broad = next === 'S' || next === 'D' || next === 'W';
        pos += 2;
      } else {
        term.broad = ch === '.';
        pos += 1;
      }
      term.quantifier = parseQuantifier();
      branches[branches.length - 1].push(term);
    }
    return branches;
  };

  return parseAlternation(0);
}

const isUnbounded = (q?: Quantifier) => Boolean(q && q.max > LARGE_REPEAT);

function containsVariability(branches: Term[][]): boolean {
  if (branches.length > 1) return true;
  return branches[0].some(
    (t) =>
      Boolean(t.quantifier && t.quantifier.max > t.quantifier.min) ||
      Boolean(t.branches && containsVariability(t.branches))
  );
}

function containsBroad(term: Term): boolean {
  if (term.broad) return true;
  return Boolean(term.branches?.some((b) => b.some(containsBroad)));
}

interface Counters {
  unbounded: number;
  broad: number;
}

function inspectSequence(terms: Term[], counters: Counters, run: number): number {
  let current = run;
  for (const term of terms) {
    const q = term.quantifier;
    if (term.branches) {
      // 重复分组内部若仍有可变长度或多分支，即存在嵌套回溯
      if (q && q.max > 1 && containsVariability(term.branches)) throw new UnsafePattern();
      if (!q && term.branches.length === 1) {
        current = inspectSequence(term.branches[0], counters, current);
        continue;
      }
      for (const branch of term.branches) inspectSequence(branch, counters, 0);
    }
    if (isUnbounded(q)) {
      counters.unbounded += 1;
      if (containsBroad(term)) counters.broad += 1;
      current += 1;
      if (current > MAX_ADJACENT_UNBOUNDED) throw new UnsafePattern();
    } else if (!q || q.min > 0) {
      // 必须匹配的原子打断相邻量词链
      current = 0;
    }
  }
  return current;
}

export function isSafeRegexPattern(pattern: string): boolean {
  if (!pattern || pattern.length > MAX_REGEX_PATTERN_LENGTH) return false;
  try {
    new RegExp(pattern);
    const counters: Counters = { unbounded: 0, broad: 0 };
    for (const branch of parsePattern(pattern)) inspectSequence(branch, counters, 0);
    return (
      counters.unbounded <= MAX_UNBOUNDED_QUANTIFIERS && counters.broad <= MAX_BROAD_QUANTIFIERS
    );
  } catch {
    return false;
  }
}
