/**
 * Splits a `.sql` file into individual statements, respecting the three
 * places a `;` does NOT end a statement: inside a dollar-quoted body
 * (`$$ … $$`, `$tag$ … $tag$`), inside a single-quoted literal, and inside
 * a `--` line comment.
 *
 * Used by `npm run verify:rollback`, which applies each migration's
 * hand-written `rollback.sql` through `$executeRawUnsafe` — one statement
 * per call, because PostgreSQL's simple query protocol will not take
 * several in one.
 *
 * That runner used to do a bare `sql.split(';')`, justified by a comment
 * reading "safe here specifically because every rollback script in this
 * project is DROP/ALTER-only — no function bodies". That was true of the
 * rollbacks that happened to exist; it is not a property of rollbacks. The
 * first one that needed a `DO $$ … $$` block (20260817110000, which forces
 * PL/pgSQL to recompile the trigger functions after the enum they reference
 * is recreated) failed with "unterminated dollar-quoted string" — a
 * verification tool quietly dictating what a migration is allowed to
 * contain, which is the same failure shape verify-rollback.ts's own header
 * already records twice.
 *
 * Lives here rather than in the CLI module so it can be tested without
 * importing that module, whose top level runs the entire rollback drill.
 */
export function splitSqlStatements(sql: string): string[] {
  const statements: string[] = [];
  let current = '';
  let index = 0;

  while (index < sql.length) {
    const rest = sql.slice(index);

    // A dollar-quoted body: copied through whole, tag and all. The closing
    // tag must match the opening one exactly, which is the entire reason
    // PostgreSQL has tagged dollar quoting.
    const openTag = /^\$[A-Za-z_][A-Za-z_0-9]*\$|^\$\$/.exec(rest)?.[0];
    if (openTag) {
      const close = sql.indexOf(openTag, index + openTag.length);
      const end = close === -1 ? sql.length : close + openTag.length;
      current += sql.slice(index, end);
      index = end;
      continue;
    }

    // A single-quoted literal, with '' as the escape for a literal quote.
    if (rest.startsWith("'")) {
      let cursor = index + 1;
      while (cursor < sql.length) {
        if (sql[cursor] === "'") {
          if (sql[cursor + 1] === "'") {
            cursor += 2;
            continue;
          }
          cursor += 1;
          break;
        }
        cursor += 1;
      }
      current += sql.slice(index, cursor);
      index = cursor;
      continue;
    }

    // A line comment: dropped, but the newline is kept so the statement
    // does not weld itself to the next line.
    if (rest.startsWith('--')) {
      const newline = sql.indexOf('\n', index);
      index = newline === -1 ? sql.length : newline;
      continue;
    }

    if (sql[index] === ';') {
      statements.push(current);
      current = '';
      index += 1;
      continue;
    }

    current += sql[index];
    index += 1;
  }
  statements.push(current);

  return statements.map((statement) => statement.trim()).filter((s) => s.length > 0);
}
