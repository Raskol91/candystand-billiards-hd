// Lingo value semantics for transpiled scripts.
//
// Integers are plain JS numbers. Floats are boxed in LFloat so int/float distinctions survive
// (Lingo `/` truncates when both operands are integers, and the game relies on it).
// Symbols are strings starting with '#'. Lists are LList (1-based access through helpers),
// property lists are PropList, points and rects are LPoint / LRect. VOID is undefined.

export class LFloat {
  constructor(v) { this.v = v; }
  toString() { return formatFloat(this.v); }
}

export class LList extends Array {}

export class PropList {
  constructor() { this.keys = []; this.vals = []; }
  find(k) {
    for (let i = 0; i < this.keys.length; i++) if (L.eq(this.keys[i], k)) return i;
    return -1;
  }
}

export class LPoint {
  constructor(h, v) { this.h = h; this.v = v; }
}

export class LRect {
  constructor(l, t, r, b) { this.l = l; this.t = t; this.r = r; this.b = b; }
}

function formatFloat(v) {
  if (!isFinite(v)) return String(v);
  return v.toFixed(4);
}

const num = (x) => {
  if (typeof x === 'number') return x;
  if (x instanceof LFloat) return x.v;
  if (x === undefined || x === null) return 0;
  if (typeof x === 'string') {
    const n = parseFloat(x);
    return isNaN(n) ? 0 : n;
  }
  return 0;
};

const isFloat = (x) => x instanceof LFloat || (typeof x === 'string' && x.includes('.'));

function lingoRound(v) {
  return v < 0 ? -Math.floor(-v + 0.5) : Math.floor(v + 0.5);
}

function arith(a, b, op) {
  if (a instanceof LPoint || b instanceof LPoint) {
    const pa = a instanceof LPoint ? a : new LPoint(a, a);
    const pb = b instanceof LPoint ? b : new LPoint(b, b);
    return new LPoint(arith(pa.h, pb.h, op), arith(pa.v, pb.v, op));
  }
  if (a instanceof LRect || b instanceof LRect) {
    const ra = a instanceof LRect ? a : new LRect(a, a, a, a);
    const rb = b instanceof LRect ? b : new LRect(b, b, b, b);
    return new LRect(arith(ra.l, rb.l, op), arith(ra.t, rb.t, op), arith(ra.r, rb.r, op), arith(ra.b, rb.b, op));
  }
  if (a instanceof LList || b instanceof LList) {
    const la = a instanceof LList ? a : null;
    const lb = b instanceof LList ? b : null;
    const n = la && lb ? Math.min(la.length, lb.length) : (la || lb).length;
    const out = new LList();
    for (let i = 0; i < n; i++) out.push(arith(la ? la[i] : a, lb ? lb[i] : b, op));
    return out;
  }
  const fa = isFloat(a), fb = isFloat(b);
  const x = num(a), y = num(b);
  if (!fa && !fb) {
    switch (op) {
      case '+': return x + y;
      case '-': return x - y;
      case '*': return x * y;
      case '/': return y === 0 ? 0 : Math.trunc(x / y);
      case 'mod': return y === 0 ? 0 : x % y;
    }
  }
  switch (op) {
    case '+': return new LFloat(x + y);
    case '-': return new LFloat(x - y);
    case '*': return new LFloat(x * y);
    case '/': return new LFloat(x / y);
    case 'mod': return y === 0 ? 0 : lingoRound(x) % lingoRound(y);
  }
}

function str(x) {
  if (x === undefined) return '';
  if (typeof x === 'string') return x[0] === '#' ? x.slice(1) : x;
  if (typeof x === 'number') return String(x);
  if (x instanceof LFloat) return formatFloat(x.v);
  if (x instanceof LPoint) return `point(${str(x.h)}, ${str(x.v)})`;
  if (x instanceof LRect) return `rect(${str(x.l)}, ${str(x.t)}, ${str(x.r)}, ${str(x.b)})`;
  if (x instanceof LList) return '[' + x.map(repr).join(', ') + ']';
  if (x instanceof PropList) {
    if (!x.keys.length) return '[:]';
    return '[' + x.keys.map((k, i) => `${repr(k)}: ${repr(x.vals[i])}`).join(', ') + ']';
  }
  if (x && x.toLingoString) return x.toLingoString();
  return String(x);
}

function repr(x) {
  if (typeof x === 'string') return x[0] === '#' ? x : `"${x}"`;
  if (x === undefined) return '<Void>';
  return str(x);
}

function cmp(a, b) {
  // Ordering a list against a scalar never holds (Game Logic's `ballv < ceiling` relies on this).
  if (a instanceof LList || b instanceof LList || a instanceof PropList || b instanceof PropList) return NaN;
  if (typeof a === 'string' && typeof b === 'string') {
    const x = a.toLowerCase(), y = b.toLowerCase();
    return x < y ? -1 : x > y ? 1 : 0;
  }
  const x = num(a), y = num(b);
  return x < y ? -1 : x > y ? 1 : 0;
}

function eq(a, b) {
  if (a === b) return true;
  // VOID equals 0, as in Director (old Lingo tests unset globals with `if x = 0`; Boardwalk
  // Bowling's rebound absorbs speed only under `case elasticity of 0, ...`, a global it never sets)
  if (a === undefined || b === undefined) {
    const o = a === undefined ? b : a;
    return (typeof o === 'number' || o instanceof LFloat) && num(o) === 0;
  }
  if (typeof a === 'string' || typeof b === 'string') {
    if (typeof a === 'string' && typeof b === 'string') {
      // symbols compare only with symbols; strings case-insensitively
      if ((a[0] === '#') !== (b[0] === '#')) return false;
      return a.toLowerCase() === b.toLowerCase();
    }
    const s = typeof a === 'string' ? a : b, o = typeof a === 'string' ? b : a;
    if (s[0] === '#') return false;
    if (typeof o === 'number' || o instanceof LFloat) return s.trim() !== '' && num(s) === num(o);
    return false;
  }
  if (a instanceof LPoint && b instanceof LPoint) return eq(a.h, b.h) && eq(a.v, b.v);
  if (a instanceof LRect && b instanceof LRect) return eq(a.l, b.l) && eq(a.t, b.t) && eq(a.r, b.r) && eq(a.b, b.b);
  if (a instanceof LList && b instanceof LList) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!eq(a[i], b[i])) return false;
    return true;
  }
  if ((typeof a === 'number' || a instanceof LFloat) && (typeof b === 'number' || b instanceof LFloat)) return num(a) === num(b);
  return false;
}

function truth(x) {
  if (x === undefined || x === null) return false;
  if (typeof x === 'number') return x !== 0;
  if (x instanceof LFloat) return x.v !== 0;
  if (typeof x === 'boolean') return x;
  return true;
}

function toIndex(i) { return lingoRound(num(i)); }

function chunkSplit(type, s) {
  s = str(s);
  switch (type) {
    case 'char': return { parts: [...s], sep: '' };
    case 'word': return { parts: s.split(/\s+/).filter(Boolean), sep: ' ' };
    case 'line': return { parts: s.split('\r'), sep: '\r' };
    case 'item': return { parts: s.split(','), sep: ',' };
  }
  throw new Error('bad chunk ' + type);
}

let guardCount = 0;

export const L = {
  // Runaway `repeat while` protection: a Lingo loop that never ends would freeze the tab.
  guard() {
    if (++guardCount > 2000000) {
      guardCount = 0;
      throw new Error('runaway repeat loop');
    }
  },
  resetGuard() { guardCount = 0; },
  LFloat, LList, PropList, LPoint, LRect,
  PI: new LFloat(Math.PI),
  f: (v) => new LFloat(v),
  num, str, repr, truth, isFloat, lingoRound,
  toInt: (x) => (typeof x === 'number' ? x : lingoRound(num(x))),

  add: (a, b) => arith(a, b, '+'),
  sub: (a, b) => arith(a, b, '-'),
  mul: (a, b) => arith(a, b, '*'),
  div: (a, b) => arith(a, b, '/'),
  mod: (a, b) => arith(a, b, 'mod'),
  neg: (a) => {
    if (a instanceof LPoint) return new LPoint(L.neg(a.h), L.neg(a.v));
    if (a instanceof LRect) return new LRect(L.neg(a.l), L.neg(a.t), L.neg(a.r), L.neg(a.b));
    return isFloat(a) ? new LFloat(-num(a)) : -num(a);
  },
  not: (a) => (truth(a) ? 0 : 1),
  and: (a, b) => (truth(a) && truth(b) ? 1 : 0),
  or: (a, b) => (truth(a) || truth(b) ? 1 : 0),
  eq: (a, b) => (eq(a, b) ? 1 : 0),
  ne: (a, b) => (eq(a, b) ? 0 : 1),
  lt: (a, b) => (cmp(a, b) < 0 ? 1 : 0),
  gt: (a, b) => (cmp(a, b) > 0 ? 1 : 0),
  le: (a, b) => (cmp(a, b) <= 0 ? 1 : 0),
  ge: (a, b) => (cmp(a, b) >= 0 ? 1 : 0),
  eqRaw: eq,
  concat: (a, b) => str(a) + str(b),
  concatSp: (a, b) => str(a) + ' ' + str(b),
  contains: (a, b) => (str(a).toLowerCase().includes(str(b).toLowerCase()) ? 1 : 0),
  starts: (a, b) => (str(a).toLowerCase().startsWith(str(b).toLowerCase()) ? 1 : 0),

  list: (items) => LList.from(items),
  plist: (flat) => {
    const p = new PropList();
    for (let i = 0; i < flat.length; i += 2) { p.keys.push(flat[i]); p.vals.push(flat[i + 1]); }
    return p;
  },
  iter: (x) => (x instanceof PropList ? x.vals : x instanceof LList ? [...x] : []),

  getAt(list, i) {
    if (list instanceof LList) return list[toIndex(i) - 1];
    if (list instanceof PropList) {
      if (typeof i === 'string' && i[0] === '#') { const k = list.find(i); return k < 0 ? undefined : list.vals[k]; }
      return list.vals[toIndex(i) - 1];
    }
    if (list instanceof LPoint) return toIndex(i) === 1 ? list.h : list.v;
    if (list instanceof LRect) return [list.l, list.t, list.r, list.b][toIndex(i) - 1];
    return undefined;
  },
  setAt(list, i, v) {
    if (list instanceof LList) {
      const n = toIndex(i);
      while (list.length < n - 1) list.push(0);
      list[n - 1] = v;
    } else if (list instanceof PropList) {
      if (typeof i === 'string' && i[0] === '#') {
        const k = list.find(i);
        if (k < 0) { list.keys.push(i); list.vals.push(v); } else list.vals[k] = v;
      } else list.vals[toIndex(i) - 1] = v;
    } else if (list instanceof LPoint) {
      if (toIndex(i) === 1) list.h = v; else list.v = v;
    } else if (list instanceof LRect) {
      const k = ['l', 't', 'r', 'b'][toIndex(i) - 1];
      list[k] = v;
    }
  },

  chunk(type, a, b, s) {
    const { parts, sep } = chunkSplit(type, s);
    const i = toIndex(a), j = b === undefined ? i : toIndex(b);
    if (i < 1) return '';
    return parts.slice(i - 1, j).join(sep);
  },
  setChunk(type, a, b, s, v) {
    const { parts, sep } = chunkSplit(type, s);
    const i = toIndex(a), j = b === undefined ? i : toIndex(b);
    while (parts.length < i) parts.push('');
    parts.splice(i - 1, j - i + 1, str(v));
    return parts.join(sep);
  },
  lastChunk(type, s) {
    const { parts } = chunkSplit(type, s);
    return parts.length ? parts[parts.length - 1] : '';
  },
  countChunk(type, s) { return chunkSplit(type, s).parts.length; },
  // `delete char i to j of s`: the chunk goes, with its delimiter (for words, items and lines)
  deleteChunk(type, a, b, s) {
    const { parts, sep } = chunkSplit(type, s);
    const i = toIndex(a), j = b === undefined ? i : toIndex(b);
    if (i < 1 || i > parts.length) return str(s);
    parts.splice(i - 1, j - i + 1);
    return parts.join(sep);
  },

  duplicate(x) {
    if (x instanceof LList) return LList.from(x.map((v) => L.duplicate(v)));
    if (x instanceof PropList) {
      const p = new PropList();
      p.keys = [...x.keys];
      p.vals = x.vals.map((v) => L.duplicate(v));
      return p;
    }
    if (x instanceof LPoint) return new LPoint(x.h, x.v);
    if (x instanceof LRect) return new LRect(x.l, x.t, x.r, x.b);
    return x;
  },
};
