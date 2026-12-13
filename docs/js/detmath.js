// Deterministic sin, cos and atan for online play.
//
// Math.sin/cos/atan may differ in the last bit between browsers (and even between Chrome and Node),
// which is enough for two players' copies of a rolling ball to drift apart. These are ports of
// fdlibm's kernels using only + - * /, which JavaScript does define bit-exactly everywhere.

const PIO2_HI = 1.57079632673412561417e+00;
const PIO2_LO = 6.07710050650619224932e-11;
const INV_PIO2 = 6.36619772367581382433e-01;

// fdlibm __kernel_sin / __kernel_cos (valid on |x| <= pi/4, y = tail of the reduced argument)
function kSin(x, y) {
  const S1 = -1.66666666666666324348e-01, S2 = 8.33333333332248946124e-03, S3 = -1.98412698298579493134e-04,
    S4 = 2.75573137070700676789e-06, S5 = -2.50507602534068634195e-08, S6 = 1.58969099521155010221e-10;
  const z = x * x, v = z * x;
  const r = S2 + z * (S3 + z * (S4 + z * (S5 + z * S6)));
  return x - ((z * (0.5 * y - v * r) - y) - v * S1);
}

function kCos(x, y) {
  const C1 = 4.16666666666666019037e-02, C2 = -1.38888888888741095749e-03, C3 = 2.48015872894767294178e-05,
    C4 = -2.75573143513906633035e-07, C5 = 2.08757232129817482790e-09, C6 = -1.13596475577881948265e-11;
  const z = x * x;
  const r = z * (C1 + z * (C2 + z * (C3 + z * (C4 + z * (C5 + z * C6)))));
  const hz = 0.5 * z, w = 1 - hz;
  return w + (((1 - w) - hz) + (z * r - x * y));
}

// Cody-Waite reduction by pi/2 - accurate for the angles a mini golf game uses.
function reduce(x) {
  const n = Math.round(x * INV_PIO2);
  const r = (x - n * PIO2_HI) - n * PIO2_LO;
  const hi = r;
  const lo = ((x - n * PIO2_HI) - hi) - n * PIO2_LO;
  return [n, hi, lo];
}

export function dsin(x) {
  if (!isFinite(x)) return NaN;
  if (Math.abs(x) <= Math.PI / 4) return kSin(x, 0);
  const [n, hi, lo] = reduce(x);
  switch (((n % 4) + 4) % 4) {
    case 0: return kSin(hi, lo);
    case 1: return kCos(hi, lo);
    case 2: return -kSin(hi, lo);
    default: return -kCos(hi, lo);
  }
}

export function dcos(x) {
  if (!isFinite(x)) return NaN;
  if (Math.abs(x) <= Math.PI / 4) return kCos(x, 0);
  const [n, hi, lo] = reduce(x);
  switch (((n % 4) + 4) % 4) {
    case 0: return kCos(hi, lo);
    case 1: return -kSin(hi, lo);
    case 2: return -kCos(hi, lo);
    default: return kSin(hi, lo);
  }
}

// fdlibm atan
const ATAN_HI = [4.63647609000806093515e-01, 7.85398163397448278999e-01, 9.82793723247329054082e-01, 1.57079632679489655800e+00];
const ATAN_LO = [2.26987774529616870924e-17, 3.06161699786838301793e-17, 1.39033110312309984516e-17, 6.12323399573676603587e-17];
const AT = [3.33333333333329318027e-01, -1.99999999998764832476e-01, 1.42857142725034663711e-01,
  -1.11111104054623557880e-01, 9.09088713343650656196e-02, -7.69187620504482999495e-02,
  6.66107313738753120669e-02, -5.83357013379057348645e-02, 4.97687799461593236017e-02,
  -3.65315727442169155270e-02, 1.62858201153657823623e-02];

export function datan(x) {
  if (Number.isNaN(x)) return NaN;
  const sign = x < 0 ? -1 : 1;
  let ax = Math.abs(x);
  if (ax >= 2 ** 66) return sign * (ATAN_HI[3] + ATAN_LO[3]);
  let id;
  if (ax < 0.4375) {
    if (ax < 2 ** -27) return x;
    id = -1;
  } else if (ax < 1.1875) {
    if (ax < 0.6875) { id = 0; ax = (2 * ax - 1) / (2 + ax); } else { id = 1; ax = (ax - 1) / (ax + 1); }
  } else if (ax < 2.4375) { id = 2; ax = (ax - 1.5) / (1 + 1.5 * ax); } else { id = 3; ax = -1 / ax; }
  const z = ax * ax, w = z * z;
  const s1 = z * (AT[0] + w * (AT[2] + w * (AT[4] + w * (AT[6] + w * (AT[8] + w * AT[10])))));
  const s2 = w * (AT[1] + w * (AT[3] + w * (AT[5] + w * (AT[7] + w * AT[9]))));
  if (id < 0) return x - x * (s1 + s2);
  const r = ATAN_HI[id] - ((ax * (s1 + s2) - ATAN_LO[id]) - ax);
  return sign * r;
}

export function datan2(y, x) {
  if (Number.isNaN(x) || Number.isNaN(y)) return NaN;
  if (x === 0) return y > 0 ? Math.PI / 2 : y < 0 ? -Math.PI / 2 : 0;
  const a = datan(Math.abs(y / x));
  if (x > 0) return y < 0 ? -a : a;
  return y < 0 ? a - Math.PI : Math.PI - a;
}
