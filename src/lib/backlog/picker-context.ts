import { PICK_INTENTS, type PickDevice, type PickIntent, type SessionMinutes } from "./play-suggestions";

export type PickerView = { device: PickDevice; minutes: SessionMinutes; intent: PickIntent; seed: number; offset: number; scope: string };

function validChoices(value: unknown): value is Pick<PickerView, "device" | "minutes"> {
  return !!value && typeof value === "object" && "device" in value && "minutes" in value &&
    (value.device === "pc" || value.device === "deck" || value.device === "mac") &&
    (value.minutes === null || (typeof value.minutes === "number" && [15, 30, 60, 120].includes(value.minutes)));
}

// Only explicit device and time choices persist across browser sessions. Search
// context, intent, shuffle order and the page stay in the current tab. Never persist a pending action.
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
    if (page && PICK_INTENTS.includes(page.intent) && Number.isInteger(page.seed) &&
        page.seed >= 0 && page.seed <= 0xffffffff) {
      const samePage = page.scope === scope && page.device === view.device && page.minutes === view.minutes;
      const offset = samePage && Number.isSafeInteger(page.offset) && page.offset >= 0 ? page.offset : 0;
      return { ...view, intent: page.intent, seed: page.seed, offset };
    }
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
