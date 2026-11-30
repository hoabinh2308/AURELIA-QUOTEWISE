export type AiSchemaPrimitiveType = 'string' | 'number' | 'integer' | 'boolean' | 'object' | 'array';

export interface AiJsonSchema {
  type: AiSchemaPrimitiveType;
  nullable?: boolean;
  enum?: readonly string[];
  minimum?: number;
  maximum?: number;
  properties?: Record<string, AiJsonSchema>;
  required?: readonly string[];
  items?: AiJsonSchema;
}

export interface SchemaValidationOutcome {
  valid: boolean;
  errorCodes: string[];
}

export function validateJsonAgainstSchema(
  value: unknown,
  schema: AiJsonSchema,
  path = 'root'
): SchemaValidationOutcome {
  const errorCodes: string[] = [];

  function check(val: unknown, sch: AiJsonSchema, curPath: string) {
    if (val === null) {
      if (sch.nullable) return;
      errorCodes.push(`null_not_allowed:${curPath}`);
      return;
    }

    if (val === undefined) {
      errorCodes.push(`undefined_value:${curPath}`);
      return;
    }

    switch (sch.type) {
      case 'string': {
        if (typeof val !== 'string') {
          errorCodes.push(`expected_string:${curPath}`);
          return;
        }
        if (sch.enum && !sch.enum.includes(val)) {
          errorCodes.push(`invalid_enum:${curPath}`);
        }
        return;
      }

      case 'number':
      case 'integer': {
        if (typeof val !== 'number' || !Number.isFinite(val)) {
          errorCodes.push(`expected_number:${curPath}`);
          return;
        }
        if (sch.type === 'integer' && !Number.isInteger(val)) {
          errorCodes.push(`expected_integer:${curPath}`);
        }
        if (sch.minimum !== undefined && val < sch.minimum) {
          errorCodes.push(`below_minimum:${curPath}`);
        }
        if (sch.maximum !== undefined && val > sch.maximum) {
          errorCodes.push(`above_maximum:${curPath}`);
        }
        return;
      }

      case 'boolean': {
        if (typeof val !== 'boolean') {
          errorCodes.push(`expected_boolean:${curPath}`);
        }
        return;
      }

      case 'array': {
        if (!Array.isArray(val)) {
          errorCodes.push(`expected_array:${curPath}`);
          return;
        }
        if (sch.items) {
          val.forEach((item, idx) => check(item, sch.items!, `${curPath}[${idx}]`));
        }
        return;
      }

      case 'object': {
        if (typeof val !== 'object' || Array.isArray(val)) {
          errorCodes.push(`expected_object:${curPath}`);
          return;
        }
        const obj = val as Record<string, unknown>;
        const props = sch.properties ?? {};
        const reqList = sch.required ?? [];

        for (const reqKey of reqList) {
          if (!(reqKey in obj)) {
            errorCodes.push(`missing_required:${curPath}.${reqKey}`);
          }
        }

        for (const [k, v] of Object.entries(obj)) {
          const propSchema = props[k];
          if (!propSchema) {
            errorCodes.push(`unexpected_property:${curPath}.${k}`);
            continue;
          }
          check(v, propSchema, `${curPath}.${k}`);
        }
        return;
      }
    }
  }

  check(value, schema, path);

  return {
    valid: errorCodes.length === 0,
    errorCodes: errorCodes.slice(0, 20),
  };
}

export function toGeminiResponseSchema(schema: AiJsonSchema): Record<string, unknown> {
  const out: Record<string, unknown> = {
    type: schema.type.toUpperCase(),
  };
  if (schema.nullable) out.nullable = true;
  if (schema.enum) out.enum = [...schema.enum];
  if (schema.type === 'array' && schema.items) {
    out.items = toGeminiResponseSchema(schema.items);
  }
  if (schema.type === 'object' && schema.properties) {
    const props: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(schema.properties)) {
      props[k] = toGeminiResponseSchema(v);
    }
    out.properties = props;
    const allPropKeys = Object.keys(schema.properties);
    if (allPropKeys.length > 0) {
      out.required = allPropKeys;
    }
  }
  return out;
}

export function toStandardJsonSchema(schema: AiJsonSchema): Record<string, unknown> {
  const baseType = schema.nullable ? [schema.type, 'null'] : schema.type;
  const out: Record<string, unknown> = { type: baseType };

  if (schema.enum) {
    out.enum = schema.nullable ? [...schema.enum, null] : [...schema.enum];
  }
  if (schema.minimum !== undefined) out.minimum = schema.minimum;
  if (schema.maximum !== undefined) out.maximum = schema.maximum;

  if (schema.type === 'array' && schema.items) {
    out.items = toStandardJsonSchema(schema.items);
  }

  if (schema.type === 'object' && schema.properties) {
    const props: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(schema.properties)) {
      props[k] = toStandardJsonSchema(v);
    }
    out.properties = props;
    out.required = Object.keys(schema.properties);
    out.additionalProperties = false;
  }

  return out;
}
