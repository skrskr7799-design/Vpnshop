/** The support DTO already applies contact authorization. Never derive an email
 * from a username, fetch contact data separately, or unmask the server value. */
export function ticketCustomerIdentity(ticket: { customer?: unknown; customerIdentities?: unknown }): { name: string | null; email?: string } {
  const identities = Array.isArray(ticket.customerIdentities)
    ? ticket.customerIdentities.filter((value): value is string => typeof value === "string" && Boolean(value.trim())).map(value => value.trim())
    : [];
  const email = identities.find(value => value.startsWith("Email · "))?.slice("Email · ".length).trim() || undefined;
  const primary = typeof ticket.customer === "string" && ticket.customer.trim() ? ticket.customer.trim() : undefined;
  // customer is MZT name when set; otherwise the server falls back to its first identity or a short reference.
  const name = primary === "Email · " + email && email ? email : primary ?? email ?? identities[0] ?? null;
  return { name, ...(email && name !== email ? { email } : {}) };
}
