import type { Tile } from '@/lib/dashboard';

/** The dashboard tiles: value, inbound and outbound apart, the last period and the target. Alert style when on the wrong side of the target. */
export function MetricTiles({ tiles, label }: { tiles: Tile[]; label: string }) {
  return (
    <dl className="tiles" aria-label={label}>
      {tiles.map((tile) => (
        <div key={tile.key} className={tile.standing === 'alert' ? 'tile tile-alert' : 'tile'} data-tile={tile.key} data-standing={tile.standing ?? 'none'}>
          <dt title={tile.formula}>{tile.label}</dt>
          <dd className="tile-value">{tile.value}</dd>
          {tile.split ? <dd className="tile-line">{tile.split}</dd> : null}
          <dd className="tile-line">
            {tile.previousLabel}: {tile.previous}
          </dd>
          <dd className="tile-line" data-tile-target>
            {tile.target === null ? (
              <span className="muted">No target set</span>
            ) : (
              <>
                Target {tile.target}
                {tile.standing === 'alert' ? <strong> · {tile.alertText}</strong> : null}
              </>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}
