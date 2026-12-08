"use client";

import { useEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Button, ErrorText, Muted } from "@/components/ui";
import ProductionStageManager from "@/components/ProductionStageManager";
import {
    getProductionStatus,
    type ProductionStatus,
} from "@/lib/production";

type LoadedStatus = {
    client: SupabaseClient;
    revision: number;
    status: ProductionStatus | null;
    error: string;
};

// Formating for time
function formatDuration(hours: number | null): string {
    if (hours === null) return "-";

    const days = Math.floor(hours / 24);
    const remainingHours = Math.floor(hours % 24);

    if (days > 0) {
        return `${days}d ${remainingHours}h`;
    }

    return `${Math.floor(hours)}h`;
}

// Error handling
function getErrorMessage(cause: unknown): string {
    if (cause instanceof Error) {
        return cause.message;
    }

    if (typeof cause === "object" && cause !== null) {
        const error = cause as {
            message?: string;
            details?: string;
            hint?: string;
            code?: string;
        };

        return [
            error.message,
            error.details,
            error.hint,
            error.code ? `Error code: ${error.code}` : null,
        ]
            .filter(Boolean)
            .join(" — ") || JSON.stringify(cause);
    }
    
    return String(cause);
}

export default function ProductionPipelineScreen({ client, onBack }: { client: SupabaseClient; onBack?: () => void }) {
    const [loaded, setLoaded] = useState<LoadedStatus | null>(null);
    const [revision, setRevision] = useState(0);
    const [selectedStage, setSelectedStage] = useState<string>("all");
    const [showStageManager, setShowStageManager] = useState(false);

    const lifecycle = useRef(0);

    useEffect(() => {
        const current = ++lifecycle.current;

        getProductionStatus(client).then(
            (status) => {
                if (current === lifecycle.current) {
                    setLoaded({
                        client,
                        revision,
                        status,
                        error: "",
                    });
                }
            },
            (cause) => {
                if (current === lifecycle.current) {
                    setLoaded({
                        client,
                        revision,
                        status: null,
                        error: getErrorMessage(cause),
                    });
                }
            },
        );

        return () => {
            lifecycle.current = current + 1;
        };
    }, [client, revision]);

    const current =
        loaded?.client === client && loaded.revision === revision
            ? loaded
            : null;

    const status = current?.status ?? null;

    const overdueItems = status?.items.filter(
        (item) => item.overdue,
    ) ?? [];

    const filteredOverdue = overdueItems.filter(
        (item) =>
            selectedStage === "all" ||
            item.stage_id === selectedStage,
    );

    function refresh() {
        setRevision((value) => value + 1);
    }

    function selectStage(stageId: string) {
        setSelectedStage((current) =>
            current === stageId ? "all" : stageId,
        );
    }

    return (
        <main className="flex min-w-0 flex-col gap-6 p-4 text-gray-900 md:p-6">
            <header className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h1 className="text-3xl font-bold">
                        Production Status
                    </h1>
                    <Muted className="mt-1">
                        Monitor items throughout your production pipeline.
                    </Muted>
                </div>

                <div className="flex gap-2">
                    <Button variant="secondary" onClick={() => setShowStageManager(true)}>
                        Manage Production Stages
                    </Button>

                    <Button variant="secondary" onClick={refresh}>
                        Refresh
                    </Button>

                    {onBack && (
                        <Button variant="secondary" onClick={onBack}>
                            Back
                        </Button>
                    )}
                </div>
            </header>

            {!current && (
                <Muted>Loading production status...</Muted>
            )}

            <ErrorText>{current?.error}</ErrorText>

            {current?.error && (
                <Button variant="secondary" onClick={refresh}>
                    Retry
                </Button>
            )}

            {status && (
                <>
                    <section aria-label="Production overview" className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                        <div className="rounded-xl border border-gray-200 bg-white p-5">
                            <p className="text-sm text-gray-500">
                                Total registered items
                            </p>
                            <p className="mt-2 text-3xl font-bold">
                                {status.total_count}
                            </p>
                        </div>

                        <div className="rounded-xl border border-gray-200 bg-white p-5">
                            <p className="text-sm text-gray-500">
                                Items in production
                            </p>
                            <p className="mt-2 text-3xl font-bold text-blue-700">
                                {status.total_count - status.unassigned_count}
                            </p>
                        </div>

                        <div className="rounded-xl border border-red-200 bg-red-50 p-5">
                            <p className="text-sm text-red-700">
                                Overdue items
                            </p>
                            <p className="mt-2 text-3xl font-bold text-red-700">
                                {status.overdue_count}
                            </p>
                        </div>
                    </section>

                    <section>
                        <div className="mb-3">
                            <h2 className="text-xl font-bold">
                                Production Pipeline
                            </h2>
                            <Muted>
                                Current item counts for each stage.
                            </Muted>
                        </div>

                        {status.stages.length === 0 ? (
                            <div className="rounded-xl border border-dashed border-gray-300 p-6">
                                <Muted>
                                    No production stages have been configured yet.
                                </Muted>
                            </div>
                        ) : (
                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                                {status.stages.map((stage, index) => (
                                    <button
                                        key={stage.id}
                                        type="button"
                                        onClick={() => selectStage(stage.id)}
                                        aria-pressed={selectedStage === stage.id}
                                        className={`rounded-xl border bg-white p-5 text-left transition hover:border-green-500 ${
                                            selectedStage === stage.id
                                                ? "border-green-600 ring-2 ring-green-100"
                                                : "border-gray-200"
                                        }`}>
                                            <div className="flex items-center justify-between gap-2">
                                                <span className="text-sm font-semibold text-gray-500">
                                                    Stage {index + 1}
                                                </span>

                                                {stage.overdue_count > 0 && (
                                                    <span className="rounded-full bg-red-100 px-2 py-1 text-xs font-semibold text-red-700">
                                                        {stage.overdue_count} overdue
                                                    </span>
                                                )}
                                            </div>
                                            
                                            <h3 className="mt-3 text-lg font-bold">
                                                {stage.name}
                                            </h3>

                                            <p className="mt-2 text-3xl font-bold">
                                                {stage.item_count}
                                            </p>

                                            <p className="mt-1 text-sm text-gray-500">
                                                {stage.item_count === 1 ? "item" : "items"}
                                            </p>

                                            <div className="mt-4 border-t border-gray-100 pt-3">
                                                <p className="text-xs text-gray-500">
                                                    Expected completion time
                                                </p>
                                                <p className="text-sm font-medium">
                                                    {stage.max_duration_hours === null
                                                        ? "No time limit"
                                                        : formatDuration(stage.max_duration_hours)}
                                                </p>
                                            </div>
                                        </button>
                                ))}
                            </div>
                        )}

                        {status.unassigned_count > 0 && (
                            <p className="mt-3 text-sm text-gray-500">
                                {status.unassigned_count} item(s) have not entered a production stage yet.
                            </p>
                        )}
                    </section>

                    <section>
                        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                            <div>
                                <h2 className="text-xl font-bold">
                                    Overdue Items
                                </h2>
                                <Muted>
                                    Items exceeding their stage duration.
                                </Muted>
                            </div>

                            <Button variant="secondary" onClick={() => setSelectedStage("all")}>
                                Show all stages
                            </Button>
                        </div>

                        {selectedStage !== "all" && (
                            <p className="mb-3 text-sm text-gray-600">
                                Filtering by: {
                                    status.stages.find(
                                        (s) => s.id === selectedStage,
                                    )?.name
                                }
                            </p>
                        )}

                        {filteredOverdue.length === 0 ? (
                            <div className="rounded-xl border border-gray-200 bg-white p-6">
                                <p className="font-medium text-green-700">
                                    No overdue items!
                                </p>
                                <Muted>
                                    There are currently no items exceeding their stage duration.
                                </Muted>
                            </div>
                        ) : (
                            <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white">
                                <table className="w-full text-left text-sm">
                                    <thead className="bg-gray-50 text-gray-600">
                                        <tr>
                                            <th className="px-4 py-3 font-semibold">
                                                Item ID
                                            </th>
                                            <th className="px-4 py-3 font-semibold">
                                                Item Type
                                            </th>
                                            <th className="px-4 py-3 font-semibold">
                                                Current Stage
                                            </th>
                                            <th className="px-4 py-3 font-semibold">
                                                Time in Stage
                                            </th>
                                            <th className="px-4 py-3 font-semibold">
                                                Time Limit
                                            </th>
                                            <th className="px-4 py-3 font-semibold">
                                                Status
                                            </th>
                                        </tr>
                                    </thead>

                                    <tbody className="divide-y divide-gray-100">
                                        {filteredOverdue.map((item) => {
                                            const stage = status.stages.find(
                                                (s) => s.id === item.stage_id,
                                            );

                                            return (
                                                <tr key={item.id} className="hover:bg-gray-50">
                                                    <td className="px-4 py-3 font-mono text-xs">
                                                        {item.id.slice(0, 8)}...
                                                    </td>

                                                    <td className="px-4 py-3">
                                                        {item.item_type_name}
                                                    </td>

                                                    <td className="px-4 py-3">
                                                        {item.stage_name}
                                                    </td>

                                                    <td className="px-4 py-3 font-medium">
                                                        {formatDuration(item.hours_in_stage)}
                                                    </td>
                                                    
                                                    <td className="px-4 py-3">
                                                        {stage?.max_duration_hours !== null &&
                                                        stage?.max_duration_hours !== undefined
                                                            ? formatDuration(stage.max_duration_hours)
                                                            : "-"}
                                                    </td>

                                                    <td className="px-4 py-3">
                                                        <span className="rounded-full bg-red-100 px-2.5 py-1 text-xs font-semibold text-red-700">
                                                            Overdue
                                                        </span>
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </section>
                </>
            )}

            {showStageManager && (
                <ProductionStageManager
                    client={client}
                    onClose={() => setShowStageManager(false)}
                    onSaved={() => {
                        setShowStageManager(false)
                        refresh();
                    }}
                />
            )}
        </main>
    );
}