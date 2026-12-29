// Run by the owner: npm run check-access
// Checks on the real Supabase project that two accounts cannot reach each other's chats.
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { readSupabaseSettings } from '../src/config.ts';
import { createAnonClient } from '../src/services/store.ts';
import { checkAccess, type Account } from './accessCheck.ts';

let hidden = false;
const output = new Writable({
    write(chunk, _encoding, done) {
        if (!hidden) process.stdout.write(chunk);
        done();
    },
});
const prompt = createInterface({ input: process.stdin, output, terminal: true });

async function logIn(label: string): Promise<Account> {
    const email = (await prompt.question(`${label} email: `)).trim();
    process.stdout.write(`${label} password (not shown): `);
    hidden = true;
    const password = await prompt.question('');
    hidden = false;
    process.stdout.write('\n');
    const client = createAnonClient(settings);
    const { data, error } = await client.auth.signInWithPassword({ email, password });
    if (error) throw new Error(`${label} could not log in: ${error.message}`);
    return { client, userId: data.user.id };
}

let settings: ReturnType<typeof readSupabaseSettings>;
try {
    settings = readSupabaseSettings();
    const first = await logIn('Account 1');
    const second = await logIn('Account 2');
    const checks = await checkAccess(first, second, createAnonClient(settings));

    const response = await fetch(`${settings.url}/auth/v1/settings`, { headers: { apikey: settings.key } });
    const auth = await response.json() as { disable_signup?: boolean };
    checks.push({ name: 'Public sign-ups are turned off', passed: auth.disable_signup === true });

    for (const { name, passed } of checks) console.log(`${passed ? 'PASS' : 'FAIL'}  ${name}`);
    const failed = checks.filter(item => !item.passed).length;
    console.log(failed ? `\n${failed} of ${checks.length} checks failed.` : `\nAll ${checks.length} checks passed.`);
    process.exitCode = failed ? 1 : 0;
} catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
} finally {
    prompt.close();
}
