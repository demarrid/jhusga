import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { signInEmail } from '../lib/sign-in-email';
import { sendMail } from '../lib/resend';

async function main() {
    const email = signInEmail('012345', 15);
    assert.match(email.html!, /for <a[^>]+>sgaarchives\.org<\/a>/);
    assert.match(email.html!, />012345<\/td>/);
    assert.match(email.text, /012345/);
    assert.match(email.html!, /expire in 15 minutes/);
    assert.match(email.text, /expire in 15 minutes/);
    // Goes to Hopkins inboxes: says it is not from the SGA or JHU and carries no seal.
    assert.doesNotMatch(email.html!, /<img/);
    assert.match(email.html!, /not from the Student Government Association or Johns Hopkins University/);
    assert.match(email.text, /not from the Student Government Association or Johns Hopkins University/);
    assert.throws(() => signInEmail('<script>', 15));
    const originalFetch = globalThis.fetch;
    const originalKey = process.env.RESEND_API_KEY;
    const originalFrom = process.env.RESEND_FROM;
    const originalPreferred = process.env.RESEND_PREFERRED_FROM;
    const originalState = process.env.RESEND_SENDER_STATE;
    const stateDir = mkdtempSync(join(tmpdir(), 'sign-in-email-check-'));
    const sent: Record<string, unknown>[] = [];
    // What the status endpoint reports for each message id.
    const events = new Map<string, string>();
    try {
        process.env.RESEND_API_KEY = 'test-only';
        delete process.env.RESEND_PREFERRED_FROM;
        process.env.RESEND_SENDER_STATE = join(stateDir, 'state.json');
        globalThis.fetch = async (url, options) => {
            if (!options?.method || options.method === 'GET') {
                const id = String(url).split('/').pop()!;
                return new Response(JSON.stringify({ last_event: events.get(id) ?? 'sent' }), { status: 200 });
            }
            const body = JSON.parse(String(options?.body));
            sent.push(body);
            return new Response(JSON.stringify({ id: `mail-${sent.length}` }), { status: 200 });
        };
        for (const from of ['noreply@example.org', 'Old Name <noreply@example.org>']) {
            process.env.RESEND_FROM = from;
            await sendMail({ to: 'reader@example.org', ...email });
            assert.equal(sent.at(-1)?.from, 'Unofficial SGA Archive <noreply@example.org>');
            assert.equal(sent.at(-1)?.html, email.html);
            assert.equal(sent.at(-1)?.text, email.text);
        }
        process.env.RESEND_FROM = 'bad\r\nBcc: stranger@example.org';
        await assert.rejects(sendMail({ to: 'reader@example.org', ...email }));
        assert.equal(sent.length, 2);

        // Preferred sender delivers: one send, from it.
        process.env.RESEND_FROM = 'noreply@old.example.org';
        process.env.RESEND_PREFERRED_FROM = 'noreply@new.example.org';
        events.set('mail-3', 'delivered');
        assert.deepEqual(await sendMail({ to: 'reader@example.edu', ...email }), { id: 'mail-3' });
        assert.equal(sent.length, 3);
        assert.equal(sent[2].from, 'Unofficial SGA Archive <noreply@new.example.org>');
        assert.equal(existsSync(process.env.RESEND_SENDER_STATE), false);

        // Preferred sender bounces: the code goes again from RESEND_FROM, and
        // the domain pair (never the address) is remembered.
        events.set('mail-4', 'bounced');
        assert.deepEqual(await sendMail({ to: 'reader@school.example.edu', ...email }), { id: 'mail-5' });
        assert.equal(sent[3].from, 'Unofficial SGA Archive <noreply@new.example.org>');
        assert.equal(sent[4].from, 'Unofficial SGA Archive <noreply@old.example.org>');
        const state = readFileSync(process.env.RESEND_SENDER_STATE, 'utf8');
        assert.match(state, /new\.example\.org -> school\.example\.edu/);
        assert.doesNotMatch(state, /reader/);

        // While paused, that domain goes straight to RESEND_FROM; others still try the preferred one.
        await sendMail({ to: 'other@school.example.edu', ...email });
        assert.equal(sent.length, 6);
        assert.equal(sent[5].from, 'Unofficial SGA Archive <noreply@old.example.org>');
        events.set('mail-7', 'delivered');
        await sendMail({ to: 'reader@example.edu', ...email });
        assert.equal(sent[6].from, 'Unofficial SGA Archive <noreply@new.example.org>');
    } finally {
        globalThis.fetch = originalFetch;
        if (originalKey === undefined) delete process.env.RESEND_API_KEY;
        else process.env.RESEND_API_KEY = originalKey;
        if (originalFrom === undefined) delete process.env.RESEND_FROM;
        else process.env.RESEND_FROM = originalFrom;
        if (originalPreferred === undefined) delete process.env.RESEND_PREFERRED_FROM;
        else process.env.RESEND_PREFERRED_FROM = originalPreferred;
        if (originalState === undefined) delete process.env.RESEND_SENDER_STATE;
        else process.env.RESEND_SENDER_STATE = originalState;
        rmSync(stateDir, { recursive: true, force: true });
    }
    console.log('Sign-in email checks passed; all delivery requests were mocked.');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
