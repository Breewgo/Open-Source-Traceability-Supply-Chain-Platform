/** @jest-environment jsdom */
import { act, fireEvent, render, screen } from "@testing-library/react";
import ExpoQRScanner from "@/components/ExpoQRScanner";
import { CameraView, useCameraPermissions } from "expo-camera";

jest.mock("expo-camera", () => ({ CameraView: jest.fn(() => <div>Camera preview</div>), useCameraPermissions: jest.fn() }));
const permissions = jest.mocked(useCameraPermissions);
const camera = jest.mocked(CameraView);
const ask = jest.fn();
beforeEach(() => {
  jest.clearAllMocks();
  permissions.mockReturnValue([{ granted: true, canAskAgain: true } as never, ask, jest.fn()]);
});

it("uses the current callback, ignores paused scans and releases callbacks on unmount", () => {
  const first = jest.fn();
  const next = jest.fn();
  const { rerender, unmount } = render(<ExpoQRScanner onScan={first} />);
  const callback = camera.mock.calls[0][0].onBarcodeScanned!;
  act(() => callback({ data: "first" } as never));
  expect(first).toHaveBeenCalledWith("first");
  rerender(<ExpoQRScanner onScan={next} />);
  act(() => callback({ data: "next" } as never));
  expect(next).toHaveBeenCalledWith("next");
  rerender(<ExpoQRScanner onScan={next} enabled={false} />);
  act(() => callback({ data: "paused" } as never));
  expect(next).toHaveBeenCalledTimes(1);
  expect(screen.getByText("Scanner paused.")).toBeTruthy();
  unmount();
  act(() => callback({ data: "late" } as never));
  expect(next).toHaveBeenCalledTimes(1);
});

it("shows permission states and recovers rejected permission requests", async () => {
  permissions.mockReturnValue([null, ask, jest.fn()]);
  const { rerender } = render(<ExpoQRScanner onScan={jest.fn()} />);
  expect(screen.getByText("Checking camera permission…")).toBeTruthy();
  permissions.mockReturnValue([{ granted: false, canAskAgain: true } as never, ask, jest.fn()]);
  rerender(<ExpoQRScanner onScan={jest.fn()} />);
  ask.mockRejectedValueOnce(new Error("Permission request failed"));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Allow camera access" })));
  expect(screen.getByRole("alert").textContent).toBe("Permission request failed");
  fireEvent.click(screen.getByRole("button", { name: "Retry camera" }));
  expect(screen.getByRole("button", { name: "Allow camera access" })).toBeTruthy();
  permissions.mockReturnValue([{ granted: false, canAskAgain: false } as never, ask, jest.fn()]);
  rerender(<ExpoQRScanner onScan={jest.fn()} />);
  expect(screen.getByText(/Enable camera access in your browser settings/)).toBeTruthy();
});

it("reports camera startup failures and remounts the camera on retry", () => {
  render(<ExpoQRScanner onScan={jest.fn()} />);
  act(() => camera.mock.calls[0][0].onMountError!({ message: "Camera unavailable" }));
  expect(screen.getByRole("alert").textContent).toBe("Camera unavailable");
  fireEvent.click(screen.getByRole("button", { name: "Retry camera" }));
  expect(screen.getByText("Camera preview")).toBeTruthy();
});
