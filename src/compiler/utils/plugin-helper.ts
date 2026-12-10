/** Whether the source may define a component or a page: a text test, before anything is parsed */
export const extendsComponentQuick = (source: string): boolean => {
  return source.includes('defineComponent') || source.includes('definePage');
};

export const createLoaderResult = (contents: string): { contents: string; loader: 'ts' } => ({
  contents,
  loader: 'ts',
});
