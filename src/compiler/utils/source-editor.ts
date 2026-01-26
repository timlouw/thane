export interface SourceEdit {
  start: number;
  end: number;
  replacement: string;
}

export interface CodeRemoval {
  start: number;
  end: number;
  description?: string;
}

export const applyEdits = (source: string, edits: SourceEdit[]): string => {
  if (edits.length === 0) return source;

  // Sort by position descending (apply from bottom to top)
  const sortedEdits = [...edits].sort((a, b) => b.start - a.start);

  let result = source;
  for (const edit of sortedEdits) {
    result = result.substring(0, edit.start) + edit.replacement + result.substring(edit.end);
  }

  return result;
};

export const removeCode = (source: string, removals: CodeRemoval[]): string => {
  const edits: SourceEdit[] = removals.map((r) => ({
    start: r.start,
    end: r.end,
    replacement: '',
  }));
  return applyEdits(source, edits);
};

export const insertAt = (source: string, position: number, text: string): string => {
  return source.substring(0, position) + text + source.substring(position);
};
