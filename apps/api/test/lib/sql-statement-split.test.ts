import { describe, expect, it } from 'vitest';
import { splitSqlStatements } from '../../src/lib/sql-statements.js';

/**
 * The statement splitter behind `npm run verify:rollback`.
 *
 * `$executeRawUnsafe` sends one statement per call and PostgreSQL's simple
 * query protocol will not take several in one, so a rollback script has to
 * be split before it can be run — and a splitter that gets it wrong makes
 * the Rollback Test Requirement unenforceable for whatever migration it
 * chokes on. That is not hypothetical: this was a bare `sql.split(';')`,
 * defended by a comment saying it was safe "because every rollback script
 * in this project is DROP/ALTER-only". The first rollback that needed a
 * `DO $$ … $$` block failed with "unterminated dollar-quoted string" —
 * the verification tool dictating what a migration may contain.
 *
 * Pure string handling, so no database: these cases are cheap enough to
 * enumerate and each one is a way a real rollback script can be silently
 * cut in half.
 *
 * Imported from `src/lib/`, not from the CLI module — importing the CLI
 * runs the entire rollback drill at module load, which a unit test must
 * never do.
 */
describe('splitSqlStatements', () => {
  it('splits plain statements and drops the trailing empty fragment', () => {
    expect(splitSqlStatements('DROP INDEX a;\nDROP INDEX b;\n')).toEqual([
      'DROP INDEX a',
      'DROP INDEX b',
    ]);
  });

  it('does not split on a semicolon inside a dollar-quoted body — the case that broke the drill', () => {
    const sql = `
DROP TYPE "X";
DO $$
BEGIN
  EXECUTE 'SELECT 1';
  RAISE NOTICE 'two; semicolons; here';
END $$;
DROP TYPE "Y";
`;
    const statements = splitSqlStatements(sql);
    expect(statements).toHaveLength(3);
    expect(statements[0]).toBe('DROP TYPE "X"');
    expect(statements[1]).toContain('RAISE NOTICE');
    expect(statements[1]!.startsWith('DO $$')).toBe(true);
    expect(statements[1]!.endsWith('END $$')).toBe(true);
    expect(statements[2]).toBe('DROP TYPE "Y"');
  });

  it('honours a TAGGED dollar quote, so a nested $$ does not close the outer body early', () => {
    const sql = `CREATE FUNCTION f() RETURNS void AS $body$ BEGIN EXECUTE $$SELECT 1; $$; END $body$ LANGUAGE plpgsql;`;
    const statements = splitSqlStatements(sql);
    // One statement. Split on the inner `$$…;…$$` and the function is cut
    // into fragments that each fail on their own — the exact failure mode
    // tagged dollar quoting exists to prevent.
    expect(statements).toHaveLength(1);
    expect(statements[0]).toContain('$body$');
  });

  it('does not split on a semicolon inside a single-quoted literal, including a doubled quote', () => {
    const sql = `UPDATE t SET note = 'a;b and it''s fine' WHERE id = 1;\nDROP TABLE t;`;
    expect(splitSqlStatements(sql)).toEqual([
      `UPDATE t SET note = 'a;b and it''s fine' WHERE id = 1`,
      'DROP TABLE t',
    ]);
  });

  it('strips line comments but not a -- appearing inside a literal', () => {
    const sql = `-- leading note; with a semicolon\nDROP TABLE a; -- trailing note\nSELECT '-- not a comment; really';`;
    const statements = splitSqlStatements(sql);
    expect(statements).toHaveLength(2);
    expect(statements[0]).toBe('DROP TABLE a');
    expect(statements[1]).toBe(`SELECT '-- not a comment; really'`);
  });

  it('keeps a newline where a comment was, so two statements cannot weld together', () => {
    // Without this, `DROP TABLE a` and `DROP TABLE b` would become
    // `DROP TABLE aDROP TABLE b` when the comment between them vanished.
    const sql = 'DROP TABLE a -- note\n, b;';
    expect(splitSqlStatements(sql)).toEqual(['DROP TABLE a \n, b']);
  });

  it('returns nothing for a file that is only comments and whitespace', () => {
    expect(splitSqlStatements('-- nothing here\n\n   \n')).toEqual([]);
  });
});
