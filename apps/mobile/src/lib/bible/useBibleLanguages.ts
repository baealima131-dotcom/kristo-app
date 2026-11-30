import { useCallback, useEffect, useState } from "react";

import { fetchBibleLanguages, peekBibleLanguages, type BibleLanguageInfo } from "@/src/lib/bible/bibleApi";
import { loadBibleState, setBibleLanguage, useBibleState } from "@/src/lib/bible/bibleStore";

/**
 * The five Bible languages (cached copy first, then refreshed) and the reader's chosen language.
 * If the chosen language is not available yet, the first available one is used.
 */
export function useBibleLanguages() {
  const bible = useBibleState();
  const [languages, setLanguages] = useState<BibleLanguageInfo[] | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setLanguages(await fetchBibleLanguages());
    } catch (e: any) {
      setError(String(e?.message || "Bible is not available right now."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let alive = true;
    void loadBibleState();
    void peekBibleLanguages().then((cached) => {
      if (alive && cached) setLanguages((current) => current || cached);
    });
    void load();
    return () => {
      alive = false;
    };
  }, [load]);

  const available = (languages || []).filter((l) => l.translation?.available);
  const current =
    (languages || []).find((l) => l.code === bible.language && l.translation?.available) || available[0] || null;

  useEffect(() => {
    if (current && current.code !== bible.language) setBibleLanguage(current.code);
  }, [current, bible.language]);

  return { languages: languages || [], current, loading, error, reload: load, bible };
}
