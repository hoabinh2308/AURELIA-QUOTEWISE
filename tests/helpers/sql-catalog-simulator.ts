export interface ColumnDef {
  name: string;
  dataType: string;
  nullable: boolean;
  defaultExpr: string | null;
  isPrimaryKey: boolean;
  references: string | null;
  checks: string[];
}

export interface TableDef {
  name: string;
  columns: Record<string, ColumnDef>;
  rlsEnabled: boolean;
}

export interface IndexDef {
  name: string;
  table: string;
  columnsExpr: string;
  unique: boolean;
}

export interface FunctionDef {
  name: string;
  args: string;
  returns: string;
  securityDefiner: boolean;
}

export interface TriggerDef {
  name: string;
  table: string;
  timingAndEvent: string;
  functionName: string;
}

export interface PolicyDef {
  key: string;
  table: string;
  name: string;
  command: string;
  role: string;
  usingExpr: string | null;
  checkExpr: string | null;
}

export interface BucketDef {
  id: string;
  name: string;
  isPublic: boolean;
}

export interface DbCatalog {
  extensions: string[];
  tables: Record<string, TableDef>;
  indexes: Record<string, IndexDef>;
  functions: Record<string, FunctionDef>;
  triggers: Record<string, TriggerDef>;
  policies: Record<string, PolicyDef>;
  buckets: Record<string, BucketDef>;
}

function stripComments(sql: string): string {
  let out = '';
  let i = 0;
  let inSingle = false;
  let dollarTag: string | null = null;

  while (i < sql.length) {
    if (!inSingle && !dollarTag && sql[i] === '-' && sql[i + 1] === '-') {
      while (i < sql.length && sql[i] !== '\n') i++;
      continue;
    }
    if (!inSingle && !dollarTag && sql[i] === '/' && sql[i + 1] === '*') {
      i += 2;
      while (i < sql.length && !(sql[i] === '*' && sql[i + 1] === '/')) i++;
      i += 2;
      continue;
    }
    if (!dollarTag && sql[i] === "'") {
      out += sql[i++];
      if (inSingle && sql[i] === "'") {
        out += sql[i++];
        continue;
      }
      inSingle = !inSingle;
      continue;
    }
    if (!inSingle && sql[i] === '$') {
      const m = sql.slice(i).match(/^\$([a-zA-Z0-9_]*)\$/);
      if (m) {
        const tag = m[0];
        if (dollarTag === null) {
          dollarTag = tag;
        } else if (dollarTag === tag) {
          dollarTag = null;
        }
        out += tag;
        i += tag.length;
        continue;
      }
    }
    out += sql[i++];
  }
  return out;
}

export function splitSqlStatements(rawSql: string): string[] {
  const sql = stripComments(rawSql);
  const stmts: string[] = [];
  let buf = '';
  let i = 0;
  let inSingle = false;
  let dollarTag: string | null = null;

  while (i < sql.length) {
    if (!dollarTag && sql[i] === "'") {
      buf += sql[i++];
      if (inSingle && sql[i] === "'") {
        buf += sql[i++];
        continue;
      }
      inSingle = !inSingle;
      continue;
    }
    if (!inSingle && sql[i] === '$') {
      const m = sql.slice(i).match(/^\$([a-zA-Z0-9_]*)\$/);
      if (m) {
        const tag = m[0];
        if (dollarTag === null) dollarTag = tag;
        else if (dollarTag === tag) dollarTag = null;
        buf += tag;
        i += tag.length;
        continue;
      }
    }
    if (!inSingle && !dollarTag && sql[i] === ';') {
      const trimmed = buf.trim();
      if (trimmed) stmts.push(trimmed);
      buf = '';
      i++;
      continue;
    }
    buf += sql[i++];
  }
  const tail = buf.trim();
  if (tail) stmts.push(tail);
  return stmts;
}

function splitTopLevelCommas(body: string): string[] {
  const parts: string[] = [];
  let buf = '';
  let depth = 0;
  let inSingle = false;

  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch === "'") {
      buf += ch;
      if (inSingle && body[i + 1] === "'") {
        buf += body[++i];
        continue;
      }
      inSingle = !inSingle;
      continue;
    }
    if (!inSingle) {
      if (ch === '(') depth++;
      else if (ch === ')') depth = Math.max(0, depth - 1);
      else if (ch === ',' && depth === 0) {
        if (buf.trim()) parts.push(buf.trim());
        buf = '';
        continue;
      }
    }
    buf += ch;
  }
  if (buf.trim()) parts.push(buf.trim());
  return parts;
}

function normWs(s: string): string {
  return s.replace(/\s+/g, ' ').trim();
}

function normTableName(raw: string): string {
  const cleaned = raw.replace(/"/g, '').trim().toLowerCase();
  return cleaned.includes('.') ? cleaned : `public.${cleaned}`;
}

function normIdent(raw: string): string {
  return raw.replace(/^"+|"+$/g, '').trim();
}

function extractBalancedParen(str: string, openIdx: number): { inner: string; endIdx: number } {
  let depth = 0;
  let inSingle = false;
  for (let i = openIdx; i < str.length; i++) {
    const ch = str[i];
    if (ch === "'") {
      if (inSingle && str[i + 1] === "'") {
        i++;
        continue;
      }
      inSingle = !inSingle;
      continue;
    }
    if (!inSingle) {
      if (ch === '(') depth++;
      else if (ch === ')') {
        depth--;
        if (depth === 0) {
          return { inner: str.slice(openIdx + 1, i), endIdx: i };
        }
      }
    }
  }
  throw new Error(`Unbalanced parentheses in SQL: ${str}`);
}

function parseColumnDefinition(rawDef: string): ColumnDef {
  const def = normWs(rawDef);
  const nameMatch = def.match(/^([a-zA-Z0-9_"]+)\s+([\s\S]+)$/);
  if (!nameMatch) throw new Error(`Cannot parse column definition: ${rawDef}`);
  const name = normIdent(nameMatch[1]).toLowerCase();
  let rest = nameMatch[2];

  // Extract CHECK (...) clauses
  const checks: string[] = [];
  while (true) {
    const chkIdx = rest.search(/(?:CONSTRAINT\s+[a-zA-Z0-9_"]+\s+)?CHECK\s*\(/i);
    if (chkIdx === -1) break;
    const parenStart = rest.indexOf('(', chkIdx);
    const { inner, endIdx } = extractBalancedParen(rest, parenStart);
    checks.push(normWs(inner));
    rest = (rest.slice(0, chkIdx) + ' ' + rest.slice(endIdx + 1)).trim();
  }
  checks.sort();

  // Extract REFERENCES ...
  let references: string | null = null;
  const refMatch = rest.match(
    /\bREFERENCES\s+([a-zA-Z0-9_."]+)\s*\(([a-zA-Z0-9_"]+)\)(?:\s+ON\s+DELETE\s+(CASCADE|SET\s+NULL|RESTRICT|NO\s+ACTION))?/i
  );
  if (refMatch) {
    const refTable = normTableName(refMatch[1]);
    const refCol = normIdent(refMatch[2]).toLowerCase();
    const onDelete = refMatch[3] ? normWs(refMatch[3].toUpperCase()) : 'NO ACTION';
    references = `${refTable}(${refCol}) ON DELETE ${onDelete}`;
    rest = rest.replace(refMatch[0], ' ').trim();
  }

  const isPrimaryKey = /\bPRIMARY\s+KEY\b/i.test(rest);
  rest = rest.replace(/\bPRIMARY\s+KEY\b/gi, ' ').trim();

  let nullable = !isPrimaryKey;
  if (/\bNOT\s+NULL\b/i.test(rest)) {
    nullable = false;
    rest = rest.replace(/\bNOT\s+NULL\b/gi, ' ').trim();
  } else if (/\bNULL\b/i.test(rest)) {
    // Be careful not to strip DEFAULT NULL before parsing DEFAULT
  }

  let defaultExpr: string | null = null;
  const defMatch = rest.match(/\bDEFAULT\s+([\s\S]+)$/i);
  if (defMatch) {
    let dExpr = normWs(defMatch[1]);
    dExpr = dExpr.replace(/\s+NULL$/i, '').trim();
    if (dExpr.toUpperCase() !== 'NULL') {
      defaultExpr = dExpr;
    }
    rest = rest.slice(0, defMatch.index).trim();
  }

  rest = rest.replace(/\bNULL\b/gi, ' ').trim();
  const dataType = normWs(rest).toUpperCase();

  return {
    name,
    dataType,
    nullable,
    defaultExpr,
    isPrimaryKey,
    references,
    checks,
  };
}

export function simulateSqlScripts(scripts: string[]): DbCatalog {
  const extensions = new Set<string>();
  const tables = new Map<string, TableDef>();
  const indexes = new Map<string, IndexDef>();
  const functions = new Map<string, FunctionDef>();
  const triggers = new Map<string, TriggerDef>();
  const policies = new Map<string, PolicyDef>();
  const buckets = new Map<string, BucketDef>();

  for (const script of scripts) {
    const statements = splitSqlStatements(script);
    for (const rawStmt of statements) {
      const stmt = normWs(rawStmt);

      // 1. CREATE EXTENSION
      const extMatch = stmt.match(/^CREATE\s+EXTENSION(?:\s+IF\s+NOT\s+EXISTS)?\s+"?([a-zA-Z0-9_-]+)"?/i);
      if (extMatch) {
        extensions.add(extMatch[1].toLowerCase());
        continue;
      }

      // 2. DROP TABLE
      const dropTblMatch = stmt.match(/^DROP\s+TABLE(?:\s+IF\s+EXISTS)?\s+([a-zA-Z0-9_."]+)/i);
      if (dropTblMatch) {
        const tbl = normTableName(dropTblMatch[1]);
        tables.delete(tbl);
        continue;
      }

      // 3. CREATE TABLE
      const createTblMatch = stmt.match(/^CREATE\s+TABLE(?:\s+IF\s+NOT\s+EXISTS)?\s+([a-zA-Z0-9_."]+)\s*\(/i);
      if (createTblMatch) {
        const tblName = normTableName(createTblMatch[1]);
        const hasIfNotExists = /\bIF\s+NOT\s+EXISTS\b/i.test(createTblMatch[0]);
        if (hasIfNotExists && tables.has(tblName)) continue;

        const openIdx = rawStmt.indexOf('(');
        const { inner } = extractBalancedParen(rawStmt, openIdx);
        const items = splitTopLevelCommas(inner);
        const cols: Record<string, ColumnDef> = {};

        for (const item of items) {
          if (/^(?:CONSTRAINT|PRIMARY\s+KEY|UNIQUE|FOREIGN\s+KEY|CHECK)\b/i.test(item)) {
            continue;
          }
          const col = parseColumnDefinition(item);
          cols[col.name] = col;
        }
        tables.set(tblName, { name: tblName, columns: cols, rlsEnabled: false });
        continue;
      }

      // 4. ALTER TABLE ... ENABLE ROW LEVEL SECURITY
      const rlsMatch = stmt.match(
        /^ALTER\s+TABLE(?:\s+IF\s+EXISTS)?\s+([a-zA-Z0-9_."]+)\s+ENABLE\s+ROW\s+LEVEL\s+SECURITY$/i
      );
      if (rlsMatch) {
        const tbl = tables.get(normTableName(rlsMatch[1]));
        if (tbl) tbl.rlsEnabled = true;
        continue;
      }

      // 5. ALTER TABLE ... (column operations, may be comma-separated)
      const alterMatch = rawStmt.match(/^ALTER\s+TABLE(?:\s+IF\s+EXISTS)?\s+([a-zA-Z0-9_."]+)\s+([\s\S]+)$/i);
      if (alterMatch) {
        const tblName = normTableName(alterMatch[1]);
        const tbl = tables.get(tblName);
        if (!tbl) continue;

        const actions = splitTopLevelCommas(alterMatch[2]);
        for (const rawAct of actions) {
          const act = normWs(rawAct);

          const addColMatch = act.match(/^ADD\s+(?:COLUMN\s+)?(?:IF\s+NOT\s+EXISTS\s+)?([\s\S]+)$/i);
          if (addColMatch && !/^CONSTRAINT\b/i.test(addColMatch[1])) {
            const col = parseColumnDefinition(addColMatch[1]);
            if (!(/IF\s+NOT\s+EXISTS/i.test(act) && tbl.columns[col.name])) {
              tbl.columns[col.name] = col;
            }
            continue;
          }

          const addCheckConstraintMatch = act.match(/^ADD\s+CONSTRAINT\s+[a-zA-Z0-9_"]+\s+CHECK\s*\(/i);
          if (addCheckConstraintMatch) {
            const parenIdx = act.indexOf('(');
            const { inner } = extractBalancedParen(act, parenIdx);
            const expr = normWs(inner);
            const colRefMatch = expr.match(/^([a-zA-Z0-9_"]+)\b/);
            if (colRefMatch) {
              const targetCol = tbl.columns[normIdent(colRefMatch[1]).toLowerCase()];
              if (targetCol && !targetCol.checks.includes(expr)) {
                targetCol.checks.push(expr);
                targetCol.checks.sort();
              }
            }
            continue;
          }

          const dropConstraintMatch = act.match(/^DROP\s+CONSTRAINT(?:\s+IF\s+EXISTS)?\s+([a-zA-Z0-9_"]+)$/i);
          if (dropConstraintMatch) {
            const cName = normIdent(dropConstraintMatch[1]).toLowerCase();
            const shortTbl = tblName.replace(/^public\./, '');
            const suffix = '_check';
            if (cName.startsWith(`${shortTbl}_`) && cName.endsWith(suffix)) {
              const targetColName = cName.slice(shortTbl.length + 1, cName.length - suffix.length);
              if (tbl.columns[targetColName]) {
                tbl.columns[targetColName].checks = [];
              }
            }
            continue;
          }

          const dropColMatch = act.match(/^DROP\s+(?:COLUMN\s+)?(?:IF\s+EXISTS\s+)?([a-zA-Z0-9_"]+)/i);
          if (dropColMatch && !/^DROP\s+CONSTRAINT\b/i.test(act)) {
            delete tbl.columns[normIdent(dropColMatch[1]).toLowerCase()];
            continue;
          }

          const alterColDropNotNull = act.match(/^ALTER\s+(?:COLUMN\s+)?([a-zA-Z0-9_"]+)\s+DROP\s+NOT\s+NULL$/i);
          if (alterColDropNotNull) {
            const c = tbl.columns[normIdent(alterColDropNotNull[1]).toLowerCase()];
            if (c) c.nullable = true;
            continue;
          }

          const alterColSetNotNull = act.match(/^ALTER\s+(?:COLUMN\s+)?([a-zA-Z0-9_"]+)\s+SET\s+NOT\s+NULL$/i);
          if (alterColSetNotNull) {
            const c = tbl.columns[normIdent(alterColSetNotNull[1]).toLowerCase()];
            if (c) c.nullable = false;
            continue;
          }

          const alterColDropDefault = act.match(/^ALTER\s+(?:COLUMN\s+)?([a-zA-Z0-9_"]+)\s+DROP\s+DEFAULT$/i);
          if (alterColDropDefault) {
            const c = tbl.columns[normIdent(alterColDropDefault[1]).toLowerCase()];
            if (c) c.defaultExpr = null;
            continue;
          }

          const alterColSetDefault = act.match(
            /^ALTER\s+(?:COLUMN\s+)?([a-zA-Z0-9_"]+)\s+SET\s+DEFAULT\s+([\s\S]+)$/i
          );
          if (alterColSetDefault) {
            const c = tbl.columns[normIdent(alterColSetDefault[1]).toLowerCase()];
            if (c) {
              const expr = normWs(alterColSetDefault[2]);
              c.defaultExpr = expr.toUpperCase() === 'NULL' ? null : expr;
            }
            continue;
          }
        }
        continue;
      }

      // 6. CREATE / DROP INDEX
      const dropIdxMatch = stmt.match(/^DROP\s+INDEX(?:\s+IF\s+EXISTS)?\s+(?:public\.)?([a-zA-Z0-9_"]+)/i);
      if (dropIdxMatch) {
        indexes.delete(normIdent(dropIdxMatch[1]).toLowerCase());
        continue;
      }

      const createIdxMatch = stmt.match(
        /^CREATE\s+(UNIQUE\s+)?INDEX(?:\s+IF\s+NOT\s+EXISTS)?\s+([a-zA-Z0-9_"]+)\s+ON\s+([a-zA-Z0-9_."]+)\s*\(([\s\S]+)\)$/i
      );
      if (createIdxMatch) {
        const idxName = normIdent(createIdxMatch[2]).toLowerCase();
        indexes.set(idxName, {
          name: idxName,
          table: normTableName(createIdxMatch[3]),
          columnsExpr: normWs(createIdxMatch[4]).toLowerCase(),
          unique: Boolean(createIdxMatch[1]),
        });
        continue;
      }

      // 7. CREATE OR REPLACE FUNCTION
      const fnMatch = rawStmt.match(
        /^CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+([a-zA-Z0-9_."]+)\s*\(([^)]*)\)\s*RETURNS\s+([^\s$]+)/i
      );
      if (fnMatch) {
        const fnName = normTableName(fnMatch[1]);
        functions.set(fnName, {
          name: fnName,
          args: normWs(fnMatch[2]).toLowerCase(),
          returns: fnMatch[3].toUpperCase(),
          securityDefiner: /\bSECURITY\s+DEFINER\b/i.test(rawStmt),
        });
        continue;
      }

      // 8. DROP / CREATE TRIGGER
      const dropTrgMatch = stmt.match(
        /^DROP\s+TRIGGER(?:\s+IF\s+EXISTS)?\s+([a-zA-Z0-9_"]+)\s+ON\s+([a-zA-Z0-9_."]+)/i
      );
      if (dropTrgMatch) {
        const key = `${normTableName(dropTrgMatch[2])}:${normIdent(dropTrgMatch[1]).toLowerCase()}`;
        triggers.delete(key);
        continue;
      }

      const createTrgMatch = stmt.match(
        /^CREATE\s+TRIGGER\s+([a-zA-Z0-9_"]+)\s+((?:BEFORE|AFTER)\s+(?:INSERT|UPDATE|DELETE)(?:\s+OR\s+(?:INSERT|UPDATE|DELETE))*)\s+ON\s+([a-zA-Z0-9_."]+)\s+FOR\s+EACH\s+ROW\s+EXECUTE\s+FUNCTION\s+([a-zA-Z0-9_."]+)\s*\(\s*\)$/i
      );
      if (createTrgMatch) {
        const trgName = normIdent(createTrgMatch[1]).toLowerCase();
        const tblName = normTableName(createTrgMatch[3]);
        const key = `${tblName}:${trgName}`;
        triggers.set(key, {
          name: trgName,
          table: tblName,
          timingAndEvent: normWs(createTrgMatch[2]).toUpperCase(),
          functionName: normTableName(createTrgMatch[4]),
        });
        continue;
      }

      // 9. DROP / CREATE POLICY
      const dropPolMatch = stmt.match(
        /^DROP\s+POLICY(?:\s+IF\s+EXISTS)?\s+("[^"]+"|[a-zA-Z0-9_]+)\s+ON\s+([a-zA-Z0-9_."]+)/i
      );
      if (dropPolMatch) {
        const pName = normIdent(dropPolMatch[1]);
        const tblName = normTableName(dropPolMatch[2]);
        policies.delete(`${tblName}:${pName}`);
        continue;
      }

      const createPolMatch = stmt.match(
        /^CREATE\s+POLICY\s+("[^"]+"|[a-zA-Z0-9_]+)\s+ON\s+([a-zA-Z0-9_."]+)(?:\s+FOR\s+(ALL|SELECT|INSERT|UPDATE|DELETE))?(?:\s+TO\s+([a-zA-Z0-9_]+))?([\s\S]*)$/i
      );
      if (createPolMatch) {
        const pName = normIdent(createPolMatch[1]);
        const tblName = normTableName(createPolMatch[2]);
        const command = (createPolMatch[3] ?? 'ALL').toUpperCase();
        const role = (createPolMatch[4] ?? 'PUBLIC').toLowerCase();
        const tail = createPolMatch[5] ?? '';

        let usingExpr: string | null = null;
        const usingIdx = tail.search(/\bUSING\s*\(/i);
        if (usingIdx !== -1) {
          const { inner } = extractBalancedParen(tail, tail.indexOf('(', usingIdx));
          usingExpr = normWs(inner);
        }

        let checkExpr: string | null = null;
        const checkIdx = tail.search(/\bWITH\s+CHECK\s*\(/i);
        if (checkIdx !== -1) {
          const { inner } = extractBalancedParen(tail, tail.indexOf('(', checkIdx));
          checkExpr = normWs(inner);
        }

        const key = `${tblName}:${pName}`;
        policies.set(key, {
          key,
          table: tblName,
          name: pName,
          command,
          role,
          usingExpr,
          checkExpr,
        });
        continue;
      }

      // 10. INSERT INTO storage.buckets
      const bucketMatch = stmt.match(
        /^INSERT\s+INTO\s+storage\.buckets\s*\(\s*id\s*,\s*name\s*,\s*public\s*\)\s*VALUES\s*\(\s*'([^']+)'\s*,\s*'([^']+)'\s*,\s*(true|false)\s*\)/i
      );
      if (bucketMatch) {
        buckets.set(bucketMatch[1], {
          id: bucketMatch[1],
          name: bucketMatch[2],
          isPublic: bucketMatch[3].toLowerCase() === 'true',
        });
        continue;
      }
    }
  }

  const sortObj = <T>(entries: Iterable<[string, T]>): Record<string, T> =>
    Object.fromEntries([...entries].sort(([a], [b]) => a.localeCompare(b)));

  const sortedTables: Record<string, TableDef> = {};
  for (const [tName, tDef] of [...tables.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    sortedTables[tName] = {
      ...tDef,
      columns: sortObj(Object.entries(tDef.columns)),
    };
  }

  return {
    extensions: [...extensions].sort(),
    tables: sortedTables,
    indexes: sortObj(indexes.entries()),
    functions: sortObj(functions.entries()),
    triggers: sortObj(triggers.entries()),
    policies: sortObj(policies.entries()),
    buckets: sortObj(buckets.entries()),
  };
}
