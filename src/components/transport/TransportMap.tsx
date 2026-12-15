import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { MapPin } from 'lucide-react';
import type { ErpRow } from '../../types/erp';

interface TransportMapProps {
  locations: ErpRow[];
  buses: ErpRow[];
}

export function TransportMap({ locations, buses }: TransportMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);

  const validPoints = locations
    .map((loc) => {
      const lat = Number(loc.latitude ?? loc.lat);
      const lng = Number(loc.longitude ?? loc.lng ?? loc.lon);
      if (Number.isNaN(lat) || Number.isNaN(lng) || (lat === 0 && lng === 0)) return null;
      return { loc, lat, lng };
    })
    .filter((v): v is { loc: ErpRow; lat: number; lng: number } => v !== null);

  useEffect(() => {
    if (!containerRef.current || validPoints.length === 0) return;

    if (mapRef.current) {
      mapRef.current.remove();
      mapRef.current = null;
    }

    const first = validPoints[0];
    const map = L.map(containerRef.current).setView([first.lat, first.lng], 13);
    mapRef.current = map;

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map);

    const busMap = new Map(buses.map((b) => [String(b.id), b]));
    const latLngs: L.LatLngExpression[] = [];

    for (const pt of validPoints) {
      const bus = busMap.get(String(pt.loc.bus_id));
      const label =
        bus?.bus_number ?? bus?.registration_number ?? bus?.name ?? `Bus #${pt.loc.bus_id ?? '—'}`;
      const coords: L.LatLngExpression = [pt.lat, pt.lng];
      latLngs.push(coords);

      L.circleMarker(coords, {
        radius: 8,
        color: '#1d4ed8',
        weight: 2,
        fillColor: '#2563eb',
        fillOpacity: 0.9,
      })
        .bindPopup(
          `<div style="font-family:sans-serif;font-size:12px;"><strong>${String(
            label,
          )}</strong><br/>Lat: ${pt.lat.toFixed(5)}, Lng: ${pt.lng.toFixed(5)}</div>`,
        )
        .addTo(map);
    }

    if (latLngs.length > 1) {
      L.polyline(latLngs, { color: '#1d4ed8', weight: 3, opacity: 0.7 }).addTo(map);
      map.fitBounds(L.latLngBounds(latLngs), { padding: [30, 30] });
    }

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, [validPoints, buses]);

  if (validPoints.length === 0) {
    return (
      <div className="flex h-72 flex-col items-center justify-center rounded-xl border border-erp-border bg-erp-surface-2 px-6 text-center">
        <MapPin className="h-8 w-8 text-erp-muted" />
        <p className="mt-3 text-sm font-semibold text-erp-ink">
          No GPS Coordinates Available
        </p>
        <p className="mt-1 max-w-md text-xs text-erp-muted">
          Live map markers and route paths appear automatically when the{' '}
          <code className="font-mono">bus_locations</code> table contains valid latitude and
          longitude coordinates.
        </p>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className="h-80 w-full overflow-hidden rounded-xl border border-erp-border"
    />
  );
}
