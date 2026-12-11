-- imagery_sources schema (SQLite / PostgreSQL compatible; DBeaver: Tools > Import Data > CSV, or use the INSERT-free import)
-- Generated from imagery_sources.csv. Empty CSV cells should import as NULL (DBeaver CSV import: set 'NULL value mark' to empty).

CREATE TABLE imagery_sources (
  source_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  provider TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IS NULL OR category IN ('airports', 'buildings', 'dem', 'imagery', 'landcover', 'landmarks')),
  region TEXT NOT NULL,
  coverage TEXT,
  resolution_m TEXT,
  licence TEXT,
  commercial_redistribution TEXT NOT NULL CHECK (commercial_redistribution IS NULL OR commercial_redistribution IN ('2016_only', 'check', 'no', 'no_unless_licensed', 'yes')),
  attribution_required TEXT CHECK (attribution_required IS NULL OR attribution_required IN ('no', 'requested', 'yes')),
  attribution_text TEXT,
  download_method TEXT NOT NULL CHECK (download_method IS NULL OR download_method IN ('api_download', 'api_key_download', 'api_query', 'atom_download', 'bulk_http', 'bulk_s3_free', 'bulk_s3_requester_pays', 'metalink', 'none', 'order_form', 'portal_manual', 'stac_api', 'tool_only', 'wmts_tiles')),
  access_url TEXT,
  alt_access TEXT,
  auth TEXT CHECK (auth IS NULL OR auth IN ('account', 'api_key', 'aws_account', 'none')),
  cost TEXT,
  automated_download TEXT NOT NULL CHECK (automated_download IS NULL OR automated_download IN ('limited_fair_use', 'no', 'tool_only', 'unknown', 'yes', 'yes_fair_use', 'yes_noncommercial', 'yes_with_key')),
  automation_notes TEXT,
  format TEXT,
  pipeline_role TEXT NOT NULL CHECK (pipeline_role IS NULL OR pipeline_role IN ('avoid', 'check_legal', 'fallback', 'primary', 'reference')),
  verification TEXT NOT NULL CHECK (verification IS NULL OR verification IN ('from_project_docs', 'partial', 'unverified', 'verified_official', 'verified_secondary')),
  verified_on TEXT,
  terms_url TEXT,
  notes TEXT,
  sample_type TEXT CHECK (sample_type IS NULL OR sample_type IN ('none', 'ourairports', 'overpass', 'terrarium', 'wms', 'xyz')),
  sample_url TEXT,
  sample_layers TEXT,
  sample_format TEXT,
  sample_lat REAL,
  sample_lon REAL,
  sample_zoom INTEGER,
  sample_max_native_zoom INTEGER,
  sample_note TEXT,
  sample_status TEXT CHECK (sample_status IS NULL OR sample_status IN ('failed', 'ok', 'untested'))
);

CREATE INDEX idx_src_category ON imagery_sources(category);
CREATE INDEX idx_src_region ON imagery_sources(region);
CREATE INDEX idx_src_role ON imagery_sources(pipeline_role);

-- Handy views for the pipeline
CREATE VIEW usable_imagery AS
SELECT * FROM imagery_sources
WHERE category='imagery' AND pipeline_role IN ('primary','fallback')
  AND commercial_redistribution='yes'
  AND automated_download IN ('yes','yes_fair_use','yes_with_key');

CREATE VIEW needs_work AS
SELECT source_id, name, region, automated_download, commercial_redistribution, verification, notes
FROM imagery_sources
WHERE automated_download='unknown' OR commercial_redistribution='check' OR verification IN ('unverified','partial');
