import type { ArmSide } from "./api/routes";

export type InitializeRequest = {
  confirmed: true;
  enable_hold_confirmed: true;
};

export function validInitializeRequest(
  input: unknown,
): input is InitializeRequest {
  return (
    !!input &&
    typeof input === "object" &&
    !Array.isArray(input) &&
    Object.keys(input).length === 2 &&
    "confirmed" in input &&
    input.confirmed === true &&
    "enable_hold_confirmed" in input &&
    input.enable_hold_confirmed === true
  );
}

export function validInitializeReply(reply: unknown, side: ArmSide) {
  return (
    !!reply &&
    typeof reply === "object" &&
    "side" in reply &&
    reply.side === side &&
    "initialized" in reply &&
    reply.initialized === true &&
    "control_mode" in reply &&
    reply.control_mode === "CAN_CTRL" &&
    "mode_feedback" in reply &&
    (reply.mode_feedback === "MOVE_MIT" ||
      (side === "left" && reply.mode_feedback === "MOVE_J"))
  );
}
