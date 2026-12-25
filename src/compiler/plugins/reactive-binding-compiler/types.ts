/**
 * Type definitions for the reactive binding compiler
 */

import type * as ts from 'typescript/ast';
import type { ReactiveBindingKind, TextBindingMode } from '../../../contracts/index.js';
import type { ForeignRoot } from '../../utils/html-parser/index.js';
import type { CalleeKinds } from '../../utils/callee-kinds.js';
import type { SourceEdit } from '../../utils/source-editor.js';
import type { TemplateError } from '../../errors.js';
import type { SelectorMap } from '../minification/selector-minifier.js';
import type { ListFeatures } from './list-features.js';
import type { Ids } from './template-utils.js';

/** A child component as its parent's code mounts it */
export interface ChildCall {
  /** The name the file calls the component by; for a fragment, the name the file imports it under */
  componentName: string;
  /**
   * The props argument, e.g. "{ color: myColor }": as written, then as the parent passes it, with the props that
   * read a signal as getters (see child-props.ts)
   */
  propsExpression: string;
  /** Its props that are followed as they run, each kept in a signal of the parent's (see child-props.ts) */
  live?: LiveProp[];
  /** Its props spread a value that reads a signal: it is mounted again when they come out different */
  remounts?: boolean;
  /** The row signals that its props read of the lists around the directive that mounts it */
  follows?: string[];
}

/**
 * A child component mounted where its template calls it (`${Card({…})}`), or a fragment imported from another
 * module mounted where its template uses it. The binding compiler gives it a placeholder, `<!--b0.-->`, as
 * it reads the template, and mounts it there.
 */
export interface ChildMount extends ChildCall {
  /** Its placeholder's id ("b0", "b1", …): the placeholder is `<!--b0.-->` */
  anchorId: string;
  /** Its place among the file's children, which its variables are named by */
  index: number;
  /** Kebab-case selector, e.g. "my-element-component" ('' for a fragment) */
  selector: string;
  /** An imported fragment: mounted before its placeholder, which stays */
  fragment?: true;
  /** Where in its props object the templates compiled for it to mount are (slots): the properties' indices */
  slots?: number[];
}

/** A prop that is followed as it runs: the signal the parent keeps its value in, and the expression that gives it */
export interface LiveProp {
  name: string;
  expression: string;
}

/** What a file's templates call and use by name: the components the file can call, and the fragments it imports */
export interface TemplateNames {
  components: ReadonlyMap<string, { selector: string }>;
  fragments: ReadonlyMap<string, { staticText: string | null }>;
}

/** What the code generator emits differently in a production build. */
export interface EmitOptions {
  /** The name a component selector is emitted under: itself, or its production short name */
  selector: (name: string) => string;
  /**
   * What the build's runtime keeps of its code for lists: in a production build, what its read of the app's
   * lists found (list-features.ts); undefined when the runtime keeps all of it
   */
  lists?: ListFeatures | undefined;
}

/** What a production build asks of the compiler; a development build passes nothing. */
export interface CompileOptions {
  /** Minify each compiled template and stylesheet where it is emitted */
  minify?: boolean | undefined;
  /** Selector renames planned for this build (see minification/selector-minifier.ts) */
  selectorMap?: SelectorMap | undefined;
  /** What the build's runtime keeps of its code for lists (see list-features.ts); all of it when undefined */
  lists?: ListFeatures | undefined;
  /** The build runs once: it may read a file that nothing watches, and write what it holds into the code */
  once?: boolean | undefined;
  /**
   * `thane dev`: the file's module key (hot-modules.ts). Each signal declared at the top level of a component's
   * setup, or of the file, then keeps its value through a hot update (see keepSignalsHot)
   */
  hotModule?: string | undefined;
  /**
   * What a called name is by its type, from the build's type check: a template's call of a name the file does
   * not declare is compiled as what it is (see template-scope.ts). Without it the syntax decides.
   */
  types?: CalleeKinds | undefined;
  /**
   * Edits of another transform, positioned on the same parse of the file (its async computeds,
   * plugins/async-computed): applied with the compiler's own, and after them where two start at one position
   */
  edits?: readonly SourceEdit[] | undefined;
}

/** A component file as it is compiled: its one parse, its edits, and what its components share. */
export interface FileCompilation {
  filePath: string;
  source: string;
  sourceFile: ts.SourceFile;
  /** Every change to the file, positioned on its one parse */
  edits: SourceEdit[];
  emit: EmitOptions;
  options: CompileOptions;
  /** The file's `css` is not Thane's (see declaresOwnCssTag) */
  ownCssTag: boolean;
  /** The components the file's templates can call, and the fragments it imports */
  names: TemplateNames;
  /** The children and imported fragments found so far, which number the next one's variables */
  mountCount: number;
  /** Signals declared outside every component, with their initial values */
  moduleSignals: FirstValues;
  /** Ids are names inside the file: its components share one count */
  ids: Ids;
  /** What is wrong with its templates: one mistake does not keep the others from being said */
  errors: TemplateError[];
}

/** The first values of a component's signals, by name, as far as its source tells them */
export type FirstValues = ReadonlyMap<string, string | number | boolean>;

/** The directives at the top of a template: a component's, a branch's or a row's */
export interface Directives {
  /** Each `when()` without an else-branch */
  conditionals: ConditionalBlock[];
  /** Each `when()` with one */
  whenElse: WhenElseBlock[];
  repeats: RepeatBlock[];
}

/** A template and what its own code binds: a component's template, or a branch's of a `when()` */
export interface TemplatePart extends Directives {
  /** The id of the branch ('' for a component's template) */
  id: string;
  /** The markup, with a mark where each binding goes */
  template: string;
  /** Its own bindings: not those of its directives' templates */
  bindings: BindingInfo[];
  events: EventBinding[];
}

/** What each `when()` has, with an else-branch or without */
interface Condition {
  /** The signals the condition reads */
  signalNames: string[];
  /** The condition, e.g. `!loading()` or `a() && b()` */
  jsExpression: string;
  /** Its value as the component mounts; undefined when the compiler cannot tell, and the runtime decides */
  initialValue: boolean | undefined;
  /** What it shows while the condition is true */
  then: TemplatePart;
  /** It stands in an `<svg>` or a `<math>` */
  foreign: ForeignRoot | undefined;
}

/** A `when()` without an else-branch, bound between two anchors */
export type ConditionalBlock = Condition;

/** A `when()` with both branches, bound over three anchors */
export interface WhenElseBlock extends Condition {
  else: TemplatePart;
}

export interface RepeatBlock extends Directives {
  id: string; // ID for the anchor element
  signalNames: string[]; // The signals the items' expression reads
  itemsExpression: string; // e.g., "_countries()"
  itemVar: string; // e.g., "country"
  indexVar?: string | undefined; // e.g., "index" (optional)
  template: string; // HTML template for each item (processed)
  /** The list stands in an `<svg>` or a `<math>` */
  foreign: ForeignRoot | undefined;
  /** A row that is a component call */
  componentRow?: ChildCall | undefined;
  emptyTemplate?: string | undefined; // HTML template shown when list is empty
  trackByFn?: string | undefined; // Custom trackBy function source: the row's key (its property name for `(x) => x.prop`)
  itemBindings: ItemBinding[]; // Bindings inside item template that reference item/index
  itemEvents: ItemEventBinding[]; // Event handlers inside item template
  signalBindings: SimpleBinding[]; // Component-level signal bindings inside repeat items (always simple)
  /**
   * Row-scoped signals the row factory declares (`<itemVar>$`, `<indexVar>$`, and `<itemVar>$v`: the
   * value of an item that is a signal) so that nested directives read the row's item and index through
   * a signal and re-evaluate when the row's update writes them.
   */
  rowSignalVars: string[];
}

export interface ItemBinding {
  elementId: string; // ID assigned to the element (e.g., 'i0', 'i1')
  type: ReactiveBindingKind; // Type of binding
  property?: string | undefined; // For attr/style: the property name
  expression: string; // The JS expression (e.g., 'item.label', 'item.count > 0')
  /**
   * For text bindings: how the binding is rendered in the DOM
   * - 'textNode': the binding is the element's only content; the row creates the Text node
   *   on fill and writes its nodeValue on update
   * - 'commentMarker': Uses <!--id--> comment marker to locate text node (for mixed content)
   */
  textBindingMode?: TextBindingMode;
  /** Outer component signals referenced in this expression (for mixed signal + item bindings) */
  outerSignalNames?: string[];
  /**
   * For attr bindings: the attribute value the static template ships with (the source value
   * with every `${…}` removed). When it is the empty string the first write can be skipped
   * whenever the expression also evaluates to the empty string.
   */
  staticValue?: string | undefined;
  /** For attr bindings: DOM property to write instead of setAttribute (e.g. `className`), when one applies */
  domProperty?: string | undefined;
}

export interface ItemEventBinding {
  elementId: string; // ID of the element with the event binding (e.g., 'b0')
  eventName: string; // Event type (e.g., 'click', 'mouseenter')
  modifiers: string[]; // Event modifiers (e.g., ['stop', 'prevent'])
  handlerExpression: string; // The handler code with item/index references
}

export interface EventBinding {
  eventName: string; // Event type (e.g., 'click', 'mouseenter')
  modifiers: string[]; // Event modifiers (e.g., ['stop', 'prevent'])
  handlerExpression: string; // The handler code (method reference or arrow function); for a ref, its name
  elementId: string; // ID of the element with the event binding
  /** An element ref in the tag (`<input ${input}>`): the binding assigns the element to the ref's `el` */
  ref?: boolean;
}

/**
 * A simple 1:1 signal → element binding.
 * One signal drives one DOM update (text, style, or attribute).
 */
export interface SimpleBinding {
  id: string;
  signalName: string;
  type: ReactiveBindingKind;
  property?: string;
  /** For attr bindings: DOM property to write instead of setAttribute (e.g. `className`), when one applies */
  domProperty?: string | undefined;
  /**
   * Row signal bindings only: the full expression when it is more than a bare signal read
   * (`user().name`, `row$().label`), and every signal it reads. Absent for `signal()`.
   */
  expression?: string | undefined;
  signalNames?: string[] | undefined;
}

/**
 * An expression text binding referencing one or more signals.
 * The full JS expression is evaluated on each signal change.
 * Text bindings are rendered after a marker comment (`<!--bN-->value<!---->` while compiled, the
 * marker emitted without its id); updates write the text node after it, reached by path.
 */
export interface ExpressionBinding {
  id: string;
  signalNames: string[];
  expression: string;
  type: ReactiveBindingKind;
  property?: string;
  /** For attr bindings: DOM property to write instead of setAttribute (e.g. `className`), when one applies */
  domProperty?: string | undefined;
}

/**
 * Discriminated union of all binding types.
 * Use `isExpressionBinding()` / `isSimpleBinding()` to narrow.
 */
export type BindingInfo = SimpleBinding | ExpressionBinding;

/** Type guard: narrows BindingInfo to ExpressionBinding */
export const isExpressionBinding = (b: BindingInfo): b is ExpressionBinding => 'expression' in b;

/** Type guard: narrows BindingInfo to SimpleBinding */
export const isSimpleBinding = (b: BindingInfo): b is SimpleBinding => !('expression' in b);

/** Where an element is in a row: a child's index at each level, from the row's own element (`[]`) */
interface Placed {
  path: number[];
}

/** A row's template as each row clones it, and where in it the row's code finds what it binds */
export interface StaticTemplateInfo {
  /** The markup without its values */
  staticHtml: string;
  /** The elements the row's item is written to, in the order of their places */
  elementBindings: (Placed & { bindings: ItemBinding[] })[];
  /** The attributes that read signals of the component and nothing of the row */
  signalElementBindings: (SimpleBinding & Placed)[];
  /** The texts that do, each found by its marker */
  signalCommentBindings: SimpleBinding[];
  /** The attributes and sole texts that read both, which follow the signals too */
  mixedBindings: (ItemBinding & Placed)[];
  /** Where the elements with events are, by their ids */
  eventPaths: ReadonlyMap<string, number[]>;
}
