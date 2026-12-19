/**
 * Building DOM by hand: the extension's pages set every piece of text as text, never as HTML, so a
 * site name or a consent record read from a page can never become markup.
 */

/** Attributes and listeners for a new element. */
export interface ElementOptions {
  readonly className?: string;
  readonly text?: string;
  readonly attributes?: Readonly<Record<string, string>>;
  readonly onClick?: (event: MouseEvent) => void;
}

/** Make an element with its class, text, attributes and click listener, and its children. */
export function makeElement<TagName extends keyof HTMLElementTagNameMap>(
  tagName: TagName,
  options: ElementOptions = {},
  children: ReadonlyArray<Node | string> = [],
): HTMLElementTagNameMap[TagName] {
  const element = document.createElement(tagName);
  if (options.className) element.className = options.className;
  if (options.text !== undefined) element.textContent = options.text;
  for (const [name, value] of Object.entries(options.attributes ?? {})) {
    element.setAttribute(name, value);
  }
  if (options.onClick) (element as HTMLElement).addEventListener("click", options.onClick);
  for (const child of children) {
    element.append(typeof child === "string" ? document.createTextNode(child) : child);
  }
  return element;
}

/** The element with an id, which the page's HTML must have. */
export function requiredElement<ElementType extends HTMLElement>(id: string): ElementType {
  const element = document.getElementById(id);
  if (element === null) throw new Error(`the page has no #${id}`);
  return element as ElementType;
}
