/**
 * Sending mail, through Resend.
 *
 * Plain `fetch` against one documented endpoint rather than the SDK, for the
 * same reason lib/ai.ts does: the whole requirement is "post a short message
 * to one address", and that does not justify a dependency to keep in step with
 * the framework.
 *
 * The only mail this site sends is a sign-in code. That matters for what is
 * *not* here: no batching, no marketing list, and no record of
 * who was written to. See lib/login.ts -- the address is hashed before it
 * touches the database, and the plaintext exists only for the length of the
 * request that mails it.
 *
 * Two senders. RESEND_PREFERRED_FROM (on sgaarchives.org) is tried first and
 * RESEND_FROM is the one that is known to arrive. A newly registered domain
 * starts with no reputation, and some university mail filters reject it
 * outright, so after a send from the preferred address the status is checked
 * for a few seconds; if it bounced, the code goes again from RESEND_FROM and
 * that recipient domain stays on RESEND_FROM for a few days before the
 * preferred address is tried again. Once the domain has earned a reputation
 * the preferred address simply keeps getting through. What is remembered is a
 * pair of domains and a time (see senderStateFile), never an address.
 */

import { readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ENDPOINT = "https://api.resend.com/emails";
const REQUEST_TIMEOUT_MS = 15_000;
/** How long a reader waits on the preferred sender's verdict before the code is taken as sent. */
const OUTCOME_WAIT_MS = 12_000;
/** Keep listening this long after that, so a late bounce still sends the next code the other way. */
const LATE_OUTCOME_WAIT_MS = 120_000;
const POLL_INTERVAL_MS = 1_500;
/** After a bounce, how long a recipient domain gets RESEND_FROM before the preferred sender is retried. */
const PREFERRED_PAUSE_MS = 3 * 24 * 60 * 60_000;
const DISPLAY_NAME = "Unofficial SGA Archive";

export type Mail = {
    to: string;
    subject: string;
    text: string;
    /** Optional; the text part is always sent, so a client that refuses HTML still reads. */
    html?: string;
};

export function mailIsConfigured(): boolean {
    return Boolean(process.env.RESEND_API_KEY && process.env.RESEND_FROM);
}

function apiKey(): string {
    const key = process.env.RESEND_API_KEY;
    if (!key) throw new Error("RESEND_API_KEY is not set");
    return key;
}

/**
 * Keep the verified mailbox from deployment config, but use one public name
 * even when an older value still includes a previous display name.
 */
function sender(variable: "RESEND_FROM" | "RESEND_PREFERRED_FROM", address: string): string {
    const mailbox = /<([^<>]+)>\s*$/.exec(address)?.[1] ?? address.trim();
    if (!/^[^\s<>@]+@[^\s<>@]+$/.test(mailbox)) throw new Error(`${variable} must contain one sender address`);
    return `${DISPLAY_NAME} <${mailbox}>`;
}

function from(): string {
    const address = process.env.RESEND_FROM;
    if (!address) {
        throw new Error(
            'RESEND_FROM is not set; use a verified sender, e.g. "Unofficial SGA Archive <noreply@sgaarchives.org>"',
        );
    }
    return sender("RESEND_FROM", address);
}

function preferredFrom(fallback: string): string | null {
    const address = process.env.RESEND_PREFERRED_FROM?.trim();
    if (!address) return null;
    const preferred = sender("RESEND_PREFERRED_FROM", address);
    return preferred === fallback ? null : preferred;
}

function domainOf(address: string): string {
    return (/<([^<>]+)>\s*$/.exec(address)?.[1] ?? address).split("@").pop()!.trim().toLowerCase();
}

/**
 * Where bounces from the preferred sender are remembered: the operating
 * system's temp folder, shared with any other app on this machine that sends
 * from the same domains, since the reputation belongs to the domain. Losing
 * the file costs at most one more bounce.
 */
export function senderStateFile(): string {
    return process.env.RESEND_SENDER_STATE || join(tmpdir(), "resend-preferred-sender.json");
}

type SenderState = Record<string, string>;

async function readState(): Promise<SenderState> {
    try {
        const parsed = JSON.parse(await readFile(senderStateFile(), "utf8"));
        return parsed && typeof parsed === "object" ? (parsed as SenderState) : {};
    } catch {
        return {};
    }
}

function stateKey(preferred: string, to: string): string {
    return `${domainOf(preferred)} -> ${domainOf(to)}`;
}

async function preferredIsPaused(preferred: string, to: string): Promise<boolean> {
    const bouncedAt = Date.parse((await readState())[stateKey(preferred, to)] ?? "");
    return Number.isFinite(bouncedAt) && Date.now() - bouncedAt < PREFERRED_PAUSE_MS;
}

async function recordPreferredBounce(preferred: string, to: string): Promise<void> {
    const state = await readState();
    const now = Date.now();
    for (const [key, at] of Object.entries(state)) {
        if (!(now - Date.parse(at) < PREFERRED_PAUSE_MS)) delete state[key];
    }
    state[stateKey(preferred, to)] = new Date(now).toISOString();
    await writeFile(senderStateFile(), JSON.stringify(state, null, 1)).catch((cause) => {
        console.error("Could not remember a bounce from the preferred sender:", cause);
    });
    console.warn(
        `Mail from ${domainOf(preferred)} to @${domainOf(to)} bounced; ` +
            `sending to that domain from RESEND_FROM for ${PREFERRED_PAUSE_MS / 86_400_000} days.`,
    );
}

async function post(mail: Mail, sender: string): Promise<{ id: string }> {
    const response = await fetch(ENDPOINT, {
        method: "POST",
        headers: {
            authorization: `Bearer ${apiKey()}`,
            "content-type": "application/json",
        },
        body: JSON.stringify({
            from: sender,
            to: [mail.to],
            subject: mail.subject,
            text: mail.text,
            ...(mail.html ? { html: mail.html } : {}),
        }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        cache: "no-store",
    });

    if (!response.ok) {
        const detail = await response.text().catch(() => "");
        throw new Error(`Resend returned ${response.status}: ${detail.slice(0, 300)}`);
    }

    const payload = (await response.json().catch(() => ({}))) as { id?: string };
    return { id: payload.id ?? "" };
}

type Outcome = "delivered" | "bounced" | "pending";
const BOUNCED = new Set(["bounced", "failed", "suppressed"]);

/** Poll the message's last event until it settles or `waitMs` runs out. */
async function outcome(id: string, waitMs: number): Promise<Outcome> {
    if (!id) return "pending";
    const deadline = Date.now() + waitMs;
    while (Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
        try {
            const response = await fetch(`${ENDPOINT}/${encodeURIComponent(id)}`, {
                headers: { authorization: `Bearer ${apiKey()}` },
                signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
                cache: "no-store",
            });
            if (!response.ok) continue;
            const event = ((await response.json()) as { last_event?: string }).last_event ?? "";
            if (BOUNCED.has(event)) return "bounced";
            if (event === "delivered" || event === "opened" || event === "clicked") return "delivered";
        } catch {
            // A status check that fails is not a bounce; try again until the deadline.
        }
    }
    return "pending";
}

/**
 * Send one message.
 *
 * Throws on failure rather than returning a flag, because every caller has to
 * tell the reader their code is not coming; silently swallowing this would
 * leave somebody staring at a form that says a code is on its way.
 */
export async function sendMail(mail: Mail): Promise<{ id: string }> {
    const fallback = from();
    const preferred = preferredFrom(fallback);
    if (!preferred || (await preferredIsPaused(preferred, mail.to))) return post(mail, fallback);

    let sent: { id: string };
    try {
        sent = await post(mail, preferred);
    } catch (cause) {
        console.error("The preferred sender was refused; using RESEND_FROM:", cause);
        return post(mail, fallback);
    }

    const result = await outcome(sent.id, OUTCOME_WAIT_MS);
    if (result === "bounced") {
        await recordPreferredBounce(preferred, mail.to);
        return post(mail, fallback);
    }
    if (result === "pending") {
        // Not settled yet: let the reader go, but keep listening so a late
        // bounce still moves the next code for this domain to RESEND_FROM.
        void outcome(sent.id, LATE_OUTCOME_WAIT_MS).then((late) =>
            late === "bounced" ? recordPreferredBounce(preferred, mail.to) : undefined,
        );
    }
    return sent;
}
