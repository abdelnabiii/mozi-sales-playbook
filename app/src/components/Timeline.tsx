import type { TimelineItem } from '@/lib/closer-data';
import { formatDateTime } from '@/lib/time';

/** The contact timeline, newest first. Build the items with loadTimeline() from closer-data. */
export function Timeline({ items, zone }: { items: TimelineItem[]; zone: string }) {
  return (
    <ol className="timeline">
      {items.map((item) => (
        <li key={item.key}>
          <span className="timeline-when">{formatDateTime(item.at, zone)}</span>
          <span className="timeline-what">
            <strong>{item.title}</strong>
            {item.by ? <span className="muted"> · {item.by}</span> : null}
            {item.detail ? <span className="timeline-detail">{item.detail}</span> : null}
          </span>
        </li>
      ))}
    </ol>
  );
}
