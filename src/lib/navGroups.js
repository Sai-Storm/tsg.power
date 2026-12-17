/**
 * Turns the flat navigation list (section headers followed by their pages)
 * into first-level entries: plain links (Dashboard) and groups with pages.
 */
export function navGroups(navigation, role) {
  const entries = [];
  let group = null;
  for (const item of navigation) {
    if (!item.roles?.includes(role)) continue;
    if (item.section) {
      group = { group: item.section, icon: item.icon, items: [] };
      entries.push(group);
    } else if (group) group.items.push(item);
    else entries.push(item);
  }
  return entries.filter(entry => !entry.group || entry.items.length);
}
