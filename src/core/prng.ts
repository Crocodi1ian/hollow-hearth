export type RngState = readonly [number, number, number, number];

export function cyrb128(str: string): [number, number, number, number] {
  let h1 = 1779033703;
  let h2 = 3144134277;
  let h3 = 1013904242;
  let h4 = 2773480762;
  for (let i = 0; i < str.length; i++) {
    const k = str.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  return [
    (h1 ^ h2 ^ h3 ^ h4) >>> 0,
    (h2 ^ h1) >>> 0,
    (h3 ^ h1) >>> 0,
    (h4 ^ h1) >>> 0,
  ];
}

export class SeededRng {
  private a: number;
  private b: number;
  private c: number;
  private d: number;

  constructor(seed: string | RngState) {
    const [a, b, c, d] = typeof seed === 'string' ? cyrb128(seed) : seed;
    this.a = a | 0;
    this.b = b | 0;
    this.c = c | 0;
    this.d = d | 0;
    if (typeof seed === 'string') {
      for (let i = 0; i < 15; i++) {
        this.next();
      }
    }
  }

  /** Uniform float in [0, 1) using sfc32 */
  next(): number {
    const t = (((this.a + this.b) | 0) + this.d) | 0;
    this.d = (this.d + 1) | 0;
    this.a = this.b ^ (this.b >>> 9);
    this.b = (this.c + (this.c << 3)) | 0;
    this.c = (((this.c << 21) | (this.c >>> 11)) + t) | 0;
    return (t >>> 0) / 4294967296;
  }

  /** Uniform float in [min, max) */
  range(min: number, max: number): number {
    return min + this.next() * (max - min);
  }

  /** Uniform integer in [min, maxInclusive] */
  int(min: number, maxInclusive: number): number {
    if (maxInclusive <= min) return min;
    return min + Math.floor(this.next() * (maxInclusive - min + 1));
  }

  /** Returns true with probability p in [0, 1] */
  chance(p: number): boolean {
    if (p <= 0) return false;
    if (p >= 1) return true;
    return this.next() < p;
  }

  /** Pick uniformly from a non-empty readonly array */
  pick<T>(items: readonly T[]): T {
    if (items.length === 0) {
      throw new Error('[SeededRng] Cannot pick from an empty array');
    }
    return items[Math.floor(this.next() * items.length)];
  }

  /** Fisher-Yates shuffle in place */
  shuffle<T>(items: T[]): T[] {
    for (let i = items.length - 1; i > 0; i--) {
      const j = Math.floor(this.next() * (i + 1));
      const tmp = items[i];
      items[i] = items[j];
      items[j] = tmp;
    }
    return items;
  }

  getState(): RngState {
    return [this.a >>> 0, this.b >>> 0, this.c >>> 0, this.d >>> 0];
  }

  setState(state: RngState): void {
    this.a = state[0] | 0;
    this.b = state[1] | 0;
    this.c = state[2] | 0;
    this.d = state[3] | 0;
  }

  clone(): SeededRng {
    return new SeededRng(this.getState());
  }

  /** Spawn an independent domain-isolated substream without advancing this stream */
  static forDomain(masterSeed: string, domain: string): SeededRng {
    return new SeededRng(`${masterSeed}::${domain}`);
  }
}

export const FNV1A_OFFSET = 2166136261;
export const FNV1A_PRIME = 16777619;

export function fnv1aStep(hash: number, value: number): number {
  let h = hash ^ (value & 0xff);
  h = Math.imul(h, FNV1A_PRIME);
  h ^= (value >>> 8) & 0xff;
  h = Math.imul(h, FNV1A_PRIME);
  h ^= (value >>> 16) & 0xff;
  h = Math.imul(h, FNV1A_PRIME);
  h ^= (value >>> 24) & 0xff;
  return Math.imul(h, FNV1A_PRIME) >>> 0;
}

export function fnv1aString(str: string, seed = FNV1A_OFFSET): number {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, FNV1A_PRIME) >>> 0;
  }
  return h >>> 0;
}
