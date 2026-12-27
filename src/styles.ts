import { Setting } from "obsidian";
import {
  defaults,
  readContext,
  type ContextOptions,
  type Emphasis,
  type SharedStore,
  type Group,
  type Theme,
  type Style,
  type Styles,
} from "./preferences";

function highlight(style: Pick<Style, "background" | "opacity">) {
  return style.background
    ? `color-mix(in srgb, ${style.background} ${style.opacity}%, transparent)`
    : "transparent";
}
export function styleRules(
  styles: Styles,
  emphasis: ContextOptions["emphasis"],
) {
  return (["light", "dark"] as const)
    .map((theme) => {
      const r = styles.reference[theme],
        b = styles.body[theme],
        e = emphasis[theme];
      return `${theme === "light" ? "body" : "body.theme-dark"}, .bp-sample.theme-${theme} {
      --bp-original-color: ${e.color || "inherit"};
      --bp-original-weight: ${e.bold ? "bold" : "inherit"};
      --bp-original-bg: ${highlight(e)};
      --bp-original-line: ${e.line ? e.thickness + "px solid " + (e.lineColor || "var(--text-accent)") : "none"};
      --bp-context-opacity: ${e.contextOpacity / 100};
      --bp-ref-color: ${r.color || "var(--text-accent)"};
      --bp-ref-weight: ${r.bold ? "bold" : "inherit"};
      --bp-ref-style: ${r.italic ? "italic" : "inherit"};
      --bp-ref-underline: ${r.underline === "none" ? "none" : "underline " + r.underline};
      --bp-ref-bg: ${highlight(r)};
      --bp-text: ${b.color || "var(--text-normal)"};
      --bp-size: ${b.size ? b.size + "px" : "var(--font-text-size, 16px)"};
      --bp-spacing: ${b.spacing};
      --bp-weight: ${b.bold ? "bold" : "normal"};
      --bp-style: ${b.italic ? "italic" : "normal"};
      --bp-bg: ${highlight(b)};
      --bp-line: ${b.line ? b.thickness + "px solid " + (b.lineColor || "var(--text-accent)") : "none"};
      --bp-number: ${b.numbers ? "inline" : "none"};
      --bp-number-color: ${b.numberColor || "var(--text-accent)"};
      --bp-number-size: ${b.numberSize ? b.numberSize + "px" : "0.78em"};
    }`;
    })
    .join("\n");
}

export function styleSettings(
  root: HTMLElement,
  store: SharedStore,
  group: Group,
) {
  const doc = root.ownerDocument;
  const section = doc.createElement("section");
  root.append(section);
  const reference = group === "reference";
  let theme: Theme = doc.body.classList.contains("theme-dark")
    ? "dark"
    : "light";
  function render(advancedOpen = false) {
    section.replaceChildren();
    new Setting(section)
      .setName(reference ? "经文引用" : "经文正文")
      .setHeading()
      .addButton((btn) =>
        btn.setButtonText("恢复本组默认值").onClick(() => {
          void store.edit(({ styles }) => {
            styles[group] = { light: { ...defaults }, dark: { ...defaults } };
          });
          render(advanced.open);
        }),
      );
    const style = store.value.styles[group][theme];
    const sample = doc.createElement("div");
    sample.className = "bp-sample theme-" + theme;
    const example = doc.createElement(reference ? "span" : "div");
    if (reference) {
      example.className = "bp-ref";
      example.textContent = "【创1:1】";
      sample.append("起初发生了什么？", example);
    } else {
      example.className = "bp-body";
      const verse = doc.createElement("p");
      const number = doc.createElement("span");
      number.textContent = "1:1";
      verse.append(number, "起初，神创造天地。");
      example.append(verse);
      sample.append(example);
    }
    section.append(sample);
    const advanced = doc.createElement("details");
    advanced.open = advancedOpen;
    const summary = doc.createElement("summary");
    summary.textContent = "高级设置";
    advanced.append(summary);
    function change<K extends keyof Style>(key: K, value: Style[K]) {
      const target = theme;
      void store.edit(({ styles }) => {
        styles[group][target][key] = value;
      });
    }
    function toggle(
      key: "bold" | "italic" | "numbers" | "line",
      label: string,
      parent = section,
    ) {
      new Setting(parent)
        .setName(label)
        .addToggle((t) =>
          t.setValue(style[key]).onChange((value) => change(key, value)),
        );
    }
    function color(
      key: "color" | "background" | "numberColor" | "lineColor",
      label: string,
      parent = section,
    ) {
      const fallback =
        key === "background"
          ? "#ffe066"
          : theme === "dark"
            ? "#d1c2ff"
            : "#4357bb";
      const setting = new Setting(parent).setName(label);
      setting.addToggle((t) =>
        t.setValue(!!style[key]).onChange((enabled) => {
          change(key, enabled ? fallback : "");
          render(advanced.open);
        }),
      );
      if (style[key])
        setting.addColorPicker((c) =>
          c.setValue(style[key]).onChange((value) => change(key, value)),
        );
    }
    function slider(
      key: "size" | "spacing" | "opacity" | "thickness" | "numberSize",
      label: string,
      min: number,
      max: number,
      step: number,
      fallback: number,
      parent: HTMLElement = advanced,
    ) {
      new Setting(parent).setName(label).addSlider((s) =>
        s
          .setLimits(min, max, step)
          .setValue(style[key] || (key === "opacity" ? 0 : fallback))
          .setDynamicTooltip()
          .onChange((value) => change(key, value)),
      );
    }
    new Setting(section)
      .setName("编辑配色与排版")
      .setDesc("浅色和深色主题分别保存。")
      .addDropdown((menu) =>
        menu
          .addOption("light", "浅色")
          .addOption("dark", "深色")
          .setValue(theme)
          .onChange((value) => {
            theme = value === "dark" ? "dark" : "light";
            render(advanced.open);
          }),
      );
    color("color", "自定义文字颜色");
    toggle("bold", "粗体");
    toggle("italic", "斜体");
    if (reference) {
      new Setting(section).setName("下划线").addDropdown((menu) =>
        menu
          .addOptions({
            none: "无",
            solid: "实线",
            dashed: "虚线",
            dotted: "点线",
            double: "双线",
            wavy: "波浪线",
          })
          .setValue(style.underline)
          .onChange((value) => change("underline", value)),
      );
    } else {
      slider("size", "字号（px）", 12, 36, 1, 16, section);
      slider("spacing", "行间距", 1, 3, 0.05, 1.85, section);
    }
    color("background", "背景高亮");
    section.append(advanced);
    slider("opacity", "背景不透明度（%）", 0, 100, 1, 30);
    if (!reference) {
      toggle("line", "左侧引用线", advanced);
      color("lineColor", "自定义引用线颜色", advanced);
      slider("thickness", "引用线粗细（px）", 1, 10, 1, 3);
      toggle("numbers", "显示节号", advanced);
      color("numberColor", "自定义节号颜色", advanced);
      slider("numberSize", "节号字号（px）", 9, 30, 1, 13);
    }
  }
  render();
}

export function emphasisSettings(
  root: HTMLElement,
  prefs: ContextOptions,
  save: () => void,
) {
  const doc = root.ownerDocument;
  const section = doc.createElement("section");
  section.className = "bp-emphasis";
  root.append(section);
  let theme: Theme = doc.body.classList.contains("theme-dark")
    ? "dark"
    : "light";
  function render(open = false) {
    section.replaceChildren();
    const style = prefs.emphasis[theme];
    const advanced = doc.createElement("details");
    const summary = doc.createElement("summary");
    summary.textContent = "高级设置";
    advanced.append(summary);
    advanced.open = open;
    new Setting(section)
      .setName("原引用突出显示")
      .setHeading()
      .addButton((b) =>
        b.setButtonText("恢复本组默认值").onClick(() => {
          prefs.emphasis = readContext().emphasis;
          save();
          render(advanced.open);
        }),
      );
    const sample = doc.createElement("div");
    sample.className = "bp-sample theme-" + theme;
    const body = doc.createElement("div");
    body.className = "bp-body bp-extended";
    for (const [i, text] of [
      "神说：要有光，就有了光。",
      "神看光是好的，就把光暗分开了。",
    ].entries()) {
      const p = doc.createElement("p");
      if (i === 0) p.className = "bp-original";
      const number = doc.createElement("span");
      number.textContent = "1:" + (i + 3);
      p.append(number, text);
      body.append(p);
    }
    sample.append(body);
    section.append(sample);
    new Setting(section)
      .setName("编辑突出配色")
      .setDesc("只在有上下文时生效，保存在本设备的当前笔记库。")
      .addDropdown((m) =>
        m
          .addOptions({ light: "浅色", dark: "深色" })
          .setValue(theme)
          .onChange((v) => {
            theme = v === "dark" ? "dark" : "light";
            render(advanced.open);
          }),
      );
    function change<K extends keyof Emphasis>(key: K, value: Emphasis[K]) {
      style[key] = value;
      save();
    }
    function color(
      key: "color" | "background" | "lineColor",
      name: string,
      parent = section,
    ) {
      const field = new Setting(parent).setName(name);
      field.addToggle((t) =>
        t.setValue(!!style[key]).onChange((v) => {
          const fallback =
            key === "background"
              ? "#ffe066"
              : theme === "dark"
                ? "#d1c2ff"
                : "#4357bb";
          change(key, v ? fallback : "");
          render(advanced.open);
        }),
      );
      if (style[key])
        field.addColorPicker((c) =>
          c.setValue(style[key]).onChange((v) => change(key, v)),
        );
    }
    function slider(
      key: "contextOpacity" | "thickness" | "opacity",
      name: string,
      min: number,
      max: number,
    ) {
      new Setting(advanced).setName(name).addSlider((s) =>
        s
          .setLimits(min, max, 1)
          .setValue(style[key])
          .setDynamicTooltip()
          .onChange((v) => change(key, v)),
      );
    }
    color("color", "自定义文字颜色");
    new Setting(section)
      .setName("粗体")
      .addToggle((t) =>
        t.setValue(style.bold).onChange((v) => change("bold", v)),
      );
    color("background", "背景高亮");
    new Setting(section)
      .setName("左侧突出线")
      .addToggle((t) =>
        t.setValue(style.line).onChange((v) => change("line", v)),
      );
    section.append(advanced);
    slider("opacity", "背景不透明度（%）", 0, 100);
    color("lineColor", "自定义突出线颜色", advanced);
    slider("thickness", "突出线粗细（px）", 1, 10);
    slider("contextOpacity", "上下文不透明度（%）", 10, 100);
  }
  render();
}
