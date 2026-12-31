"use client";

import { useEffect, useRef } from "react";
import "leaflet/dist/leaflet.css";
import type { LatLng, Sight } from "@/lib/types";

interface Props {
  center: LatLng;
  stops: Sight[];
  doneIds: Set<string>;
  route: LatLng[];
  userPos: LatLng | null;
  extraPins?: Sight[];
  label?: string;
  /** Debug: clic sulla mappa, cerchi dei raggi, niente ricentraggio. */
  onPick?: (p: LatLng) => void;
  circles?: Sight[];
  keepView?: boolean;
}

/** Mappa OpenStreetMap (Leaflet) con tappe numerate, percorso e posizione. */
export default function MapView({ center, stops, doneIds, route, userPos, extraPins, label, onPick, circles, keepView }: Props) {
  const pickRef = useRef(onPick);
  useEffect(() => { pickRef.current = onPick; }, [onPick]);
  const elRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<unknown>(null);
  const layerRef = useRef<unknown>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const L = (await import("leaflet")).default;
      if (cancelled || !elRef.current) return;
      if (!mapRef.current) {
        const map = L.map(elRef.current, { zoomControl: true, attributionControl: true });
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          maxZoom: 19,
          attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
        }).addTo(map);
        mapRef.current = map;
        map.on("click", (e) => pickRef.current?.({ lat: e.latlng.lat, lng: e.latlng.lng }));
        map.setView([center.lat, center.lng], 14);
        layerRef.current = L.layerGroup().addTo(map);
      }
      const map = mapRef.current as import("leaflet").Map;
      const layer = layerRef.current as import("leaflet").LayerGroup;
      layer.clearLayers();
      (circles ?? []).forEach((s) => {
        L.circle([s.lat, s.lng], { radius: s.radiusM, color: "#14524e", weight: 1, fillOpacity: 0.08, interactive: false }).addTo(layer);
        L.circleMarker([s.lat, s.lng], { radius: 4, color: "#14524e", fillOpacity: 1, interactive: false }).addTo(layer);
      });

      if (route.length > 1) {
        L.polyline(
          route.map((p) => [p.lat, p.lng] as [number, number]),
          { color: "#14524e", weight: 5, opacity: 0.85 },
        ).addTo(layer);
      }
      stops.forEach((s, i) => {
        const icon = L.divIcon({
          className: "",
          html: `<div class="stop-pin${doneIds.has(s.id) ? " done" : ""}">${i + 1}</div>`,
          iconSize: [28, 28],
          iconAnchor: [14, 14],
        });
        L.marker([s.lat, s.lng], { icon }).addTo(layer).bindPopup(`<strong>${s.name}</strong><br>${s.short}`);
      });
      (extraPins ?? []).forEach((s) => {
        L.circleMarker([s.lat, s.lng], { radius: 6, color: "#e39a2d", fillColor: "#e39a2d", fillOpacity: 0.9 })
          .addTo(layer)
          .bindPopup(`<strong>${s.name}</strong><br>${s.short}`);
      });
      if (userPos) {
        const icon = L.divIcon({ className: "", html: `<div class="user-pin"></div>`, iconSize: [18, 18], iconAnchor: [9, 9] });
        L.marker([userPos.lat, userPos.lng], { icon }).addTo(layer);
      }
      const pts: [number, number][] = [
        ...stops.map((s) => [s.lat, s.lng] as [number, number]),
        ...(userPos ? [[userPos.lat, userPos.lng] as [number, number]] : []),
      ];
      if (keepView) return;
      if (pts.length > 1) map.fitBounds(L.latLngBounds(pts).pad(0.15));
      else map.setView([center.lat, center.lng], 14);
    })();
    return () => {
      cancelled = true;
    };
  }, [center, stops, doneIds, route, userPos, extraPins, circles, keepView]);

  return (
    <div className="map-wrap">
      <div ref={elRef} className="map-el" role="img" aria-label={label ?? "Map with stops and route"} />
    </div>
  );
}
