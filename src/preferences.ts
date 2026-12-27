import type { Scope } from "./context";
import type { CopyFormat, CopyContent } from "./scripture";

export type Mode = "inline" | "popup";
export type View = "reading" | "editor";
export type Preferences = Record<View, Mode>;
export type Display = (view: View, show: (mode: Mode) => void) => void;
export const popupOnly: Display = (_, show) => show("popup");
export const recommended: Preferences = { reading: "inline", editor: "popup" };
export const classic: Preferences = { reading: "popup", editor: "popup" };
export const displayKey = "bible-peek:display";

export function initialDisplay(
  saved: Partial<Preferences> | null,
  origin: "upgrade" | "new" | "unknown",
): Preferences | undefined {
  const valid = (v: unknown) => v === "inline" || v === "popup";
  if (valid(saved?.reading) || valid(saved?.editor))
    return {
      reading: valid(saved?.reading) ? saved.reading : recommended.reading,
      editor: valid(saved?.editor) ? saved.editor : recommended.editor,
    };
  if (origin === "upgrade") return classic;
  if (origin === "new") return recommended;
  return undefined;
}

export type Theme = "light" | "dark";
export type Group = "reference" | "body";
export const defaults = {
  color: "",
  bold: false,
  italic: false,
  background: "",
  opacity: 30,
  underline: "dashed",
  size: 0,
  spacing: 1.85,
  line: false,
  lineColor: "",
  thickness: 3,
  numbers: true,
  numberColor: "",
  numberSize: 0,
};
export type Style = typeof defaults;
type Themes = Record<Theme, Style>;
export type Styles = Record<Group, Themes>;
export interface Shared {
  format: CopyFormat;
  styles: Styles;
}

function normalize(input: Partial<Style> = {}): Style {
  const style = { ...defaults };
  for (const key of Object.keys(defaults) as (keyof Style)[]) {
    const value = input?.[key];
    if (typeof value !== typeof defaults[key]) continue;
    if (
      typeof value === "string" &&
      !(key === "underline"
        ? ["none", "solid", "dashed", "dotted", "double", "wavy"].includes(
            value,
          )
        : /^#[\da-f]{6}$/i.test(value))
    )
      continue;
    if (
      typeof value === "number" &&
      (!Number.isFinite(value) || value < 0 || value > 100)
    )
      continue;
    Object.assign(style, { [key]: value });
  }
  return style;
}
export function readShared(data: Partial<Shared> | null): Shared {
  const group = (key: Group) => ({
    light: normalize(data?.styles?.[key]?.light),
    dark: normalize(data?.styles?.[key]?.dark),
  });
  return {
    format: data?.format === "passage" ? "passage" : "verse",
    styles: { reference: group("reference"), body: group("body") },
  };
}

// Apply each edit to the latest synced data, also keeping unrelated plugin fields.
export type Edit = (value: Shared) => void;
export class SharedStore {
  value = readShared(null);
  private revision = 0;
  private pending: Promise<void> = Promise.resolve();
  constructor(
    private io: {
      loadData(): Promise<any>;
      saveData(data: unknown): Promise<void>;
    },
    private render: (value: Shared) => void,
    private failed: () => void,
  ) {}
  reload(initial?: Shared | null) {
    const revision = ++this.revision;
    this.pending = this.pending
      .then(async () => {
        const data = initial === undefined ? await this.io.loadData() : initial;
        if (revision !== this.revision) return;
        this.value = readShared(data);
        this.render(this.value);
      })
      .catch(this.failed);
    return this.pending;
  }
  edit(change: Edit) {
    const revision = ++this.revision;
    change(this.value);
    this.render(this.value);
    this.pending = this.pending
      .then(async () => {
        const latest = await this.io.loadData();
        const merged = readShared(latest);
        change(merged);
        await this.io.saveData({ ...latest, ...merged });
        if (revision === this.revision) {
          this.value = merged;
          this.render(merged);
        }
      })
      .catch(this.failed);
    return this.pending;
  }
}

export const contextKey = "bible-peek:context";
export type Emphasis = Pick<
  Style,
  | "color"
  | "bold"
  | "background"
  | "opacity"
  | "line"
  | "lineColor"
  | "thickness"
> & { contextOpacity: number };
export interface ContextOptions {
  chapterScope?: Scope;
  copy: { scope: Scope; content: CopyContent };
  emphasis: Record<Theme, Emphasis>;
  enabled: boolean;
  automatic: boolean;
  before: number;
  after: number;
  autoBefore: number;
  autoAfter: number;
  navigation: "both" | "locate" | "reset";
}

export function readContext(
  saved?: Partial<ContextOptions> | null,
): ContextOptions {
  function count(value: unknown, min: number) {
    return typeof value === "number" &&
      Number.isInteger(value) &&
      value >= min &&
      value <= 50
      ? value
      : 3;
  }
  function emphasis(theme: Theme): Emphasis {
    const input = saved?.emphasis?.[theme];
    const { color, bold, background, opacity, line, lineColor, thickness } =
      normalize({
        ...defaults,
        line: true,
        bold: true,
        ...input,
      });
    const fade = input?.contextOpacity;
    return {
      color,
      bold,
      background,
      opacity,
      line,
      lineColor,
      thickness: thickness >= 1 && thickness <= 10 ? thickness : 3,
      contextOpacity:
        typeof fade === "number" && fade >= 10 && fade <= 100 ? fade : 80,
    };
  }
  const { scope, content } = saved?.copy ?? {};
  return {
    chapterScope:
      saved?.chapterScope === "loaded" ||
      saved?.chapterScope === "selected" ||
      saved?.chapterScope === "original"
        ? saved.chapterScope
        : "chapter",
    copy: {
      scope:
        scope === "loaded" || scope === "selected" || scope === "chapter"
          ? scope
          : "original",
      content: content === "citation" || content === "text" ? content : "both",
    },
    emphasis: { light: emphasis("light"), dark: emphasis("dark") },
    enabled: saved?.enabled !== false,
    automatic: saved?.automatic === true,
    before: count(saved?.before, 1),
    after: count(saved?.after, 1),
    autoBefore: count(saved?.autoBefore, 0),
    autoAfter: count(saved?.autoAfter, 0),
    navigation:
      saved?.navigation === "locate" || saved?.navigation === "reset"
        ? saved.navigation
        : "both",
  };
}
