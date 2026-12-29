export interface EnsureInboxResult {
  mailboxId: number;
  created: { domain: boolean; activated: boolean; mailbox: boolean };
}

const ADDRESS = /^([a-z0-9._-]+)@([a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+)$/;

/**
 * Registers an inbox and its domain if they are missing, as the Settings page
 * would: the domain is created and activated, the inbox created with the
 * default settings. Idempotent. An inbox that already exists is left exactly as
 * it is, so re-running never resets its agent mode or display name.
 */
export async function ensureInbox(db: D1Database, address: string): Promise<EnsureInboxResult> {
  const match = ADDRESS.exec(address.trim().toLowerCase());
  if (!match) throw new Error(`"${address}" is not a valid inbox address`);
  const [normalized, , domainName] = match;

  const existingDomain = await db
    .prepare("SELECT id, status FROM domains WHERE name = ?")
    .bind(domainName)
    .first<{ id: number; status: "pending" | "active" }>();
  const domain =
    existingDomain ??
    (await db
      .prepare("INSERT INTO domains (name) VALUES (?) RETURNING id, status")
      .bind(domainName)
      .first<{ id: number; status: "pending" | "active" }>());
  if (!domain) throw new Error(`Domain ${domainName} was not created`);

  const activated = domain.status !== "active";
  if (activated) {
    await db
      .prepare(
        `UPDATE domains
         SET status = 'active', activated_at = COALESCE(activated_at, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
         WHERE id = ?`,
      )
      .bind(domain.id)
      .run();
  }

  const existingMailbox = await db
    .prepare("SELECT id FROM mailboxes WHERE address = ?")
    .bind(normalized)
    .first<{ id: number }>();
  const mailbox =
    existingMailbox ??
    (await db
      .prepare("INSERT INTO mailboxes (address, domain_id) VALUES (?, ?) RETURNING id")
      .bind(normalized, domain.id)
      .first<{ id: number }>());
  if (!mailbox) throw new Error(`Inbox ${normalized} was not created`);

  return {
    mailboxId: mailbox.id,
    created: {
      domain: existingDomain === null,
      activated: existingDomain !== null && activated,
      mailbox: existingMailbox === null,
    },
  };
}
