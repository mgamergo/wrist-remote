export type SettingsWriter = {
  setItem(key: string, value: string): void;
};

export function saveEditedToken(settings: SettingsWriter, value: unknown): void {
  settings.setItem("token", String(value || "").trim());
}
