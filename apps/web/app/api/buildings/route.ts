import { NextResponse } from "next/server";
import { getRoomsSource } from "@/features/rooms/server/source";

export const dynamic = "force-dynamic"; // read from the database on every call (TODO-31)

export async function GET() {
  return NextResponse.json(await getRoomsSource().buildings());
}
