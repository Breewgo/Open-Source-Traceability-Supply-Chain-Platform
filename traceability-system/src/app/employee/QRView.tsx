import dynamic from "next/dynamic";
import { useCallback, useState } from "react";
import Button from '../../components/ButtonMobile';

const ExpoQRScanner = dynamic(
    () => import("../../components/ExpoQRScanner"),
    { ssr: false },
);

export default function QRViewPage() {
    const [scannedBins, setScannedBins] = useState<string[]>([]);
    const [lastScannedBin, setLastScannedBin] = useState<string | null>(null);

    const handleScan = useCallback((value: string) => {
        const binId = value.trim();

        if (!binId) return;

        setLastScannedBin(binId);

        setScannedBins((current) =>
            current.includes(binId)
                ? current
                : [...current, binId],
        );
    }, []);

    return (
        <section className={`flex flex-col gap-4`}>
            <div className={`flex flex-col gap-1`}>
                <p className ={`text-xs font-medium text-gray-600`}>
                    Employee / QR
                </p>
                <h1 className={`text-2xl font-bold text-gray-900`}>
                    QR scanning
                </h1>
            </div>
            {/* TODO: Harvesting selector, we need a dropdown of all available options (I.E. harvesting, trucks, etc.) from backend but for now I will leave it as Harvesting default*/}

            <div className={`flex items-center gap-2.5`}>
                <div className={`inline-flex items-center gap-1.5 rounded gap-1.5 rounded-lg bg-tertiary px-3 py-2 outline-1 outline-gray-300`}>
                    <span className="size-2 rounded-sm bg-emerald-700"/>
                    <span className={`text-sm font-semibold text-gray-900`}>
                        Harvesting
                    </span>
                    <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth={2}
                        aria-hidden="true"
                        className="size-4 text-gray-700"
                    >
                        <path d="m6 9 6 6 6-6" />
                    </svg>
                </div>

                <p className="text-sm font-normal text-gray-600">
                    Expecting bin scan
                </p>
            </div>

            <figure className="flex flex-col items-center gap-3.5 overflow-hidden rounded-xl bg-gray-900 pt-6 pb-5">
                <div className="h-52 w-60 overflow-hidden rounded-[10px] bg-neutral-800">
                    <ExpoQRScanner onScan={handleScan} />
                </div>

                <figcaption
                    aria-live="polite"
                    className="max-w-full px-4 text-center text-xs font-normal break-words text-gray-300"
                >
                    {lastScannedBin
                        ? `QR code detected · Bin ${lastScannedBin}`
                        : "Point the camera at a bin QR code"}
                </figcaption>
            </figure>

            <div className="flex items-center justify-center gap-2">
                <p className="text-xl font-bold text-gray-900">
                    {scannedBins.length}{" "}
                    {scannedBins.length === 1 ? "Bin" : "Bins"}
                </p>

                <span className="rounded-full bg-green-100 px-2.5 py-1 text-xs font-semibold text-green-900">
                    Scanned
                </span>
            </div>

            {/*TODO: Create submission event to make button actually send information to backend.*/}
            <Button> Proceed </Button>
            <Button variant={`secondary`}>
                Enter bin ID manually
            </Button>
        </section>
    );
}