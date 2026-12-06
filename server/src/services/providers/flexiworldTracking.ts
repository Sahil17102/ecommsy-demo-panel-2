import type { NormalizedWebhookPayload } from '../webhookProcessor.js';

export function normalizeFlexiworldTracking(awb: string, raw: Record<string, unknown>): NormalizedWebhookPayload | null {
  const data = raw.data as Record<string, unknown> | undefined;
  if (!Array.isArray(data?.tracking_history)) return null;
  const events = data.tracking_history.filter((event): event is Record<string, unknown> =>
    !!event && typeof event === 'object' && (!event.awb_number || String(event.awb_number) === awb));
  const timestamp = (event: Record<string, unknown>) => {
    const seconds = Number(event.event_time);
    return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : NaN;
  };
  const latest = events.filter(event => Number.isFinite(timestamp(event)))
    .sort((a, b) => timestamp(b) - timestamp(a))[0];
  if (!latest) return null;
  const status = String(latest.ship_status || latest.status || '').trim();
  if (!status) return null;
  return { awb, provider: 'flexiworld', courierStatus: status,
    courierStatusCode: String(latest.status_code || ''), remark: String(latest.message || ''),
    location: String(latest.location || ''), eventTimestamp: new Date(timestamp(latest)).toISOString(),
    rawPayload: raw };
}
