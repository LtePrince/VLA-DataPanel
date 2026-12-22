export const sources = ["ETHERNET_CONTROL_MODE", "CAN_CTRL"] as const;
export const motions = ["MOVE_J", "MOVE_MIT"] as const;
export type Mode = {
  control_mode: (typeof sources)[number];
  mode_feedback: (typeof motions)[number];
};
export type ModeRequest = Mode & {
  expected_control_mode: Mode["control_mode"];
  expected_mode_feedback: Mode["mode_feedback"];
  speed_percent: number;
  confirmed: true;
};

export function validModeRequest(input: unknown): input is ModeRequest {
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input) ||
    Object.keys(input).length !== 6
  )
    return false;
  const body = input as ModeRequest;
  return (
    body.confirmed === true &&
    sources.includes(body.control_mode) &&
    sources.includes(body.expected_control_mode) &&
    motions.includes(body.mode_feedback) &&
    motions.includes(body.expected_mode_feedback) &&
    (body.control_mode !== body.expected_control_mode ||
      body.mode_feedback !== body.expected_mode_feedback) &&
    Number.isInteger(body.speed_percent) &&
    body.speed_percent >= 1 &&
    body.speed_percent <= 100
  );
}
