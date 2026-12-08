import type { SupabaseClient } from "@supabase/supabase-js"

// Configurable production stages
export type ProductionStage = {
    id: string;
    trace_type_id: string;
    name: string;
    sort_order: number;
    max_duration_hours: number | null;
};

// Individual item and current production status
export type ProductionItem = {
    id: string;
    item_type_id: string;
    item_type_name: string;
    created_at: string;
    stage_id: string | null;
    stage_name: string;
    entered_at: string | null;
    hours_in_stage: number | null;
    overdue: boolean;
};

// Stage and item count
export type ProductionStageSummary = ProductionStage & {
    item_count: number;
    overdue_count: number;
    type_counts: {
        name: string;
        count: number;
    }[];
};

export type ProductionStatus = {
    stages: ProductionStageSummary[];
    items: ProductionItem[];
    unassigned_count: number;
    total_count: number;
    overdue_count: number;
};

export type ProductionTraceType = {
    id: string;
    name: string;
    parent_type_id: string;
    parent_name: string;
    child_type_id: string | null;
    child_name: string | null;
    instance_count: number;
}

export type ProductionStageInput = {
    trace_type_id: string;
    name: string;
    sort_order: number;
    max_duration_hours: number | null;
}

// Fetches row; has max row limit with many items
async function getAllRows<T>(
    query: any,
): Promise<T[]> {
    const pageSize = 1000;
    const rows: T[] = [];

    for (let offset = 0; ; offset += pageSize) {
        const { data, error } = await query.range(
            offset,
            offset + pageSize - 1,
        );

        if (error) throw error;

        rows.push(...(data ?? []));

        if (!data || data.length < pageSize) break;
    }

    return rows;
}

// Load and calculate production status
export async function getProductionStatus(
    client: SupabaseClient,
): Promise<ProductionStatus> {
    const { data: authData, error: authError } = await client.auth.getUser();

    if (authError) throw authError;

    if (!authData.user) {
        throw new Error("You must be signed in.");
    }

    const { data: profile, error: profileError } = await client
        .from("profiles")
        .select("company_id, role")
        .eq("id", authData.user.id)
        .single();
    
    if (profileError) throw profileError;

    if (profile.role !== "admin") {
        throw new Error(
            "You do not have permission to access the production pipeline."
        );
    }

    const companyId = profile.company_id;

    // Retrieve production stages
    const { data: stages, error: stageError } = await client
        .from("production_stages")
        .select("id, trace_type_id, name, sort_order, max_duration_hours")
        .eq("company_id", companyId)
        .order("sort_order", { ascending: true });
    
    if (stageError) throw stageError;

    // Retrieve registered items
    const items = await getAllRows<{
        id: string;
        item_type_id: string;
        created_at: string;
    }>(
        client
            .from("items")
            .select("id, item_type_id, created_at")
            .eq("company_id", companyId)
            .order("created_at", { ascending: true }),
    );

    // Retrieve item type names
    const { data: itemTypes, error: typeError } = await client
        .from("item_types")
        .select("id, name")
        .eq("company_id", companyId);
    
    if (typeError) throw typeError;

    // Retrieve stage history
    const history = await getAllRows<{
        id: string;
        item_id: string;
        stage_id: string;
        entered_at: string;
    }>(
        client
            .from("item_stage_history")
            .select("id, item_id, stage_id, entered_at")
            .eq("company_id", companyId)
            .order("entered_at", { ascending: false })
            .order("id", { ascending: false }),
    );

    const stageMap = new Map(
        (stages ?? []).map((stage) => [stage.id, stage]),
    );

    const typeMap = new Map(
        (itemTypes ?? []).map((type) => [type.id, type.name]),
    );

    const latestHistory = new Map<string, (typeof history)[number]>();

    for (const record of history) {
        if (!latestHistory.has(record.item_id)) {
            latestHistory.set(record.item_id, record);
        }
    }

    const now = Date.now();

    const productionItems: ProductionItem[] = items.map((item) => {
        const latest = latestHistory.get(item.id);
        const stage = latest ? stageMap.get(latest.stage_id) : undefined;

        if (!latest || !stage) {
            return {
                ...item,
                item_type_name: typeMap.get(item.item_type_id) ?? "Unknown",
                stage_id: null,
                stage_name: "Unassigned",
                entered_at: null,
                hours_in_stage: null,
                overdue: false,
            };
        }

        const enteredAt = new Date(latest.entered_at).getTime();

        const hoursInStage = Math.max(
            0,
            (now - enteredAt) / (1000 * 60 * 60),
        );

        const overdue =
            stage.max_duration_hours !== null &&
            hoursInStage > stage.max_duration_hours;
        
        return {
            ...item,
            item_type_name: typeMap.get(item.item_type_id) ?? "Unknown",
            stage_id: stage.id,
            stage_name: stage.name,
            entered_at: latest.entered_at,
            hours_in_stage: hoursInStage,
            overdue,
        };
    });

    // Calculate counts for each stage
    const stageSummaries: ProductionStageSummary[] = (
        stages ?? []
    ).map((stage) => {
        const stageItems = productionItems.filter(
            (item) => item.stage_id === stage.id,
        );

        const typeCounts = new Map<string, number>();

        for (const item of stageItems) {
            typeCounts.set(
                item.item_type_name,
                (typeCounts.get(item.item_type_name) ?? 0) + 1,
            );
        }

        return {
            ...stage,
            item_count: stageItems.length,
            overdue_count: stageItems.filter(
                (item) => item.overdue,
            ).length,
            type_counts: Array.from(typeCounts, ([name, count]) => ({
                name,
                count,
            })),
        };
    });

    return {
        stages: stageSummaries,
        items: productionItems,
        unassigned_count: productionItems.filter(
            (item) => item.stage_id === null,
        ).length,
        total_count: productionItems.length,
        overdue_count: productionItems.filter(
            (item) => item.overdue,
        ).length,
    };
}

export async function getProductionTraceTypes(
    client: SupabaseClient,
): Promise<ProductionTraceType[]> {
    const { data, error } = await client.rpc("list_trace_types");

    if (error) throw error;

    return (data ?? []) as ProductionTraceType[];
}

export async function getProductionStages(
    client: SupabaseClient,
) {
    const { data, error } = await client
        .from("production_stages")
        .select("id, company_id, trace_type_id, name, sort_order, max_duration_hours")
        .order("sort_order", { ascending: true });
    
        if (error) throw error;

        return data ?? [];
}

export async function createProductionStage(
    client: SupabaseClient,
    input: ProductionStageInput,
) {
    const { data: authData, error: authError } = await client.auth.getUser();

    if (authError) throw authError;

    if (!authData.user) {
        throw new Error("You must be signed in.");
    }

    const { data: profile, error: profileError } = await client
        .from("profiles")
        .select("company_id, role")
        .eq("id", authData.user.id)
        .single();

    if (profileError) throw profileError;

    if (profile.role !== "admin") {
        throw new Error("Only admins can manage production stages.");
    }

    const { data, error } = await client
        .from("production_stages")
        .insert({
            company_id: profile.company_id,
            trace_type_id: input.trace_type_id,
            name: input.name.trim(),
            sort_order: input.sort_order,
            max_duration_hours: input.max_duration_hours,
        })
        .select()
        .single();
    
    if (error) throw error;

    return data;
}