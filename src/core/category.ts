/**
 * Single source of truth for the item category fallback.
 *
 * There were two copies that disagreed: the connector recognised knives, gloves, cases and
 * stickers but had no weapon branch and fell through to 'Other', while the database defaulted
 * everything unknown to 'Weapon'. A rifle therefore came in as 'Other' from Steam and became
 * 'Weapon' if the row was written through the manual path, so portfolio rules keyed on category
 * matched inconsistently. `inferCategory` in the database is now this function.
 */
export function inferCategory(value: string) {
  if (/case|capsule|container|package/i.test(value)) return 'Container';
  if (/sticker/i.test(value)) return 'Sticker';
  // Gloves before knife: "★ Broken Fang Gloves" carries the same star prefix as a knife, and
  // the star alone is not a knife marker.
  if (/gloves/i.test(value)) return 'Gloves';
  if (/knife|karambit|bayonet/i.test(value)) return 'Knife';
  if (/rifle|pistol|smg|sniper|shotgun|machinegun/i.test(value)) return 'Weapon';
  return 'Other';
}
