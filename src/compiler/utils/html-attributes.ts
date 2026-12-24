/** The attributes of a page's own tags, which the build reads and writes as text */

/** `value` as the text of an attribute in double quotes */
export const attributeValue = (value: string): string => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;');

/**
 * The attributes of a start tag, by their names in lower case, the first of a name as a browser reads it: one
 * without a value has `""`. A value is read whole, so that a name inside another attribute's value is none.
 */
export const attributesOf = (tag: string): Map<string, string> => {
  const found = new Map<string, string>();
  const start = /^<[^\s/>]+/.exec(tag)?.[0].length ?? 0;
  for (const [, name, double, single, bare] of tag
    .slice(start)
    .matchAll(/\s*([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g)) {
    const key = name!.toLowerCase();
    if (!found.has(key)) found.set(key, double ?? single ?? bare ?? '');
  }
  return found;
};
