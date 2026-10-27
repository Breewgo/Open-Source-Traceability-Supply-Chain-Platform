import { CameraView, useCameraPermissions } from "expo-camera";

type ExpoQRScannerProps = {
    onScan: (value: string) => void;
};

export default function ExpoQRScanner({ onScan }: ExpoQRScannerProps) {
    const [permission, requestPermission] = useCameraPermissions();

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
                <p className="text-center text-xs font-normal text-gray-300">
                    {permission.canAskAgain
                        ? "Allow camera access to scan bin QR codes."
                        : "Enable camera access in your browser settings, then reload."}
                </p>

                {permission.canAskAgain && (
                    <button
                        type="button"
                        onClick={async () => {
                            await requestPermission();
                        }}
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