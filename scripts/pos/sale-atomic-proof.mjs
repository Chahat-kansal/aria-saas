#!/usr/bin/env node
/**
 * M57 — runs docs/aria/ddl-pack/34_sale_atomic.sql for real, on a throwaway PostgreSQL on this machine: the file itself (its own
 * proof block included), then the same sales written the old way (three inserts) and the new way, compared column by column, then
 * two callers with one key at the same moment, then the undo. Touches no other database.
 *   node scripts/pos/sale-atomic-proof.mjs        (needs PostgreSQL 16 or 17 installed; run as root or postgres)
 */
import { execFileSync, spawn } from 'node:child_process'
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const BIN = ['17', '16'].map(v => `/usr/lib/postgresql/${v}/bin`).find(existsSync)
if (!BIN) { console.error('could not check: PostgreSQL is not installed here'); process.exit(2) }
const dir = mkdtempSync('/tmp/sale-atomic-'); chmodSync(dir, 0o777)
const as = process.getuid() === 0 ? ['setpriv', ['--reuid=postgres', '--regid=postgres', '--clear-groups']] : ['env', []]
const run = (cmd, args) => execFileSync(as[0], [...as[1], cmd, ...args], { encoding: 'utf8', cwd: '/tmp', stdio: ['ignore', 'pipe', 'pipe'] })
const psqlArgs = ['-h', dir, '-p', '5499', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1', '-qAt']
const sql = text => { const f = `${dir}/q${Math.random()}.sql`; writeFileSync(f, text); chmodSync(f, 0o644); return run(`${BIN}/psql`, [...psqlArgs, '-f', f]).trim() }

const TYPES = JSON.parse(readFileSync(`${ROOT}/scripts/phone-pass/column-types.json`, 'utf8'))
const DEFAULTS = { id: 'gen_random_uuid()', created_at: 'now()', receipt_token: "'t' || gen_random_uuid()", returned_quantity: '0', tax_exempted: 'false', price_overridden: 'false', order_type: "'takeaway'", status: "'completed'", is_training: 'false' }
const table = t => `create table public.${t} (${Object.entries(TYPES[t]).flatMap(([ty, cols]) => cols.map(c => `${c} ${ty.replace('!', '')}${DEFAULTS[c] ? ` default ${DEFAULTS[c]}` : ''}${ty.endsWith('!') ? ' not null' : ''}`)).join(', ')}, primary key (id));`
const q = o => `'${JSON.stringify(o).replace(/'/g, "''")}'::jsonb`
const B = '11111111-1111-4111-8111-111111111111'
const P = '22222222-2222-4222-8222-222222222222'
const item = (o = {}) => ({ sale_id: '', business_id: B, product_id: P, product_name: 'Flat White', product_sku: null, quantity: 2, unit_price: 5.5, discount_percent: 0, tax_rate: 10, tax_code_id: null, line_total: 11, modifiers: [{ name: 'Oat' }], item_notes: null, price_overridden: false, cost_price: null, ...o })
const pay = (n, amount, o = {}) => ({ sale_id: '', business_id: B, method: 'cash', amount, amount_cents: Math.round(amount * 100), tip_amount: 0, line_no: n, ...o })
const sale = (key, o = {}) => ({ business_id: B, sale_number: 'POS-0001', subtotal: 10, tax_amount: 1, tax_breakdown: [], total_amount: 11, payment_method: 'cash', status: 'completed', idempotency_key: key, age_verified: false, ...o })
const CASES = {
  'one tender': [sale('a'), [item()], [pay(1, 11, { reference: null })]],
  'a split with tips, one with a reference': [sale('b', { payment_method: 'split', tip_total: 2 }), [item(), item({ product_id: null, product_name: "Kid's cake", tax_rate: 0 })], [pay(1, 6, { tip_amount: 2 }), pay(2, 5, { method: 'card', reference: 'pi_1' })]],
  'sent late, with no signal': [sale('c', { synced_from_offline: true, offline_queued_at: '2026-12-26T01:02:03.000Z' }), [item()], [pay(1, 11)]],
  'nothing to pay': [sale('d', { total_amount: 0 }), [item({ line_total: 0 })], []],
  'without a key': [sale(null), [item()], [pay(1, 11)]],
}
/** What the database API does with an insert: the columns named in any of the rows, and no others. */
const insert = (t, rows) => { const cols = [...new Set(rows.flatMap(Object.keys))]; return rows.length ? `insert into public.${t} (${cols}) select ${cols} from jsonb_populate_recordset(null::public.${t}, ${q(rows)});` : '' }
const clean = "- 'id' - 'sale_id' - 'created_at' - 'receipt_token'"
const shape = where => sql(`select jsonb_build_object('sale', to_jsonb(s) ${clean}, 'items', (select jsonb_agg(to_jsonb(i) ${clean} order by i.product_name) from public.pos_sale_items i where i.sale_id = s.id), 'pays', (select jsonb_agg(to_jsonb(p) ${clean} order by p.line_no) from public.pos_sale_payments p where p.sale_id = s.id)) from public.pos_sales s where ${where}`)
const wipe = () => sql('truncate public.pos_sales, public.pos_sale_items, public.pos_sale_payments cascade')

let bad = 0
const say = (name, ok, more = '') => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${more ? ' — ' + more : ''}`) }
try {
  run(`${BIN}/initdb`, ['-D', `${dir}/data`, '-A', 'trust', '-U', 'postgres'])
  run(`${BIN}/pg_ctl`, ['-D', `${dir}/data`, '-o', `-k ${dir} -p 5499 -c listen_addresses=''`, '-l', `${dir}/log`, '-w', 'start'])
  sql(`create role anon; create role authenticated; create role service_role bypassrls; grant usage on schema public to anon, authenticated, service_role;
    create table public.businesses (id uuid primary key); insert into public.businesses values ('${B}');
    ${['pos_sales', 'pos_sale_items', 'pos_sale_payments'].map(table).join('\n')}
    create unique index on public.pos_sales (business_id, idempotency_key) where idempotency_key is not null;
    create unique index on public.pos_sale_payments (sale_id, line_no) where line_no is not null;
    alter table public.pos_sale_items add foreign key (sale_id) references public.pos_sales(id); alter table public.pos_sale_payments add foreign key (sale_id) references public.pos_sales(id);
    grant all on all tables in schema public to service_role;`)
  const file = readFileSync(`${ROOT}/docs/aria/ddl-pack/34_sale_atomic.sql`, 'utf8')
  sql(file); say('the file runs, with its own proof', true)
  say('the proof left nothing behind', sql('select count(*) from public.pos_sales') === '0')
  for (const [name, [s, i, p]] of Object.entries(CASES)) {
    wipe()
    const id = sql(`insert into public.pos_sales (${Object.keys(s)}) select ${Object.keys(s)} from jsonb_populate_record(null::public.pos_sales, ${q(s)}) returning id`)
    const own = rows => rows.map(r => ({ ...r, sale_id: id }))
    sql(insert('pos_sale_items', own(i)) + insert('pos_sale_payments', own(p)))
    const before = shape('true'); wipe()
    sql(`set role service_role; select public.write_sale_together(${q(s)}, ${q(i)}, ${q(p)})`)
    const after = shape('true')
    say(`same rows: ${name}`, before.length > 100 && before === after, before === after ? '' : `\n  ${before}\n  ${after}`)
  }
  wipe()
  const call = `select public.write_sale_together(${q(sale('race'))}, ${q([item()])}, ${q([pay(1, 11)])})->>'already'`
  // The first holds its transaction open for a second; the second must wait for it, not write.
  const first = spawn(as[0], [...as[1], `${BIN}/psql`, ...psqlArgs, '-c', `begin; ${call}; select pg_sleep(1); commit;`], { cwd: '/tmp' })
  await new Promise(r => setTimeout(r, 400))
  const second = sql(call)
  await new Promise(r => first.exitCode === null ? first.on('exit', r) : r())
  say('two at once: one sale, and the second is told it is already there', second === 'true' && sql('select (select count(*) from public.pos_sales) || \'/\' || (select count(*) from public.pos_sale_items) || \'/\' || (select count(*) from public.pos_sale_payments)') === '1/1/1')
  wipe()
  let threw = false; try { sql(`select public.write_sale_together(${q(sale('x'))}, ${q([item(), item({ product_name: null })])}, ${q([pay(1, 11)])})`) } catch { threw = true }
  say('a line that cannot be saved leaves no sale at all', threw && sql('select count(*) from public.pos_sales') === '0')
  threw = false; try { sql(`set role authenticated; ${call}`) } catch { threw = true }
  say('a signed-in person may not call it', threw)
  sql(file.match(/drop function if exists public\.write_sale_together[^;]*;/)[0])
  say('the undo takes it away', sql("select count(*) from pg_proc where proname = 'write_sale_together'") === '0')
} catch (e) { say('ran', false, String(e.stderr || e.message)) } finally {
  try { run(`${BIN}/pg_ctl`, ['-D', `${dir}/data`, '-m', 'immediate', 'stop']) } catch { /* never started */ }
  rmSync(dir, { recursive: true, force: true })
}
process.exit(bad ? 1 : 0)
