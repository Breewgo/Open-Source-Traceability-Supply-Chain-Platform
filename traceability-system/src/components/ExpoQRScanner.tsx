"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CameraView, useCameraPermissions } from "expo-camera";
import Button from "@/components/ButtonMobile";

type Props = { onScan: (value: string) => void; enabled?: boolean };

export default function ExpoQRScanner({ onScan, enabled = true }: Props) {
    const [permission, requestPermission] = useCameraPermissions();
    const [error, setError] = useState("");
    const [revision, setRevision] = useState(0);
    const callback = useRef({ active: false, enabled, onScan });
    useEffect(() => {
        const current = callback.current;
        current.active = true;
        return () => { current.active = false; };
    }, []);
    useEffect(() => { callback.current.onScan = onScan; callback.current.enabled = enabled; }, [onScan, enabled]);
    const detected = useCallback(({ data }: { data: string }) => {
        const current = callback.current;
        if (current.active && current.enabled) current.onScan(data);
    }, []);

    async function allowCamera() {
        setError("");
        try { await requestPermission(); }
        catch (cause) {
            // Keep the permission action available for a user-initiated retry.
            setError(cause instanceof Error ? cause.message : String(cause));
        }
    }

    if (!enabled) return <p className="p-4 text-center text-xs font-normal text-gray-300">Scanner paused.</p>;
    if (error) return <div className="flex h-full flex-col justify-center gap-3 p-4">
        <p role="alert" className="text-center text-xs font-normal text-gray-200">{error}</p>
        <Button size="sm" variant="secondary" onClick={() => { setError(""); setRevision((value) => value + 1); }}>Retry camera</Button>
    </div>;
    if (!permission) return <div className="flex h-full items-center justify-center p-4">
        <p className="text-center text-xs font-normal text-gray-300">Checking camera permission…</p>
    </div>;
    if (!permission.granted) return <div className="flex h-full flex-col justify-center gap-3 p-4">
        <div className="text-center">
            <p className="font-semibold text-white">Camera access unavailable</p>
            <p className="mt-2 text-xs text-gray-300">
                {permission.canAskAgain ? "Allow camera access to scan item QR codes." : "Camera access is blocked."}
            </p>
        </div>
        {permission.canAskAgain
            ? <Button size="sm" variant="secondary" onClick={allowCamera}>Allow camera access</Button>
            : <p className="rounded-lg bg-gray-800 p-3 text-sm text-white">Enable camera access in your browser settings, then reload.</p>}
    </div>;
    return <div className="relative h-full w-full">
        <CameraView key={revision} style={{ width: "100%", height: "100%" }} facing="back"
            barcodeScannerSettings={{ barcodeTypes: ["qr"] }} onBarcodeScanned={detected}
            onMountError={({ message }) => setError(message)} />
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-6 inset-y-2 rounded-sm border-4 border-white" />
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-8 top-1/2 h-0.5 rounded-full bg-emerald-300 shadow-[0_0_8px_rgba(107,232,166,0.8)]" />
    </div>;
}
