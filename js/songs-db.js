const done = (request) => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

export async function openSongsDb() {
  const opening = indexedDB.open("songbook", 1);
  opening.onupgradeneeded = () => opening.result.createObjectStore("songs", { keyPath: "id" });
  const db = await done(opening);
  // Writes resolve when the transaction commits, not merely when the request succeeds.
  const run = (mode, action) => new Promise((resolve, reject) => {
    const tx = db.transaction("songs", mode);
    const request = action(tx.objectStore("songs"));
    tx.oncomplete = () => resolve(request.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
  return {
    all: () => run("readonly", (s) => s.getAll()),
    get: (id) => run("readonly", (s) => s.get(id)),
    put: (song) => run("readwrite", (s) => s.put(song)),
    remove: (id) => run("readwrite", (s) => s.delete(id)),
    clear: () => run("readwrite", (s) => s.clear()),
  };
}
