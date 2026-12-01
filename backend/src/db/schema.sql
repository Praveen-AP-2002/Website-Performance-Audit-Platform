CREATE TABLE IF NOT EXISTS websites (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(120) NOT NULL,
    base_url TEXT NOT NULL,
    hostname TEXT NOT NULL,
    sitemap_url TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT websites_base_url_unique UNIQUE (base_url)
);

CREATE TABLE IF NOT EXISTS discovered_urls (
    id BIGSERIAL PRIMARY KEY,
    website_id UUID NOT NULL REFERENCES websites(id) ON DELETE CASCADE,
    url TEXT NOT NULL,
    url_hash CHAR(64) NOT NULL,
    source_sitemap TEXT,
    discovery_status VARCHAR(20) NOT NULL DEFAULT 'discovered',
    first_discovered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (website_id, url_hash)
);

CREATE INDEX IF NOT EXISTS idx_discovered_urls_website_id ON discovered_urls(website_id);
CREATE INDEX IF NOT EXISTS idx_discovered_urls_url ON discovered_urls(url);
CREATE INDEX IF NOT EXISTS idx_discovered_urls_status ON discovered_urls(discovery_status);

CREATE TABLE IF NOT EXISTS discovery_runs (
    id BIGSERIAL PRIMARY KEY,
    website_id UUID NOT NULL REFERENCES websites(id) ON DELETE CASCADE,
    status VARCHAR(20) NOT NULL DEFAULT 'running',
    started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at TIMESTAMPTZ,
    sitemap_count INTEGER NOT NULL DEFAULT 0,
    discovered_count INTEGER NOT NULL DEFAULT 0,
    new_count INTEGER NOT NULL DEFAULT 0,
    warning_count INTEGER NOT NULL DEFAULT 0,
    error_message TEXT,
    warnings JSONB NOT NULL DEFAULT '[]'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_discovery_runs_website_id ON discovery_runs(website_id, started_at DESC);

CREATE TABLE IF NOT EXISTS performance_scans (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    website_id UUID NOT NULL REFERENCES websites(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS performance_scan_results (
    id BIGSERIAL PRIMARY KEY,
    scan_id UUID NOT NULL REFERENCES performance_scans(id) ON DELETE CASCADE,
    url TEXT NOT NULL,
    strategy TEXT NOT NULL CHECK (strategy IN ('mobile', 'desktop')),
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'running', 'completed', 'failed')),
    attempt_token UUID,
    started_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    score SMALLINT,
    metrics JSONB,
    error_message TEXT
);

CREATE INDEX IF NOT EXISTS idx_performance_scans_website ON performance_scans(website_id, created_at DESC);
ALTER TABLE performance_scans
    ADD COLUMN IF NOT EXISTS control_status TEXT NOT NULL DEFAULT 'active'
        CHECK (control_status IN ('active', 'paused', 'stopped')),
    ADD COLUMN IF NOT EXISTS control_updated_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_performance_results_scan ON performance_scan_results(scan_id, id);
ALTER TABLE performance_scan_results
    ADD COLUMN IF NOT EXISTS category_scores JSONB,
    ADD COLUMN IF NOT EXISTS report JSONB;
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'performance_scan_results'::regclass
          AND conname = 'performance_scan_results_status_v2_check'
    ) THEN
        ALTER TABLE performance_scan_results
            DROP CONSTRAINT IF EXISTS performance_scan_results_status_check,
            ADD CONSTRAINT performance_scan_results_status_v2_check
                CHECK (status IN ('pending', 'running', 'completed', 'failed', 'stopped'));
    END IF;
END $$;
CREATE INDEX IF NOT EXISTS idx_performance_results_device ON performance_scan_results(scan_id, strategy, id);
CREATE INDEX IF NOT EXISTS idx_performance_results_page ON performance_scan_results(scan_id, md5(url));
CREATE INDEX IF NOT EXISTS idx_performance_results_active ON performance_scan_results(id)
    WHERE status IN ('pending', 'running');
