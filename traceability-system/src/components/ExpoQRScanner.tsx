import { useState } from "react";
import { CameraView, useCameraPermissions } from "expo-camera";

type ExpoQRScannerProps = {
    onScan: (value: string) => void;
};

export default function ExpoQRScanner({ onScan }: ExpoQRScannerProps) {
    const [permission, requestPermission] = useCameraPermissions();

    const [errorMessage, setErrorMessage] = useState("");

    const handleRequestPermission = async () => {
        setErrorMessage("");

        try {
            const result = await requestPermission();

            if (!result.granted) {
                setErrorMessage(
                    result.canAskAgain
                        ? "Allow camera access to scan QR codes."
                        : "Camera access is blocked. Please enable camera permissions in your browser or device settings."
                );
            }
        } catch (error) {
            console.error("Camera permission error:", error);

            setErrorMessage("We couldn't request camera access. Please check your browser permissions and try again.");
        }
    };

    if (!permission) {
        return (
            <div className="flex h-full items-center justify-center p-4">
                <p className="text-center text-xs font-normal text-gray-300">
                    Checking camera permission...
                </p>
            </div>
        );
    }

    if (!permission.granted) {
        return (
            <div className="flex h-full flex-col justify-center gap-3 p-4">
                <div className="text-center">
                    <p className="font-semibold text-white">
                        Camera access unavailable
                    </p>

                    <p className="mt-2 text-xs text-gray-300">
                        {errorMessage ||
                            "Camera Access is needed to scan QR codes."}
                    </p>
                </div>

                {!permission.canAskAgain && (
                    <div className="rounded-lg bg-gray-800 p-3">
                        <p className="text-sm font-semibold text-white">
                            Please check your settings.
                        </p>
                    </div>
                )}

                {permission.canAskAgain && (
                    <button
                        type="button"
                        onClick={handleRequestPermission}
                        className="rounded-lg bg-tertiary px-3 py-2 text-sm font-semibold text-gray-900"
                    >
                        Allow camera access
                    </button>
                )}
            </div>
        );
    }

    return (
        <div className="relative h-full w-full">
            <CameraView
                style={{ width: "100%", height: "100%" }}
                facing="back"
                barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
                onBarcodeScanned={({ data }) => onScan(data)}
            />

            <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-6 inset-y-2 rounded-sm border-4 border-white"
            />

            <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-8 top-1/2 h-0.5 rounded-full bg-emerald-300 shadow-[0_0_8px_rgba(107,232,166,0.8)]"
            />
        </div>
    );
}