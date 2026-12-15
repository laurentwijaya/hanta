export function resumeLinkAttributes(uuid: string) {
  return { href: `/jobs/${encodeURIComponent(uuid)}/resume` };
}
