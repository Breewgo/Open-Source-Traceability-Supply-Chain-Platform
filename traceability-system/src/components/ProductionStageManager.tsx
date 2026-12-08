"use client";

import { useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import AdminFormDialog from "@/components/AdminFormDialog";
import { Button, ErrorText, Muted, Label, Input } from "@/components/ui";

import {
    getProductionTraceTypes,
    createProductionStage,
    type ProductionTraceType
} from "@/lib/production";

type Props = {
    client: SupabaseClient;
    onClose: () => void;
    onSaved: () => void;
};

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
            .join(" - ") || JSON.stringify(cause);
    }

    return String(cause);
}

export default function ProductionStageManager({
    client,
    onClose,
    onSaved,
}: Props) {
    const [traceTypes, setTraceTypes] = useState<ProductionTraceType[]>([]);

    const [draft, setDraft] = useState({
        name: "",
        trace_type_id: "",
        duration: "",
        duration_unit: "hours",
        no_time_limit: false,
    })

    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");

    useEffect(() => {
        let active = true;

        async function loadTraceTypes() {
            try {
                const data = await getProductionTraceTypes(client);

                if (active) {
                    setTraceTypes(data);
                }
            } catch (cause) {
                if (active) {
                    setError(
                        cause instanceof Error
                            ? cause.message
                            : String(cause),
                    );
                }
            } finally {
                if (active) setLoading(false);
            }
        }

        void loadTraceTypes();

        return () => {
            active = false;
        };
    }, [client]);

    async function submit(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault();
        setError("");

        if (!draft.name.trim()) {
            setError("Please enter a production stage name.");
            return;
        }

        if (!draft.trace_type_id) {
            setError("Please choose an item type.");
            return;
        }

        const hours = draft.no_time_limit
            ? null
            : Number(draft.duration) *
                (draft.duration_unit === "days"? 24 : 1);
        
        if (!draft.no_time_limit) {
            if (
                draft.duration.trim() === "" ||
                hours === null ||
                !Number.isFinite(hours) ||
                hours < 0 ||
                !Number.isInteger(hours)
            ) {
                setError("Please enter a valid whole-number duration.");
                return;
            }
        }
        setSaving(true);

        try {
            await createProductionStage(client, {
                trace_type_id: draft.trace_type_id,
                name: draft.name.trim(),
                sort_order: 0,
                max_duration_hours: hours,
            });

            onSaved();
        } catch (cause) {
            setError(getErrorMessage(cause));
        } finally {
            setSaving(false);
        }
    }

    return (
        <AdminFormDialog
            title="Add Production Stage"
            busy={saving}
            onClose={onClose}
            description={<Muted>Define a production stage and its expected completion time.</Muted>}
        >
            <form aria-label="Add production stage" onSubmit={submit}>
                <fieldset
                    disabled={saving || loading}
                    className="space-y-3"
                >
                    <Label htmlFor="stage-name">
                        Stage name
                    </Label>

                    <Input
                        id="stage-name"
                        maxLength={100}
                        value={draft.name}
                        onChange={(event) =>
                            setDraft({
                                ...draft,
                                name: event.target.value,
                            })
                        }
                        placeholder="e.g. In Transit, Processing, Bottling"
                        required
                    />

                    <Label htmlFor="stage-trace-type">
                        Parent item type
                    </Label>

                    <select
                        id="stage-trace-type"
                        className="w-full rounded-lg border border-zinc-300 p-3"
                        value={draft.trace_type_id}
                        onChange={(event) =>
                            setDraft({
                                ...draft,
                                trace_type_id: event.target.value,
                            })
                        }
                    >
                        <option value="">Choose an item type</option>

                        {traceTypes.map((trace) => (
                            <option key={trace.id} value={trace.id}>
                                {trace.parent_name} → {trace.child_name}
                            </option>
                        ))}
                    </select>

                    {!loading && traceTypes.length === 0 && (
                        <Muted>No trace types found. Add a trace in Trace Data first.</Muted>
                    )}

                    <Label htmlFor="stage-duration">
                        Expected duration
                    </Label>

                    <div className="flex gap-2">
                        <Input
                            id="stage-duration"
                            type="number"
                            min="0"
                            step="1"
                            placeholder="e.g. 48"
                            value={draft.duration}
                            onChange={(event) =>
                                setDraft({
                                    ...draft,
                                    duration: event.target.value,
                                })
                            }
                            disabled={draft.no_time_limit}
                        />

                        <select
                            value={draft.duration_unit}
                            onChange={(event) =>
                                setDraft({
                                    ...draft,
                                    duration_unit: event.target.value,
                                })
                            }
                            disabled={draft.no_time_limit}
                            className="rounded-lg border border-zinc-300 p-3"
                        >
                            <option value="hours">Hours</option>
                            <option value="days">Days</option>
                        </select>
                    </div>

                    <label className="flex items-center gap-2 text-sm">
                        <input
                            type="checkbox"
                            checked={draft.no_time_limit}
                            onChange={(event) =>
                                setDraft({
                                    ...draft,
                                    no_time_limit: event.target.checked,
                                })
                            }
                        />
                        No time limit
                    </label>

                    <ErrorText>{error}</ErrorText>

                    <div className="mt-4 flex gap-3">
                        <Button
                            type="submit"
                            disabled={
                                saving ||
                                loading ||
                                traceTypes.length === 0
                            }
                        >
                            {saving ? "Saving..." : "Save stage"}
                        </Button>

                        <Button
                            type="button"
                            variant="secondary"
                            onClick={onClose}
                        >
                            Cancel
                        </Button>
                    </div>
                </fieldset>
            </form>
        </AdminFormDialog>
    )
}