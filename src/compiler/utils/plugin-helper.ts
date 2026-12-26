/**
 * Whether a source may hold a call or a template of one of these names: a look at its text, before its syntax tree
 * is read. It looks for the name alone, since how it is written there (`computed<User>(`, `html ` with a space) is
 * for the tree to tell: a no is a name that the source does not hold at all.
 */
export const mentions = (source: string, ...names: string[]): boolean => names.some((name) => source.includes(name));

/** Whether the source may define a component or a page */
export const extendsComponentQuick = (source: string): boolean => mentions(source, 'defineComponent', 'definePage');

export const createLoaderResult = (contents: string): { contents: string; loader: 'ts' } => ({
  contents,
  loader: 'ts',
});
