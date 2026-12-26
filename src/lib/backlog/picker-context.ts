import type { PickDevice, SessionMinutes } from "./play-suggestions";

export type PickerView = { device: PickDevice; minutes: SessionMinutes; offset: number; scope: string };

function validChoices(value: unknown): value is Pick<PickerView, "device" | "minutes"> {
  return !!value && typeof value === "object" && "device" in value && "minutes" in value &&
    (value.device === "pc" || value.device === "deck" || value.device === "mac") &&
    (value.minutes === null || (typeof value.minutes === "number" && [15, 30, 60, 120].includes(value.minutes)));
}

// Only explicit device and time choices persist across browser sessions. Search
// context and the page stay in the current tab. Never persist a pending action.
export function readPicker(key: string, scope: string, fallback: PickerView): PickerView {
  let choices = fallback;
  try {
    const saved = JSON.parse(window.localStorage.getItem(key) ?? "null");
    if (validChoices(saved)) choices = { ...choices, device: saved.device, minutes: saved.minutes };
  } catch { /* Use in-memory choices. */ }
  const sameView = fallback.scope === scope && fallback.minutes === choices.minutes && fallback.device === choices.device;
  const view = { ...choices, scope, offset: sameView ? fallback.offset : 0 };
  try {
    const page = JSON.parse(window.sessionStorage.getItem(key) ?? "null");
    if (page?.scope === scope && Number.isSafeInteger(page.offset) && page.offset >= 0 &&
        page.device === view.device && page.minutes === view.minutes) return { ...view, offset: page.offset };
  } catch { /* Browsing works without storage. */ }
  return view;
}

export function rememberPicker(key: string, view: PickerView, preferenceChanged = false) {
  if (preferenceChanged) {
    const { device, minutes } = view;
    try { window.localStorage.setItem(key, JSON.stringify({ device, minutes })); } catch { /* Optional. */ }
  }
  try { window.sessionStorage.setItem(key, JSON.stringify(view)); } catch { /* Optional. */ }
}
