import { NextResponse } from "next/server";
import { getRoomsSource } from "@/features/rooms/server/source";
import { addReport, parseReportBody } from "@/features/rooms/server/reports";

export const dynamic = "force-dynamic"; // reports change on every call, no caching

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // Same order as the SQL function: the room first, then the body, then the limit.
  if (!(await getRoomsSource().roomExists(id))) {
    return NextResponse.json({ error: "Room not found" }, { status: 404 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  const input = parseReportBody(body);
  if (!input) {
    return NextResponse.json({ error: "Invalid report" }, { status: 400 });
  }

  const report = addReport(id, input, new Date());
  if (!report) {
    return NextResponse.json({ error: "Too many reports" }, { status: 429 });
  }
  return NextResponse.json(report, { status: 201 });
}
