// Copy card and art records from one store to another. Images are files for every backend and are not touched.
// Safe to run again: cards are upserted, art already present (same id or hash) is skipped.
export async function copyRecords(src, dst) {
  let cards = 0, art = 0, skipped = 0;
  for (const { id, card, updated } of await src.cards.list()) { await dst.cards.put(id, card, updated); cards++; }
  for (const item of await src.art.list()) {
    if ((await dst.art.get(item.id)) || (await dst.art.findByHash(item.hash))) { skipped++; continue; }
    await dst.art.add(item); art++;
  }
  return { cards, art, skipped };
}
