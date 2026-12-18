/**
 * The invite code in whatever someone pasted into the invite box: the code itself ("abc123"),
 * an invite link (https://…/join/ABC123), or the whole invite message the app shares
 * ("Join Mona Lisa on Mona Lisa — invite code ABC123 https://…/join/ABC123").
 */
export function inviteCodeFrom(text: string): string {
  const link = /\/join\/([A-Za-z0-9]{4,12})/.exec(text);
  if (link) return link[1]!.toUpperCase();
  const said = /invite code[:\s]+([A-Za-z0-9]{4,12})\b/i.exec(text);
  if (said) return said[1]!.toUpperCase();
  return text.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 12);
}
