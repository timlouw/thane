/**
 * WCF Client Types
 * 
 * Include this in your tsconfig.json to get type support for CSS imports:
 * 
 * {
 *   "compilerOptions": {
 *     "types": ["wcf/client"]
 *   }
 * }
 */

declare module '*.css' {
  /** CSS content as a string (inlined at compile time by WCF) */
  const css: string;
  export default css;
}
