import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { getRoomsSource } from "@/features/rooms/server/source";

// The room pages below are client components that only learn a room is missing from the
// API, after the page was already sent with HTTP 200. Checking here makes /rooms/<unknown>
// and /rooms/<unknown>/week answer 404 (with rooms/not-found.tsx) from the server too.
// The rooms are in Supabase now (TODO-31).
export default async function RoomLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!(await getRoomsSource().roomExists(id))) notFound();
  return children;
}
