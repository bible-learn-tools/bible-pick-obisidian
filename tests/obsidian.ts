import { StateField } from "@codemirror/state";
export const fakeEditor = {};
export const editorLivePreviewField = StateField.define({
  create: () => true,
  update: (v) => v,
});
export const editorInfoField = StateField.define({
  create: () => ({ editor: fakeEditor }),
  update: (v) => v,
});
