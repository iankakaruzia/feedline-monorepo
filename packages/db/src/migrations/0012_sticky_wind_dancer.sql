-- 0012 installs the feedline_search text search configuration and retires the
-- 'simple' search document. 'simple' folds case but not diacritics and does no
-- stemming, so it cannot satisfy PER-52's case and diacritic criteria.
-- The replacement column is added in 0013, after this configuration exists.
CREATE EXTENSION IF NOT EXISTS unaccent;--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_ts_config c
    JOIN pg_namespace n ON n.oid = c.cfgnamespace
    WHERE n.nspname = 'public' AND c.cfgname = 'feedline_search'
  ) THEN
    EXECUTE 'CREATE TEXT SEARCH CONFIGURATION public.feedline_search ( COPY = pg_catalog.english )';
    EXECUTE 'ALTER TEXT SEARCH CONFIGURATION public.feedline_search ALTER MAPPING FOR hword, hword_part, word WITH unaccent, english_stem';
  END IF;
END $$;--> statement-breakpoint
DROP INDEX "feed_item_search_idx";--> statement-breakpoint
ALTER TABLE "feed_item" DROP COLUMN "search_document";
