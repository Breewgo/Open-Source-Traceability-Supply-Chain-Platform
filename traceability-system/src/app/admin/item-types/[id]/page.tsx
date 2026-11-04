import { Suspense } from "react";
import EditItemType from "./EditItemType";

// Edit an item type in the form builder. The id comes from the URL, which Cache
// Components only lets us read inside a Suspense boundary.
export default function EditItemTypePage({ params }: PageProps<"/admin/item-types/[id]">) {
  return (
    <Suspense fallback={<p className="p-6 text-center text-zinc-500">Loading…</p>}>
      <WithId params={params} />
    </Suspense>
  );
}

async function WithId({ params }: { params: PageProps<"/admin/item-types/[id]">["params"] }) {
  const { id } = await params;
  return <EditItemType id={id} />;
}
