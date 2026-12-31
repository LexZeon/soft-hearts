// L-04 (docs/claude/2026-11-27-l04-save-settings.md): how a settings save reads the form a window or the internal channel sends.
// A real settings window always sends the whole form (its keys as the redacted KEY_SENTINEL, as typed, or "" from 「清除已存 Key」), and
// for such a form this gives exactly what validateSettings gives. It only changes what a value that is not valid means:
// - a key field that is not a string (missing, a number, an object, null) means "not sent": the stored key stays (it becomes
//   KEY_SENTINEL, which the save steps resolve to the stored key under the usual rules). Only an explicit "" clears a key;
// - a top-level section or switch that is missing or of the wrong type means "not sent": the stored one stays, like the neighbouring
//   handlers' "do not change, answer with the current state" (I-209). voiceInput and tts already kept the stored section when absent.
// Only the save path reads this. SettingsStore.load and the validators the voice runtime shares (validateVoiceInput, validateTtsConfig)
// keep their own behaviour: a missing key there must stay "" so the redacted value is never sent to a service.
// c638-7: a sender that says which settings it made its form from (`seen`) changes only what it changed; everything else keeps the latest value,
// whichever window, tray item, chat command or channel call wrote it meanwhile (shared/settings/merge-changes.ts). No field is listed for this.
import { APPEARANCE_PREFERENCES, type AppSettings } from "../../shared/foundation/settings";
import { crisisRegionPreference } from "../../shared/safety";
import { mergeChanges } from "../../shared/settings/merge-changes";
import { callHangUpValues } from "../../shared/foundation/call-hang-up";
import { savedHeadRhythm } from "../foundation/head-rhythm";
import { KEY_SENTINEL } from "./key-sentinel";
import { publicSettings } from "./public-settings";
import { validateSettings } from "./validation";

type Form = Record<string, unknown>;
const isObject = (value: unknown): value is Form => !!value && typeof value === "object" && !Array.isArray(value);
/** The sections every form carries (shared/foundation/defaults.ts): one that is not an object keeps the stored one. */
const SECTIONS = ["camera", "provider", "pet", "voice", "agent"] as const; // no-pet-ok: the settings field is named pet
/** The sections validateSettings already reads from the stored settings when absent: one that is not an object is treated as absent. */
const KEYED_SECTIONS = ["voiceInput", "tts"] as const;
/** The key fields of each keyed section. */
const KEY_FIELDS: Record<(typeof KEYED_SECTIONS)[number], readonly string[]> = { voiceInput: ["apiKey"], tts: ["apiKey", "fishApiKey"] };
/** Top-level values every form carries, and what a valid one is. */
const SWITCHES: Record<string, (value: unknown) => boolean> = {
  innerLoop: value => typeof value === "boolean",
  selfLook: value => typeof value === "boolean",
  smileEyesOnReturn: value => typeof value === "boolean", // T-956: a window that does not send it keeps the stored choice
  easyStand: value => typeof value === "boolean", // I-292: a window that does not send it keeps the stored choice
  groundShadow: value => typeof value === "boolean", // 「脚下的影子」: the same
  deleteShotsOnShareOff: value => typeof value === "boolean", // 「马上删截图」: the same
  waitForAnswer: value => typeof value === "boolean", // I-304: a window that does not send it keeps the stored choice
  experienceJournal: value => typeof value === "boolean",
  callHangUpMin: value => typeof value === "number" && callHangUpValues().includes(value), // I-298: a window that does not send it, or sends nonsense, keeps the stored choice
  callEarlyThink: value => typeof value === "boolean", // I-257: a window that does not send it keeps the stored choice
  proactiveTalk: value => value === "normal" || value === "less" || value === "more",
  persona: value => typeof value === "string",
  appearance: value => (APPEARANCE_PREFERENCES as readonly unknown[]).includes(value), // c638-14
  crisisRegion: value => value === "auto" || crisisRegionPreference(value) !== "auto", // c638-14: a window that wants 自动 sends "auto"
};

/** The form with every value that is not valid replaced by "not sent" (see the head of this file). The value given is not changed. */
export function settingsSaveForm(value: unknown, current: AppSettings): unknown {
  if (!isObject(value)) return Array.isArray(value) ? null : value; // validateSettings refuses it, as before (an array now too)
  const form: Form = { ...value };
  const stored = current as unknown as Form;
  for (const section of SECTIONS) if (!isObject(form[section])) form[section] = structuredClone(stored[section]);
  for (const section of KEYED_SECTIONS) {
    if (!isObject(form[section])) { delete form[section]; continue; }
    const copy: Form = { ...(form[section] as Form) };
    for (const field of KEY_FIELDS[section]) if (typeof copy[field] !== "string") copy[field] = KEY_SENTINEL;
    form[section] = copy;
  }
  for (const [field, valid] of Object.entries(SWITCHES)) if (!valid(form[field])) form[field] = stored[field];
  form.headRhythm = savedHeadRhythm(form.headRhythm, current); // I-269: the default a window was shown stays "not chosen"
  return form;
}

/**
 * What the saveSettings handler and SettingsStore.save read a form with (validateSettings itself stays the load path's reader).
 * `seen`: the public settings the sender had when it made the form; absent (an older sender): the whole form counts, as before.
 */
export function validateSettingsSave(value: unknown, current: AppSettings, seen?: unknown): AppSettings {
  const form = isObject(value) && isObject(seen) ? mergeChanges<unknown>(seen, value, publicSettings(current)) : value;
  return validateSettings(settingsSaveForm(form, current), current);
}
