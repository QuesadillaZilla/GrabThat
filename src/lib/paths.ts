// A file's path, as people read it. The app gives whole paths, which Windows writes with "\" and the
// others with "/". On those a "\" can be part of a name, so what the path starts with decides.

const parts = (path: string) => path.split(/^([a-z]:|\\\\)/i.test(path) ? /[\\/]/ : "/");

const read = (all: string[]) => {
  // The home folder goes without saying: Users and a name on a Mac and Windows, home and a name on Linux.
  const home = /^([a-z]:)?$/i.test(all[0]) && /^(Users|home)$/i.test(all[1] ?? "") && all[2];
  return all.slice(home ? 3 : 0).filter(Boolean).join(" › ");
};

/** The file's name. */
export const fileName = (path: string) => parts(path).pop() ?? "";

/** A folder as "Pictures › GrabThat", from the home folder if it's in there, which itself is "". */
export const folders = (path: string) => read(parts(path));

/** The same, for the folder a file is in. */
export const foldersOf = (file: string) => read(parts(file).slice(0, -1));
