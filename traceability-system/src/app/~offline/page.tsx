import type { Metadata } from "next";

export const metadata: Metadata = {
    title: "Offline | Fruit Traceability",
    description: "You are currently offline.",
};

export default function OfflinePage() {
    return (
        <main className="flex min-h-screen flex-col items-center justify-center bg-gray-50 px-6 text-center">
            <h1 className="mb-3 text-3x1 font-bold text-gray-900">
                You are currently offline.
            </h1>

            <p className="max-w-md text-gray-600">
                Your internet connection is unavailable.
                Please reconnect to continue accessing online
                features of the Traceability application.
            </p>

            <p className="mt-6 text-sm text-gray-500">
                Do not worry, your previously saved scans
                remain stored on your device.
            </p>
        </main>
    );
}