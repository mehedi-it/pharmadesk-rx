-- Performance indexes to keep D1 reads minimal under $0 Free Tier
CREATE INDEX IF NOT EXISTS idx_medicines_updated ON medicines(updated_at);
CREATE INDEX IF NOT EXISTS idx_medicines_brand_lower ON medicines(lower(brand_name));
CREATE INDEX IF NOT EXISTS idx_medicines_generic_lower ON medicines(lower(generic_name));
CREATE INDEX IF NOT EXISTS idx_batches_expiry ON batches(expiry_date);
CREATE INDEX IF NOT EXISTS idx_sales_created_at ON sales(created_at);
