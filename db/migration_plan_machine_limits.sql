-- Updates the machine-count limits shown for each plan.
-- Note: max_machines is currently informational only (not enforced
-- anywhere in the backend) — this only affects what's displayed, not
-- what any client can actually register.

UPDATE plans SET max_machines = 100 WHERE slug = 'basic';
UPDATE plans SET max_machines = 200 WHERE slug = 'intermediate';
UPDATE plans SET max_machines = 300 WHERE slug = 'premium';
