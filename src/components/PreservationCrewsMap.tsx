'use client';

import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import type { PreservationContractor } from '@/lib/db';
import { haversineDistanceMiles, estimateDriveTimeMinutes, formatDriveTime } from '@/lib/geoUtils';

interface PreservationCrewsMapProps {
  contractors: PreservationContractor[];
  isHodOrManager: boolean;
  selectedLlcId?: string;
  onSelectContractor?: (contractor: PreservationContractor) => void;
  onRefresh?: () => void;
  focusedContractorId?: number | null;
}

type RankedCrew = {
  contractor: PreservationContractor;
  radiusDistanceMiles: number;
  roadDistanceMiles?: number;
  driveDurationFormatted?: string;
  driveDurationMinutes?: number;
  isRoadCalculated?: boolean;
};

const DARK_MAP_STYLES = [
  { elementType: 'geometry', stylers: [{ color: '#0f172a' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#0f172a' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#94a3b8' }] },
  { featureType: 'administrative.locality', elementType: 'labels.text.fill', stylers: [{ color: '#e2e8f0' }] },
  { featureType: 'poi', elementType: 'labels.text.fill', stylers: [{ color: '#64748b' }] },
  { featureType: 'poi.park', elementType: 'geometry', stylers: [{ color: '#132a24' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#1e293b' }] },
  { featureType: 'road', elementType: 'geometry.stroke', stylers: [{ color: '#334155' }] },
  { featureType: 'road.highway', elementType: 'geometry', stylers: [{ color: '#334155' }] },
  { featureType: 'road.highway', elementType: 'geometry.stroke', stylers: [{ color: '#475569' }] },
  { featureType: 'road.highway', elementType: 'labels.text.fill', stylers: [{ color: '#cbd5e1' }] },
  { featureType: 'transit', elementType: 'geometry', stylers: [{ color: '#1e293b' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#070e1c' }] },
  { featureType: 'water', elementType: 'labels.text.fill', stylers: [{ color: '#475569' }] },
];

const GOOGLE_BASEMAPS = {
  roadmap: { label: 'Roadmap', icon: '🗺️', mapTypeId: 'roadmap' },
  dark: { label: 'Dark Map', icon: '🌙', mapTypeId: 'roadmap' },
  hybrid: { label: 'Satellite', icon: '🛰️', mapTypeId: 'hybrid' },
  terrain: { label: 'Terrain', icon: '⛰️', mapTypeId: 'terrain' },
} as const;

type MapStyleKey = keyof typeof GOOGLE_BASEMAPS;

let googleMapsLoaderPromise: Promise<any> | null = null;

function loadGoogleMapsScript(apiKey: string): Promise<any> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Google Maps can only load in the browser.'));
  }
  const win = window as any;
  if (win.google?.maps?.Map) {
    return Promise.resolve(win.google.maps);
  }
  if (googleMapsLoaderPromise) {
    return googleMapsLoaderPromise;
  }

  googleMapsLoaderPromise = new Promise((resolve, reject) => {
    const existingScript = document.querySelector('script[data-winops-gmaps="1"]') as HTMLScriptElement | null;
    if (existingScript) {
      if (win.google?.maps?.Map) {
        resolve(win.google.maps);
        return;
      }
      existingScript.addEventListener('load', () => {
        if (win.google?.maps?.Map) resolve(win.google.maps);
        else reject(new Error('Google Maps loaded without Map constructor.'));
      });
      existingScript.addEventListener('error', () => {
        googleMapsLoaderPromise = null;
        reject(new Error('Failed to load Google Maps JavaScript API.'));
      });
      return;
    }

    const script = document.createElement('script');
    script.setAttribute('data-winops-gmaps', '1');
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}&v=weekly`;
    script.async = true;
    script.defer = true;
    script.onload = () => {
      if (win.google?.maps?.Map) {
        resolve(win.google.maps);
      } else {
        googleMapsLoaderPromise = null;
        reject(new Error('Google Maps API failed to initialize. Check your Browser API key restrictions.'));
      }
    };
    script.onerror = () => {
      googleMapsLoaderPromise = null;
      reject(new Error('Failed to load Google Maps JavaScript API script.'));
    };
    document.head.appendChild(script);
  });

  return googleMapsLoaderPromise;
}

function createCrewMarkerIcon(gmaps: any, statusColor: string, isSelectedRoute: boolean) {
  const ringColor = isSelectedRoute ? '#818cf8' : statusColor;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="38" height="38" viewBox="0 0 38 38">
    <circle cx="19" cy="19" r="17" fill="${ringColor}" fill-opacity="0.26"/>
    <circle cx="19" cy="19" r="13.5" fill="#111827" stroke="${ringColor}" stroke-width="2.5"/>
    <circle cx="19" cy="15.5" r="3.4" fill="#f8fafc"/>
    <path d="M12.5 24.8c0-3.2 2.9-5.3 6.5-5.3s6.5 2.1 6.5 5.3" fill="#f8fafc"/>
    <circle cx="29" cy="29" r="4.5" fill="${statusColor}" stroke="#111827" stroke-width="1.5"/>
  </svg>`;
  return {
    url: `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`,
    scaledSize: new gmaps.Size(38, 38),
    anchor: new gmaps.Point(19, 19),
  };
}

function createTargetMarkerIcon(gmaps: any) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="42" height="42" viewBox="0 0 42 42">
    <circle cx="21" cy="21" r="19" fill="#ef4444" fill-opacity="0.28"/>
    <circle cx="21" cy="21" r="14" fill="#dc2626" stroke="#ffffff" stroke-width="2.5"/>
    <circle cx="21" cy="21" r="6" fill="none" stroke="#ffffff" stroke-width="2"/>
    <circle cx="21" cy="21" r="2.2" fill="#ffffff"/>
  </svg>`;
  return {
    url: `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`,
    scaledSize: new gmaps.Size(42, 42),
    anchor: new gmaps.Point(21, 21),
  };
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export default function PreservationCrewsMap({
  contractors,
  isHodOrManager,
  selectedLlcId,
  onSelectContractor,
  onRefresh,
  focusedContractorId,
}: PreservationCrewsMapProps) {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<any>(null);
  const gmapsRef = useRef<any>(null);
  const infoWindowRef = useRef<any>(null);
  const crewMarkersRef = useRef<any[]>([]);
  const targetMarkerRef = useRef<any>(null);
  const routePolylinesRef = useRef<any[]>([]);

  // Basemap Style State (Default: Google Roadmap)
  const [mapStyle, setMapStyle] = useState<MapStyleKey>('roadmap');
  const [mapReady, setMapReady] = useState(false);
  const [mapLoadError, setMapLoadError] = useState<string | null>(null);

  // Proximity Search State
  const [targetAddressInput, setTargetAddressInput] = useState('');
  const [targetLocation, setTargetLocation] = useState<{
    lat: number;
    lng: number;
    displayName: string;
    precision?: string;
  } | null>(null);
  const [searchingTarget, setSearchingTarget] = useState(false);
  const [isCalculatingRoad, setIsCalculatingRoad] = useState(false);
  const [targetError, setTargetError] = useState<string | null>(null);
  const [rankedCrews, setRankedCrews] = useState<RankedCrew[]>([]);
  const [roadMatrix, setRoadMatrix] = useState<Record<number, {
    roadDistanceMiles: number;
    durationMinutes: number;
    durationFormatted: string;
  }>>({});
  const [selectedRouteCrewId, setSelectedRouteCrewId] = useState<number | null>(null);
  const [activeRouteSummary, setActiveRouteSummary] = useState<string | null>(null);
  const [routingProvider, setRoutingProvider] = useState<string>('google-routes');
  const [radiusFilter, setRadiusFilter] = useState<string>('all');
  const [showProximityPanel, setShowProximityPanel] = useState(true);

  // Re-geocode toolbar state
  const [regeocoding, setRegeocoding] = useState(false);
  const [regeocodeFeedback, setRegeocodeFeedback] = useState<string | null>(null);

  // Map Filter State
  const [localLlcFilter, setLocalLlcFilter] = useState<string>(selectedLlcId || 'all');
  const [statusFilter, setStatusFilter] = useState<string>('all');

  const scopedContractors = useMemo(
    () =>
      contractors.filter((c) => {
        if (localLlcFilter !== 'all' && String(c.llc_id) !== localLlcFilter) return false;
        if (statusFilter !== 'all' && c.status !== statusFilter) return false;
        return true;
      }),
    [contractors, localLlcFilter, statusFilter]
  );

  // Filter crews with valid coordinates (memoized so input typing doesn't recreate markers)
  const crewsWithCoords = useMemo(
    () =>
      contractors.filter(
        (c) =>
          c.latitude !== null &&
          c.latitude !== undefined &&
          c.longitude !== null &&
          c.longitude !== undefined &&
          !isNaN(c.latitude) &&
          !isNaN(c.longitude)
      ),
    [contractors]
  );

  // Apply local map filters (memoized)
  const displayedCrews = useMemo(
    () =>
      crewsWithCoords.filter((c) => {
        if (localLlcFilter !== 'all' && String(c.llc_id) !== localLlcFilter) return false;
        if (statusFilter !== 'all' && c.status !== statusFilter) return false;
        return true;
      }),
    [crewsWithCoords, localLlcFilter, statusFilter]
  );

  const missingCoordsCount = useMemo(
    () =>
      scopedContractors.filter(
        (c) =>
          c.latitude === null ||
          c.latitude === undefined ||
          c.longitude === null ||
          c.longitude === undefined ||
          isNaN(c.latitude) ||
          isNaN(c.longitude)
      ).length,
    [scopedContractors]
  );

  const displayedCrewsSig = useMemo(
    () =>
      displayedCrews
        .map((c) => `${c.id}:${c.latitude?.toFixed(5)}:${c.longitude?.toFixed(5)}:${c.status}`)
        .join('|'),
    [displayedCrews]
  );

  const proximityRunIdRef = useRef(0);
  const lastRankedKeyRef = useRef<string>('');
  const lastFitKeyRef = useRef<string>('');

  const clearRoutePolylines = useCallback(() => {
    routePolylinesRef.current.forEach((p) => {
      try { p.setMap(null); } catch {}
    });
    routePolylinesRef.current = [];
  }, []);

  const clearTargetMarker = useCallback(() => {
    if (targetMarkerRef.current) {
      try { targetMarkerRef.current.setMap(null); } catch {}
      targetMarkerRef.current = null;
    }
  }, []);

  const fitBoundsWithMaxZoom = useCallback((bounds: any, maxZoom: number, paddingPx: number = 50) => {
    const gmaps = gmapsRef.current;
    const map = mapInstanceRef.current;
    if (!gmaps || !map || !bounds || bounds.isEmpty()) return;

    map.fitBounds(bounds, paddingPx);
    gmaps.event.addListenerOnce(map, 'idle', () => {
      const z = map.getZoom();
      if (typeof z === 'number' && z > maxZoom) {
        map.setZoom(maxZoom);
      }
    });
  }, []);

  // Initialize Google Map
  useEffect(() => {
    let isMounted = true;
    const win = typeof window !== 'undefined' ? (window as any) : null;
    const prevAuthFailure = win ? win.gm_authFailure : undefined;

    if (win) {
      win.gm_authFailure = () => {
        if (isMounted) {
          setMapLoadError(
            'Google Maps authentication failed. Confirm this site origin (e.g. http://localhost:3000/*) is allowed under your Browser API key Website Restrictions and that Maps JavaScript API is enabled.'
          );
          setMapReady(false);
        }
      };
    }

    async function initMap() {
      if (!mapContainerRef.current || mapInstanceRef.current) return;

      try {
        let browserKey = (process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || '').trim();
        if (!browserKey) {
          const res = await fetch('/api/preservation/contractors/geocode', { cache: 'no-store' });
          if (res.ok) {
            const data = await res.json();
            browserKey = (data?.mapsApiKey || '').trim();
          }
        }

        if (!browserKey) {
          if (isMounted) {
            setMapLoadError('NEXT_PUBLIC_GOOGLE_MAPS_API_KEY is not configured in .env.local.');
          }
          return;
        }

        const gmaps = await loadGoogleMapsScript(browserKey);
        if (!isMounted || !mapContainerRef.current) return;
        gmapsRef.current = gmaps;

        const initialLat = displayedCrews[0]?.latitude || 37.5;
        const initialLng = displayedCrews[0]?.longitude || -95.0;
        const initialZoom = displayedCrews.length === 1 ? 12 : displayedCrews.length > 1 ? 5 : 4;

        const map = new gmaps.Map(mapContainerRef.current, {
          center: { lat: initialLat, lng: initialLng },
          zoom: initialZoom,
          mapTypeId: 'roadmap',
          mapTypeControl: false,
          streetViewControl: true,
          fullscreenControl: true,
          zoomControl: true,
          gestureHandling: 'greedy',
        });

        infoWindowRef.current = new gmaps.InfoWindow({ maxWidth: 320 });
        mapInstanceRef.current = map;
        setMapLoadError(null);
        setMapReady(true);
      } catch (err: any) {
        if (isMounted) {
          setMapLoadError(err?.message || 'Unable to initialize Google Maps.');
        }
      }
    }

    initMap();

    return () => {
      isMounted = false;
      setMapReady(false);
      lastFitKeyRef.current = '';
      if (win) {
        win.gm_authFailure = prevAuthFailure;
      }
      crewMarkersRef.current.forEach((m) => {
        try { m.setMap(null); } catch {}
      });
      crewMarkersRef.current = [];
      clearTargetMarker();
      clearRoutePolylines();
      if (infoWindowRef.current) {
        try { infoWindowRef.current.close(); } catch {}
        infoWindowRef.current = null;
      }
      mapInstanceRef.current = null;
    };
  }, [clearRoutePolylines, clearTargetMarker]);

  // Sync selected LLC filter from parent (including reset back to 'all')
  useEffect(() => {
    setLocalLlcFilter(selectedLlcId || 'all');
  }, [selectedLlcId]);

  // Switch Google Maps basemap style seamlessly
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!mapReady || !map) return;

    const cfg = GOOGLE_BASEMAPS[mapStyle];
    map.setMapTypeId(cfg.mapTypeId);
    map.setOptions({
      styles: mapStyle === 'dark' ? DARK_MAP_STYLES : null,
    });
  }, [mapStyle, mapReady]);

  // Helper to draw turn-by-turn highway route polyline on Google Maps
  const drawRouteGeometry = useCallback(
    (coords: [number, number][], fit: boolean = true) => {
      const gmaps = gmapsRef.current;
      const map = mapInstanceRef.current;
      if (!gmaps || !map || !coords || coords.length === 0) return;

      clearRoutePolylines();

      const path = coords.map(([lat, lng]) => ({ lat, lng }));

      const casing = new gmaps.Polyline({
        path,
        geodesic: true,
        strokeColor: '#0f172a',
        strokeOpacity: 0.85,
        strokeWeight: 7,
        zIndex: 4,
        map,
      });

      const highwayLine = new gmaps.Polyline({
        path,
        geodesic: true,
        strokeColor: '#6366f1',
        strokeOpacity: 0.95,
        strokeWeight: 4.5,
        zIndex: 5,
        map,
      });

      routePolylinesRef.current = [casing, highwayLine];

      if (fit) {
        const bounds = new gmaps.LatLngBounds();
        path.forEach((pt) => bounds.extend(pt));
        fitBoundsWithMaxZoom(bounds, 14, 60);
      }
    },
    [clearRoutePolylines, fitBoundsWithMaxZoom]
  );

  // Render Crew Markers on Google Maps & Fit Bounds on Filter/Pin Changes
  useEffect(() => {
    const gmaps = gmapsRef.current;
    const map = mapInstanceRef.current;
    if (!mapReady || !gmaps || !map) return;

    crewMarkersRef.current.forEach((m) => {
      try { m.setMap(null); } catch {}
    });
    crewMarkersRef.current = [];

    if (displayedCrews.length === 0) return;

    const bounds = new gmaps.LatLngBounds();

    displayedCrews.forEach((crew) => {
      const lat = crew.latitude!;
      const lng = crew.longitude!;
      bounds.extend({ lat, lng });

      let distanceText = '';
      if (targetLocation) {
        const radiusDist = haversineDistanceMiles(targetLocation.lat, targetLocation.lng, lat, lng);
        const roadInfo = roadMatrix[crew.id];

        if (roadInfo) {
          distanceText = `
            <div style="margin-top: 8px; padding: 6px 10px; background: rgba(99, 102, 241, 0.16); border: 1px solid rgba(99, 102, 241, 0.35); border-radius: 6px;">
              <div style="display: flex; align-items: center; justify-content: space-between; font-size: 12px; font-weight: 800; color: #818cf8;">
                <span>🚗 ${roadInfo.roadDistanceMiles} mi driving</span>
                <span style="font-size: 11px; color: #38bdf8; font-weight: 700;">⏱️ ${roadInfo.durationFormatted}</span>
              </div>
              <div style="font-size: 10px; color: #94a3b8; margin-top: 2px;">
                🎯 Straight-line radius: ${radiusDist} mi
              </div>
            </div>
          `;
        } else {
          const mins = estimateDriveTimeMinutes(radiusDist);
          distanceText = `
            <div style="margin-top: 6px; padding: 4px 8px; background: rgba(99, 102, 241, 0.15); border: 1px solid rgba(99, 102, 241, 0.3); border-radius: 4px; font-size: 11px; font-weight: 700; color: #818cf8;">
              🎯 ${radiusDist} mi radius • ~${formatDriveTime(mins)} drive
            </div>
          `;
        }
      }

      const statusColor = crew.status === 'Active' ? '#22c55e' : crew.status === 'Pending Packet' ? '#f59e0b' : '#94a3b8';
      const statusBg = crew.status === 'Active' ? 'rgba(34, 197, 94, 0.15)' : 'rgba(245, 158, 11, 0.15)';
      const isSelectedRoute = selectedRouteCrewId === crew.id;

      const popupContent = `
        <div class="winops-gmap-iw" style="font-family: Inter, system-ui, sans-serif; background: #0f172a; color: #f1f5f9; padding: 10px 12px; border-radius: 8px; min-width: 225px;">
          <div style="display: flex; align-items: center; gap: 6px; margin-bottom: 5px; flex-wrap: wrap;">
            <span style="font-size: 10px; font-weight: 700; text-transform: uppercase; background: rgba(99, 102, 241, 0.22); color: #818cf8; padding: 2px 6px; border-radius: 4px;">
              ${escapeHtml(crew.llc_name || `LLC #${crew.llc_id}`)}
            </span>
            <span style="font-size: 10px; font-weight: 600; background: ${statusBg}; color: ${statusColor}; padding: 2px 6px; border-radius: 4px;">
              ● ${escapeHtml(crew.status)}
            </span>
          </div>
          <h4 style="margin: 0 0 6px 0; font-size: 14px; font-weight: 800; color: #ffffff;">${escapeHtml(crew.name)}</h4>
          ${crew.phone ? `<div style="font-size: 12px; margin-bottom: 4px;">📞 <a href="tel:${escapeHtml(crew.phone)}" style="color: #60a5fa; text-decoration: none; font-weight: 600;">${escapeHtml(crew.phone)}</a></div>` : ''}
          ${crew.address ? `<div style="font-size: 11px; color: #94a3b8; margin-bottom: 4px; line-height: 1.35;">📍 ${escapeHtml(crew.address)}</div>` : ''}
          ${distanceText}
          <div style="margin-top: 8px; padding-top: 6px; border-top: 1px solid rgba(255,255,255,0.1); font-size: 11px; color: #94a3b8;">
            ${crew.vendor_packet_url ? '📄 Signed Packet Attached' : '⚠️ Packet Agreement Pending'}
          </div>
        </div>
      `;

      const marker = new gmaps.Marker({
        position: { lat, lng },
        map,
        title: `${crew.name} (${crew.llc_name || `LLC #${crew.llc_id}`})`,
        icon: createCrewMarkerIcon(gmaps, statusColor, isSelectedRoute),
        zIndex: isSelectedRoute ? 30 : 10,
      });

      marker.addListener('click', () => {
        if (infoWindowRef.current) {
          infoWindowRef.current.setContent(popupContent);
          infoWindowRef.current.open({ map, anchor: marker });
        }
      });

      if (focusedContractorId && crew.id === focusedContractorId) {
        setTimeout(() => {
          if (mapInstanceRef.current && infoWindowRef.current) {
            mapInstanceRef.current.panTo({ lat, lng });
            mapInstanceRef.current.setZoom(13);
            infoWindowRef.current.setContent(popupContent);
            infoWindowRef.current.open({ map: mapInstanceRef.current, anchor: marker });
          }
        }, 120);
      }

      crewMarkersRef.current.push(marker);
    });

    // Re-fit bounds on initial map ready OR whenever active LLC/status filters or pin coordinates change
    const fitKey = `${localLlcFilter}|${statusFilter}|${displayedCrewsSig}`;
    if (!targetLocation && !focusedContractorId && fitKey !== lastFitKeyRef.current) {
      lastFitKeyRef.current = fitKey;
      if (displayedCrews.length === 1 && displayedCrews[0].latitude != null && displayedCrews[0].longitude != null) {
        map.setCenter({ lat: displayedCrews[0].latitude, lng: displayedCrews[0].longitude });
        map.setZoom(12);
      } else if (!bounds.isEmpty()) {
        fitBoundsWithMaxZoom(bounds, 13, 50);
      }
    }
  }, [mapReady, displayedCrews, displayedCrewsSig, localLlcFilter, statusFilter, targetLocation, focusedContractorId, roadMatrix, selectedRouteCrewId, fitBoundsWithMaxZoom]);

  // Select a crew to calculate and render turn-by-turn road driving route
  const handleSelectCrewRoute = async (crew: PreservationContractor) => {
    if (!targetLocation || !crew.latitude || !crew.longitude) return;

    setSelectedRouteCrewId(crew.id);
    setIsCalculatingRoad(true);

    try {
      const res = await fetch('/api/preservation/contractors/route-distance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          origin: { lat: targetLocation.lat, lng: targetLocation.lng },
          destinations: [{ id: crew.id, lat: crew.latitude, lng: crew.longitude }],
          selectedCrewId: crew.id,
          skipMatrix: true,
        }),
      });

      const data = await res.json();
      if (data.provider) setRoutingProvider(data.provider);
      if (data.selectedRoute?.routeCoordinates?.length) {
        drawRouteGeometry(data.selectedRoute.routeCoordinates, true);
        setActiveRouteSummary(
          `${data.selectedRoute.roadDistanceMiles} mi road drive • ${data.selectedRoute.durationFormatted}`
        );
      }
    } catch (err) {
      console.error('Failed to load crew road route:', err);
    } finally {
      setIsCalculatingRoad(false);
    }
  };

  // Shared proximity ranking & road-route computation
  const runProximityRanking = useCallback(
    async (
      target: { lat: number; lng: number; displayName: string; precision?: string },
      crews: PreservationContractor[],
      crewsSig: string,
      labelQuery?: string
    ) => {
      const runId = ++proximityRunIdRef.current;
      lastRankedKeyRef.current = `${target.lat.toFixed(5)}:${target.lng.toFixed(5)}|${crewsSig}`;

      const initialRanked: RankedCrew[] = crews
        .filter((c) => c.latitude != null && c.longitude != null)
        .map((c) => {
          const dist = haversineDistanceMiles(target.lat, target.lng, c.latitude!, c.longitude!);
          const mins = estimateDriveTimeMinutes(dist);
          return {
            contractor: c,
            radiusDistanceMiles: dist,
            driveDurationMinutes: mins,
            isRoadCalculated: false,
          };
        })
        .sort((a, b) => a.radiusDistanceMiles - b.radiusDistanceMiles);

      setRankedCrews(initialRanked);
      setRoadMatrix({});
      setActiveRouteSummary(null);
      setShowProximityPanel(true);

      // Render Target Pin on Google Maps
      const gmaps = gmapsRef.current;
      const map = mapInstanceRef.current;
      clearTargetMarker();
      clearRoutePolylines();

      if (gmaps && map) {
        const escapedTitle = escapeHtml(labelQuery || target.displayName || '');
        const escapedSub = escapeHtml(target.displayName || '');
        const targetPopup = `
          <div class="winops-gmap-iw" style="font-family: Inter, system-ui, sans-serif; background: #0f172a; color: #f1f5f9; padding: 10px 12px; border-radius: 8px; min-width: 210px;">
            <span style="font-size: 10px; font-weight: 700; background: rgba(239, 68, 68, 0.25); color: #f87171; padding: 2px 6px; border-radius: 4px; text-transform: uppercase;">
              Target Job Location
            </span>
            <h4 style="margin: 5px 0 3px 0; font-size: 13px; font-weight: 700; color: #fff;">${escapedTitle}</h4>
            <div style="font-size: 11px; color: #94a3b8;">${escapedSub}</div>
          </div>
        `;

        const targetMarker = new gmaps.Marker({
          position: { lat: target.lat, lng: target.lng },
          map,
          title: labelQuery || target.displayName,
          icon: createTargetMarkerIcon(gmaps),
          zIndex: 50,
        });

        targetMarker.addListener('click', () => {
          if (infoWindowRef.current) {
            infoWindowRef.current.setContent(targetPopup);
            infoWindowRef.current.open({ map, anchor: targetMarker });
          }
        });

        if (infoWindowRef.current) {
          infoWindowRef.current.setContent(targetPopup);
          infoWindowRef.current.open({ map, anchor: targetMarker });
        }

        targetMarkerRef.current = targetMarker;

        if (initialRanked.length === 0) {
          map.setCenter({ lat: target.lat, lng: target.lng });
          map.setZoom(12);
        }
      }

      if (initialRanked.length === 0) {
        setSelectedRouteCrewId(null);
        setIsCalculatingRoad(false);
        return;
      }

      // Compute Actual Road Distances and Highway Route via Google Routes Matrix (top 10 closest Haversine candidates)
      setIsCalculatingRoad(true);
      const topCandidates = initialRanked.slice(0, 10).map((r) => r.contractor);
      const destinations = topCandidates.map((c) => ({
        id: c.id,
        lat: c.latitude!,
        lng: c.longitude!,
      }));
      const initialClosestId = topCandidates[0].id;
      setSelectedRouteCrewId(initialClosestId);

      try {
        const routeRes = await fetch('/api/preservation/contractors/route-distance', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            origin: { lat: target.lat, lng: target.lng },
            destinations,
            selectedCrewId: initialClosestId,
          }),
        });

        if (runId !== proximityRunIdRef.current) return;
        const routeData = await routeRes.json();
        if (runId !== proximityRunIdRef.current) return;

        if (routeData.provider) setRoutingProvider(routeData.provider);

        if (routeData.success && routeData.matrix) {
          setRoadMatrix(routeData.matrix);

          const updatedRanked: RankedCrew[] = initialRanked
            .map((item) => {
              const matrixItem = routeData.matrix[item.contractor.id];
              if (matrixItem) {
                return {
                  ...item,
                  roadDistanceMiles: matrixItem.roadDistanceMiles,
                  driveDurationFormatted: matrixItem.durationFormatted,
                  driveDurationMinutes: matrixItem.durationMinutes,
                  isRoadCalculated: true,
                };
              }
              return item;
            })
            .sort((a, b) => {
              const distA = a.roadDistanceMiles ?? a.radiusDistanceMiles;
              const distB = b.roadDistanceMiles ?? b.radiusDistanceMiles;
              return distA - distB;
            });

          setRankedCrews(updatedRanked);

          const roadBestCrew = updatedRanked[0]?.contractor;
          if (
            roadBestCrew &&
            roadBestCrew.id !== initialClosestId &&
            roadBestCrew.latitude &&
            roadBestCrew.longitude
          ) {
            setSelectedRouteCrewId(roadBestCrew.id);
            const bestRes = await fetch('/api/preservation/contractors/route-distance', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                origin: { lat: target.lat, lng: target.lng },
                destinations: [{ id: roadBestCrew.id, lat: roadBestCrew.latitude, lng: roadBestCrew.longitude }],
                selectedCrewId: roadBestCrew.id,
                skipMatrix: true,
              }),
            });
            if (runId !== proximityRunIdRef.current) return;
            const bestData = await bestRes.json();
            if (bestData.provider) setRoutingProvider(bestData.provider);
            if (bestData.selectedRoute?.routeCoordinates?.length) {
              drawRouteGeometry(bestData.selectedRoute.routeCoordinates, true);
              setActiveRouteSummary(
                `${bestData.selectedRoute.roadDistanceMiles} mi road drive • ${bestData.selectedRoute.durationFormatted}`
              );
            }
          } else if (routeData.selectedRoute?.routeCoordinates?.length) {
            drawRouteGeometry(routeData.selectedRoute.routeCoordinates, true);
            setActiveRouteSummary(
              `${routeData.selectedRoute.roadDistanceMiles} mi road drive • ${routeData.selectedRoute.durationFormatted}`
            );
          }
        }
      } catch (routeErr) {
        if (runId !== proximityRunIdRef.current) return;
        console.error('Failed to compute road route distances:', routeErr);
        if (gmaps && map && initialRanked[0]?.contractor.latitude) {
          const closest = initialRanked[0].contractor;
          const dashed = new gmaps.Polyline({
            path: [
              { lat: target.lat, lng: target.lng },
              { lat: closest.latitude!, lng: closest.longitude! },
            ],
            strokeOpacity: 0,
            icons: [
              {
                icon: { path: 'M 0,-1 0,1', strokeOpacity: 0.9, strokeColor: '#818cf8', scale: 3 },
                offset: '0',
                repeat: '14px',
              },
            ],
            map,
          });
          routePolylinesRef.current = [dashed];
        }
      } finally {
        if (runId === proximityRunIdRef.current) {
          setIsCalculatingRoad(false);
        }
      }
    },
    [clearRoutePolylines, clearTargetMarker, drawRouteGeometry]
  );

  // Re-run proximity rankings automatically when active filters change while a target location is selected
  useEffect(() => {
    if (!mapReady) return;
    if (!targetLocation) {
      lastRankedKeyRef.current = '';
      return;
    }
    const key = `${targetLocation.lat.toFixed(5)}:${targetLocation.lng.toFixed(5)}|${displayedCrewsSig}`;
    if (key !== lastRankedKeyRef.current) {
      runProximityRanking(targetLocation, displayedCrews, displayedCrewsSig, targetLocation.displayName);
    }
  }, [mapReady, targetLocation, displayedCrews, displayedCrewsSig, runProximityRanking]);

  // Handle Proximity Address Search
  const handleProximitySearch = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const query = targetAddressInput.trim();
    if (!query) {
      setTargetError('Please enter a property or job address');
      return;
    }

    try {
      setSearchingTarget(true);
      setTargetError(null);

      const res = await fetch('/api/preservation/contractors/geocode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ address: query }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to resolve location for this address');
      }

      const nextTarget = {
        lat: data.lat,
        lng: data.lng,
        displayName: data.displayName || query,
        precision: data.precision,
      };

      setTargetLocation(nextTarget);
      await runProximityRanking(nextTarget, displayedCrews, displayedCrewsSig, query);
    } catch (err: any) {
      setTargetError(err.message || 'Error locating address');
    } finally {
      setSearchingTarget(false);
    }
  };

  // Clear Proximity Target
  const handleClearTarget = () => {
    ++proximityRunIdRef.current;
    lastRankedKeyRef.current = '';
    lastFitKeyRef.current = '';
    setTargetLocation(null);
    setTargetAddressInput('');
    setRankedCrews([]);
    setRoadMatrix({});
    setSelectedRouteCrewId(null);
    setActiveRouteSummary(null);
    setTargetError(null);
    setIsCalculatingRoad(false);
    clearTargetMarker();
    clearRoutePolylines();
    if (infoWindowRef.current) {
      try { infoWindowRef.current.close(); } catch {}
    }
  };

  // Re-geocode all visible/scoped contractor addresses via Google Geocoding API
  const handleRegeocodeAll = async () => {
    try {
      setRegeocoding(true);
      setRegeocodeFeedback(null);

      const res = await fetch('/api/preservation/contractors/geocode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'regeocode_all',
          llc_id: localLlcFilter !== 'all' ? Number(localLlcFilter) : undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to refresh map pins');
      }

      const msg =
        data.failedCount > 0
          ? `Updated ${data.updatedCount} pin(s), ${data.failedCount} could not resolve`
          : `Updated ${data.updatedCount} crew pin(s)`;
      setRegeocodeFeedback(msg);
      lastFitKeyRef.current = '';
      onRefresh?.();
      setTimeout(() => setRegeocodeFeedback(null), 5000);
    } catch (err: any) {
      setRegeocodeFeedback(err.message || 'Re-geocode failed');
    } finally {
      setRegeocoding(false);
    }
  };

  // Center on a specific crew
  const handleFlyToCrew = (crew: PreservationContractor) => {
    const map = mapInstanceRef.current;
    if (!map || !crew.latitude || !crew.longitude) return;
    map.panTo({ lat: crew.latitude, lng: crew.longitude });
    map.setZoom(14);
  };

  // Filter ranked crews by distance (road distance if available, else radius)
  const filteredRankedCrews = rankedCrews.filter((r) => {
    const dist = r.roadDistanceMiles ?? r.radiusDistanceMiles;
    if (radiusFilter === '10') return dist <= 10;
    if (radiusFilter === '25') return dist <= 25;
    if (radiusFilter === '50') return dist <= 50;
    if (radiusFilter === '100') return dist <= 100;
    if (radiusFilter === '250') return dist <= 250;
    if (radiusFilter === '500') return dist <= 500;
    return true;
  });

  // Extract unique LLC list for local filter
  const uniqueLlcs = Array.from(
    new Map(contractors.map((c) => [c.llc_id, { id: c.llc_id, name: c.llc_name || `LLC #${c.llc_id}` }])).values()
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', position: 'relative' }}>
      {/* MAP CONTROLS & PROXIMITY SEARCH BAR */}
      <div style={{
        background: 'var(--bg-card)',
        border: '1px solid var(--border-color)',
        borderRadius: 'var(--radius-md)',
        padding: '16px 20px',
        display: 'flex',
        flexDirection: 'column',
        gap: '14px',
        boxShadow: 'var(--shadow-sm)'
      }}>
        {/* Top Row: Proximity Address Finder */}
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ fontSize: '18px' }}>🎯</span>
              <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 700, color: 'var(--text-primary)' }}>
                Crew Proximity Locator
              </h3>
              <span style={{
                fontSize: '11px',
                fontWeight: 600,
                background: 'rgba(99, 102, 241, 0.15)',
                color: 'var(--accent-primary-hover)',
                padding: '2px 8px',
                borderRadius: 'var(--radius-full)'
              }}>
                Google Maps
              </span>
            </div>
            <p style={{ margin: '3px 0 0 0', fontSize: '12px', color: 'var(--text-secondary)' }}>
              Enter a work order or property address to discover which assigned crew is closest and view exact Google driving distance.
            </p>
          </div>

          {/* Map Filters, Basemap Switcher & Fit View */}
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px' }}>
            {/* Basemap Style Toggle (Roadmap, Dark Map, Satellite, Terrain) */}
            <div style={{
              display: 'flex',
              alignItems: 'center',
              gap: '2px',
              background: 'var(--bg-input)',
              padding: '2px 4px',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border-color)'
            }}>
              {(['roadmap', 'dark', 'hybrid', 'terrain'] as const).map((key) => {
                const s = GOOGLE_BASEMAPS[key];
                const isActive = mapStyle === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setMapStyle(key)}
                    style={{
                      padding: '4px 8px',
                      fontSize: '11px',
                      fontWeight: 600,
                      background: isActive ? 'var(--accent-primary)' : 'transparent',
                      color: isActive ? '#fff' : 'var(--text-secondary)',
                      border: 'none',
                      borderRadius: '4px',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '4px',
                      transition: 'all 0.15s ease'
                    }}
                    title={`Switch basemap to ${s.label}`}
                  >
                    <span>{s.icon}</span>
                    <span>{s.label}</span>
                  </button>
                );
              })}
            </div>

            {isHodOrManager && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span style={{ fontSize: '11px', color: 'var(--text-secondary)', fontWeight: 600 }}>Filter LLC:</span>
                <select
                  value={localLlcFilter}
                  onChange={(e) => setLocalLlcFilter(e.target.value)}
                  style={{
                    padding: '6px 10px',
                    fontSize: '12px',
                    background: 'var(--bg-input)',
                    border: '1px solid var(--border-color)',
                    borderRadius: 'var(--radius-sm)',
                    color: 'var(--text-primary)',
                    cursor: 'pointer'
                  }}
                >
                  <option value="all">All Visible LLCs ({uniqueLlcs.length})</option>
                  {uniqueLlcs.map((l) => (
                    <option key={l.id} value={l.id}>{l.name}</option>
                  ))}
                </select>
              </div>
            )}

            <button
              type="button"
              onClick={handleRegeocodeAll}
              disabled={regeocoding}
              className="btn btn-secondary"
              style={{ padding: '6px 12px', fontSize: '12px', fontWeight: 600 }}
              title="Re-geocode crew addresses with Google Geocoding API and refresh map pins"
            >
              {regeocoding ? '⏳ Refreshing Pins...' : '🔄 Re-Geocode Pins'}
            </button>

            <button
              type="button"
              onClick={() => {
                const map = mapInstanceRef.current;
                const gmaps = gmapsRef.current;
                if (map && gmaps && displayedCrews.length > 0) {
                  if (displayedCrews.length === 1 && !targetLocation) {
                    map.setCenter({ lat: displayedCrews[0].latitude!, lng: displayedCrews[0].longitude! });
                    map.setZoom(12);
                  } else {
                    const b = new gmaps.LatLngBounds();
                    displayedCrews.forEach((c) => b.extend({ lat: c.latitude!, lng: c.longitude! }));
                    if (targetLocation) b.extend({ lat: targetLocation.lat, lng: targetLocation.lng });
                    fitBoundsWithMaxZoom(b, 13, 50);
                  }
                }
              }}
              className="btn btn-secondary"
              style={{ padding: '6px 12px', fontSize: '12px', fontWeight: 600 }}
              title="Reset zoom to fit all visible crews on map"
            >
              🔍 Fit All Crews
            </button>
          </div>
        </div>

        {regeocodeFeedback && (
          <div style={{
            fontSize: '12px',
            color: '#93c5fd',
            background: 'rgba(59, 130, 246, 0.12)',
            border: '1px solid rgba(59, 130, 246, 0.3)',
            padding: '7px 12px',
            borderRadius: 'var(--radius-sm)'
          }}>
            🔄 {regeocodeFeedback}
          </div>
        )}

        {/* Proximity Search Form */}
        <form onSubmit={handleProximitySearch} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px' }}>
          <div style={{ position: 'relative', flex: '1 1 360px', minWidth: '260px' }}>
            <span style={{
              position: 'absolute',
              left: '12px',
              top: '50%',
              transform: 'translateY(-50%)',
              fontSize: '15px',
              color: 'var(--text-muted)'
            }}>
              📍
            </span>
            <input
              type="text"
              placeholder="Enter work order address (e.g. 1000 Main St, Dallas, TX or 75201)..."
              value={targetAddressInput}
              onChange={(e) => setTargetAddressInput(e.target.value)}
              style={{
                width: '100%',
                padding: '10px 14px 10px 38px',
                background: 'var(--bg-input)',
                border: '1px solid var(--border-color)',
                borderRadius: 'var(--radius-sm)',
                color: 'var(--text-primary)',
                fontSize: '13px',
                outline: 'none',
              }}
            />
          </div>

          <button
            type="submit"
            disabled={searchingTarget}
            className="btn btn-primary"
            style={{
              padding: '10px 20px',
              fontSize: '13px',
              fontWeight: 600,
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              boxShadow: '0 4px 12px rgba(99, 102, 241, 0.3)'
            }}
          >
            {searchingTarget ? 'Locating...' : '⚡ Find Nearest Crews'}
          </button>

          {targetLocation && (
            <button
              type="button"
              onClick={handleClearTarget}
              className="btn btn-ghost"
              style={{ padding: '10px 14px', fontSize: '12px', color: 'var(--text-secondary)' }}
            >
              ✕ Clear Location
            </button>
          )}

          {targetLocation && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginLeft: 'auto' }}>
              <span style={{ fontSize: '11px', color: 'var(--text-secondary)', fontWeight: 600 }}>Distance Filter:</span>
              <select
                value={radiusFilter}
                onChange={(e) => setRadiusFilter(e.target.value)}
                style={{
                  padding: '6px 10px',
                  fontSize: '12px',
                  background: 'var(--bg-input)',
                  border: '1px solid var(--border-color)',
                  borderRadius: 'var(--radius-sm)',
                  color: 'var(--text-primary)',
                  cursor: 'pointer'
                }}
              >
                <option value="all">All Distances</option>
                <option value="10">Within 10 miles</option>
                <option value="25">Within 25 miles</option>
                <option value="50">Within 50 miles</option>
                <option value="100">Within 100 miles</option>
                <option value="250">Within 250 miles</option>
                <option value="500">Within 500 miles</option>
              </select>
            </div>
          )}
        </form>

        {targetError && (
          <div style={{
            fontSize: '12px',
            color: '#ef4444',
            background: 'rgba(239, 68, 68, 0.1)',
            padding: '8px 12px',
            borderRadius: 'var(--radius-sm)',
            border: '1px solid rgba(239, 68, 68, 0.25)'
          }}>
            ⚠️ {targetError}
          </div>
        )}

        {/* Target Address Info Tag & Road Distance Summary */}
        {targetLocation && (
          <div style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: 'rgba(239, 68, 68, 0.08)',
            border: '1px solid rgba(239, 68, 68, 0.25)',
            borderRadius: 'var(--radius-sm)',
            padding: '10px 14px',
            fontSize: '12px',
            gap: '8px'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '16px' }}>🎯</span>
              <span style={{ color: 'var(--text-primary)', fontWeight: 700 }}>
                Target: {targetAddressInput}
              </span>
              <span style={{ color: 'var(--text-muted)' }}>({targetLocation.displayName})</span>
              {targetLocation.precision && (
                <span style={{
                  fontSize: '10px',
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  padding: '2px 7px',
                  borderRadius: '4px',
                  background: targetLocation.precision === 'rooftop' || targetLocation.precision === 'street'
                    ? 'rgba(34, 197, 94, 0.16)'
                    : 'rgba(245, 158, 11, 0.16)',
                  color: targetLocation.precision === 'rooftop' || targetLocation.precision === 'street'
                    ? '#4ade80'
                    : '#fbbf24',
                }}>
                  {targetLocation.precision === 'rooftop'
                    ? 'Exact Address'
                    : targetLocation.precision === 'street'
                    ? 'Street'
                    : targetLocation.precision === 'city'
                    ? 'City Area'
                    : targetLocation.precision === 'zip'
                    ? 'ZIP Area'
                    : 'Approx Area'}
                </span>
              )}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              {isCalculatingRoad && (
                <span style={{
                  fontSize: '11px',
                  color: '#818cf8',
                  background: 'rgba(99, 102, 241, 0.15)',
                  padding: '3px 8px',
                  borderRadius: '4px',
                  fontWeight: 600,
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px'
                }}>
                  ⚡ Calculating highway road distance...
                </span>
              )}

              {rankedCrews.length > 0 && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px' }}>
                  <span style={{ color: '#4ade80', fontWeight: 800 }}>
                    🚗 Closest: {rankedCrews[0].roadDistanceMiles !== undefined
                      ? `${rankedCrews[0].roadDistanceMiles} mi driving`
                      : `${rankedCrews[0].radiusDistanceMiles} mi radius`}
                  </span>
                  <span style={{ color: 'var(--text-muted)', fontSize: '11px' }}>
                    ({rankedCrews[0].radiusDistanceMiles} mi radius)
                  </span>
                  {rankedCrews[0].driveDurationFormatted && (
                    <span style={{
                      color: '#38bdf8',
                      fontWeight: 700,
                      background: 'rgba(56, 189, 248, 0.12)',
                      padding: '2px 6px',
                      borderRadius: '4px',
                      fontSize: '11px'
                    }}>
                      ⏱️ {rankedCrews[0].driveDurationFormatted}
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* MAP & RANKING LAYOUT */}
      <div style={{ display: 'grid', gridTemplateColumns: targetLocation && showProximityPanel ? '1fr 370px' : '1fr', gap: '16px' }}>
        {/* GOOGLE MAPS CONTAINER */}
        <div style={{
          position: 'relative',
          borderRadius: 'var(--radius-md)',
          overflow: 'hidden',
          border: '1px solid var(--border-color)',
          background: 'var(--bg-card)',
          boxShadow: 'var(--shadow-md)',
          height: '640px',
        }}>
          <div
            ref={mapContainerRef}
            style={{ width: '100%', height: '100%', zIndex: 1 }}
          />

          {mapLoadError && (
            <div style={{
              position: 'absolute',
              inset: 0,
              zIndex: 20,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '24px',
              background: 'rgba(15, 23, 42, 0.94)',
              textAlign: 'center',
            }}>
              <div style={{ maxWidth: '460px' }}>
                <div style={{ fontSize: '28px', marginBottom: '10px' }}>🗺️</div>
                <h4 style={{ margin: '0 0 8px 0', color: '#f87171', fontSize: '15px' }}>
                  Google Maps Load Notice
                </h4>
                <p style={{ margin: 0, color: '#cbd5e1', fontSize: '13px', lineHeight: 1.5 }}>
                  {mapLoadError}
                </p>
              </div>
            </div>
          )}

          {/* Map Overlay Badge */}
          <div style={{
            position: 'absolute',
            bottom: '16px',
            left: '16px',
            zIndex: 10,
            background: 'rgba(15, 23, 42, 0.9)',
            backdropFilter: 'blur(8px)',
            border: '1px solid var(--border-color)',
            borderRadius: 'var(--radius-sm)',
            padding: '8px 14px',
            fontSize: '11px',
            color: 'var(--text-secondary)',
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
            boxShadow: '0 4px 14px rgba(0,0,0,0.5)'
          }}>
            <span>
              🗺️ Showing <strong>{displayedCrews.length}</strong> crew pins
            </span>
            {missingCoordsCount > 0 && (
              <button
                type="button"
                onClick={handleRegeocodeAll}
                disabled={regeocoding}
                style={{
                  background: 'rgba(251, 191, 36, 0.12)',
                  border: '1px solid rgba(251, 191, 36, 0.35)',
                  borderRadius: '4px',
                  padding: '2px 7px',
                  color: '#fbbf24',
                  fontSize: '11px',
                  cursor: 'pointer',
                }}
                title="Click to re-geocode crews missing a map pin"
              >
                ⚠️ {missingCoordsCount} crew(s) missing map pin
              </button>
            )}
            {activeRouteSummary && (
              <span style={{
                color: '#818cf8',
                fontWeight: 700,
                background: 'rgba(99, 102, 241, 0.2)',
                padding: '2px 8px',
                borderRadius: '4px'
              }}>
                🚗 Active Highway Route: {activeRouteSummary}
              </span>
            )}
            <span style={{ color: 'var(--text-muted)' }}>
              {routingProvider === 'google-routes'
                ? 'Google Maps · Google Routes'
                : routingProvider === 'osrm-fallback'
                ? 'Google Maps · OSRM Fallback'
                : 'Google Maps'}
            </span>
          </div>
        </div>

        {/* CLOSEST CREWS RANKING DRAWER (when target location is active) */}
        {targetLocation && showProximityPanel && (
          <div style={{
            background: 'var(--bg-card)',
            border: '1px solid var(--border-color)',
            borderRadius: 'var(--radius-md)',
            padding: '18px',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
            maxHeight: '640px',
            overflowY: 'auto',
            boxShadow: 'var(--shadow-sm)'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <h4 style={{ margin: 0, fontSize: '15px', fontWeight: 800, color: 'var(--text-primary)' }}>
                  Nearest Crews Ranked
                </h4>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                  Actual road driving distance & straight radius
                </div>
              </div>
              <button
                onClick={() => setShowProximityPanel(false)}
                style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '16px' }}
                title="Hide rankings"
              >
                ✕
              </button>
            </div>

            {filteredRankedCrews.length === 0 ? (
              <div style={{
                padding: '30px 16px',
                textAlign: 'center',
                color: 'var(--text-muted)',
                fontSize: '13px'
              }}>
                No visible crews found within selected distance filter.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {filteredRankedCrews.map((item, idx) => {
                  const isFirst = idx === 0;
                  const crew = item.contractor;
                  const isRouteSelected = selectedRouteCrewId === crew.id;

                  return (
                    <div
                      key={crew.id}
                      style={{
                        background: isRouteSelected
                          ? 'rgba(99, 102, 241, 0.16)'
                          : isFirst
                          ? 'rgba(99, 102, 241, 0.08)'
                          : 'var(--bg-input)',
                        border: `1.5px solid ${
                          isRouteSelected
                            ? '#818cf8'
                            : isFirst
                            ? 'var(--accent-primary)'
                            : 'var(--border-subtle)'
                        }`,
                        borderRadius: 'var(--radius-sm)',
                        padding: '12px 14px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '6px',
                        transition: 'all 0.15s ease',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '8px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                          <span style={{
                            fontSize: '10px',
                            fontWeight: 800,
                            padding: '2px 7px',
                            borderRadius: 'var(--radius-full)',
                            background: isFirst ? 'var(--accent-primary)' : 'rgba(255, 255, 255, 0.1)',
                            color: '#fff'
                          }}>
                            {isFirst ? '🥇 #1 CLOSEST' : `#${idx + 1}`}
                          </span>

                          {isRouteSelected && (
                            <span style={{
                              fontSize: '10px',
                              fontWeight: 700,
                              background: '#22c55e',
                              color: '#ffffff',
                              padding: '2px 6px',
                              borderRadius: '4px',
                            }}>
                              🚗 ROUTED ON MAP
                            </span>
                          )}
                        </div>

                        <div style={{ textAlign: 'right' }}>
                          <div style={{
                            fontSize: '13px',
                            fontWeight: 800,
                            color: isRouteSelected ? '#a5b4fc' : isFirst ? 'var(--accent-primary-hover)' : 'var(--text-primary)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'flex-end',
                            gap: '4px'
                          }}>
                            <span>🚗</span>
                            <span>
                              {item.roadDistanceMiles !== undefined
                                ? `${item.roadDistanceMiles} mi driving`
                                : `${item.radiusDistanceMiles} mi radius`}
                            </span>
                          </div>
                          <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '1px' }}>
                            🎯 {item.radiusDistanceMiles} mi straight radius
                          </div>
                        </div>
                      </div>

                      <div style={{ fontWeight: 700, fontSize: '13px', color: 'var(--text-primary)' }}>
                        {crew.name}
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', color: 'var(--text-secondary)' }}>
                        <span>🏛️ {crew.llc_name || `LLC #${crew.llc_id}`}</span>
                        <span>•</span>
                        <span style={{
                          color: item.isRoadCalculated ? '#38bdf8' : 'inherit',
                          fontWeight: item.isRoadCalculated ? 700 : 500
                        }}>
                          ⏱️ {item.driveDurationFormatted
                            ? `${item.driveDurationFormatted} road drive`
                            : `~${formatDriveTime(estimateDriveTimeMinutes(item.radiusDistanceMiles))} drive`}
                        </span>
                      </div>

                      {crew.phone && (
                        <div style={{ fontSize: '11px' }}>
                          <a href={`tel:${crew.phone}`} style={{ color: '#60a5fa', textDecoration: 'none', fontWeight: 600 }}>
                            📞 {crew.phone}
                          </a>
                        </div>
                      )}

                      {crew.address && (
                        <div style={{ fontSize: '11px', color: 'var(--text-muted)', lineHeight: 1.2 }}>
                          📍 {crew.address}
                        </div>
                      )}

                      <div style={{ display: 'flex', gap: '6px', marginTop: '6px' }}>
                        {!isRouteSelected ? (
                          <button
                            type="button"
                            onClick={() => handleSelectCrewRoute(crew)}
                            className="btn btn-primary"
                            style={{
                              flex: 1,
                              padding: '5px 8px',
                              fontSize: '11px',
                              fontWeight: 700,
                              background: '#4f46e5',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              gap: '4px'
                            }}
                            title="Calculate road driving route and display on map"
                          >
                            <span>🚗 Show Road Route</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleFlyToCrew(crew)}
                            className="btn btn-secondary"
                            style={{
                              flex: 1,
                              padding: '5px 8px',
                              fontSize: '11px',
                              fontWeight: 700,
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              gap: '4px'
                            }}
                          >
                            <span>🎯 Pan to Pin</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => handleFlyToCrew(crew)}
                          className="btn btn-secondary"
                          style={{ padding: '5px 8px', fontSize: '11px', fontWeight: 600 }}
                          title="Center map on this contractor's location"
                        >
                          🔍
                        </button>

                        {onSelectContractor && (
                          <button
                            type="button"
                            onClick={() => onSelectContractor(crew)}
                            className="btn btn-ghost"
                            style={{ padding: '5px 8px', fontSize: '11px', fontWeight: 600, border: '1px solid var(--border-subtle)' }}
                          >
                            Details
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
