/// <reference types="@zeppos/device-types" />

interface URL {
  href: string;
}

type ZeppRenderFunc = unknown;

interface ZeppSettingsStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  clear(): void;
  toObject(): Record<string, string>;
}

interface AppSettingsPageOptions {
  state?: Record<string, unknown>;
  build: (props: { settingsStorage: ZeppSettingsStorage }) => ZeppRenderFunc;
}

declare function AppSideService(option: unknown): void;
declare function AppSettingsPage(option: AppSettingsPageOptions): void;

declare function Section(
  props?: Record<string, unknown>,
  children?: ZeppRenderFunc | ZeppRenderFunc[]
): ZeppRenderFunc;
declare function Text(props: { text: string }): ZeppRenderFunc;
declare function TextInput(props: {
  label: string;
  value?: string;
  placeholder?: string;
  type?: string;
  onChange?: (value: string) => void;
}): ZeppRenderFunc;

interface ZeppGlobalFetchRequest {
  url: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  timeout?: number;
}

interface ZeppGlobalFetchResponse {
  status: number;
  statusText: string;
  headers: Record<string, string>;
  body: unknown;
}

declare function fetch(input: string | ZeppGlobalFetchRequest): Promise<ZeppGlobalFetchResponse>;

declare module "@zos/ui" {
  const inputType: {
    EMOJI: number;
    NUM: number;
    CHAR: number;
    VOICE: number;
  };
  function createKeyboard(options: {
    inputType?: number;
    text?: string;
    onComplete: (ele: unknown, result: { data: string }) => void;
    onCancel?: (ele: unknown, result: { data: string }) => void;
  }): void;
  function deleteKeyboard(): void;
  const keyboard: { checkVoiceInputAvailable: () => boolean } | undefined;
}
