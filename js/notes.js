const PREFIX = "note:";
export const localDate = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export function createNotes(storage) {
  const get = (date) => storage.getItem(PREFIX + date) ?? "";
  const save = (date, text) => { try { storage.setItem(PREFIX + date, text); return true; } catch { return false; } };
  return {
    get, save,
    list(today) {
      const dates = [];
      for (let i = 0; i < storage.length; i++) if (storage.key(i).startsWith(PREFIX)) dates.push(storage.key(i).slice(PREFIX.length));
      dates.sort();
      return { upcoming: dates.filter((d) => d >= today), past: dates.filter((d) => d < today).reverse() };
    },
    leave(date) { if (storage.getItem(PREFIX + date) !== null && !get(date).trim()) storage.removeItem(PREFIX + date); },
    changeDate(from, to) {
      if (from === to) return "ok";
      if (get(to).trim()) return "taken";
      if (storage.getItem(PREFIX + from) !== null) {
        if (!save(to, get(from))) return "failed";
        storage.removeItem(PREFIX + from);
      }
      return "ok";
    },
  };
}
