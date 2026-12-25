/**
 * One spelling of a path on Windows. A drive's letter is taken either way there, and a folder is given as it was
 * entered: an editor's terminal is often in `c:\app`. Bun and TypeScript write `C:\app`. Where one file has two
 * paths, what is known under the one is not found under the other: a check would say nothing of a mistake, and a
 * page would ask for a script that is not there. So a path gets the capital letter where it comes in: the folder the
 * command runs in, and the options that are paths.
 */
export const withCapitalDrive = (path: string): string =>
  process.platform === 'win32' ? path.replace(/^[a-z]:/, (drive) => drive.toUpperCase()) : path;

/** The folder the process runs in has its capital letter from here on, and so has every path resolved from it */
export const settleWorkingDirectory = (): void => {
  const given = process.cwd();
  const settled = withCapitalDrive(given);
  if (settled !== given) process.chdir(settled);
};
