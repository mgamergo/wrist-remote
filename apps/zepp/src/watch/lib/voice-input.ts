export function shouldTryVoiceInput(
  checkVoiceInputAvailable?: (() => boolean) | undefined
): boolean {
  if (checkVoiceInputAvailable === undefined) return true;
  try {
    return checkVoiceInputAvailable() !== false;
  } catch {
    return true;
  }
}
