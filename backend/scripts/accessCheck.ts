import type { SupabaseClient } from '@supabase/supabase-js';

export interface Account {
    client: SupabaseClient;
    userId: string;
}

export interface Check {
    name: string;
    passed: boolean;
}

const TABLES = ['profiles', 'chats', 'messages', 'message_variants'] as const;

/** Creates one chat per account, tries to reach it from the other side, then removes both chats. */
export async function checkAccess(first: Account, second: Account, visitor: SupabaseClient): Promise<Check[]> {
    if (first.userId === second.userId) throw new Error('Use two different accounts.');
    const checks: Check[] = [];
    const check = (name: string, passed: boolean) => { checks.push({ name, passed }); };
    const created: { owner: Account; chatId: string }[] = [];

    async function createChat(owner: Account) {
        const chat = await owner.client.rpc('create_chat', {
            p_title: 'Access check', p_character_id: 'access-check', p_greetings: ['Private text'],
        });
        if (chat.error) throw new Error(`Could not create a test chat: ${chat.error.message}`);
        const chatId = chat.data as string;
        created.push({ owner, chatId });
        const message = await owner.client.from('messages').select('id').eq('chat_id', chatId).single();
        if (message.error) throw new Error(`An account cannot read its own chat: ${message.error.message}`);
        return { chatId, messageId: message.data.id as string };
    }

    async function ownerStillHas({ client }: Account, { chatId, messageId }: { chatId: string; messageId: string }) {
        const chat = await client.from('chats').select('title').eq('id', chatId).maybeSingle();
        const messages = await client.from('messages').select('id').eq('chat_id', chatId);
        const versions = await client.from('message_variants').select('content').eq('message_id', messageId);
        return chat.data?.title === 'Access check' && messages.data?.length === 1
            && versions.data?.length === 1 && versions.data[0]?.content === 'Private text';
    }

    try {
        const targets = [
            { owner: first, other: second, label: 'Account 2 -> account 1', ids: await createChat(first) },
            { owner: second, other: first, label: 'Account 1 -> account 2', ids: await createChat(second) },
        ];
        for (const { owner, other, label, ids } of targets) {
            for (const { who, client } of [{ who: label, client: other.client }, { who: `Signed out -> ${label.slice(-9)}`, client: visitor }]) {
                const { chatId, messageId } = ids;
                const reads = await Promise.all([
                    client.from('profiles').select('*').eq('user_id', owner.userId),
                    client.from('chats').select('*').eq('id', chatId),
                    client.from('messages').select('*').eq('chat_id', chatId),
                    client.from('message_variants').select('*').eq('message_id', messageId),
                ]);
                // A failed connection must not count as proof that access is closed.
                const settled = reads.every(read => read.status > 0 && read.status < 500);
                reads.forEach((read, index) => check(`${who}: cannot read ${TABLES[index]}`, settled && !read.data?.length));

                await client.from('profiles').update({ display_name: 'Changed' }).eq('user_id', owner.userId);
                await client.from('chats').update({ title: 'Changed' }).eq('id', chatId);
                await client.from('message_variants').update({ content: 'Changed' }).eq('message_id', messageId);
                const added = await Promise.all([
                    client.rpc('append_message', { p_chat_id: chatId, p_role: 'user', p_content: 'Added' }),
                    client.rpc('add_character', { p_chat_id: chatId, p_character_id: 'added', p_title: 'Changed', p_greetings: [] }),
                    client.rpc('add_variant', { p_message_id: messageId, p_content: 'Added' }),
                    client.from('messages').insert({ chat_id: chatId, position: 9, role: 'user' }),
                    client.from('message_variants').insert({ message_id: messageId, variant_index: 9, content: 'Added' }),
                ]);
                check(`${who}: cannot add messages`, added.every(result => result.error !== null && result.status > 0));
                await client.from('messages').delete().eq('chat_id', chatId);
                await client.from('chats').delete().eq('id', chatId);
                const profile = await owner.client.from('profiles').select('display_name').eq('user_id', owner.userId).single();
                check(`${who}: cannot change or delete anything`,
                    await ownerStillHas(owner, ids) && profile.data !== null && profile.data.display_name !== 'Changed');
            }
        }
        const visitorCreate = await visitor.rpc('create_chat', {
            p_title: 'Access check', p_character_id: 'access-check', p_greetings: ['x'],
        });
        check('Signed out: cannot create a chat', visitorCreate.error !== null && visitorCreate.status > 0);
    } finally {
        for (const { owner, chatId } of created) {
            const { error } = await owner.client.from('chats').delete().eq('id', chatId);
            if (error) console.error(`Could not remove the test chat ${chatId}: ${error.message}`);
        }
    }
    return checks;
}
