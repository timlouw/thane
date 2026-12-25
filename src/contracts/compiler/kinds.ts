export type ParserBindingKind = 'text' | 'style' | 'attr' | 'whenElse' | 'repeat' | 'event' | 'ref';

export type ReactiveBindingKind = 'text' | 'style' | 'attr';

export type TextBindingMode =
  /** Sole content of its element: the row creates the Text node on fill and writes its nodeValue after */
  | 'textNode'
  /** Mixed content: located through the empty comment before it (`<!---->`), writes the following Text node */
  | 'commentMarker';
