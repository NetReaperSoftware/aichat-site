import { PGlite } from '@electric-sql/pglite';
import { beforeAll, expect, test } from 'vitest';
import { settingLimits } from '../src/config.ts';
import { applyMigrations } from './fakeSupabase.ts';

// Runs the real migration in an in-memory Postgres, with small stand-ins for what Supabase provides.
const ALICE = '00000000-0000-0000-0000-00000000000a';
const BOB = '00000000-0000-0000-0000-00000000000b';
const db = new PGlite();
let chatId: string;

async function as(user: string | null, sql: string, params: unknown[] = []) {
    return db.transaction(async tx => {
        await tx.query('select set_config(\'app.user_id\', $1, true)', [user ?? '']);
        await tx.exec(`set local role ${user ? 'authenticated' : 'anon'}`);
        return tx.query<Record<string, any>>(sql, params);
    });
}

const SUPABASE_PARTS = `
        create role anon; create role authenticated;
        create schema auth; create table auth.users (id uuid primary key);
        create function auth.uid() returns uuid language sql stable as
            $$ select nullif(current_setting('app.user_id', true), '')::uuid $$;
        grant usage on schema auth, public to anon, authenticated;
        alter default privileges in schema public grant all on tables to anon, authenticated;
        alter default privileges in schema public grant execute on functions to anon, authenticated;
        insert into auth.users values ('${ALICE}');`;

beforeAll(async () => {
    await db.exec(SUPABASE_PARTS);
    await applyMigrations(db);
    await db.query('insert into auth.users values ($1)', [BOB]);
    const created = await as(ALICE, 'select public.create_chat(\'June\', \'june-hale\', array[\'Hi\', \'Hello\']) as id');
    chatId = created.rows[0]!.id;
});

test('old and new accounts both get a profile', async () => {
    for (const user of [ALICE, BOB]) {
        expect((await as(user, 'select user_id, display_name from profiles')).rows).toEqual([{ user_id: user, display_name: 'User' }]);
    }
});

test('messages, versions and deletion work for the owner', async () => {
    await as(ALICE, 'select append_message($1, \'user\', \'Hey\')', [chatId]);
    const reply = (await as(ALICE, 'select append_message($1, \'assistant\', \'Yes?\') as id', [chatId])).rows[0]!.id;
    expect((await as(ALICE, 'select add_variant($1, \'What?\') as n', [reply])).rows[0]!.n).toBe(1);
    const rows = await as(ALICE, `select m.position, m.role, v.content from messages m
        join message_variants v on v.message_id = m.id and v.variant_index = m.selected_variant order by 1`);
    expect(rows.rows.map(row => [row.position, row.role, row.content])).toEqual([[0, 'assistant', 'Hi'], [1, 'user', 'Hey'], [2, 'assistant', 'What?']]);
    await as(ALICE, 'delete from messages where chat_id = $1 and position >= 1', [chatId]);
    expect((await as(ALICE, 'select * from message_variants')).rows).toHaveLength(2);
});

test('another user can neither see nor change the chat', async () => {
    for (const table of ['chats', 'messages', 'message_variants']) {
        expect((await as(BOB, `select * from ${table}`)).rows).toEqual([]);
    }
    const message = (await as(ALICE, 'select id from messages')).rows[0]!.id;
    expect((await as(BOB, 'update chats set title = \'x\'')).affectedRows).toBe(0);
    expect((await as(BOB, 'update message_variants set content = \'x\'')).affectedRows).toBe(0);
    expect((await as(BOB, 'delete from messages')).affectedRows).toBe(0);
    expect((await as(BOB, 'delete from chats')).affectedRows).toBe(0);
    await expect(as(BOB, 'select append_message($1, \'user\', \'x\')', [chatId])).rejects.toThrow('Chat not found');
    await expect(as(BOB, 'select add_variant($1, \'x\')', [message])).rejects.toThrow('Message not found');
    await expect(as(BOB, 'insert into messages (chat_id, position, role) values ($1, 9, \'user\')', [chatId])).rejects.toThrow('row-level security');
    await expect(as(BOB, 'insert into message_variants (message_id, variant_index, content) values ($1, 9, \'x\')', [message])).rejects.toThrow('row-level security');
});

test('nobody can hand over a chat, and visitors get nothing', async () => {
    await expect(as(ALICE, 'update chats set user_id = $1', [BOB])).rejects.toThrow('permission denied');
    for (const table of ['profiles', 'chats', 'messages', 'message_variants']) {
        await expect(as(null, `select * from ${table}`)).rejects.toThrow('permission denied');
    }
    await expect(as(null, 'select create_chat(\'a\', \'b\', array[\'c\'])')).rejects.toThrow('permission denied');
});

test('chat settings accept the limits, nothing beyond them, and only from the owner', async () => {
    for (const [column, { min, max }] of Object.entries(settingLimits)) {
        for (const value of [min, max, null]) {
            expect((await as(ALICE, `update chats set ${column} = $1 where id = $2`, [value, chatId])).affectedRows).toBe(1);
        }
        for (const value of [min - 1, max + 1]) {
            await expect(as(ALICE, `update chats set ${column} = $1`, [value])).rejects.toThrow('check constraint');
        }
        expect((await as(BOB, `update chats set ${column} = $1`, [max])).affectedRows).toBe(0);
    }
});

test('the description is short, and only its owner can change it', async () => {
    const set = (user: string, length: number) => as(user, 'update profiles set appearance = $1 where user_id = $2', ['x'.repeat(length), ALICE]);
    expect((await set(ALICE, 300)).affectedRows).toBe(1);
    await expect(set(ALICE, 301)).rejects.toThrow('check constraint');
    expect((await set(BOB, 5)).affectedRows).toBe(0);
});

test('a chat holds up to two different characters, and only the owner adds them', async () => {
    const id = (await as(ALICE, 'select create_chat(\'New chat\') as id')).rows[0]!.id;
    const add = (user: string, character: string, greetings: string[] = []) =>
        as(user, 'select add_character($1, $2, \'T\', $3)', [id, character, greetings]);
    await add(ALICE, 'a', ['One', 'Two']);
    await expect(add(ALICE, 'a')).rejects.toThrow('chats_character_ids_check');
    await expect(add(BOB, 'b')).rejects.toThrow('Chat not found');
    await add(ALICE, 'b');
    await expect(add(ALICE, 'c')).rejects.toThrow('chats_character_ids_check');
    expect((await as(ALICE, 'select character_ids, title from chats where id = $1', [id])).rows).toEqual([{ character_ids: ['a', 'b'], title: 'T' }]);
    expect((await as(ALICE, `select m.character_id, v.content from messages m join message_variants v on v.message_id = m.id
        where m.chat_id = $1 order by v.variant_index`, [id])).rows).toEqual([{ character_id: 'a', content: 'One' }, { character_id: 'a', content: 'Two' }]);
});

test('created characters are adults, and stay with their owner', async () => {
    const add = (user: string | null, form: object) => as(user, 'insert into characters (form) values ($1) returning id', [form]);
    const { id } = (await add(ALICE, { age: 18 })).rows[0]!;
    for (const form of [{ age: 17 }, {}, { age: null }, [18], { age: 18, about: 'x'.repeat(60000) }]) await expect(add(ALICE, form)).rejects.toThrow();
    await expect(add(null, { age: 18 })).rejects.toThrow('permission denied');
    expect((await as(BOB, 'select * from characters')).rows).toEqual([]);
    expect((await as(BOB, 'update characters set form = $1', [{ age: 20 }])).affectedRows).toBe(0);
    expect((await as(BOB, 'delete from characters')).affectedRows).toBe(0);
    await expect(as(ALICE, 'update characters set user_id = $1', [BOB])).rejects.toThrow('permission denied');
    expect((await as(ALICE, 'delete from characters where id = $1', [id])).affectedRows).toBe(1);
});

test('everyone sees the average of the stars, but not who gave them', async () => {
    const rate = async (user: string | null, stars: number | null) =>
        (await as(user, 'select rate_character(\'june-hale\', $1) as rating', [stars])).rows[0]!.rating;
    expect(await rate(ALICE, 2)).toEqual({ average: 2, count: 1, mine: 2 });
    expect(await rate(ALICE, 5)).toEqual({ average: 5, count: 1, mine: 5 });
    expect(await rate(BOB, 4)).toEqual({ average: 4.5, count: 2, mine: 4 });
    for (const stars of [0, 6]) await expect(rate(BOB, stars)).rejects.toThrow('stars_check');
    expect((await as(BOB, 'select user_id, stars from character_ratings')).rows).toEqual([{ user_id: BOB, stars: 4 }]);
    expect((await as(BOB, 'update character_ratings set stars = 1 where user_id = $1', [ALICE])).affectedRows).toBe(0);
    await expect(as(BOB, 'insert into character_ratings (user_id, character_id, stars) values ($1, \'x\', 1)', [ALICE])).rejects.toThrow('permission denied');
    await expect(rate(null, 5)).rejects.toThrow('permission denied');
    await expect(as(null, 'select character_rating(\'june-hale\')')).rejects.toThrow('permission denied');
    expect((await as(BOB, 'select character_averages($1) as all', [['june-hale', 'nobody']])).rows[0]!.all).toEqual({ 'june-hale': { average: 4.5, count: 2 } });
    expect((await as(BOB, 'select character_averages($1) as all', [['nobody']])).rows[0]!.all).toEqual({});
    await expect(as(null, 'select character_averages($1)', [['june-hale']])).rejects.toThrow('permission denied');
    expect(await rate(BOB, null)).toEqual({ average: 5, count: 1, mine: null });
    expect((await as(BOB, 'select character_rating(\'nobody\') as rating')).rows[0]!.rating).toEqual({ average: null, count: 0, mine: null });
});

test('chats made before two characters were possible keep their character', async () => {
    const old = new PGlite();
    await old.exec(SUPABASE_PARTS);
    await applyMigrations(old, 0, 3);
    await old.exec(`insert into chats (user_id, character_id, title) values ('${ALICE}', 'june-hale', 'Mine');
        insert into messages (chat_id, position, role) select id, 0, 'assistant' from chats;
        insert into messages (chat_id, position, role) select id, 1, 'user' from chats;`);
    await applyMigrations(old, 3);
    expect((await old.query('select title, character_ids from chats')).rows).toEqual([{ title: 'Mine', character_ids: ['june-hale'] }]);
    expect((await old.query('select character_id from messages order by position')).rows).toEqual([{ character_id: 'june-hale' }, { character_id: null }]);
    await old.close();
});
