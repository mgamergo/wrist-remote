/** One line of `zpr-helper doctor` output. Doctor checks must be read-only. */
export type DoctorCheck = {
  name: string;
  ok: boolean;
  detail: string;
};
