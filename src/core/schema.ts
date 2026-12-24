export interface SchemaValidator<T> {
  parse(input: unknown, context: string): T;
}

export class SchemaError extends Error {
  constructor(
    public readonly context: string,
    message: string,
  ) {
    super(`[Schema:${context}] ${message}`);
    this.name = 'SchemaError';
  }
}

export type PatchOp =
  | { readonly op: 'replace'; readonly path: string; readonly value: unknown }
  | { readonly op: 'add'; readonly path: string; readonly value: unknown }
  | { readonly op: 'remove'; readonly path: string };

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export const s = {
  string(opts?: { minLength?: number }): SchemaValidator<string> {
    return {
      parse(input, context) {
        if (typeof input !== 'string') {
          throw new SchemaError(context, `Expected string, got ${typeof input}`);
        }
        if (opts?.minLength !== undefined && input.length < opts.minLength) {
          throw new SchemaError(context, `Expected string length >= ${opts.minLength}`);
        }
        return input;
      },
    };
  },

  number(opts?: { min?: number; max?: number }): SchemaValidator<number> {
    return {
      parse(input, context) {
        if (typeof input !== 'number' || !Number.isFinite(input)) {
          throw new SchemaError(context, `Expected finite number, got ${String(input)}`);
        }
        if (opts?.min !== undefined && input < opts.min) {
          throw new SchemaError(context, `Expected number >= ${opts.min}, got ${input}`);
        }
        if (opts?.max !== undefined && input > opts.max) {
          throw new SchemaError(context, `Expected number <= ${opts.max}, got ${input}`);
        }
        return input;
      },
    };
  },

  int(opts?: { min?: number; max?: number }): SchemaValidator<number> {
    return {
      parse(input, context) {
        if (typeof input !== 'number' || !Number.isInteger(input)) {
          throw new SchemaError(context, `Expected integer, got ${String(input)}`);
        }
        if (opts?.min !== undefined && input < opts.min) {
          throw new SchemaError(context, `Expected int >= ${opts.min}, got ${input}`);
        }
        if (opts?.max !== undefined && input > opts.max) {
          throw new SchemaError(context, `Expected int <= ${opts.max}, got ${input}`);
        }
        return input;
      },
    };
  },

  boolean(): SchemaValidator<boolean> {
    return {
      parse(input, context) {
        if (typeof input !== 'boolean') {
          throw new SchemaError(context, `Expected boolean, got ${typeof input}`);
        }
        return input;
      },
    };
  },

  literal<T extends string | number | boolean>(expected: T): SchemaValidator<T> {
    return {
      parse(input, context) {
        if (input !== expected) {
          throw new SchemaError(context, `Expected literal ${String(expected)}, got ${String(input)}`);
        }
        return expected;
      },
    };
  },

  oneOf<T extends string | number>(allowed: readonly T[]): SchemaValidator<T> {
    const allowedSet = new Set<string | number>(allowed);
    return {
      parse(input, context) {
        if ((typeof input !== 'string' && typeof input !== 'number') || !allowedSet.has(input)) {
          throw new SchemaError(context, `Expected one of [${allowed.join(', ')}], got ${String(input)}`);
        }
        return input as T;
      },
    };
  },

  array<T>(item: SchemaValidator<T>, opts?: { minLength?: number }): SchemaValidator<T[]> {
    return {
      parse(input, context) {
        if (!Array.isArray(input)) {
          throw new SchemaError(context, `Expected array, got ${typeof input}`);
        }
        if (opts?.minLength !== undefined && input.length < opts.minLength) {
          throw new SchemaError(context, `Expected array length >= ${opts.minLength}`);
        }
        return input.map((el, idx) => item.parse(el, `${context}[${idx}]`));
      },
    };
  },

  tuple2<A, B>(first: SchemaValidator<A>, second: SchemaValidator<B>): SchemaValidator<[A, B]> {
    return {
      parse(input, context) {
        if (!Array.isArray(input) || input.length !== 2) {
          throw new SchemaError(context, 'Expected 2-tuple array');
        }
        return [first.parse(input[0], `${context}[0]`), second.parse(input[1], `${context}[1]`)];
      },
    };
  },

  optional<T>(inner: SchemaValidator<T>): SchemaValidator<T | undefined> {
    return {
      parse(input, context) {
        if (input === undefined) return undefined;
        return inner.parse(input, context);
      },
    };
  },

  nullable<T>(inner: SchemaValidator<T>): SchemaValidator<T | null> {
    return {
      parse(input, context) {
        if (input === null) return null;
        return inner.parse(input, context);
      },
    };
  },

  record<K extends string, V>(
    keyValidator: SchemaValidator<K>,
    valValidator: SchemaValidator<V>,
  ): SchemaValidator<Partial<Record<K, V>>> {
    return {
      parse(input, context) {
        if (!isPlainRecord(input)) {
          throw new SchemaError(context, 'Expected plain object record');
        }
        const out: Partial<Record<K, V>> = {};
        for (const [k, v] of Object.entries(input)) {
          if (v === undefined) continue;
          const validKey = keyValidator.parse(k, `${context}.key(${k})`);
          out[validKey] = valValidator.parse(v, `${context}.${k}`);
        }
        return out;
      },
    };
  },

  object<Shape extends Record<string, SchemaValidator<unknown>>>(
    shape: Shape,
  ): SchemaValidator<{ [K in keyof Shape]: Shape[K] extends SchemaValidator<infer U> ? U : never }> {
    return {
      parse(input, context) {
        if (!isPlainRecord(input)) {
          throw new SchemaError(context, 'Expected object');
        }
        const out: Record<string, unknown> = {};
        for (const [key, validator] of Object.entries(shape)) {
          out[key] = validator.parse(input[key], `${context}.${key}`);
        }
        return out as { [K in keyof Shape]: Shape[K] extends SchemaValidator<infer U> ? U : never };
      },
    };
  },
};

export function deepFreeze<T>(value: T): Readonly<T> {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (!Object.isFrozen(value)) {
    Object.freeze(value);
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      deepFreeze(value[i]);
    }
  } else {
    for (const prop of Object.values(value as Record<string, unknown>)) {
      deepFreeze(prop);
    }
  }
  return value;
}

const FORBIDDEN_PATCH_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function applyPathOp(target: Record<string, unknown>, op: PatchOp): void {
  const segments = op.path.split('/').filter((seg) => seg.length > 0);
  if (segments.length === 0) {
    throw new Error(`[PatchOp] Empty path is not allowed`);
  }
  for (let i = 0; i < segments.length; i++) {
    if (FORBIDDEN_PATCH_KEYS.has(segments[i])) {
      throw new Error(`[PatchOp] Forbidden prototype key "${segments[i]}" in "${op.path}"`);
    }
  }
  let cursor: unknown = target;
  for (let i = 0; i < segments.length - 1; i++) {
    const seg = segments[i];
    if (Array.isArray(cursor)) {
      const idx = Number(seg);
      if (!Number.isInteger(idx) || idx < 0 || idx >= cursor.length) {
        throw new Error(`[PatchOp] Array index out of bounds at "${op.path}"`);
      }
      cursor = cursor[idx];
    } else if (isPlainRecord(cursor)) {
      if (!(seg in cursor)) {
        throw new Error(`[PatchOp] Missing intermediate key "${seg}" in "${op.path}"`);
      }
      cursor = cursor[seg];
    } else {
      throw new Error(`[PatchOp] Cannot traverse non-container at "${seg}" in "${op.path}"`);
    }
  }

  const leaf = segments[segments.length - 1];
  if (Array.isArray(cursor)) {
    if (op.op === 'add' && leaf === '-') {
      cursor.push(op.value);
      return;
    }
    const idx = Number(leaf);
    if (!Number.isInteger(idx) || idx < 0 || idx > cursor.length) {
      throw new Error(`[PatchOp] Invalid array leaf "${leaf}" in "${op.path}"`);
    }
    if (op.op === 'add') {
      cursor.splice(idx, 0, op.value);
    } else if (op.op === 'replace') {
      if (idx >= cursor.length) throw new Error(`[PatchOp] Replace out of bounds at "${op.path}"`);
      cursor[idx] = op.value;
    } else {
      if (idx >= cursor.length) throw new Error(`[PatchOp] Remove out of bounds at "${op.path}"`);
      cursor.splice(idx, 1);
    }
    return;
  }

  if (!isPlainRecord(cursor)) {
    throw new Error(`[PatchOp] Leaf parent is not a container at "${op.path}"`);
  }
  if (op.op === 'remove') {
    delete cursor[leaf];
  } else {
    cursor[leaf] = op.value;
  }
}
