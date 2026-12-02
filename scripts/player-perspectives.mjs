// Player-safe illustrations, separate from the existing GM encounter journals.
const M = "library-thousandfold";
const SOURCE = "f2-player-perspectives-v1";
const ROOT = `modules/${M}/`;
export const JOURNAL_NAME = "Thousandfold — Second Floor: Player Perspectives";
let pendingImport;

export function buildPerspectiveJournal(catalog) {
  return {
    name: JOURNAL_NAME,
    ownership: {default: 0},
    flags: {[M]: {source: SOURCE}},
    pages: catalog.map(({slug,title,file}, i) => ({
      name: title, type: "image", src: ROOT + file,
      sort: (i+1)*100000, ownership: {default: -1},
      title: {show: true, level: 1},
      flags: {[M]: {source: "f2-perspective-" + slug}}
    }))
  };
}

export async function importPlayerPerspectives() {
  if (!game.user?.isGM) throw new Error("Only the GM may import the perspective journal.");
  const existing = game.journal.find(j => j.getFlag(M, "source") === SOURCE);
  if (existing) return existing; // Never overwrite existing pages or player permissions.
  if (pendingImport) return pendingImport;
  pendingImport = (async () => {
    const response = await fetch(ROOT + "data/journals/second-floor-perspectives.json");
    if (!response.ok) throw new Error("Perspective catalog unavailable (HTTP " + response.status + ")");
    const catalog = await response.json();
    if (!Array.isArray(catalog) || catalog.length !== 10) throw new Error("Incomplete perspective catalog");
    const journal = await JournalEntry.create(buildPerspectiveJournal(catalog));
    if (!journal) throw new Error("Perspective journal creation failed");
    ui.notifications.info("Thousandfold: second-floor player perspectives are in Journals.");
    return journal;
  })();
  try { return await pendingImport; }
  finally { pendingImport = undefined; }
}

if (typeof Hooks !== "undefined") {
  globalThis.LibraryThousandfold = Object.assign(globalThis.LibraryThousandfold ?? {}, {importPlayerPerspectives});
  Hooks.once("ready", async () => {
    if (!game.user?.isGM) return;
    try { await importPlayerPerspectives(); }
    catch (error) {
      console.error(M + ": perspective journal import failed", error);
      ui.notifications.warn("Thousandfold: perspective journal unavailable. Retry with LibraryThousandfold.importPlayerPerspectives().");
    }
  });
}
