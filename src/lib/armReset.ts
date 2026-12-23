import type { ArmSide } from "./api/routes";

export type ResetRequest = {
  confirmed: true;
  power_off_confirmed: true;
};

export function validResetRequest(input: unknown): input is ResetRequest {
  return (
    !!input &&
    typeof input === "object" &&
    !Array.isArray(input) &&
    Object.keys(input).length === 2 &&
    "confirmed" in input &&
    input.confirmed === true &&
    "power_off_confirmed" in input &&
    input.power_off_confirmed === true
  );
}

export function validResetReply(reply: unknown, side: ArmSide) {
  return (
    !!reply &&
    typeof reply === "object" &&
    "side" in reply &&
    reply.side === side &&
    "reset_sent" in reply &&
    reply.reset_sent === true
  );
}
