import { DisplaySettings } from "@/components/settings/DisplaySettings";
import { GripperCalibration } from "@/components/settings/GripperCalibration";

export const metadata = { title: "设置" };

export default function SettingsPage() {
  return (
    <>
      <DisplaySettings />
      <GripperCalibration />
    </>
  );
}
