import { readdir, readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';

// A small stand-in for Supabase: the real migration in an in-memory Postgres, behind the parts of
// the HTTP interface that this project uses. For tests and for previewing the site without an account.
export const FAKE_KEY = 'fake-publishable-key';
const PASSWORD = 'password';
const users = {
    'alice@example.com': '00000000-0000-4000-8000-00000000000a',
    'bob@example.com': '00000000-0000-4000-8000-00000000000b',
} as const;

const TABLES = ['profiles', 'chats', 'messages', 'message_variants', 'characters', 'character_ratings'];
const FUNCTIONS = ['create_chat', 'append_message', 'add_variant', 'add_character', 'character_rating', 'rate_character', 'character_averages'];
const OPERATORS: Record<string, string> = { eq: '=', gte: '>=', lt: '<', neq: '<>' };

/** Runs every migration in order, as the owner does in the SQL Editor. Optionally only some of them. */
export async function applyMigrations(db: PGlite, from = 0, to = Infinity): Promise<void> {
    const dir = path.resolve(import.meta.dirname, '../../supabase/migrations');
    for (const file of (await readdir(dir)).sort().slice(from, to)) await db.exec(await readFile(path.join(dir, file), 'utf8'));
}

const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
const name = (value: string) => {
    if (!/^[a-z_]+$/.test(value)) throw new Error(`Unexpected name: ${value}`);
    return value;
};

export function fakeToken(email: keyof typeof users): string {
    const exp = Math.floor(Date.now() / 1000) + 3600;
    return `${encode({ alg: 'none' })}.${encode({ sub: users[email], exp, role: 'authenticated' })}.fake`;
}

function userOf(request: IncomingMessage): string | null {
    const token = request.headers.authorization?.replace(/^Bearer /i, '') ?? '';
    if (!token.endsWith('.fake')) return null;
    return JSON.parse(Buffer.from(token.split('.')[1]!, 'base64url').toString()).sub;
}

export async function startFakeSupabase(port = 0, migrations = Infinity) {
    const db = new PGlite();
    await db.exec(`
        create role anon; create role authenticated;
        create schema auth; create table auth.users (id uuid primary key);
        create function auth.uid() returns uuid language sql stable as
            $$ select nullif(current_setting('app.user_id', true), '')::uuid $$;
        grant usage on schema auth, public to anon, authenticated;`);
    await applyMigrations(db, 0, migrations);
    for (const id of Object.values(users)) await db.query('insert into auth.users values ($1)', [id]);

    async function rest(request: IncomingMessage, url: URL, body: any): Promise<{ status: number; data: unknown }> {
        const user = userOf(request);
        const params: unknown[] = [];
        const param = (value: unknown) => `$${params.push(value)}`;
        const [, , , resource = '', rpc = ''] = url.pathname.split('/');
        let sql: string;
        let scalar = false;
        if (resource === 'rpc') {
            if (!FUNCTIONS.includes(rpc)) throw new Error(`Unexpected function: ${rpc}`);
            const args = Object.entries(body).map(([key, value]) => `${name(key)} => ${param(value)}`);
            sql = `select public.${rpc}(${args.join(', ')}) as value`;
            scalar = true;
        } else {
            if (!TABLES.includes(resource)) throw new Error(`Unexpected table: ${resource}`);
            const filters: string[] = [];
            for (const [key, value] of url.searchParams) {
                if (['select', 'order', 'limit', 'offset', 'columns'].includes(key)) continue;
                const [, operator = '', operand] = /^(\w+)\.(.*)$/s.exec(value) ?? [];
                if (!OPERATORS[operator]) throw new Error(`Unexpected filter: ${value}`);
                filters.push(`t.${name(key)} ${OPERATORS[operator]} ${param(operand)}`);
            }
            const where = filters.length ? ` where ${filters.join(' and ')}` : '';
            if (request.method === 'GET') {
                const versions = url.searchParams.get('select')?.includes('message_variants(')
                    ? `, (select coalesce(json_agg(v), '[]') from public.message_variants v where v.message_id = t.id) as message_variants`
                    : '';
                const [column, direction] = (url.searchParams.get('order') ?? '').split('.');
                const order = column ? ` order by t.${name(column)} ${direction === 'desc' ? 'desc' : 'asc'}` : '';
                const limit = url.searchParams.get('limit');
                const wanted = (url.searchParams.get('select') ?? '*').replace(/,?message_variants\(.*\)/, '').split(',');
                const columns = wanted.map(item => item === '*' ? 't.*' : `t.${name(item)}`).join(', ');
                sql = `select ${columns}${versions} from public.${resource} t${where}${order}${limit ? ` limit ${Number(limit)}` : ''}`;
            } else if (request.method === 'PATCH') {
                const values = Object.entries(body).map(([key, value]) => `${name(key)} = ${param(value)}`);
                sql = `update public.${resource} t set ${values.join(', ')}${where} returning *`;
            } else if (request.method === 'DELETE') {
                sql = `delete from public.${resource} t${where} returning *`;
            } else {
                const keys = Object.keys(body);
                sql = `insert into public.${resource} (${keys.map(name).join(', ')}) values (${keys.map(key => param(body[key])).join(', ')}) returning *`;
            }
        }
        try {
            const rows = await db.transaction(async tx => {
                await tx.query('select set_config(\'app.user_id\', $1, true)', [user ?? '']);
                await tx.exec(`set local role ${user ? 'authenticated' : 'anon'}`);
                return (await tx.query<Record<string, unknown>>(sql, params)).rows;
            });
            if (scalar) return { status: 200, data: rows[0]?.value };
            if (request.headers.accept?.includes('vnd.pgrst.object')) {
                return rows.length === 1
                    ? { status: 200, data: rows[0] }
                    : { status: 406, data: { code: 'PGRST116', message: 'Not exactly one row', details: `The result contains ${rows.length} rows` } };
            }
            return { status: 200, data: rows };
        } catch (error) {
            const { code, message } = error as { code?: string; message: string };
            return { status: code === '42501' ? (user ? 403 : 401) : 400, data: { code, message } };
        }
    }

    const server = createServer(async (request, response) => {
        response.setHeader('Access-Control-Allow-Origin', '*');
        response.setHeader('Access-Control-Allow-Headers', request.headers['access-control-request-headers'] ?? '*');
        response.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE');
        const reply = (status: number, data?: unknown) => {
            response.writeHead(status, { 'Content-Type': 'application/json' }).end(data === undefined ? '' : JSON.stringify(data));
        };
        try {
            if (request.method === 'OPTIONS') return reply(204);
            const url = new URL(request.url ?? '/', 'http://localhost');
            const raw = Buffer.concat(await Array.fromAsync(request)).toString();
            const body = raw ? JSON.parse(raw) : {};
            if (url.pathname.startsWith('/rest/v1/')) {
                const { status, data } = await rest(request, url, body);
                return reply(status, data);
            }
            const account = (id: string) => ({
                id, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {},
                email: Object.entries(users).find(([, value]) => value === id)?.[0],
                created_at: new Date().toISOString(),
            });
            if (url.pathname === '/auth/v1/user') {
                const user = userOf(request);
                return user ? reply(200, account(user)) : reply(403, { code: 'bad_jwt', msg: 'invalid JWT' });
            }
            if (url.pathname === '/auth/v1/token') {
                const email = (body.email ?? '') as keyof typeof users;
                if (!users[email] || body.password !== PASSWORD) {
                    return reply(400, { code: 'invalid_credentials', msg: 'Invalid login credentials' });
                }
                return reply(200, {
                    access_token: fakeToken(email), token_type: 'bearer', expires_in: 3600,
                    expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'fake', user: account(users[email]),
                });
            }
            if (url.pathname === '/auth/v1/logout') return reply(204);
            if (url.pathname === '/auth/v1/settings') return reply(200, { disable_signup: true });
            reply(404, { message: 'Not found' });
        } catch (error) {
            reply(500, { message: String(error) });
        }
    });
    await new Promise<void>(resolve => server.listen(port, '127.0.0.1', resolve));
    return {
        settings: { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, key: FAKE_KEY },
        close: async () => {
            server.closeAllConnections();
            server.close();
            await db.close();
        },
    };
}
