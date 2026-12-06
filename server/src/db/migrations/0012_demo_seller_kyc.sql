-- Keep the isolated demo seller in a completed KYC state for walkthroughs.
-- This is intentionally scoped to the demo account and is a no-op elsewhere.
INSERT INTO kyc_documents (user_id, business_structure, status)
SELECT id, 'sole_proprietorship', 'approved'::kyc_status
FROM users
WHERE email = 'sahilmittal1920@gmail.com'
  AND NOT EXISTS (
    SELECT 1 FROM kyc_documents k WHERE k.user_id = users.id
  );

UPDATE kyc_documents
SET status = 'approved'::kyc_status, updated_at = now()
WHERE user_id = (SELECT id FROM users WHERE email = 'sahilmittal1920@gmail.com')
  AND status <> 'approved'::kyc_status;
