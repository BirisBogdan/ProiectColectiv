import { NextResponse } from "next/server";
import { addCheckin } from "@/features/rooms/server/checkins";

export const dynamic = "force-dynamic"; // check-ins change on every call, no caching

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // The database checks the room (checkin_room raises "Room not found"), so no second query.
  const checkin = await addCheckin(id, new Date());
  if (!checkin) {
    return NextResponse.json({ error: "Room not found" }, { status: 404 });
  }
  return NextResponse.json(checkin, { status: 201 });
}
