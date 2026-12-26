import pg from 'pg';
pg.types.setTypeParser(1082, v => v);            // date como texto, igual que PostgREST
pg.types.setTypeParser(1700, v => Number(v));    // numeric
pg.types.setTypeParser(20, v => Number(v));
export const pool = new pg.Pool({ host: '/tmp', port: 55432, user: 'postgres', database: process.env.PGDATABASE_TEST || 'portal' });
export const ids = Object.fromEntries(['admin', 'budget', 'family', 'later', 'outsider']
  .map((n, i) => [n, `00000000-0000-4000-8000-00000000000${i + 1}`]));
/** Ejecuta una consulta con el rol y la identidad que usaría Supabase. */
export async function as(uid, text, params = [], { keep = false } = {}) {
  const c = await pool.connect();
  try {
    await c.query('begin');
    await c.query(`set local role ${uid ? 'authenticated' : 'anon'}`);
    await c.query(`select set_config('request.jwt.claim.sub', $1, true)`, [uid || '']);
    const r = await c.query(text, params);
    await c.query(keep ? 'commit' : 'rollback');
    return r;
  } catch (e) { await c.query('rollback'); throw e; } finally { c.release(); }
}
