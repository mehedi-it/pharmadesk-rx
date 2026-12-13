-- Remove any seeded super_admins rows with legacy/hardcoded credentials.
-- Real super-admin is authenticated exclusively from Worker secrets (SUPER_ADMIN_EMAIL + SUPER_ADMIN_PASSWORD_HASH).
DELETE FROM super_admins;
