import { useEffect, useState, useCallback, useRef } from "react";
import { supabase } from "./supabase";
import { getSessionMemberId } from "./auth";

// Last result per query, so revisiting a page shows data instantly while it refreshes silently.
// Persisted in sessionStorage so a full page refresh also renders instantly from the last result.
const CACHE_KEY = "mlm_data_cache";
let initial = [];
try { initial = JSON.parse(sessionStorage.getItem(CACHE_KEY) || "[]"); } catch { /* ignore */ }
const cache = new Map(initial);
let persistTimer = null;
function persistCache() {
  clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    try { sessionStorage.setItem(CACHE_KEY, JSON.stringify([...cache])); } catch { /* quota: skip */ }
  }, 300);
}
const setCache = (key, value) => { cache.set(key, value); persistCache(); };
export const clearDataCache = () => { cache.clear(); try { sessionStorage.removeItem(CACHE_KEY); } catch { /* ignore */ } };

// Warm the cache for unfiltered tables (e.g. right after login) so the next page renders instantly.
export function prefetchTables(names) {
  names.forEach(async (name) => {
    const { data, error } = await supabase.from(name).select("*");
    if (!error) setCache(`${name}|null|null|null|null`, data || []);
  });
}

// Generic data fetcher hook (replaces React Query for simplicity)
export function useTable(tableName, options = {}) {
  const { filter = null, order = null, limit = null, pageSize = null, enabled = true } = options;
  const cacheKey = `${tableName}|${JSON.stringify(filter)}|${order}|${limit}|${pageSize}`;
  const cached = cache.get(cacheKey);
  const [data, setData] = useState(cached ?? []);
  const [isLoading, setIsLoading] = useState(enabled && !cached);
  const [error, setError] = useState(null);
  const loadedOnce = useRef(!!cached);

  const fetchData = useCallback(async () => {
    if (!enabled) return;
    if (!loadedOnce.current) setIsLoading(true); // background refetches stay silent
    const buildQuery = () => {
      let query = supabase.from(tableName).select("*");
      if (filter) {
        for (const [key, value] of Object.entries(filter)) {
          if (key === "$in" && Array.isArray(value)) {
            // Handle $in filter
            for (const [k, v] of Object.entries(value)) {
              query = query.in(k, v);
            }
          } else if ((key === "$gte" || key === "$lt") && value && typeof value === "object") {
            for (const [k, v] of Object.entries(value)) {
              query = key === "$gte" ? query.gte(k, v) : query.lt(k, v);
            }
          } else {
            query = query.eq(key, value);
          }
        }
      }
      if (order) {
        const [col, dir] = order.startsWith("-") ? [order.slice(1), false] : [order, true];
        query = query.order(col, { ascending: dir });
      }
      return query;
    };
    let failure = null;
    try {
      let result = null;
      if (pageSize) {
        // The API returns at most 1000 rows per request, so a busy result set has
        // to be read page by page; one capped request silently drops the rest.
        const max = limit || 10000;
        const rows = [];
        while (rows.length < max) {
          const size = Math.min(pageSize, max - rows.length);
          const { data: page, error: pageError } = await buildQuery().range(rows.length, rows.length + size - 1);
          if (pageError) { failure = pageError; rows.length = 0; break; }
          const batch = page || [];
          rows.push(...batch);
          if (batch.length < size) break;
        }
        result = rows;
      } else {
        let query = buildQuery();
        if (limit) query = query.limit(limit);
        const { data: page, error: pageError } = await query;
        if (pageError) failure = pageError; else result = page || [];
      }
      if (result) { setCache(cacheKey, result); setData(result); loadedOnce.current = true; }
    } catch (e) {
      failure = e;
      console.error(`Error fetching ${tableName}:`, e);
    }
    // A failed request must not look like an empty table on the page.
    setError(failure ? (failure.message || "Could not load data") : null);
    setIsLoading(false);
  }, [cacheKey, tableName, JSON.stringify(filter), order, limit, pageSize, enabled]);

  useEffect(() => { fetchData(); }, [fetchData]);
  return { data, isLoading, error, refetch: fetchData };
}

// Hook to get the current logged-in member
export function useCurrentMember(members = []) {
  const [currentMember, setCurrentMember] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const id = getSessionMemberId();
    if (!id) {
      setCurrentMember(null);
      setLoading(false);
      return;
    }
    const found = members.find(m => m.id === id);
    if (found) {
      setCurrentMember(found);
      setLoading(false);
      return;
    }
    // A large network exceeds the API row limit, so the signed-in member is not
    // always in the members list. Their own record still resolves by id.
    let cancelled = false;
    supabase
      .from("members")
      .select("*")
      .eq("id", id)
      .limit(1)
      .then(({ data }) => {
        if (cancelled) return;
        if (data?.[0]) setCurrentMember(data[0]);
        setLoading(false);
      });
    return () => { cancelled = true; };
  }, [members]);

  return { currentMember, loading };
}

// Mutation helper
export async function createRecord(tableName, data) {
  return supabase.from(tableName).insert(data).select().single();
}

export async function updateRecord(tableName, id, data) {
  return supabase.from(tableName).update(data).eq("id", id).select().single();
}

export async function deleteRecord(tableName, id) {
  return supabase.from(tableName).delete().eq("id", id);
}
