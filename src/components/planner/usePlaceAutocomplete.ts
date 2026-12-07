import { useEffect, useState } from 'react';
import { searchPlacesApi } from '../../api';
import type { PlaceItem } from '../../types';
import { filterSavedPlaces, sortPlacesByDistance } from './plannerHelpers';

export function usePlaceAutocomplete({
  regionId = 'hokkaido',
  activeSlot,
  slotQuery,
  placeCategory,
  placeSort,
  fromPlace,
  savedPlaces,
}: {
  regionId?: string;
  activeSlot: 'from' | 'to' | null;
  slotQuery: string;
  placeCategory: string;
  placeSort: 'relevance' | 'distance';
  fromPlace: PlaceItem | null;
  savedPlaces: PlaceItem[];
}) {
  const [suggestions, setSuggestions] = useState<PlaceItem[]>([]);
  const [loadingPlaces, setLoadingPlaces] = useState(false);

  const destRefLat = activeSlot === 'to' && fromPlace ? fromPlace.lat : undefined;
  const destRefLon = activeSlot === 'to' && fromPlace ? fromPlace.lon : undefined;
  const effectivePlaceSort: 'relevance' | 'distance' =
    destRefLat !== undefined && destRefLon !== undefined ? placeSort : 'relevance';

  useEffect(() => {
    if (!activeSlot) return;
    const sortIfNeeded = (list: PlaceItem[]) =>
      effectivePlaceSort === 'distance' && destRefLat !== undefined && destRefLon !== undefined
        ? sortPlacesByDistance(list, destRefLat, destRefLon)
        : list;

    if (placeCategory === 'saved') {
      setSuggestions(sortIfNeeded(filterSavedPlaces(savedPlaces, slotQuery, true)));
      setLoadingPlaces(false);
      return;
    }
    let cancelled = false;
    setLoadingPlaces(true);
    const timer = setTimeout(() => {
      searchPlacesApi({
        regionId,
        q: slotQuery.trim() || undefined,
        category: placeCategory !== 'all' ? placeCategory : undefined,
        lat: destRefLat,
        lon: destRefLon,
        sort: effectivePlaceSort,
        limit: 22,
      })
        .then((res) => {
          if (cancelled) return;
          const matchedSaved =
            placeCategory === 'all' ? filterSavedPlaces(savedPlaces, slotQuery, false) : [];
          const seen = new Set(matchedSaved.map((p) => p.id));
          setSuggestions(
            sortIfNeeded([...matchedSaved, ...res.places.filter((p) => !seen.has(p.id))])
          );
        })
        .catch(() => {
          if (!cancelled) setSuggestions([]);
        })
        .finally(() => {
          if (!cancelled) setLoadingPlaces(false);
        });
    }, 140);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [regionId, activeSlot, slotQuery, placeCategory, savedPlaces, destRefLat, destRefLon, effectivePlaceSort]);

  return { suggestions, loadingPlaces, effectivePlaceSort };
}
