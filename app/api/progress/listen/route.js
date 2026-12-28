import { NextResponse } from 'next/server';
import db from '../../../../lib/db';

export async function POST(req) {
  await db.connect();
  try {
    let seconds = 0;
    try {
      const body = await req.json();
      if (typeof body?.seconds === 'number' && Number.isFinite(body.seconds) && body.seconds > 0) {
        seconds = Math.min(Math.round(body.seconds), 3600);
      }
    } catch {
      // Allow empty POST body gracefully
    }

    const progress = await db.getProgress();
    if (seconds > 0) {
      const updated = await db.saveProgress({
        listeningSeconds: (progress.listeningSeconds || 0) + seconds,
        lastActive: new Date().toISOString()
      });
      return NextResponse.json(updated);
    }
    return NextResponse.json(progress);
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
