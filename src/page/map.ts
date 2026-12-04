/**
 * @file
 *
 * The small map with a pin you can drag. MapLibre and the OpenFreeMap tiles load only when a map is opened, since
 * OpenFreeMap sees the area on screen (`docs/design.md` section 7 point 7).
 */

// Only the file's address: MapLibre starts it as its tile worker, which a bundler does not find on its own.
// eslint-disable-next-line import-x/no-rename-default -- With ?url the default export is the file's address, not the module's own default.
import mapWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';

import type { GeoPoint } from '../shared/place.ts';

/**
 * The OpenFreeMap style: free, no key, no cookies. Its credits are shown by the map's attribution control.
 */
export const MAP_STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';

const START_ZOOM = 17;

/**
 * An open map.
 */
export interface OpenedMap {
  /**
   * Removes the map.
   */
  readonly close: () => void;
}

/**
 * Parameters for {@link openMap}.
 */
export interface OpenMapParams {
  /**
   * The element the map fills.
   */
  readonly container: HTMLElement;
  /**
   * Called with the pin's new point after a drag.
   */
  readonly onMove: (point: GeoPoint) => void;
  /**
   * Where the pin starts.
   */
  readonly point: GeoPoint;
}

/**
 * Opens the map with a draggable pin.
 *
 * @param params - Where and what to call on a drag.
 * @returns The map.
 */
export async function openMap(params: OpenMapParams): Promise<OpenedMap> {
  // eslint-disable-next-line no-restricted-syntax -- Lazy on purpose: MapLibre is 1.1 MB and the map is optional.
  const [maplibre] = await Promise.all([import('maplibre-gl'), import('maplibre-gl/dist/maplibre-gl.css')]);
  maplibre.setWorkerUrl(mapWorkerUrl);
  const center: [number, number] = [params.point.lon, params.point.lat];
  const map = new maplibre.Map({ center, container: params.container, style: MAP_STYLE_URL, zoom: START_ZOOM });
  map.addControl(new maplibre.NavigationControl({ showCompass: false }));
  const marker = new maplibre.Marker({ draggable: true }).setLngLat(center).addTo(map);

  marker.on('dragend', () => {
    const { lat, lng } = marker.getLngLat();
    params.onMove({ lat, lon: lng });
  });

  return {
    close: (): void => {
      map.remove();
    }
  };
}
