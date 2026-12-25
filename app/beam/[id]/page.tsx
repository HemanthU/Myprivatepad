import { redirect } from "next/navigation";

export default async function BeamIdRedirectPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  redirect(`/drop/${id}`);
}
